import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(`${ROOT}${p}`, 'utf8');

function listFiles(dir) {
  return readdirSync(`${ROOT}${dir}`, { recursive: true })
    .map((p) => `${dir}${p}`)
    .filter((p) => statSync(`${ROOT}${p}`, { throwIfNoEntry: false })?.isFile());
}

// Browser app sources — everything the page loads, excluding vendored
// third-party binaries (verified separately by the checksum test) and
// build-time scripts (fetch-models.sh must fetch; that is its whole job).
const APP_HTML = 'index.html';
const APP_CSS = 'ds/styles.css';
const APP_JS = listFiles('js/');
const APP_FILES = [APP_HTML, APP_CSS, ...APP_JS];

// D6, async confinement: the app core (engine, session, handoff, renderers)
// stays synchronous and headless-testable. Async lives only where the spec
// allows it — model loading and capture, plus the UI wiring that awaits them.
const SYNC_ONLY = [
  'js/engine/',
  'js/session/',
  'js/handoff/',
  'js/ui/render-',
  'js/ui/dom.js',
  'js/capture/text-capture.js',
];
const ASYNC_ALLOWED = [
  'js/capture/camera-capture.js',
  'js/capture/speech-capture.js',
  'js/ui/app.js',
];

for (const file of APP_JS) {
  const isSyncOnly = SYNC_ONLY.some((p) => file.startsWith(p));
  const isAsyncAllowed = ASYNC_ALLOWED.includes(file);
  assert.ok(isSyncOnly || isAsyncAllowed, `unclassified app module: ${file} (add it to SYNC_ONLY or ASYNC_ALLOWED consciously)`);
}

// Only resource-loading attributes and CSS url() references count;
// xmlns* is a namespace name, not a load, and is naturally excluded.
const ATTR_RE = /\b(?:src|href)\s*=\s*["']([^"']+)["']/gi;
const CSS_URL_RE = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;

function resourceRefs(text) {
  const refs = [];
  for (const m of text.matchAll(ATTR_RE)) refs.push(m[1]);
  for (const m of text.matchAll(CSS_URL_RE)) refs.push(m[2].trim());
  return refs;
}

function isCrossOrigin(ref) {
  if (ref.startsWith('//')) return true;
  return /^(?:https?|wss?|ftp):/i.test(ref);
}

test('demo retirement: no demo symbols survive anywhere in app sources', () => {
  const DEMO_SYMBOLS = ['createDemoRecognizer', 'DEMO_SCRIPT', 'DEMO_TAG', 'start-demo', 'simulated ASL recognition', 'Simulated demo recognition'];
  assert.ok(!existsSync(`${ROOT}support.js`), 'support.js must be gone — the demo is retired');
  for (const file of APP_FILES) {
    for (const symbol of DEMO_SYMBOLS) {
      assert.ok(!read(file).includes(symbol), `${file} still references demo symbol "${symbol}"`);
    }
  }
});

test('local-first: no cross-origin resource loads in any app file', () => {
  for (const file of APP_FILES) {
    for (const ref of resourceRefs(read(file))) {
      assert.ok(!isCrossOrigin(ref), `${file} loads cross-origin resource: ${ref}`);
    }
  }
});

test('local-first: app code references no network APIs', () => {
  for (const file of APP_JS) {
    const source = read(file);
    for (const api of ['crossOrigin', 'sendBeacon', 'EventSource', 'importScripts', 'XMLHttpRequest', 'WebSocket', 'window.open']) {
      assert.ok(!source.includes(api), `${file} references ${api}`);
    }
    // Even fetch stays out of app code: all loads are same-origin imports
    // resolved by the browser, or vendored files fetched by MediaPipe itself.
    assert.ok(!/\bfetch\s*\(/.test(source), `${file} calls fetch() directly`);
  }
});

test('D6: async is confined to model loading, capture, and the UI wiring that awaits it', () => {
  for (const file of APP_JS) {
    const source = read(file);
    const hasAsync = /\basync\b|\bawait\b/.test(source);
    if (ASYNC_ALLOWED.includes(file)) continue;
    assert.ok(!hasAsync, `${file} must stay synchronous (async is confined to capture per D6)`);
  }
});

test('boundary UI: every data-action is inside the communication-only allowlist', () => {
  const ALLOWED = new Set([
    'switch-stage',
    'start-communication',
    'switch-channel',
    'start-camera',
    'stop-camera',
    'start-speech',
    'send',
    'confirm',
    'discard',
    'start-handoff',
    'back-to-communication',
    'download-transcript',
    'download-handoff',
    'end-session',
  ]);
  const sources = [APP_HTML, ...listFiles('js/ui/')];
  let found = 0;
  for (const file of sources) {
    // `data-action="x"` in HTML, `dataset: { action: 'x' }` in render modules.
    for (const m of read(file).matchAll(/data-action\s*[:=]\s*["']([^"']+)["']|action:\s*["']([^"']+)["']/gi)) {
      const action = m[1] ?? m[2];
      found += 1;
      assert.ok(ALLOWED.has(action), `unexpected data-action "${action}" in ${file}`);
    }
  }
  assert.ok(found > 0, 'expected data-action controls in the app');
});

test('boundary UI: the scope banner is present, live-announced, and shared by all stages', () => {
  const html = read(APP_HTML);
  assert.match(
    html,
    /Communication only — this app cannot change health records, treatment, insurance, or orders/
  );
  const bannerTag = html.match(/<[a-z]+[^>]*scope-banner[^>]*>/i);
  assert.ok(bannerTag, 'scope banner element missing');
  assert.match(bannerTag[0], /aria-live/i);
  // The banner sits outside every stage panel, so it renders on all three.
  for (const m of html.matchAll(/data-stage-panel="([^"]+)"/g)) {
    assert.ok(!bannerTag[0].includes(`data-stage-panel="${m[1]}"`), 'banner must not live inside a single stage panel');
  }
});

test('vendored models: the checksum manifest exists, covers every vendor asset, and the assets match it', () => {
  const manifest = read('vendor/mediapipe/SHA256SUMS');
  const lines = manifest
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  assert.ok(lines.length >= 6, 'manifest should list the pinned runtime and model files');

  const listed = new Set();
  for (const line of lines) {
    const m = line.match(/^([a-f0-9]{64})\s+\*?(.+)$/);
    assert.ok(m, `malformed manifest line: ${line}`);
    const [, hash, path] = m;
    listed.add(path);
    const filePath = `${ROOT}vendor/mediapipe/${path}`;
    assert.ok(existsSync(filePath), `manifest lists missing asset: ${path}`);
    const actual = createHash('sha256').update(readFileSync(filePath)).digest('hex');
    assert.equal(actual, hash, `checksum mismatch for ${path} — re-run scripts/fetch-models.sh and review the diff`);
  }

  // Every committed vendor asset must be manifest-covered — nothing sneaks in.
  for (const p of listFiles('vendor/mediapipe/')) {
    const rel = p.replace('vendor/mediapipe/', '');
    if (rel === 'SHA256SUMS') continue;
    assert.ok(listed.has(rel), `vendor asset not covered by SHA256SUMS: ${rel}`);
  }
});

test('vendored models: the app loads MediaPipe same-origin from the vendor directory only', () => {
  const source = read('js/capture/camera-capture.js');
  assert.match(source, /import\('\.\.\/\.\.\/vendor\/mediapipe\/vision_bundle\.mjs'\)/);
  assert.match(source, /vendor\/mediapipe\/wasm/);
  assert.match(source, /vendor\/mediapipe\/hand_landmarker\.task/);
  assert.ok(!/https?:\/\//.test(source), 'camera capture must not reference any absolute URL');
});
