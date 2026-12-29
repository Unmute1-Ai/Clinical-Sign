# Clinical Sign

[Portfolio](https://github.com/Unmute1-Ai/Unmute1ai#readme) · [Engineering](https://github.com/Unmute1-Ai/U1Ai#readme) · [Security evidence](https://github.com/Unmute1-Ai/glass-box#readme)

**Accessible sign-language communication concept for clinical encounters.**

Clinical Sign is a Unmute1AI product track focused on making patient-provider communication more accessible through ASL, text, speech, and visual interaction.

> **Status: product incubator.** This repository contains product documentation and a local-first encounter client (see [Run](#run)). It is not a medical device, certified interpreter, diagnostic system, or production health-system integration.

## Visual walkthrough

![Intake stage: patient/provider labels, visit context, communication preferences, and the consent checkbox](docs/walkthrough/01-intake.png)

Intake is the first screen; the scope banner and disclaimer stay on every stage.

![Start communication blocked with "consent must be acknowledged before starting communication"](docs/walkthrough/02-consent-required.png)

The session will not start until the communication-only consent is checked.

![Sign (camera) channel with the camera active and the vendored hand model loaded](docs/walkthrough/03-sign-camera.png)

Sign channel running with the vendored MediaPipe hand model loaded; the feed is Chromium's synthetic test camera, so no hand and no candidate letter are shown.

![Text channel with a typed message committed to the transcript](docs/walkthrough/04-text-transcript.png)

Typed text commits straight to the transcript, and the transcript download buttons become available.

![A speech result at confidence 0.58 held in Needs review, below the 0.70 gate](docs/walkthrough/05-speech-needs-review.png)

A low-confidence speech result waits in Needs review instead of the transcript (the headless browser has no microphone, so a stubbed Web Speech API returned this one result).

![Sign display showing the confirmed message in large type, with both entries in the transcript](docs/walkthrough/06-confirmed-sign-display.png)

After a human edits and confirms the review item, it joins the transcript and appears in the large sign display.

![Handoff stage with the text preview of intake context and committed entries](docs/walkthrough/07-handoff.png)

The handoff preview holds intake context and committed entries only, with .txt/.json downloads.

![Communicate stage on a 390px-wide phone viewport](docs/walkthrough/08-mobile-communicate.png)

The same Communicate stage on a 390x844 mobile viewport.

Captured 2026-12-28 from the local dev server (`PORT=5320 npm run dev`) with headless Microsoft Edge driven by Playwright at 1280x800 (mobile at 390x844), using Chromium's fake media-device flags for the camera.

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
