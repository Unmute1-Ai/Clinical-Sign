import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHandoff, serializeHandoff } from '../js/handoff/handoff.js';

const INTAKE = {
  patientLabel: 'Patient A',
  providerLabel: 'Dr. B',
  visitContext: 'Follow-up visit',
  communicationPrefs: { signDisplay: true, tts: false },
  consentAcknowledged: true,
  startedAt: '2026-12-02T10:00:00Z',
};

function committed(i, content) {
  return { id: `id-${i}`, channel: 'text', content, confidence: 0.9, status: 'committed' };
}

const HANDOFF = buildHandoff({
  intake: INTAKE,
  committedEntries: [committed(1, 'Where is the pharmacy?'), committed(2, 'Thank you.')],
  reviewQueueSize: 2,
  startedAt: INTAKE.startedAt,
  endedAt: '2026-12-02T11:00:00Z',
});

test('buildHandoff carries intake context, session times, and committed entries', () => {
  assert.equal(HANDOFF.session.intake.patientLabel, 'Patient A');
  assert.equal(HANDOFF.session.startedAt, '2026-12-02T10:00:00Z');
  assert.equal(HANDOFF.session.endedAt, '2026-12-02T11:00:00Z');
  assert.equal(HANDOFF.generatedAt, '2026-12-02T11:00:00Z');
  assert.equal(HANDOFF.communication.length, 2);
  assert.deepEqual(Object.keys(HANDOFF.communication[0]), ['id', 'channel', 'content', 'confidence', 'status']);
});

test('buildHandoff rejects review-queue entries outright', () => {
  const reviewEntry = { id: 'r1', channel: 'text', content: 'unsure', confidence: 0.4, status: 'needs-review' };
  assert.throws(
    () => buildHandoff({ intake: INTAKE, committedEntries: [reviewEntry] }),
    /review items never appear/
  );
});

test('buildHandoff requires intake context and an entries array', () => {
  assert.throws(() => buildHandoff({ committedEntries: [] }), /intake context is required/);
  assert.throws(() => buildHandoff({ intake: INTAKE, committedEntries: 'nope' }), /committed transcript array/);
});

test('serializeHandoff text format includes intake fields and every entry', () => {
  const text = serializeHandoff(HANDOFF, { format: 'text' });
  assert.match(text, /Clinical Sign encounter handoff/);
  assert.match(text, /Patient A/);
  assert.match(text, /Dr\. B/);
  assert.match(text, /Follow-up visit/);
  assert.match(text, /2 committed entries/);
  assert.match(text, /Where is the pharmacy\?/);
  assert.match(text, /Thank you\./);
  assert.match(text, /excluded pending review/, 'review exclusions are disclosed, not hidden');
  assert.match(text, /Communication only/);
});

test('serializeHandoff text format omits "excluded" note when nothing is pending', () => {
  const text = serializeHandoff(buildHandoff({ intake: INTAKE, committedEntries: [committed(1, 'hi')] }));
  assert.doesNotMatch(text, /excluded/);
});

test('serializeHandoff JSON round-trips the exact handoff object', () => {
  const parsed = JSON.parse(serializeHandoff(HANDOFF, { format: 'json' }));
  assert.deepEqual(parsed, HANDOFF);
});

test('serializeHandoff rejects unknown formats', () => {
  assert.throws(
    () => serializeHandoff(HANDOFF, { format: 'pdf' }),
    (err) => err instanceof TypeError && /unknown handoff format/.test(err.message)
  );
});

test('handoff intake copy is detached: mutating the export does not touch session state', () => {
  const handoff = buildHandoff({ intake: INTAKE, committedEntries: [committed(1, 'hi')] });
  handoff.session.intake.patientLabel = 'mutated';
  assert.equal(INTAKE.patientLabel, 'Patient A');
});
