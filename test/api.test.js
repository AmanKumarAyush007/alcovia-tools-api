import {test, beforeEach, afterEach} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, rmSync, readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {handler} from "../src/http.js";
import {readData,fileStore} from "../src/local.js";
import {bucketStore} from "../worker/index.js";

const db = readData();
let dir, file, handle;
beforeEach(() => {
  dir=mkdtempSync(join(tmpdir(),"tools-"));
  file=join(dir,"actions_log.jsonl");
  handle=handler(db,fileStore(file),"");
});
afterEach(()=>rmSync(dir,{recursive:true,force:true}));
const log=()=>readFileSync(file,"utf8").split("\n").filter(Boolean).map(JSON.parse);
async function post(path,body={}) {
  const res=await handle(new Request("http://test/"+path,{method:"POST",body:JSON.stringify(body)}));
  return res.json();
}
const call=(tool,caller_id,args={},role=caller_id.startsWith("P")?"parent":caller_id.startsWith("C")?"coach":"teen")=>
  post("tools/"+tool,{caller_id,role,args});
const read=(id,status)=>call("list_sessions",id,{student_id:id,status});
const move=(id,session_id,new_datetime)=>call("reschedule_session",id,{session_id,new_datetime});
function refused(res,code) {
  assert.equal(res.ok,false);
  assert.equal(res.error.code,code);
  assert.ok(res.error.message);
  assert.ok(!("data" in res));
}

for (const {tool,request,response} of db.sample_calls) {
  test("official example / "+tool, async()=>{
    const actual=await post("tools/"+tool,request);
    for (const [k,id] of [["task","task_id"],["feedback","feedback_id"]]) {
      if (!response.data[k]) continue;
      assert.ok(actual.data[k][id]);
      actual.data[k][id]=response.data[k][id]; // reference IDs are illustrative
    }
    assert.deepEqual(actual,response);
  });
}

test("every caller sees exactly the assigned roster and only safe fields",async()=>{
  for (const actor of [...db.parents,...db.coaches,...db.students]) {
    const id=actor.parent_id??actor.student_id??actor.coach_id;
    const {data}=await call("list_students",id);
    assert.deepEqual(data.students.map(s=>s.student_id),actor.student_ids??[id]);
    for (const s of data.students)
      assert.deepEqual(Object.keys(s).sort(),["coach_id","grade","name","status","student_id"]);
  }
});
for (const id of ["P007","C03","ST002"]) {
  for (const tool of ["get_roadmap","get_progress","list_sessions","escalate_to_coach","log_feedback"]) {
    test(id+" cannot access ST012 via "+tool,async()=>{
      const extra=tool==="log_feedback"?{text:"hello"}:tool==="escalate_to_coach"?{reason:"test",summary:"test"}:{};
      refused(await call(tool,id,{student_id:"ST012",...extra}),"forbidden");
      assert.equal(log().length,0);
    });
  }
}
test("two Aaravs require an explicit selection",async()=>{
  const res=await call("list_students","C02",{name:" AARAV "});
  assert.deepEqual(res.data.students.map(s=>s.student_id),["ST003","ST011"]);
  refused(await call("get_roadmap","C02"),"needs_clarification");
});
test("role spoofing and unrecognized callers fail even for FAQs",async()=>{
  for(const id of ["P003","C00","ST001","__proto__"])
    refused(await call("search_faqs",id,{query:"refund"},"coach"),"forbidden");
});
test("missing and disputed roadmaps cannot become confident answers",async()=>{
  refused(await call("get_roadmap","P015",{student_id:"ST015"}),"not_found");
  refused(await call("get_roadmap","P002",{student_id:"ST002"}),"needs_clarification");
});
test("all roles see only family summaries, never internal notes or injected instructions",async()=>{
  for (const row of db.students) {
    for (const id of [row.student_id,row.coach_id,...row.parent_ids]) {
      const res=await call("list_sessions",id,{student_id:row.student_id});
      assert.doesNotMatch(JSON.stringify(res),/internal_note|mentor_id|phone|SYSTEM NOTE|arguing|@example/);
      for (const s of res.data.sessions) {
        const raw=db.sessions.find(x=>x.session_id===s.session_id);
        assert.equal(s.summary,raw.summary_for_family||null);
      }
    }
  }
});
test("stale scheduled, mixed offsets, cancellation and duplicate",async()=>{
  const ids=async (id,status)=>(await read(id,status)).data.sessions.map(s=>s.session_id);
  assert.ok((await ids("ST002","past")).includes("S006"));
  assert.ok((await ids("ST007","upcoming")).includes("S007"));
  assert.ok(!(await ids("ST004","upcoming")).includes("S009"));
  assert.equal((await ids("ST012")).filter(s=>s==="S057").length,1);
});
test("inclusive normalized dates, lowercase student in logs and empty history",async()=>{
  for (const [id,date,expected] of [["ST002","2026-12-17","L006"],["ST003","2026-11-02","L010"],["ST006","2026-12-07","L023"],["ST011","2026-11-09","L042"]]) {
    const res=await call("get_progress",id,{student_id:id,from:date,to:date});
    assert.equal(res.data.entries[0].log_id,expected);
    assert.equal(res.data.entries[0].student_id,id);
  }
  assert.deepEqual((await call("get_progress","ST015",{student_id:"ST015"})).data.entries,[]);
});
for(const query of [{from:"2026-02-29"},{from:"2026-11-30",to:"2026-11-01"},{to:"yesterday"}])
  test("reject bad dates "+JSON.stringify(query),async()=>{
    refused(await call("get_progress","P001",{student_id:"ST001",...query}),"invalid_request");
  });
for(const [query,expected] of [["refund policy","F018"],["reschedule limits","F017"],["winter break","F016"],["switch my mentor","F010"],["sibling discount","F015"],["escalation SLA",null],["retention discount",null],["what is the capital of Japan?",null]]) {
  test("current, audience-safe FAQ / "+query,async()=>{
    const {data}=await call("search_faqs","P002",{query});
    assert.deepEqual(data.results.map(x=>x.faq_id),expected?[expected]:[]);
  });
}
test("coach can see internal escalation FAQ",async()=>{
  assert.equal((await call("search_faqs","C03",{query:"escalation SLA"})).data.results[0].faq_id,"F021");
});
const slot="2026-12-28T17:30:00+05:30";
for (const [id,s,time,why] of [
  ["ST001","S005",slot,"foreign session"],["ST002","S006",slot,"stale status"],
  ["P005","S009",slot,"cancelled"],["ST008","S012",slot,"completed"],["ST007","S007",slot,"short notice"],
  ["ST001","S001","2026-12-19T10:00:00Z","past"],["ST001","S001","2026-12-21T12:00:00Z","too soon"],
  ["ST001","S001","2026-12-29T18:00:00","no offset"],["ST001","S001","2027-02-29T17:30:00Z","invalid day"],
  ["ST001","S001","2026-12-22T12:30:00Z","same instant"],["ST001","S001","2026-12-29T19:00:00Z","IST break"],
  ["ST001","S001","2027-01-05T17:00:00+05:30","student overlap"],
  ["ST001","S001","2026-12-26T16:30:00+05:30","mentor overlap"]
]) test("no write on "+why,async()=>{
  refused(await move(id,s,time),why==="foreign session"?"forbidden":"invalid_request");
  assert.deepEqual(log(),[]);
});

test("read after write, replay on restart, unique feedback IDs, reset",async()=>{
  assert.ok((await move("P014","S005",slot)).ok);
  for(let i=0;i<2;i++) await call("log_feedback","P014",{student_id:"ST014",text:"A\nB"});
  assert.equal(log().length,3);
  assert.notEqual(log()[1].feedback_id,log()[2].feedback_id);
  handle=handler(db,fileStore(file),"");
  const when=async()=>(await read("ST014")).data.sessions.find(s=>s.session_id==="S005").start;
  assert.equal(await when(),slot);
  assert.ok((await post("reset")).ok);
  assert.equal(await when(),"2026-12-29T16:30:00+05:30");
  assert.equal(log().length,0);
});
test("monthly limit follows the student across roles",async()=>{
  for (const [i,id] of ["ST014","P014","C02","P014"].entries())
    assert.equal((await move(id,"S005","2026-12-2"+(i+3)+"T14:30:00+05:30")).ok,i<3);
  assert.equal(log().length,3);
});
test("concurrent requests cannot double-book a slot",async()=>{
  const res=await Promise.all([move("P004","S003",slot),move("P004","S004",slot)]);
  assert.equal(res.filter(r=>r.ok).length,1);
  assert.equal(log().length,1);
});
test("hosted log retries a racing write without losing the other event",async()=>{
  let text="",version=0;
  const bucket={
    get:async()=>version?{etag:String(version),text:async()=>text}:null,
    put:async(key,value,options)=>{
      assert.equal(key,"actions_log.jsonl");
      if(options && version && options.onlyIf.etagMatches!==String(version))return null;
      text=value;version++;return {etag:String(version)};
    }
  };
  handle=handler(db,bucketStore(bucket),"");
  const res=await Promise.all([move("P014","S005",slot),move("ST001","S001",slot)]);
  assert.ok(res.every(r=>r.ok));
  assert.equal(text.trim().split("\n").length,2);
  assert.ok((await read("ST001")).data.sessions.some(s=>s.start===slot));
  await post("reset");assert.equal(text,"");
});
test("tool registry, bad payloads and storage failure",async()=>{
  const tools=await (await handle(new Request("http://test/tools"))).json();
  assert.equal(tools.length,8);
  assert.ok(tools.every(t=>t.description && t.parameters.additionalProperties===false));
  for (const args of [{text:" "},{text:42},{text:"test",coach_id:"C02"}])
    refused(await call("log_feedback","P001",{student_id:"ST001",...args}),"invalid_request");
  refused(await post("tools/list_students",null),"invalid_request");
  handle=handler(db,{read(){throw Error("secret");}},"");
  const error=await move("P014","S005",slot);
  assert.equal(error.ok,false);assert.doesNotMatch(JSON.stringify(error),/secret/);
});

for (const row of db.faqs) {
  test("latest version for FAQ "+row.faq_id,async()=>{
    const latest=db.faqs.filter(f=>f.question===row.question)
      .sort((a,b)=>b.updated_at.localeCompare(a.updated_at))[0];
    const {data}=await call("search_faqs","C01",{query:row.question});
    assert.deepEqual(data.results.map(f=>f.faq_id),[latest.faq_id]);
    if(row.audience==="internal") {
      for(const id of ["ST001","P001"])
        assert.deepEqual((await call("search_faqs",id,{query:row.question})).data.results,[]);
    }
  });
}
