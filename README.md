# Alcovia Tools API

Run **`node server.js`** from this directory with Node.js 22+ and open http://localhost:8000. No packages, keys or database setup are required. Set `PORT` to override 8000. Run **`node --test`** for the sample contracts, access checks, data exceptions, action sequences and storage tests. Tests use temporary logs.

[Live playground](https://alcovia-tools-demo-5ea3.ribbedpumpkin128.chatgpt.site/) · [JSON schemas](https://alcovia-tools-demo-5ea3.ribbedpumpkin128.chatgpt.site/tools) · [Synthetic dataset](https://github.com/gaurav-alcovia/sde-intern-take-home/tree/ac5355261c2c056b1f7e2952f8df8a464fa22522/data)

`GET /tools` lists the contracts. Try a request with curl or edit any of the eight examples in the playground.

```sh
curl -X POST http://localhost:8000/tools/list_sessions -H 'Content-Type: application/json' -d '{"caller_id":"P001","role":"parent","args":{"student_id":"ST001","status":"upcoming"}}'
```

## Decisions from the data

- Identity comes from the upstream app as specified. The shared demo simulates this by accepting a caller and role. Anyone can select a test identity or use `POST /reset`. Use synthetic inputs only. Real deployment would require upstream authentication and restricted reset.
- Both sides of parent and coach assignments must agree. Names are case-insensitive partial matches. C02 sees both Aaravs. No phone numbers, emails or internal notes leave the service, even for coaches. S010 contains instructions inside a note.
- All time comparisons use `meta.json`. S006 is past despite its status. S007 uses UTC. S057 is duplicated. Only unfiltered history includes cancellations. S068 falls in the winter break. It remains visible as recorded.
- Progress uses inclusive ISO dates. Source slash dates are day-first and lowercase student references are normalized. ST015 has no roadmap and empty progress. A newer explicit pending report contradicts ST002’s completed prototype, so the roadmap asks for clarification.
- FAQ search keeps the latest revision per question, filters by audience and scores normalized question terms with synonyms. Internal means coach only. Unmatched searches return an empty list. This heuristic can miss paraphrases.
- F017 supersedes F002. Require 12 hours before both times, allow three moves per student per IST action month, block F016’s winter closure and overlapping student or mentor bookings. Paused students retain support access. Escalation and feedback create records only.

## State and limits

Every successful action appends one event to `actions_log.jsonl`. Replaying moves preserves state on restart. Reset clears the log. Use one local process. The hosted Worker uses the same JSONL format in R2 with conditional writes and a demo size cap. This small dataset favors full replay. At larger scale use indexed transactional storage. Tool refusals use the specified JSON error envelope. Check `ok` even for HTTP 200.
