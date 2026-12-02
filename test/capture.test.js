import test from 'node:test';
import assert from 'node:assert/strict';
import { textUtterance } from '../js/capture/text-capture.js';
import { speechUtterance, createSpeechCapture } from '../js/capture/speech-capture.js';
import {
  fingerExtensions,
  classifyHand,
  createStabilizer,
  createCameraCapture,
} from '../js/capture/camera-capture.js';

// ---------------------------------------------------------------------------
// Text capture
// ---------------------------------------------------------------------------

test('text capture: typed text becomes a confidence-1, human-typed utterance', () => {
  const u = textUtterance('  Please schedule a follow-up visit.  ');
  assert.deepEqual(u, {
    channel: 'text',
    content: 'Please schedule a follow-up visit.',
    confidence: 1,
    humanTyped: true,
  });
});

test('text capture: empty or non-string text is rejected', () => {
  for (const bad of ['', '   ', 42, undefined]) {
    assert.throws(() => textUtterance(bad), /text content/);
  }
});

// ---------------------------------------------------------------------------
// Speech capture
// ---------------------------------------------------------------------------

// Minimal Web Speech API mock: captures start(), and lets tests fire results.
function mockRecognitionCtor() {
  const instances = [];
  class MockRecognition {
    constructor() {
      this.lang = '';
      this.interimResults = true;
      this.maxAlternatives = 1;
      this.handlers = {};
      this.started = 0;
      instances.push(this);
    }
    addEventListener() {}
    start() {
      this.started += 1;
    }
    stop() {}
    emitResult(transcript, confidence) {
      this.onresult?.({
        results: {
          length: 1,
          0: { isFinal: true, 0: { transcript, confidence } },
          [Symbol.iterator]: undefined,
        },
      });
    }
  }
  MockRecognition.instances = instances;
  return MockRecognition;
}

test('speech capture: final result becomes a speech utterance at the API-reported confidence', () => {
  const heard = [];
  const Ctor = mockRecognitionCtor();
  const capture = createSpeechCapture({
    recognitionCtor: Ctor,
    onUtterance: (u) => heard.push(u),
    onStatus: () => {},
  });
  assert.equal(capture.supported, true);
  assert.equal(capture.start(), true);
  const recognition = Ctor.instances[0];
  assert.equal(recognition.lang, 'en-US');
  assert.equal(recognition.interimResults, false);
  recognition.emitResult('Where is the pharmacy?', 0.83);
  assert.deepEqual(heard, [{ channel: 'speech', content: 'Where is the pharmacy?', confidence: 0.83 }]);
});

test('speech capture: missing API confidence is treated as full confidence', () => {
  const heard = [];
  const Ctor = mockRecognitionCtor();
  const capture = createSpeechCapture({
    recognitionCtor: Ctor,
    onUtterance: (u) => heard.push(u),
    onStatus: () => {},
  });
  capture.start();
  Ctor.instances[0].emitResult('Thank you.', undefined);
  assert.equal(heard[0].confidence, 1);
  assert.equal(heard[0].content, 'Thank you.');
});

test('speech capture: unsupported browsers degrade honestly and never throw', () => {
  const statuses = [];
  let routedToText = false;
  const capture = createSpeechCapture({
    recognitionCtor: null,
    onUtterance: () => assert.fail('no utterance may be produced without the API'),
    onStatus: (message, tone) => statuses.push({ message, tone }),
    onUnsupported: () => {
      routedToText = true;
    },
  });
  assert.equal(capture.supported, false);
  assert.equal(capture.start(), false, 'start reports the degradation');
  assert.equal(routedToText, true, 'the UI is told to route the user to the text channel');
  assert.match(statuses[0].message, /not supported/);
});

test('speechUtterance rejects empty transcripts', () => {
  for (const bad of ['', '   ', 42, undefined]) {
    assert.throws(() => speechUtterance(bad, 0.9), /transcript/);
  }
});

// ---------------------------------------------------------------------------
// Camera capture — pure classifier + debounce
// ---------------------------------------------------------------------------

// Build synthetic 21-landmark hands. Base pose: all landmarks on the wrist
// plane so distances are predictable; each test overrides finger points.
function syntheticHand({ extended = [false, false, false, false, false], scale = 1 } = {}) {
  const points = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  // Palm: wrist at bottom, middle MCP above it — palm size 0.4.
  points[0] = { x: 0.5, y: 1.0, z: 0 };
  points[9] = { x: 0.5, y: 0.6, z: 0 };
  // Middle MCP chain: pip, dip, tip at increasing distance when extended.
  const chains = [
    { tip: 4, mcp: 5 }, // thumb: measured against index MCP
    { tip: 8, pip: 6 },
    { tip: 12, pip: 10 },
    { tip: 16, pip: 14 },
    { tip: 20, pip: 18 },
  ];
  chains.forEach(({ tip, pip, mcp }, i) => {
    const isThumb = i === 0;
    const anchor = isThumb ? points[5] : points[9];
    const baseY = anchor.y;
    const far = { x: anchor.x, y: baseY - 0.2 * scale, z: 0 };
    const near = { x: anchor.x, y: baseY - 0.02 * scale, z: 0 };
    if (isThumb) {
      // Thumb tip distance from index MCP encodes extension.
      points[tip] = extended[i] ? { x: anchor.x + 0.4, y: baseY - 0.3, z: 0 } : { x: anchor.x + 0.05, y: baseY + 0.05, z: 0 };
    } else {
      points[pip] = extended[i] ? far : near;
      // dip/tip beyond pip in the same direction.
      points[tip] = extended[i]
        ? { x: anchor.x, y: baseY - 0.35 * scale, z: 0 }
        : { x: anchor.x, y: baseY + 0.02 * scale, z: 0 };
      const dip = tip - 1;
      points[dip] = extended[i] ? { x: anchor.x, y: baseY - 0.28 * scale, z: 0 } : near;
    }
    void mcp;
  });
  return points;
}

test('fingerExtensions reports near-1 for extended fingers and near-0 for curled ones', () => {
  const ext = fingerExtensions(syntheticHand({ extended: [false, true, true, true, false] }));
  assert.equal(ext.length, 5);
  for (const i of [1, 2, 3]) assert.ok(ext[i] > 0.8, `finger ${i} should read extended, got ${ext[i]}`);
  assert.ok(ext[0] < 0.5, 'thumb folded');
  assert.ok(ext[4] < 0.5, 'pinky curled');
});

test('classifyHand maps landmark geometry onto the fingerspelled set', () => {
  const v = classifyHand(syntheticHand({ extended: [false, true, true, false, false] }));
  assert.equal(v.letter, 'V');
  const b = classifyHand(syntheticHand({ extended: [false, true, true, true, true] }));
  assert.equal(b.letter, 'B');
  const fist = classifyHand(syntheticHand({ extended: [false, false, false, false, false] }));
  assert.equal(fist.letter, 'A');
});

test('classifyHand returns null for malformed or absent hands', () => {
  assert.equal(classifyHand(null), null);
  assert.equal(classifyHand([]), null);
  assert.equal(classifyHand(Array.from({ length: 20 }, () => ({ x: 0, y: 0, z: 0 }))), null);
});

test('stabilizer: emits only after the letter holds steady, then cools down', () => {
  const push = createStabilizer({ stableFrames: 3, cooldownFrames: 2 });
  const result = { letter: 'V', score: 0.9 };
  assert.equal(push(result), null);
  assert.equal(push(result), null);
  const emitted = push(result);
  assert.deepEqual(emitted, { channel: 'sign', content: 'V', confidence: 0.9 });
  // Cooldown: even steady frames emit nothing.
  assert.equal(push(result), null);
  assert.equal(push(result), null);
  // After cooldown, accumulation restarts from zero.
  assert.equal(push(result), null);
  assert.equal(push({ letter: 'V', score: 0.9 }), null);
  assert.equal(push({ letter: 'V', score: 0.9 }).confidence, 0.9);
});

test('stabilizer: flicker between letters never emits', () => {
  const push = createStabilizer({ stableFrames: 3, cooldownFrames: 0 });
  for (let i = 0; i < 10; i += 1) {
    assert.equal(push({ letter: i % 2 ? 'V' : 'B', score: 0.9 }), null);
  }
});

test('stabilizer: a gap resets the run and averages the confidence over frames', () => {
  const push = createStabilizer({ stableFrames: 2, cooldownFrames: 0 });
  push({ letter: 'W', score: 0.6 });
  assert.equal(push(null), null, 'a null frame resets');
  push({ letter: 'W', score: 0.8 });
  const emitted = push({ letter: 'W', score: 0.8 });
  assert.equal(emitted.content, 'W');
  assert.ok(Math.abs(emitted.confidence - 0.8) < 1e-9);
});

test('camera capture: mocked recognizer frames flow the real loop → classifier → stabilizer → utterances', async () => {
  const hand = syntheticHand({ extended: [false, true, true, false, false] });
  let frameCount = 0;
  // The scheduler hands the next frame callback back to the test so the loop
  // runs synchronously and deterministically, like a stepped rAF clock.
  let scheduled = null;
  let handle = 0;
  const heard = [];
  const capture = createCameraCapture({
    video: { readyState: 2, videoWidth: 640, play: async () => {} },
    onUtterance: (u) => heard.push(u),
    deps: {
      acquireStream: async () => ({
        getTracks: () => [{ stop() {} }],
      }),
      loadHandLandmarker: async () => ({ model: 'mock' }),
      detectFrom: () => {
        frameCount += 1;
        return { landmarks: [hand] };
      },
      now: () => frameCount,
      scheduleFrame: (cb) => {
        scheduled = cb;
        handle += 1;
        return handle;
      },
      cancelScheduled: () => {},
      stabilizer: createStabilizer({ stableFrames: 4, cooldownFrames: 0 }),
    },
  });

  const ok = await capture.start();
  assert.equal(ok, true);
  // Drive 8 steady frames: emits at frames 4 and 8 (stableFrames = 4).
  for (let i = 0; i < 8; i += 1) {
    const cb = scheduled;
    scheduled = null;
    cb();
  }
  capture.stop();
  assert.equal(heard.length, 2, 'one emission per stable run of 4 frames');
  assert.equal(heard[0].content, 'V');
  assert.equal(heard[0].channel, 'sign');
  assert.ok(heard[0].confidence > 0 && heard[0].confidence <= 1);
});

test('camera capture: permission denial reports honestly and text stays available', async () => {
  const statuses = [];
  const capture = createCameraCapture({
    video: { readyState: 0, videoWidth: 0 },
    onUtterance: () => assert.fail('no utterance without a camera'),
    onStatus: (message, tone) => statuses.push({ message, tone }),
    deps: {
      acquireStream: async () => {
        const err = new Error('denied');
        err.name = 'NotAllowedError';
        throw err;
      },
      loadHandLandmarker: async () => assert.fail('model must not load when the camera is denied'),
    },
  });
  const ok = await capture.start();
  assert.equal(ok, false);
  assert.match(statuses[0].message, /permission was denied/);
  assert.match(statuses[0].message, /text and speech channels still work/);
});

test('camera capture: model load failure is isolated from the stream and reported', async () => {
  const statuses = [];
  const stopped = [];
  const capture = createCameraCapture({
    video: { readyState: 0, videoWidth: 0, set srcObject(_) {}, },
    onUtterance: () => {},
    onStatus: (message, tone) => statuses.push({ message, tone }),
    onStopped: () => stopped.push(true),
    deps: {
      acquireStream: async () => ({ getTracks: () => [{ stop() { stopped.push('track'); } }] }),
      loadHandLandmarker: async () => {
        throw new Error('checksum mismatch');
      },
    },
  });
  const ok = await capture.start();
  assert.equal(ok, false);
  assert.match(statuses[0].message, /Sign model failed to load/);
  assert.match(statuses[0].message, /Text and speech still work/);
  assert.ok(stopped.includes('track'), 'the acquired stream is released on failure');
});
