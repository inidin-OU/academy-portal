import { zip } from "../src/interop/zip.js";
import type { TestContext } from "./helpers.js";
import { randomUUID } from "node:crypto";
export async function openProgramRound(
  ctx: TestContext,
  tenantId: string,
  userId: string,
  ownerId: string,
  courseId: string,
) {
  const [program] = await ctx.services
    .sql`insert into courses(tenant_id,slug,title,created_by,kind,status) values(${tenantId},${randomUUID()},'Repeat programme',${ownerId},'program','published') returning id`;
  const [block] = await ctx.services
    .sql`insert into program_blocks(tenant_id,program_id,position) values(${tenantId},${program!.id},0) returning id`;
  await ctx.services
    .sql`insert into program_courses(tenant_id,block_id,course_id,position) values(${tenantId},${block!.id},${courseId},0)`;
  const [team] = await ctx.services
    .sql`insert into teams(tenant_id,name) values(${tenantId},${randomUUID()}) returning id`;
  const [requirement] = await ctx.services
    .sql`insert into training_requirements(tenant_id,team_id,course_id,kind) values(${tenantId},${team!.id},${program!.id},'mandatory') returning id`;
  await ctx.services
    .sql`insert into training_records(tenant_id,requirement_id,user_id,due_at) values(${tenantId},${requirement!.id},${userId},now()+interval '30 days')`;
}
export const cmi5Fixture = (moveOn = "CompletedAndPassed", extra = "") =>
  zip([
    {
      name: "cmi5.xml",
      data: `<courseStructure xmlns="https://w3id.org/xapi/profiles/cmi5/v1/CourseStructure.xsd"><course id="https://publisher.example/course"><title><langstring lang="en">Practice</langstring></title></course><block id="https://publisher.example/block"><au id="https://publisher.example/au" moveOn="${moveOn}" masteryScore="0.7"><title><langstring lang="en">Unit</langstring></title><url>lesson.html</url></au>${extra}</block></courseStructure>`,
    },
    { name: "lesson.html", data: "<!doctype html><title>Practice</title><p>Learning content</p>" },
  ]);
export const xapiFixture = () =>
  zip([
    {
      name: "tincan.xml",
      data: '<tincan><activities><activity id="https://publisher.example/xapi"><name lang="en">Tin Can lesson</name><launch lang="en">index.html</launch></activity></activities></tincan>',
    },
    { name: "index.html", data: "<!doctype html><title>xAPI</title>" },
  ]);
export const h5pFixture = () =>
  zip([
    {
      name: "h5p.json",
      data: JSON.stringify({
        title: "H5P practice",
        language: "en",
        mainLibrary: "H5P.AcademyFixture",
        embedTypes: ["div", "iframe"],
        license: "MIT",
        preloadedDependencies: [{ machineName: "H5P.AcademyFixture", majorVersion: 1, minorVersion: 0 }],
      }),
    },
    { name: "content/content.json", data: "{}" },
    {
      name: "H5P.AcademyFixture-1.0/library.json",
      data: JSON.stringify({
        title: "Academy fixture",
        machineName: "H5P.AcademyFixture",
        majorVersion: 1,
        minorVersion: 0,
        patchVersion: 0,
        runnable: 1,
        embedTypes: ["div", "iframe"],
        preloadedJs: [{ path: "fixture.js" }],
      }),
    },
    { name: "H5P.AcademyFixture-1.0/semantics.json", data: "[]" },
    {
      name: "H5P.AcademyFixture-1.0/fixture.js",
      data: `H5P.AcademyFixture=function(params,id,extras){H5P.EventDispatcher.call(this);this.contentId=id;this.count=(extras&&extras.previousState&&extras.previousState.count)||0;};
 H5P.AcademyFixture.prototype=Object.create(H5P.EventDispatcher.prototype);
 H5P.AcademyFixture.prototype.constructor=H5P.AcademyFixture;
 H5P.AcademyFixture.prototype.attach=function(container){var self=this;var button=H5P.jQuery('<button>Complete lesson '+this.count+'</button>');button.on('click',function(){self.count++;button.text('Complete lesson '+self.count);self.triggerXAPICompleted(1,1);});container.append(button);};
 H5P.AcademyFixture.prototype.getCurrentState=function(){return {count:this.count};};`,
    },
  ]);
