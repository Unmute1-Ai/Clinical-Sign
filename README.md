# Clinical Sign

[Portfolio](https://github.com/Unmute1-Ai/Unmute1ai#readme) · [Engineering](https://github.com/Unmute1-Ai/U1Ai#readme) · [Security evidence](https://github.com/Unmute1-Ai/glass-box#readme)

**Accessible sign-language communication concept for clinical encounters.**

Clinical Sign is a Unmute1AI product track focused on making patient-provider communication more accessible through ASL, text, speech, and visual interaction.

> **Status: product incubator.** This repository contains product documentation and a local-first encounter client (see [Run](#run)). It is not a medical device, certified interpreter, diagnostic system, or production health-system integration.

## Intended boundary

Clinical Sign may help normalize communication intent, but communication intent must not automatically become authority to:
- change an EHR,
- prescribe or alter treatment,
- submit insurance information,
- issue clinical orders,
- transmit sensitive data to an unapproved service.

Those actions require separate authenticated systems and explicit authorization.

## Run

The client is local-first and dependency-free: plain HTML/CSS/ES modules, no build step, no runtime network calls. State lives in the tab for the session and nowhere else.

1. Start the dev server (Node 20 or later):
   ```sh
   npm run dev
   ```
2. Open <http://localhost:8000/> in a browser.

A session runs intake → communication → structured handoff. The communication stage offers three channels feeding the same confidence gate and human-review queue:

- **Sign (camera):** MediaPipe Tasks Hand Landmarker, loaded same-origin from `vendor/mediapipe/` (checksum-verified — no CDN), drives a small geometric fingerspelling classifier. Candidates are **model-confidence recognition, never certified interpretation**; low-confidence handshapes land in the review queue, not the transcript.
- **Speech:** the Web Speech API where available; browsers without it show an honest degradation notice and route to text.
- **Text:** typed input, committed at full confidence as human-typed.

The handoff export (.txt/.json) carries intake context and committed entries only — nothing pending review, and no clinical-authority action of any kind.

### Tests and lint

Node 20 or later:

```sh
npm test    # engine, session, handoff, capture, and invariant suites
npm run lint
```

The invariant suite is the boundary's enforcement mechanism: no cross-origin loads, no network APIs, async confined to model loading and capture, every UI action inside the communication-only allowlist, the scope banner live-announced on all three stages, no demo symbols, and every vendored asset matching its SHA-256 manifest. CI runs lint and all suites on Node 20 and 22.

## Production path

1. Add a runnable local-first client.
2. Add signed model/component provenance.
3. Add low-confidence human-review states.
4. Add accessibility testing and benchmark evidence.
5. Add privacy/data-flow documentation.
6. Keep health-system writes outside the reference build.

See [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md).

---

**Unmute1AI**  
Making every signal accessible to all.
