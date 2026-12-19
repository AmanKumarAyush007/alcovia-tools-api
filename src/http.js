import { tools, Problem, invalid } from "./catalog.js";
import { makeService } from "./service.js";

const json = (body,status=200) => Response.json(body,{status,headers:{"cache-control":"no-store"}});
const failure = (code,message,status) => json({ok:false,error:{code,message}},status);
export function handler(db, store, home) {
  const execute = makeService(db);
  return async function handle(req) {
    const path = new URL(req.url).pathname;
    try {
      if (req.method === "GET" && path === "/") return new Response(home, {
        headers:{"content-type":"text/html; charset=utf-8","x-content-type-options":"nosniff",
          "content-security-policy":"default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"}
      });
      if (req.method === "GET" && path === "/tools") return json(tools);
      if (req.method !== "POST") return failure("not_found","See GET /tools.",404);
      if (path === "/reset") {
        await store.reset();
        return json({ok:true,data:{reset:true}});
      }
      const match = path.match(/^\/tools\/([a-z_]+)$/);
      if (!match) return failure("not_found","See GET /tools.",404);
      const raw = await req.text();
      if (raw.length > 16384) invalid("Request too large.");
      let body;
      try { body = JSON.parse(raw); } catch { invalid("Expected a JSON object."); }
      const tool = match[1];
      const needsHistory = tool === "list_sessions" || tool === "reschedule_session";
      for (let attempt = 0; attempt < 4; attempt++) {
        const snapshot = needsHistory || ["log_feedback","escalate_to_coach"].includes(tool)
          ? await store.read() : {text:""};
        const history = needsHistory ? snapshot.text.split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];
        const {data,event} = execute(tool,body,history);
        if (!event || await store.append(snapshot,JSON.stringify(event)+"\n"))
          return json({ok:true,data});
        // A simultaneous write won. Recheck limits and conflicts on fresh data.
      }
      return failure("needs_clarification","Concurrent changes. Check current state before retrying.",409);
    } catch (err) {
      if (err instanceof Problem) return failure(err.code,err.message);
      return failure("needs_clarification","Storage unavailable. Verify current state before retrying.",503);
    }
  };
}
