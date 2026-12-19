# Alcovia Tools API

Eight HTTP tools let teens, parents and coaches look up student records, search FAQs, reschedule sessions, request coach support and record feedback.

[Live playground](https://alcovia-tools-api.onrender.com/) · [Tool schemas](https://alcovia-tools-api.onrender.com/tools) · [Synthetic dataset](https://github.com/gaurav-alcovia/sde-intern-take-home/tree/ac5355261c2c056b1f7e2952f8df8a464fa22522/data)

## Run and test

From the repository root, start the server with Node.js 22 or later. No dependencies, API keys or database setup are required.

```sh
node server.js
```

Open [localhost:8000](http://localhost:8000) or set `PORT` to change the port. Run `node --test` in a separate terminal. Tests use temporary logs.

`GET /tools` lists the tools and their argument schemas. Call a tool with `POST /tools/<tool_name>`. Check `ok` even for HTTP 200.

```sh
curl http://localhost:8000/tools/list_sessions \
  -H 'Content-Type: application/json' \
  -d '{"caller_id":"P001","role":"parent","args":{"student_id":"ST001","status":"upcoming"}}'
```

## Decisions from the data

- **Access.** Teens see their own records. Parent and coach links must agree in both directions. Name searches return all matches, including both Aaravs for C02. Responses exclude contact fields and internal session notes, including instructions embedded in S010.
- **Sessions.** All comparisons use the clock in `meta.json`. S006 is past despite its scheduled status. S007 uses UTC. Duplicate S057 appears once. Only unfiltered results include cancellations.
- **Progress.** Date ranges include both endpoints. Slash dates are day-first. Student IDs in logs are normalized to uppercase. ST015 has no roadmap or progress entries. A newer log disputes ST002’s completed prototype, so the roadmap returns `needs_clarification`.
- **FAQs.** Search keeps the newest version of each question and restricts internal entries to coaches. Keyword and synonym matching can miss paraphrases. Unmatched queries return an empty list.
- **Actions.** F017 replaces F002. Both the original and proposed start must be at least 12 hours away. Each student gets three moves per IST calendar month, counted when requested. Moves cannot overlap student or mentor bookings or F016’s winter break. Existing S068 remains visible. Escalation and feedback only create records.

## State and limits

The Node server runs as one process and appends successful actions to `actions_log.jsonl`. It replays moves from that file. `POST /reset` clears the log and restores the original schedule.

The [Render free service](https://render.com/docs/free) loses local changes on restart, redeploy or idle spin-down. The shared demo lets anyone choose a test identity or reset the data. Use synthetic inputs only. Production use would require authenticated identities, restricted reset access and durable storage.
