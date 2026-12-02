import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../js/session/session.js';

const INTAKE = {
  patientLabel: 'Patient A',
  providerLabel: 'Dr. B',
  visitContext: 'Follow-up visit',
  consentAcknowledged: true,
};

function readySession() {
  const session = createSession();
  session.setIntake(INTAKE);
  return session;
}

test('a new session starts at the intake stage with empty intake context', () => {
  const session = createSession();
  assert.equal(session.stage, 'intake');
  assert.equal(session.intake.consentAcknowledged, false);
  assert.equal(session.intake.patientLabel, '');
});

test('communication is unreachable without acknowledged consent', () => {
  const session = createSession();
  session.setIntake({ patientLabel: 'Patient A' });
  assert.throws(() => session.startCommunication(), /consent/);
  assert.equal(session.stage, 'intake');
});

test('startCommunication records the session start time and moves the stage', () => {
  let tick = 0;
  const stamps = ['2026-12-02T10:00:00Z', '2026-12-02T11:00:00Z'];
  const session = createSession({ now: () => stamps[tick++] });
  session.setIntake(INTAKE);
  session.startCommunication();
  assert.equal(session.stage, 'communication');
  assert.equal(session.intake.startedAt, '2026-12-02T10:00:00Z');
});

test('communication cannot start from any other stage', () => {
  const session = readySession();
  session.startCommunication();
  assert.throws(() => session.startCommunication(), /cannot start communication from stage/);
});

test('handoff requires at least one committed entry', () => {
  const session = readySession();
  session.startCommunication();
  assert.throws(() => session.startHandoff(), /nothing to hand off/);
  assert.equal(session.stage, 'communication');
});

test('intake round-trips into the handoff', () => {
  const session = readySession();
  session.startCommunication();
  session.encounter.submit({ channel: 'text', content: 'hello', confidence: 1 });
  session.startHandoff();
  assert.equal(session.stage, 'handoff');
  const handoff = session.handoff;
  assert.equal(handoff.session.intake.patientLabel, 'Patient A');
  assert.equal(handoff.session.intake.providerLabel, 'Dr. B');
  assert.equal(handoff.session.intake.consentAcknowledged, true);
  assert.equal(handoff.communication.length, 1);
});

test('handoff includes only committed entries; review items are counted, never included', () => {
  const session = readySession();
  session.startCommunication();
  session.encounter.submit({ channel: 'text', content: 'committed message', confidence: 0.9 });
  session.encounter.submit({ channel: 'speech', content: 'uncertain message', confidence: 0.3 });
  assert.equal(session.encounter.reviewQueue.length, 1);
  session.startHandoff();
  const handoff = session.handoff;
  assert.equal(handoff.communication.length, 1);
  assert.equal(handoff.communication[0].content, 'committed message');
  assert.equal(handoff.reviewExcluded, 1);
});

test('end clears everything and returns to intake; nothing persists beyond the tab', () => {
  const session = readySession();
  session.startCommunication();
  session.encounter.submit({ channel: 'text', content: 'hello', confidence: 1 });
  session.startHandoff();
  const ended = session.end();
  assert.equal(ended.hadHandoff, true);
  assert.equal(session.stage, 'intake');
  assert.equal(session.intake.patientLabel, '');
  assert.equal(session.intake.consentAcknowledged, false);
  assert.equal(session.handoff, null);
  assert.equal(session.encounter.transcript.length, 0);
});

test('intake cannot be edited after intake stage ends', () => {
  const session = readySession();
  session.startCommunication();
  assert.throws(() => session.setIntake({ patientLabel: 'x' }), /intake stage/);
});

test('unknown intake fields are rejected', () => {
  const session = createSession();
  assert.throws(() => session.setIntake({ diagnoses: 'nope' }), /unknown intake field/);
  assert.throws(() => session.setIntake({ consentAcknowledged: 'yes' }), /boolean/);
});

test('backToCommunication drops the generated handoff so a fresh one is built', () => {
  // Step clock: each `now()` call returns a later timestamp, so two handoffs
  // built in the same millisecond are still distinguishable.
  let tick = 0;
  const session = createSession({ now: () => `2026-12-02T10:00:00.000${tick++}Z` });
  session.setIntake({ patientLabel: 'P', consentAcknowledged: true });
  session.startCommunication();
  session.encounter.submit({ channel: 'text', content: 'first', confidence: 1 });
  session.startHandoff();
  const first = session.handoff;
  session.backToCommunication();
  assert.equal(session.stage, 'communication');
  assert.equal(session.handoff, null);
  session.encounter.submit({ channel: 'text', content: 'second', confidence: 1 });
  session.startHandoff();
  assert.equal(session.handoff.communication.length, 2);
  assert.notEqual(session.handoff.generatedAt, first.generatedAt);
});
