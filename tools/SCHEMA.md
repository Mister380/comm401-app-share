# Content schema for the COMM 401 final-exam app

Every content file is JSON in `src/content/`, shaped `{"lessons": [...], "items": [...]}` (a pack) or `{"mocks": [...]}`.
Run `python3 tools/validate.py` after writing; it must print `OK`.

## The exam (D2L announcement "Final Exam Guidance", 2026-12-04)
Three short cases, nine written questions, 100 points, 10-14 points per question, ~1 minute per point. No multiple choice. "When a question draws from a particular framework, we give you its definition in the question itself ... The exam is about application of your knowledge." One case is built from Capsim (segment data and product results). One case is a real company. Six content areas = the area ids below.

| id | area | announcement wording |
|---|---|---|
| F | Framing the decision | What has to be decided, by whom, and by when; separating the underlying cause of a firm's trouble from the signs of it |
| E | External environment | Reasoning about the specific competitors you are given rather than about the industry in general |
| I | Internal environment | Telling a genuine source of advantage apart from a capability a firm must have just to stay in business; what a real internal constraint rules out |
| V | Value created and captured | How a firm's offer creates value, who ends up with that value, and what keeps customers |
| P | Portfolio and resource allocation | Which segments are worth being in, how a product stands against what its segment wants, where the next dollar of capacity or budget should go |
| R | Recommending under uncertainty | Committing to a course of action, answering the strongest objection, naming the assumption it depends on, saying what evidence would change your mind |

## Grounding rule (the build fails otherwise)
- Every lesson and item has `"source"`: file name + page, e.g. `"Class 2 External Analysis.pdf p.8"`, using the `=== file | p.N ===` markers in the text files. Several: separate with `; `.
- If something is not in the course files (your own example, an invented mini-case, a generalisation), set `"inferred": true` and still give the closest `source` for the concept it applies.
- Never invent facts about real companies. Mini-case scenarios about fictional firms are fine (mark `inferred: true`).
- Quote the slides' own wording for definitions where possible. Keep the professor's vocabulary.

## Lesson
```json
{
  "id": "five-forces",                       // kebab-case, unique across all files
  "title": "Five Forces: is this industry worth competing in?",
  "lecture": "Class 2 External Analysis",    // deck title as in the file name
  "areas": ["E"],                            // primary first
  "source": "Class 2 External Analysis.pdf p.7-12",
  "summary": "One sentence: what this tool answers on the exam.",
  "explain": ["chunk 1, max 60 words", "chunk 2", "chunk 3"],   // 2-5 chunks, plain English, one idea each
  "example": "One worked example from the slides' own case (Blockbuster, Airborne, eHarmony...), max 80 words",
  "useWhen": "Signals in a case that this framework fits (max 40 words)",
  "trap": "The most common misuse on an application question (max 40 words)",
  "emphasis": [{"text": "What the slide flags as important, near-verbatim", "source": "file p.N"}],
  "inferred": false
}
```

## Items (practice)
Common fields: `id` (unique), `lesson` (lesson id), `area` (one of F E I V P R), `type`, `level` (1 recall-free check, 2 application, 3 exam-style), `source`, `inferred`.

### `mcq`: fast discrimination, not definition recall
Use for: symptom vs underlying cause; real advantage vs must-have (competitive parity); value created vs captured; which framework fits this situation; which competitor response is likely; which segment fits. Stem = 1-4 sentence mini-situation. 3-4 choices.
```json
{"type":"mcq","stem":"...","choices":["A","B","C","D"],"answer":2,
 "feedback":["why A is wrong (one sentence, names the mistake)","why B is wrong","why C is right","why D is wrong"],
 "cause":["concept","misread","","concept"]}   // likely error cause for each WRONG choice: concept | misread | calculation
```

### `num`: Capsim or numeric (answer computed, not typed by hand)
```json
{"type":"num","stem":"... (all numbers given)","answer":123.4,"tol":0.5,"unit":"$000",
 "solution":["step 1 with numbers","step 2"],"formula":"what to compute in one line","cause_hint":"the usual mistake"}
```
For Capsim items also give `"calc"`: a JavaScript expression using only numbers and Math that evaluates to `answer` (the validator checks it).

### `short`: mini-case written answer (exam style, the core item type)
```json
{"type":"short","points":6,"stem":"Scenario (60-150 words) + the question. If a framework is needed, give its definition in the question, like the real exam.",
 "concepts":[{"label":"Names the specific rival, not 'the industry'","any":["rival name","competitor x"]}],  // 3-6 concepts; any = lowercase keywords/short phrases, any one match counts
 "model":"Model answer in exam style: conclusion first, then 2-3 reasons tied to case facts, 80-160 words",
 "rubric":[{"pts":2,"text":"criterion"}],     // pts sum to points
 "fullMark":"What a full-mark answer adds beyond a pass answer (1-2 sentences)"}
```

### `explain`: explain-it-back
```json
{"type":"explain","stem":"Explain in your own words, as to a classmate who missed the class: ...",
 "concepts":[...], "model":"...", "rubric":[{"pts":1,"text":"..."}], "fullMark":"..."}
```

## Mocks (only in mocks files)
```json
{"mocks":[{"id":"A","title":"Mock exam A","cases":[
  {"id":"A1","title":"...","kind":"fictional|real|capsim","text":"case text, 300-600 words",
   "exhibits":[{"title":"Exhibit 1: ...","columns":["",""],"rows":[["",""]]}],
   "source":"...","inferred":true,
   "questions":[{"id":"A1q1","points":12,"area":"F","prompt":"...","concepts":[...],"model":"...","rubric":[...],"fullMark":"..."}]}]}]}
```
Each mock: 3 cases × 3 questions, points 10-14 each, total exactly 100.
