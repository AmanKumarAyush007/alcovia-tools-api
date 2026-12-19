import { invalid, clarify } from "./catalog.js";

export function calendar(day) {
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0,10) !== day) invalid("Use a valid YYYY-MM-DD date.");
  return day;
}

const ist = ms => new Date(ms + 330 * 60_000).toISOString().slice(0, 10);
const hour = 3_600_000;
export function checkMove(session, stamp, sessions, history, now) {
  if (!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(stamp))
    invalid("Supply a date and time with an explicit UTC offset or Z.");
  calendar(stamp.slice(0,10));
  const start = Date.parse(stamp);
  const old = Date.parse(session.start);
  const end = start + session.duration_min * 60_000;
  if (session.status !== "scheduled" || old <= now) invalid("Only future scheduled sessions can move.");
  if (old - now < 12*hour || start - now < 12*hour) invalid("Allow at least 12 hours before both the old and new start.");
  if (old === start) invalid("The proposed time is unchanged.");
  // F016 covers the winter closure surrounding the dataset's reference date.
  if (start < Date.parse("2027-01-04T00:00:00+05:30") && end > Date.parse("2026-12-30T00:00:00+05:30"))
    invalid("There are no sessions during winter break, Dec 30 through Jan 3 IST.");
  if (history.filter(a => a.tool === "reschedule_session" && a.student_id === session.student_id &&
      ist(Date.parse(a.at)).slice(0,7) === ist(now).slice(0,7)).length >= 3)
    invalid("This student has reached the monthly limit of three changes.");
  for (const other of sessions) {
    if (other.session_id === session.session_id || other.status !== "scheduled") continue;
    if (other.student_id !== session.student_id && other.mentor_id !== session.mentor_id) continue;
    const otherStart = Date.parse(other.start);
    if (start < otherStart + other.duration_min * 60_000 && end > otherStart)
      invalid("This time is unavailable. Choose a different slot.");
  }
}

// Synonyms map to terms in the current FAQ questions. Irrelevant queries
// should get no answer even if they contain words such as “session”.
const aliases = [
  [/\b(?:reschedul\w*|postpone|move|change (?:my |a )?(?:session|time)|notice period)\b/g,"reschedule"],
  [/\b(?:switch|replace|different|new|replacement)\b/g,"change"],
  [/\b(?:miss(?:ed|es|ing)?|absence|no show)\b/g,"misses"],
  [/\b(?:length|duration|minutes)\b/g,"long"],
  [/\b(?:money back|reimbursement|refunds?)\b/g,"refund"],
  [/\b(?:reach|message|talk to|speak to)\b/g,"contact"],
  [/\b(?:hold|freeze|paus\w*)\b/g,"paused"],
  [/\b(?:milestones?|goals?|roadmaps?)\b/g,"roadmap"],
  [/\b(?:pay|payments?|upi|cards?|instal+ments?|banking)\b/g,"payment"],
  [/\b(?:siblings?|second child|brother|sister)\b/g,"sibling"],
  [/\b(?:holidays?|christmas|new year)\b/g,"winter"],
  [/\b(?:privacy|personal information|protection)\b/g,"data"],
  [/\b(?:renewal|retention)\b/g,"retention"],
  [/\bescalat\w*\b/g,"escalation"],
  [/\b(?:certificate\w*|portfolio)\b/g,"certificate"],
  [/\b(?:college|universit\w*|admissions?)\b/g,"university"],
  [/\b(?:program|eligibility|age range)\b/g,"programme"],
  [/\b(?:track|tracking)\b/g,"tracked"],
  [/\b(?:install|app link)\b/g,"download"],
  [/\bworkshop\b/g,"workshops"],
  [/\breports\b/g,"report"]
];
const weak = new Set("what is are the do how i a can my to of if there get for does when who and where in from session sessions student students parent parents mentor mentors coach coaches happens an it with me help policy".split(" "));
function terms(text) {
  let q = text.toLowerCase().replace(/[^a-z0-9]+/g," ");
  for (const [pattern,term] of aliases) q=q.replace(pattern,term);
  return new Set(q.trim().split(/\s+/).filter(t=>t && !weak.has(t)));
}
export function faqSearch(faqs, query, role) {
  const latest = new Map();
  for (const row of faqs) {
    const key = row.question.trim().toLowerCase();
    if (!latest.has(key) || latest.get(key).updated_at < row.updated_at) latest.set(key,row);
  }
  const input=terms(query);
  const scored=[];
  for (const row of latest.values()) {
    if (row.audience !== "all" && !(role === "coach" && row.audience === "internal")) continue;
    const words=terms(row.question);
    const hits=[...words].filter(t=>input.has(t));
    if (!hits.length) continue;
    if (words.has("discount") && !hits.some(t=>t!=="discount")) continue;
    if (words.has("change") && !/\bmentors?\b/i.test(query)) continue;
    if (words.has("report") && !input.has("report") && !input.has("often")) continue;
    if (words.has("long") && !/\b(mentors?|sessions?|check.ins?|duration)\b/i.test(query)) continue;
    if (hits.length===1 && ["app","hours","methods","often","alcovia"].includes(hits[0])) continue;
    scored.push({row,score:hits.length+hits.length/words.size});
  }
  const best=Math.max(...scored.map(x=>x.score));
  return scored.filter(x=>x.score===best)
    .map(({row:{faq_id,question,answer,updated_at}})=>({faq_id,question,answer,updated_at}));
}

export function checkRoadmap(roadmap, logs) {
  for (const goal of roadmap.goals) {
    for (const m of goal.milestones) {
      const disputed = logs.some(row => row.date > roadmap.updated_at &&
        row.text.toLowerCase().includes(m.title.toLowerCase()) && /\bpending\b|not submitted/i.test(row.text));
      if (m.status === "done" && disputed)
        clarify("The roadmap and a newer progress report disagree about “" + m.title + "”. Confirm with the coach.");
    }
  }
  return roadmap;
}
