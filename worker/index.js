import { handler } from "../src/http.js";

// R2 stores the same JSONL file used locally. Conditional writes avoid
// silently overwriting another request's action in a different isolate.
export function bucketStore(bucket) {
  const key = "actions_log.jsonl";
  return {
    async read() {
      const obj = await bucket.get(key);
      return obj ? {text:await obj.text(),etag:obj.etag} : {text:""};
    },
    async append(snapshot, line) {
      if (snapshot.text.length > 2_000_000) throw new Error("Demo log full");
      const onlyIf = snapshot.etag ? {etagMatches:snapshot.etag} : new Headers({"If-None-Match":"*"});
      return Boolean(await bucket.put(key,snapshot.text+line,{onlyIf}));
    },
    async reset() { await bucket.put(key,""); }
  };
}

export default {
  fetch(request,env) {
    return handler(dataset,bucketStore(env.BUCKET),demo)(request);
  }
};
