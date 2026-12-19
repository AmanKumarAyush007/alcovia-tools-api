import {readFileSync,writeFileSync} from "node:fs";
import {readData} from "../src/local.js";
const {sample_calls,...data} = readData();
const examples = sample_calls.map(({tool,request}) => ({tool,request}));
const home = readFileSync("demo.html","utf8").replace("/*EXAMPLES*/",()=>JSON.stringify(examples));
// Only these local modules, with single-line imports, are bundled.
const source = ["src/catalog.js","src/policies.js","src/service.js","src/http.js","worker/index.js"]
  .map(file => readFileSync(file,"utf8").replace(/^import .*;$/gm,"").replace(/^export (?!default)/gm,""))
  .join("\n");
writeFileSync("dist/server/index.js",
  "const dataset="+JSON.stringify(data)+";\nconst demo="+JSON.stringify(home)+";\n"+source);
