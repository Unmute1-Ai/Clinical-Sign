// Clinical Sign — session shell.
//
// Pure, synchronous state machine over the three encounter stages:
// intake → communication → handoff. Wraps the unchanged encounter engine so
// the confidence gate and review flow apply identically on every stage.
//
// Stage rules (tested in test/session.test.js):
// - the session starts at 'intake';
// - 'communication' is unreachable until intake is recorded AND consent is
//   acknowledged;
// - intake context round-trips into the handoff, never into the transcript;
// - the handoff is built on demand, once, from committed entries only.

import { createEncounter } from '../engine/encounter.js';
import { buildHandoff } from '../handoff/handoff.js';

export const STAGES = ['intake', 'communication', 'handoff'];

function emptyIntake() {
  return {
    patientLabel: '',
    providerLabel: '',
    visitContext: '',
    communicationPrefs: { signDisplay: true, tts: false },
    consentAcknowledged: false,
    startedAt: null,
  };
}

export function createSession({ now = () => new Date().toISOString(), confidenceThreshold } = {}) {
  if (typeof now !== 'function') throw new TypeError('now must be a function returning an ISO timestamp');

  let stage = 'intake';
  let intake = emptyIntake();
  let handoff = null;
  // A fresh encounter per session: `end()` must clear the transcript too —
  // nothing persists beyond the tab.
  let encounter = confidenceThreshold
    ? createEncounter({ confidenceThreshold })
    : createEncounter({});

  function requireConsent() {
    if (!intake.consentAcknowledged) {
      throw new Error('consent must be acknowledged before starting communication');
    }
  }

  return {
    confidenceThreshold: encounter.confidenceThreshold,

    get stage() {
      return stage;
    },

    get intake() {
      return { ...intake, communicationPrefs: { ...intake.communicationPrefs } };
    },

    get encounter() {
      return encounter;
    },

    get handoff() {
      return handoff ? { ...handoff } : null;
    },

    // Intake: collect labels/context/prefs and the required consent flag.
    // Partial updates are allowed; consent may be withdrawn before the
    // communication stage starts, which resets the block.
    setIntake(patch) {
      if (stage !== 'intake') {
        throw new Error('intake can only be edited during the intake stage');
      }
      const { communicationPrefs, consentAcknowledged, ...rest } = patch ?? {};
      for (const key of Object.keys(rest)) {
        if (!(key in intake)) throw new TypeError(`unknown intake field: ${key}`);
        intake[key] = rest[key];
      }
      if (communicationPrefs !== undefined) {
        intake.communicationPrefs = { ...intake.communicationPrefs, ...communicationPrefs };
      }
      if (consentAcknowledged !== undefined) {
        if (typeof consentAcknowledged !== 'boolean') {
          throw new TypeError('consentAcknowledged must be a boolean');
        }
        intake.consentAcknowledged = consentAcknowledged;
      }
      return this.intake;
    },

    // Intake → communication. Guarded by consent, recorded at the moment the
    // encounter starts so the handoff can report when the session began.
    startCommunication() {
      if (stage !== 'intake') {
        throw new Error(`cannot start communication from stage "${stage}"`);
      }
      requireConsent();
      intake.startedAt = now();
      stage = 'communication';
      return stage;
    },

    // Communication → handoff. Builds the structured handoff from committed
    // entries + intake context; fails honestly when there is nothing to hand off.
    startHandoff() {
      if (stage !== 'communication') {
        throw new Error(`cannot start handoff from stage "${stage}"`);
      }
      if (encounter.transcript.length === 0) {
        throw new Error('nothing to hand off yet — at least one committed entry is required');
      }
      handoff = buildHandoff({
        intake: this.intake,
        committedEntries: encounter.transcript,
        reviewQueueSize: encounter.reviewQueue.length,
        startedAt: intake.startedAt,
        endedAt: now(),
      });
      stage = 'handoff';
      return stage;
    },

    // Handoff back to communication: re-opens the session. The generated
    // handoff is dropped — it will be rebuilt fresh when handed off again.
    backToCommunication() {
      if (stage !== 'handoff') {
        throw new Error(`cannot leave handoff from stage "${stage}"`);
      }
      handoff = null;
      stage = 'communication';
      return stage;
    },

    // Session end: nothing persists beyond the tab. The encounter instance is
    // replaced wholesale so transcript and review queue are cleared with it.
    end() {
      const ended = { stage, hadHandoff: handoff !== null };
      stage = 'intake';
      intake = emptyIntake();
      handoff = null;
      encounter = confidenceThreshold
        ? createEncounter({ confidenceThreshold })
        : createEncounter({});
      return ended;
    },

    // The handoff may be previewed from the communication stage without
    // leaving it — same committed-entries-only source as the real handoff.
    buildHandoffPreview() {
      return buildHandoff({
        intake: this.intake,
        committedEntries: encounter.transcript,
        reviewQueueSize: encounter.reviewQueue.length,
        startedAt: intake.startedAt,
        endedAt: now(),
      });
    },
  };
}
