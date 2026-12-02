// Clinical Sign — camera capture adapter.
//
// getUserMedia video + MediaPipe Tasks Hand Landmarker, loaded same-origin
// from `vendor/mediapipe/` (checksummed; see vendor/mediapipe/SHA256SUMS and
// scripts/fetch-models.sh). Landmarks feed a small geometric classifier over
// a mapped set of fingerspelled handshapes — NOT conversational ASL, and the
// UI must label results as model-confidence recognition, never interpretation.
//
// Pure core (classification + temporal debounce) is separated from the
// browser edge so both are testable headless with a mocked recognizer.
//
// What the classifier is, honestly: Hand Landmarker gives landmarks, not
// language. This maps landmark geometry onto a fixed set of static
// fingerspelling handshapes and scores how distinctly the hand matches each
// one. The score is a geometric match confidence, not a linguistic model.

// Hand Landmark ordering (MediaPipe Hands): 0 wrist; thumb 1–4; index 5–8;
// middle 9–12; ring 13–16; pinky 17–20.
const WRIST = 0;
const FINGERS = [
  { tip: 4, pip: 3 }, // thumb — handled specially below
  { tip: 8, pip: 6 }, // index
  { tip: 12, pip: 10 }, // middle
  { tip: 16, pip: 14 }, // ring
  { tip: 20, pip: 18 }, // pinky
];
const INDEX_MCP = 5;
const MIDDLE_MCP = 9;

function clamp01(x) {
  return Math.min(1, Math.max(0, x));
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
}

// Continuous per-finger extension in [0, 1]: 1 ≈ straight, 0 ≈ curled.
// Normalized by palm size (wrist → middle MCP) so the values are
// distance-from-camera invariant.
export function fingerExtensions(landmarks) {
  const palm = dist(landmarks[WRIST], landmarks[MIDDLE_MCP]);
  if (palm === 0) return FINGERS.map(() => 0);
  return FINGERS.map(({ tip, pip }, i) => {
    if (i === 0) {
      // Thumb: extended thumbs sit far from the index MCP; folded ones cross
      // the palm toward it.
      return clamp01((dist(landmarks[tip], landmarks[INDEX_MCP]) / palm - 0.4) / 0.7);
    }
    const reach = (dist(landmarks[tip], landmarks[WRIST]) - dist(landmarks[pip], landmarks[WRIST])) / palm;
    return clamp01(0.5 + reach);
  });
}

// Mapped v1 gesture set: static fingerspelled handshapes. Expanding this
// table is a data change; the classifier itself stays geometry-only.
export const GESTURES = {
  A: [false, false, false, false, false], // fist
  B: [false, true, true, true, true], // four fingers up, thumb folded
  I: [false, false, false, false, true], // pinky only
  L: [true, true, false, false, false], // thumb + index
  V: [false, true, true, false, false], // index + middle
  W: [false, true, true, true, false], // index + middle + ring
  Y: [true, false, false, false, true], // thumb + pinky
  '5': [true, true, true, true, true], // all five extended
};

// Best-matching gesture for one hand's landmarks, or null when the hand is
// ambiguous (no pose scores above the floor).
export function classifyHand(landmarks, gestures = GESTURES, { scoreFloor = 0.55 } = {}) {
  if (!Array.isArray(landmarks) || landmarks.length !== 21) return null;
  const ext = fingerExtensions(landmarks);
  let best = null;
  for (const [letter, expected] of Object.entries(gestures)) {
    let score = 0;
    for (let i = 0; i < 5; i += 1) score += expected[i] ? ext[i] : 1 - ext[i];
    score /= 5;
    if (!best || score > best.score) best = { letter, score };
  }
  if (!best || best.score < scoreFloor) return null;
  return { letter: best.letter, score: best.score };
}

// Temporal debounce: a letter must hold steady for `stableFrames` consecutive
// classified frames before it becomes a candidate utterance; after an
// emission, `cooldownFrames` pass before the next one can fire. Without this,
// hand tremor spams the review queue with flickering letters.
export function createStabilizer({ stableFrames = 8, cooldownFrames = 30 } = {}) {
  if (!(stableFrames >= 1)) throw new RangeError('stableFrames must be >= 1');
  if (!(cooldownFrames >= 0)) throw new RangeError('cooldownFrames must be >= 0');
  let letter = null;
  let run = 0;
  let scoreSum = 0;
  let cooldown = 0;

  return function push(result) {
    if (cooldown > 0) {
      cooldown -= 1;
      // Movement during cooldown restarts accumulation afterwards.
      if (!result || result.letter !== letter) {
        letter = null;
        run = 0;
        scoreSum = 0;
      }
      return null;
    }
    if (!result) {
      letter = null;
      run = 0;
      scoreSum = 0;
      return null;
    }
    if (result.letter === letter) {
      run += 1;
      scoreSum += result.score;
    } else {
      letter = result.letter;
      run = 1;
      scoreSum = result.score;
    }
    if (run >= stableFrames) {
      const emitted = {
        channel: 'sign',
        content: letter,
        confidence: scoreSum / run,
      };
      cooldown = cooldownFrames;
      letter = null;
      run = 0;
      scoreSum = 0;
      return emitted;
    }
    return null;
  };
}

// Default loader: same-origin dynamic import of the vendored MediaPipe bundle,
// with the WASM fileset and model path resolved relative to the page. This is
// the only network-adjacent step in the app, and it never leaves the origin.
function createDefaultLoader() {
  let landmarker = null;
  return async function loadHandLandmarker() {
    if (landmarker) return landmarker;
    const vision = await import('../../vendor/mediapipe/vision_bundle.mjs');
    const fileset = await vision.FilesetResolver.forVisionTasks('vendor/mediapipe/wasm');
    landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: 'vendor/mediapipe/hand_landmarker.task' },
      runningMode: 'VIDEO',
      numHands: 1,
    });
    return landmarker;
  };
}

// Browser edge. `deps` is injectable for tests (mocked recognizer); in
// production everything defaults to the real browser + vendored MediaPipe.
export function createCameraCapture(options = {}) {
  const {
    video,
    overlay,
    onUtterance,
    deps = {},
  } = options;
  if (typeof onUtterance !== 'function') throw new TypeError('onUtterance callback is required');

  // Callbacks are read from `options` at call time so a caller can wire them
  // after construction (the app wires handlers that reference each other).
  const loadHandLandmarker = deps.loadHandLandmarker ?? createDefaultLoader();
  const detectFrom = deps.detectFrom ?? ((landmarker, frame, ts) => landmarker.detectForVideo(frame, ts));
  const acquireStream = deps.acquireStream ?? ((constraints) => navigator.mediaDevices.getUserMedia(constraints));
  const now = deps.now ?? (() => performance.now());
  // Resolved lazily — `requestAnimationFrame` does not exist in Node.
  const scheduleFrame = deps.scheduleFrame ?? ((cb) => requestAnimationFrame(cb));
  const cancelScheduled = deps.cancelScheduled ?? ((handle) => cancelAnimationFrame(handle));
  const stabilizer = deps.stabilizer ?? createStabilizer({});

  let running = false;
  let stream = null;
  let loopHandle = null;
  let landmarker = null;

  function drawOverlay(landmarks) {
    if (!overlay) return;
    const ctx = overlay.getContext('2d');
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    if (!landmarks || landmarks.length === 0) return;
    // Mirror to match the mirrored video preview.
    ctx.fillStyle = 'rgba(0, 200, 160, 0.9)';
    for (const hand of landmarks) {
      for (const p of hand) {
        ctx.fillRect((1 - p.x) * overlay.width - 2, p.y * overlay.height - 2, 4, 4);
      }
    }
  }

  function frame() {
    if (!running) return;
    loopHandle = null;
    try {
      if (video.readyState >= 2 && video.videoWidth > 0) {
        const ts = now();
        const out = detectFrom(landmarker, video, ts);
        const landmarks = out?.landmarks ?? [];
        drawOverlay(landmarks);
        const classification = landmarks.length > 0 ? classifyHand(landmarks[0]) : null;
        options.onCandidate?.(classification);
        // `createStabilizer` returns the push function itself, not an object.
        const emitted = stabilizer(classification);
        if (emitted) options.onUtterance?.(emitted);
      }
    } catch (err) {
      options.onStatus?.(`Recognition frame failed: ${err.message}`, 'error');
    }
    loopHandle = scheduleFrame(frame);
  }

  async function start() {
    if (running) return true;
    if (!video) throw new TypeError('a <video> element is required');
    try {
      stream = await acquireStream({ video: { width: 640, height: 480, facingMode: 'user' } });
    } catch (err) {
      // Honest permission explanation; text and speech stay available.
      options.onStatus?.(
        `Camera unavailable: ${err.name === 'NotAllowedError' ? 'permission was denied' : err.message}. The text and speech channels still work.`,
        'error'
      );
      return false;
    }
    video.srcObject = stream;
    try {
      await video.play();
    } catch {
      // Autoplay policies can reject play() before user gesture; the frame
      // loop still drives playback once frames arrive.
    }
    try {
      landmarker = await loadHandLandmarker();
    } catch (err) {
      options.onStatus?.(
        `Sign model failed to load: ${err.message}. Text and speech still work — retry to re-fetch from the local vendor directory.`,
        'error'
      );
      stop();
      return false;
    }
    running = true;
    options.onStatus?.('Camera active — hold a fingerspelled handshape steady to send it.', 'info');
    loopHandle = scheduleFrame(frame);
    return true;
  }

  function stop() {
    running = false;
    if (loopHandle !== null) {
      cancelScheduled(loopHandle);
      loopHandle = null;
    }
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      stream = null;
    }
    if (video) video.srcObject = null;
    drawOverlay([]);
    options.onStopped?.();
  }

  return { start, stop, get running() { return running; } };
}
