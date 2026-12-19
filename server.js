import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { handler } from "./src/http.js";
import { fileStore, readData } from "./src/local.js";

const data = readData();
const examples = data.sample_calls.map(({tool, request}) => ({tool,request}));
const home = readFileSync(new URL("./demo.html",import.meta.url),"utf8")
  .replace("/*EXAMPLES*/", () => JSON.stringify(examples));
const handle = handler(data,fileStore("actions_log.jsonl"),home);
const portFlag = process.argv.indexOf("--port");
const port = Number(portFlag > 0 ? process.argv[portFlag+1] : process.env.PORT || 8000);
createServer(async (req,res) => {
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 16384) {
        res.writeHead(413,{"content-type":"application/json"});
        return res.end(JSON.stringify({ok:false,error:{code:"invalid_request",message:"Request too large."}}));
      }
      chunks.push(chunk);
    }
    const response = await handle(new Request("http://localhost"+req.url,{
      method:req.method, body:req.method==="POST" ? Buffer.concat(chunks) : undefined
    }));
    res.writeHead(response.status,Object.fromEntries(response.headers));
    res.end(await response.text());
  } catch {
    res.writeHead(400,{"content-type":"application/json"});
    res.end(JSON.stringify({ok:false,error:{code:"invalid_request",message:"Invalid HTTP request."}}));
  }
}).listen(port,()=>console.log("Alcovia Tools at http://localhost:"+port));
