import { readFileSync, writeFileSync, appendFileSync, existsSync } from "node:fs";

export function readData() {
  const names = ["students","coaches","parents","roadmaps","sessions","progress_logs","faqs","meta","sample_calls"];
  return Object.fromEntries(names.map(name => [name,
    JSON.parse(readFileSync(new URL("../data/"+name+".json",import.meta.url),"utf8"))]));
}

// In one Node process these synchronous, short operations cannot interleave.
export function fileStore(file) {
  if (!existsSync(file)) writeFileSync(file,"",{flag:"wx"});
  let version = 0;
  return {
    read() { return {text:readFileSync(file,"utf8"),version}; },
    append(snapshot,line) {
      if (snapshot.version !== version) return false;
      appendFileSync(file,line);
      version++;
      return true;
    },
    reset() { writeFileSync(file,""); version++; }
  };
}
