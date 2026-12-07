import { createRequire } from "node:module";
import { Worker } from "node:worker_threads";
import { HttpError } from "../../errors.js";
const require = createRequire(import.meta.url);
/** "text": plain text in the shared type "text"; "rich": a document with blocks in the fragment "doc" (ADR 0088). */
export type TextMode = "text" | "rich";
interface Input {
  mode?: TextMode;
  state?: Uint8Array;
  update?: Uint8Array;
  vector?: Uint8Array;
  initial?: string;
}
export interface TextResult {
  state: Buffer;
  vector: Buffer;
  diff: Buffer;
  text: string;
  doc?: unknown;
}
interface Job {
  input: Input;
  bytes: number;
  resolve: (r: TextResult) => void;
  reject: (e: Error) => void;
}
interface Slot {
  worker: Worker;
  ready: boolean;
  job?: Job;
  timer?: ReturnType<typeof setTimeout>;
}
const source = String.raw`
const {parentPort,workerData}=require("node:worker_threads"),Y=require(workerData.yjs);
// Blocks, marks and attributes a rich document may hold; anything else is refused, not dropped.
const NODES={doc:[],paragraph:[],heading:["level"],bulletList:[],orderedList:["start","type"],listItem:[],blockquote:[],
  codeBlock:["language"],horizontalRule:[],hardBreak:[],creativeEmbed:["artifactId","kind"]};
const MARKS={bold:[],italic:[],strike:[],code:[],underline:[],link:["href","target","rel","class","title"]};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMBEDS=["whiteboard","mermaid","file","document"];
// Attributes the editor does not know are left out of the saved document (its schema drops them too).
function checkAttrs(name,raw,allowed){
  const attrs={};
  for(const [k,v] of Object.entries(raw)){
    if(!allowed.includes(k)||v===null||v===undefined)continue;
    if(!["string","number","boolean"].includes(typeof v))throw Error("attr");
    if(typeof v==="string"&&v.length>2000)throw Error("attr");
    attrs[k]=v;
  }
  if(name==="heading"&&![1,2,3].includes(Number(attrs.level)))throw Error("attr");
  if(name==="creativeEmbed"&&(!UUID.test(String(attrs.artifactId))||!EMBEDS.includes(attrs.kind)))throw Error("attr");
  if(name==="link"&&!/^(https?:|mailto:)/i.test(String(attrs.href??"")))throw Error("attr");
  return attrs;
}
function richJson(fragment){
  let nodes=0,chars=0;const plain=[];
  const element=(el,depth)=>{
    if(++nodes>20000||depth>24)throw Error("limit");
    const name=el.nodeName;if(!(name in NODES))throw Error("node");
    const attrs=checkAttrs(name,el.getAttributes(),NODES[name]);
    const out={type:name};if(Object.keys(attrs).length)out.attrs=attrs;
    const content=children(el,depth);if(content.length)out.content=content;
    if(name==="paragraph"||name==="heading"||name==="codeBlock")plain.push("\n");
    return out;
  };
  const children=(parent,depth)=>{
    const out=[];
    for(const child of parent.toArray()){
      if(child instanceof Y.XmlText){
        for(const d of child.toDelta()){
          if(typeof d.insert!=="string")throw Error("content");
          chars+=d.insert.length;if(chars>1000000)throw Error("limit");
          const node={type:"text",text:d.insert};plain.push(d.insert);
          if(d.attributes){node.marks=Object.entries(d.attributes).map(([type,a])=>{
            if(!(type in MARKS))throw Error("mark");
            const attrs=checkAttrs(type,a&&typeof a==="object"?a:{},MARKS[type]);
            return Object.keys(attrs).length?{type,attrs}:{type};
          });}
          out.push(node);
        }
      }else out.push(element(child,depth+1));
    }
    return out;
  };
  const content=children(fragment,0);
  return {doc:{type:"doc",content},text:plain.join("").trim()};
}
parentPort.on("message",input=>{
  const doc=new Y.Doc(),rich=input.mode==="rich";
  try{
    const text=rich?null:doc.getText("text"),fragment=rich?doc.getXmlFragment("doc"):null;
    if(input.state)Y.applyUpdate(doc,input.state);
    if(input.initial!==undefined&&text){if(input.initial.length>1000000)throw Error("limit");text.insert(0,input.initial);}
    if(input.update)Y.applyUpdate(doc,input.update);
    if(doc.share.size!==1||doc.store.pendingStructs||doc.store.pendingDs||doc.store.clients.size>2000)throw Error("structure");
    let out;
    if(rich)out=richJson(fragment);
    else{
      if(text.length>1000000||text.toDelta().some(d=>typeof d.insert!=="string"||d.attributes))throw Error("content");
      out={text:text.toString()};
    }
    const state=Y.encodeStateAsUpdate(doc);
    if(state.byteLength>8388608)throw Error("limit");
    const vector=Y.encodeStateVector(doc),diff=input.vector?Y.diffUpdate(state,input.vector):state;
    parentPort.postMessage({state,vector,diff,...out});
  }catch{parentPort.postMessage({error:true});}
  finally{doc.destroy();}
});
parentPort.postMessage({ready:true});
`;
/** Untrusted CRDT updates run off the event loop with bounded CPU, heap and queue. */
export class CreativeTextWorkers {
  private slots: Slot[] = [];
  private queue: Job[] = [];
  private bytes = 0;
  private closed = false;
  run(input: Input): Promise<TextResult> {
    const bytes =
      (input.state?.byteLength ?? 0) +
      (input.update?.byteLength ?? 0) +
      (input.vector?.byteLength ?? 0) +
      (input.initial?.length ?? 0) * 2;
    if (this.closed || this.queue.length >= 40 || this.bytes + bytes > 32 * 1024 ** 2)
      return Promise.reject(new HttpError(503, "creative_busy", "the text editor is busy; retry shortly"));
    this.bytes += bytes;
    return new Promise((resolve, reject) => {
      this.queue.push({ input, bytes, resolve, reject });
      this.pump();
    });
  }
  private create(): Slot {
    const slot: Slot = {
      ready: false,
      worker: new Worker(source, {
        eval: true,
        execArgv: [],
        workerData: { yjs: require.resolve("yjs") },
        resourceLimits: { maxOldGenerationSizeMb: 128, stackSizeMb: 4 },
      }),
    };
    // Booting a worker (including module loading) is separate from its per-update CPU allowance.
    slot.timer = setTimeout(() => this.failed(slot), 15000);
    slot.timer.unref();
    slot.worker.on("message", (r: TextResult & { error?: boolean; ready?: boolean }) => {
      if (r.ready) {
        clearTimeout(slot.timer);
        slot.ready = true;
        this.pump();
        return;
      }
      const job = slot.job;
      if (!job) return;
      clearTimeout(slot.timer);
      slot.job = undefined;
      this.bytes -= job.bytes;
      if (r.error) job.reject(new HttpError(400, "creative_invalid_update", "invalid or oversized text update"));
      else job.resolve({ ...r, state: Buffer.from(r.state), vector: Buffer.from(r.vector), diff: Buffer.from(r.diff) });
      this.pump();
    });
    slot.worker.on("error", () => this.failed(slot));
    slot.worker.on("exit", () => this.failed(slot));
    this.slots.push(slot);
    return slot;
  }
  private failed(slot: Slot) {
    if (!this.slots.includes(slot)) return;
    this.slots = this.slots.filter((s) => s !== slot);
    clearTimeout(slot.timer);
    if (slot.job) {
      this.bytes -= slot.job.bytes;
      slot.job.reject(new HttpError(400, "creative_invalid_update", "text update exceeded processing limits"));
      slot.job = undefined;
    }
    if (!slot.ready) {
      for (const j of this.queue) {
        this.bytes -= j.bytes;
        j.reject(new HttpError(503, "creative_busy", "text worker could not start"));
      }
      this.queue = [];
    }
    void slot.worker.terminate();
    this.pump();
  }
  private pump() {
    if (this.closed) return;
    while (this.queue.length) {
      const slot = this.slots.find((s) => s.ready && !s.job);
      if (!slot) {
        if (this.slots.length < 2) {
          this.create();
          continue;
        }
        return;
      }
      const job = this.queue.shift()!;
      slot.job = job;
      slot.timer = setTimeout(() => this.failed(slot), 2000);
      slot.timer.unref();
      slot.worker.postMessage(job.input);
    }
  }
  async close() {
    this.closed = true;
    for (const j of this.queue) {
      this.bytes -= j.bytes;
      j.reject(new HttpError(503, "creative_busy", "editor is shutting down"));
    }
    this.queue = [];
    const slots = this.slots;
    this.slots = [];
    await Promise.all(
      slots.map(async (s) => {
        clearTimeout(s.timer);
        if (s.job) {
          this.bytes -= s.job.bytes;
          s.job.reject(new HttpError(503, "creative_busy", "editor is shutting down"));
        }
        await s.worker.terminate();
      }),
    );
  }
}
