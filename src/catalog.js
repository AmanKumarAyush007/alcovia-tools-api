const field = (description, options = {}) =>
  ({ type: "string", description, minLength: 1, maxLength: 2000, pattern: "\\S", ...options });
const student_id = field("Exact ID returned by list_students. Ask which student if there are multiple matches.");
const day = field("Inclusive IST calendar date, YYYY-MM-DD.", {format: "date"});

function tool(name, description, properties, required = Object.keys(properties)) {
  return {name, description, parameters: {type: "object", properties, required, additionalProperties: false}};
}

export const tools = [
  tool("list_students", "Resolve a name before calling student tools. Only linked students are shown. Never choose between multiple matches on your own.",
    {name: field("Optional partial name, case insensitive.")}, []),
  tool("get_roadmap", "Read planned goals, milestones, recorded status and due dates. If missing or disputed, ask the coach to verify instead of inventing progress.",
    {student_id}),
  tool("list_sessions", "Read sessions in time order. Use upcoming for the next scheduled session or past for history. Omit status to include cancellations. Null means no family summary.",
    {student_id, status: field("Time filter.", {enum:["upcoming","past"]})}, ["student_id"]),
  tool("get_progress", "Read dated observations, earliest first. Omit either date for an open end. An empty range gives no evidence of progress.",
    {student_id, from:day, to:day}, ["student_id"]),
  tool("search_faqs", "Look up current program policies visible to this role. If no results match, ask for details or offer coach support. Never infer a policy.",
    {query: field("One policy topic or question, such as refund policy.")}),
  tool("reschedule_session", "Only after confirmation, move one upcoming session from list_sessions. Check 12 hours’ notice, three changes per month, winter closure and conflicts. Ask for a different slot on refusal.",
    {session_id:field("Exact session ID, never a name."), new_datetime:field("Confirmed ISO 8601 time with Z or an explicit offset, e.g. 2026-12-28T17:30:00+05:30.",{format:"date-time"})}),
  tool("escalate_to_coach", "Create a task for the assigned coach when a person needs to intervene. Record only confirmed facts. This does not send a message.",
    {student_id,reason:field("Short issue category, e.g. mentor_change."),summary:field("Relevant context and the requested outcome.")}),
  tool("log_feedback", "Record feedback or a complaint once. This does not request follow-up. Use escalate_to_coach for a task.",
    {student_id,text:field("The caller’s feedback, without unrelated private information.")})
];

export class Problem extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
export function invalid(message) { throw new Problem("invalid_request", message); }
export function clarify(message) { throw new Problem("needs_clarification", message); }
export function deny() { throw new Problem("forbidden", "This caller cannot access that resource. Use list_students to check the allowed scope."); }
export function missing(message) { throw new Problem("not_found", message); }

const record = x => x !== null && typeof x === "object" && !Array.isArray(x);
export function validate(name, body) {
  const entry = tools.find(t => t.name === name);
  if (!entry) missing("Unknown tool. See GET /tools.");
  if (!record(body) || !record(body.args) || typeof body.caller_id !== "string" ||
      typeof body.role !== "string" || Object.keys(body).length !== 3) {
    invalid("Supply caller_id, role and an args object.");
  }
  const {properties, required} = entry.parameters;
  for (const [key, value] of Object.entries(body.args)) {
    if (!Object.hasOwn(properties, key)) invalid("Unexpected argument. See GET /tools.");
    const rule = properties[key];
    if (typeof value !== "string" || !value.trim() || value.length > rule.maxLength ||
        (rule.enum && !rule.enum.includes(value))) invalid("Invalid " + key + ". " + rule.description);
  }
  for (const key of required) {
    if (!Object.hasOwn(body.args,key)) {
      if (key === "student_id") clarify("Use list_students and confirm which student.");
      invalid("Missing " + key + ".");
    }
  }
}
