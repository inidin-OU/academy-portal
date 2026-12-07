/**
 * The launch page on the content host (ADR 0041). It provides the SCORM 1.2 API (`window.API`)
 * to the package, which runs in an inner frame on the same host, and talks to the learning player
 * on the app's origin by `postMessage` only: the player sends the attempt's starting values and a
 * capability once, the page answers every commit with the capability. Messages are accepted from
 * the app's exact origin and the parent window alone, and sent to that origin alone.
 */
export function launchPage(opts: { appOrigin: string; href: string; title: string }): string {
  const cfg = JSON.stringify({ appOrigin: opts.appOrigin, href: opts.href }).replace(/</g, "\\u003c");
  const title = opts.title.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${title}</title>
<style>html,body,iframe{margin:0;padding:0;border:0;width:100%;height:100%;overflow:hidden}</style>
</head><body>
<iframe id="sco" title="${title}" allow="fullscreen; autoplay"></iframe>
<script>
(function () {
  var cfg = ${cfg};
  var cap = null, cmi = {}, changed = {}, initialized = false, finished = false, lastError = "0", started = Date.now();
  var READ_ONLY = { "cmi.core.student_id": 1, "cmi.core.student_name": 1, "cmi.core.credit": 1, "cmi.core.entry": 1, "cmi.core.total_time": 1, "cmi.core.lesson_mode": 1, "cmi.launch_data": 1, "cmi.student_data.mastery_score": 1, "cmi._version": 1 };
  var WRITE_ONLY = { "cmi.core.exit": 1, "cmi.core.session_time": 1 };
  var STATUS = { passed: 1, completed: 1, failed: 1, incomplete: 1, browsed: 1, "not attempted": 1 };
  function post(msg) { msg.capability = cap; window.parent.postMessage(msg, cfg.appOrigin); }
  function commit(finish) {
    if (!cap) return;
    var session = Math.round((Date.now() - started) / 1000);
    post({ type: "scorm-commit", values: changed, finish: !!finish, sessionSeconds: finish ? session : 0 });
    changed = {};
  }
  window.API = {
    LMSInitialize: function () { if (initialized || finished) { lastError = "101"; return "false"; } initialized = true; lastError = "0"; return "true"; },
    LMSFinish: function () { if (!initialized || finished) { lastError = "301"; return "false"; } finished = true; commit(true); lastError = "0"; return "true"; },
    LMSGetValue: function (k) {
      if (!initialized) { lastError = "301"; return ""; }
      if (WRITE_ONLY[k]) { lastError = "404"; return ""; }
      if (k === "cmi.core._children") return "student_id,student_name,lesson_location,credit,lesson_status,entry,score,total_time,lesson_mode,exit,session_time";
      if (k === "cmi.core.score._children") return "raw,min,max";
      lastError = Object.prototype.hasOwnProperty.call(cmi, k) ? "0" : "0";
      return cmi[k] == null ? "" : String(cmi[k]);
    },
    LMSSetValue: function (k, v) {
      if (!initialized) { lastError = "301"; return "false"; }
      v = String(v);
      if (READ_ONLY[k]) { lastError = "403"; return "false"; }
      if (k === "cmi.core.lesson_status" && !STATUS[v]) { lastError = "405"; return "false"; }
      if (k === "cmi.suspend_data" && v.length > 4096) { lastError = "405"; return "false"; }
      if (k === "cmi.core.lesson_location" && v.length > 255) { lastError = "405"; return "false"; }
      cmi[k] = v; changed[k] = v; lastError = "0"; return "true";
    },
    LMSCommit: function () { if (!initialized) { lastError = "301"; return "false"; } commit(false); lastError = "0"; return "true"; },
    LMSGetLastError: function () { return lastError; },
    LMSGetErrorString: function (c) { return { "0": "No error", "101": "General exception", "201": "Invalid argument", "301": "Not initialized", "401": "Not implemented", "403": "Element is read only", "404": "Element is write only", "405": "Incorrect data type" }[c] || ""; },
    LMSGetDiagnostic: function (c) { return ""; }
  };
  window.addEventListener("message", function (e) {
    if (e.origin !== cfg.appOrigin || e.source !== window.parent) return;
    var d = e.data;
    if (!d || d.type !== "scorm-init" || cap) return;
    cap = String(d.capability);
    cmi = d.cmi || {};
    document.getElementById("sco").src = cfg.href;
  });
  window.addEventListener("pagehide", function () { if (initialized && !finished) commit(true); });
  window.parent.postMessage({ type: "scorm-ready" }, cfg.appOrigin);
})();
</script>
</body></html>`;
}
