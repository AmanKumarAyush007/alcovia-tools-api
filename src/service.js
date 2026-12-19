import { validate, deny, missing, invalid } from "./catalog.js";
import { calendar, checkMove, faqSearch, checkRoadmap } from "./policies.js";

const normalize = s => s.trim().toLowerCase().replace(/\s+/g," ");
const visibleStudent = ({student_id,name,grade,coach_id,status}) =>
  ({student_id,name:name.trim(),grade,coach_id,status});
const visibleSession = ({session_id,student_id,type,mentor_name,start,duration_min,status,summary_for_family}) =>
  ({session_id,student_id,type,mentor_name,start,duration_min,status,summary:summary_for_family?.trim() || null});

function scope(db, role, id) {
  if (role === "teen" && db.students.some(s => s.student_id === id))
    return db.students.filter(s => s.student_id === id);
  const principal = role === "parent" ? db.parents.find(p => p.parent_id === id)
    : role === "coach" ? db.coaches.find(c => c.coach_id === id) : null;
  if (!principal) deny();
  return db.students.filter(s => principal.student_ids.includes(s.student_id) &&
    (role === "parent" ? s.parent_ids.includes(id) : s.coach_id === id));
}

export function makeService(db) {
  const now = Date.parse(db.meta.now);
  const initial = new Map(db.sessions.map(s => [s.session_id,s]));
  const logs = db.progress_logs.map(({log_id,student_id,date,text}) => ({
    log_id, student_id:student_id.toUpperCase(),
    date:calendar(date.replace(/^(\d\d)\/(\d\d)\/(\d{4})$/, "$3-$2-$1")), text
  })).sort((a,b) => a.date.localeCompare(b.date));

  return function call(tool, body, history) {
    validate(tool,body);
    const {caller_id,role,args} = body;
    const allowed = scope(db,role,caller_id);
    if (tool === "list_students") {
      const query = normalize(args.name ?? "");
      return {data:{students:allowed.filter(s => normalize(s.name).includes(query)).map(visibleStudent)}};
    }
    if (tool === "search_faqs") return {data:{results:faqSearch(db.faqs,args.query,role)}};

    // Resolve a session's owner from server data, never from caller-supplied hints.
    const target = tool === "reschedule_session" ? initial.get(args.session_id) : null;
    if (tool === "reschedule_session" && !target) missing("Session not found.");
    const student_id = target?.student_id ?? args.student_id;
    const student = allowed.find(s => s.student_id === student_id);
    if (!student) {
      if (!db.students.some(s => s.student_id === student_id)) missing("Student not found.");
      deny();
    }

    const entries = logs.filter(l => l.student_id === student_id);
    if (tool === "get_roadmap") {
      const roadmap = db.roadmaps.find(r => r.student_id === student_id);
      if (!roadmap) missing("No roadmap is recorded yet.");
      return {data:checkRoadmap(roadmap,entries)};
    }
    if (tool === "get_progress") {
      const from = args.from && calendar(args.from);
      const to = args.to && calendar(args.to);
      if (from && to && from > to) invalid("The start date must not follow the end date.");
      return {data:{entries:entries.filter(l => (!from || l.date >= from) && (!to || l.date <= to))}};
    }

    const sessions = new Map(initial);
    for (const event of history) {
      if (event.tool === "reschedule_session") {
        const id = event.args.session_id;
        sessions.set(id,{...sessions.get(id),start:event.args.new_datetime});
      }
    }
    if (tool === "list_sessions") {
      const rows = [...sessions.values()].filter(s => {
        if (s.student_id !== student_id) return false;
        if (!args.status) return true;
        if (s.status === "cancelled") return false;
        return args.status === "upcoming" ? s.status === "scheduled" && Date.parse(s.start) > now
          : Date.parse(s.start) <= now;
      });
      rows.sort((a,b) => Date.parse(a.start) - Date.parse(b.start));
      return {data:{sessions:rows.map(visibleSession)}};
    }

    const event = {at:db.meta.now,tool,caller_id,role,student_id,args};
    if (tool === "reschedule_session") {
      if (student.status !== "active") deny();
      const s = sessions.get(args.session_id);
      checkMove(s,args.new_datetime,sessions.values(),history,now);
      event.previous_start = s.start;
      return {event,data:{session:visibleSession({...s,start:args.new_datetime})}};
    }
    if (tool === "escalate_to_coach") {
      const coach_id = student.coach_id;
      if (!db.coaches.some(c => c.coach_id === coach_id && c.student_ids.includes(student_id)))
        missing("No confirmed coach assignment.");
      const task = {task_id:"T-"+crypto.randomUUID(),student_id,coach_id,reason:args.reason};
      return {event:{...event,...task},data:{task}};
    }
    if (tool === "log_feedback") {
      const feedback = {feedback_id:"FB-"+crypto.randomUUID(),student_id};
      return {event:{...event,...feedback},data:{feedback}};
    }
    missing("Unknown tool.");
  };
}
