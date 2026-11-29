---
title: Comment scanner
description: Checks comments for profanity and harassment before they're published
---

# comment-scanner

Checks each new comment before it's published, so harassment and slurs never appear under a
listing. TypeScript + Express; spec in `openapi.json`. Stateless: nothing is stored, and
comments are never logged.

- Endpoint: `POST http://localhost:3004/scan` (under `docker compose`)
- Communication: REST API (HTTP, JSON in and out)

## Run it

From the repo root: `docker compose up --build -d comment-scanner`. `src/` is mounted, so
edits reload live. After adding a package (`npm install <pkg>` in this folder), rebuild with
the same command.

Alone, without Docker: `npm install && npm start` (http://localhost:3000).

Tests: `npm test` starts the service on a random port and sends it the comments from the
stories, through the real model (the first run downloads it, about 110 MB). `npm run typecheck` checks the types.

## How to request data

Send a `POST` to `/scan` with a JSON body:

| Field     | Description |
| --------- | ----------- |
| `comment` | Required. The comment's text, 1 to 2000 characters. |

```ts
const res = await fetch('http://localhost:3004/scan', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({comment: 'Love this bag, is the strap original?'}),
});
```

## How to receive data

| Status | When | Body |
| ------ | ---- | ---- |
| 200 | The comment is clean | `{"allowed": true, "reason": null}` |
| 200 | It has a word on the blocked-terms list | `{"allowed": false, "reason": "profanity"}` |
| 200 | It insults or threatens someone | `{"allowed": false, "reason": "harassment"}` |
| 400 | `comment` is missing or empty | `{"detail": "comment is required"}` |
| 400 | `comment` is longer than 2000 characters | `{"detail": "comment exceeds 2000 characters"}` |
| 400 | `comment` isn't a string, or the body isn't a JSON object | `{"detail": "..."}` |
| 405 | Any method other than POST | `{"detail": "Method not allowed"}` |

When a comment has both, the reason is `harassment`, the more serious one.

```ts
const verdict = await res.json();
if (verdict.allowed) publish(comment);
else showMessage(`Your comment wasn't posted (${verdict.reason}).`);
```

## How it decides

- **Harassment:** [Detoxify](https://github.com/unitaryai/detoxify)'s pre-trained model
  ([unitary/toxic-bert](https://huggingface.co/unitary/toxic-bert), Apache 2.0), trained on the
  [Jigsaw toxic comments](https://huggingface.co/datasets/thesofakillers/jigsaw-toxic-comment-classification-challenge).
  It runs inside the service through [transformers.js](https://huggingface.co/docs/transformers.js),
  as [Xenova/toxic-bert](https://huggingface.co/Xenova/toxic-bert) (the same model as ONNX,
  quantized to about 110 MB): no Python, and no comment leaves the service. It scores the whole
  comment, so it catches insults no word list has. A comment is harassment when its `insult`
  score is at least 0.7 or its `threat` score at least 0.5 (`THRESHOLDS` in `src/toxicity.ts`).
- **Profanity:** the English word list and recommended transformers from
  [`obscenity`](https://www.npmjs.com/package/obscenity). They catch symbol swaps (`$h1t`,
  `@$$`), repeated letters and look-alike characters, and its whitelist keeps clean words with
  a blocked word inside them (Scunthorpe, classic, assassin) allowed.
- **Spaced-out words:** neither catches letters split by spaces or punctuation, so runs of
  single letters (`i.d.i.o.t`, `f u c k`) are joined up before either one looks.

The model loads once when the service starts (about 2 seconds once downloaded; the Docker image
downloads it while building). After that a comment takes a few milliseconds.

**What it misses.** It was trained on Wikipedia arguments, so veiled threats with no harsh words
score low: "I know where you live" scores 0.002 for threat, and "watch your back" 0.28. It doesn't
know slang like "kys". It also scores plain rudeness ("this article sucks") as toxic, which is why
only the `insult` and `threat` scores are used.

## Test program

The **Comment scanner** panel in the repo's `test.html` calls the service with
`scanComment(comment)`. It only talks to the service over HTTP (`fetch`). Open `test.html`
in a browser and press **Send request**.

## UML sequence diagram

```mermaid
sequenceDiagram
    actor Site
    participant API as comment-scanner API

    Site->>API: POST /scan { comment }
    alt comment is 1 to 2000 characters
        API-->>Site: 200 application/json<br/>{ allowed, reason: null | profanity | harassment }
    else comment missing, empty, too long or not a string
        API-->>Site: 400 application/json<br/>Error { detail }
    end

    Site->>API: GET, PUT, DELETE, ... /scan
    API-->>Site: 405 application/json, Allow: POST<br/>Error { detail }
```
