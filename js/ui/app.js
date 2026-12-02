// Clinical Sign — application wiring.
//
// One delegated click listener (the absorbed `data-action` pattern) dispatches
// to the session state machine, the stage renderers, and the capture adapters.
// The session object owns stage rules; the switcher mirrors it, never leads.

import { createSession } from '../session/session.js';
import { createSpeechCapture } from '../capture/speech-capture.js';
import { createCameraCapture } from '../capture/camera-capture.js';
import { createCommunicationView } from './render-communication.js';
import { createHandoffView } from './render-handoff.js';

const els = {
  intakeForm: document.getElementById('intake-form'),
  intakeError: document.getElementById('intake-error'),
  consent: document.getElementById('consent-checkbox'),
  stageButtons: [...document.querySelectorAll('[data-action="switch-stage"]')],
  cameraStatus: document.getElementById('camera-status'),
  cameraCandidate: document.getElementById('camera-candidate'),
  cameraStart: document.querySelector('[data-action="start-camera"]'),
  cameraStop: document.querySelector('[data-action="stop-camera"]'),
  speechUnsupported: document.getElementById('speech-unsupported'),
};

function setStatus(message, tone = 'info') {
  els.intakeError.hidden = true;
  const status = document.getElementById('status');
  status.textContent = message;
  status.dataset.tone = tone;
}

const session = createSession({});

const communication = createCommunicationView({ session, onStatus: setStatus, onCommit: speakIfEnabled });

function speakIfEnabled(entry) {
  if (!entry || !session.intake.communicationPrefs.tts) return;
  if (typeof speechSynthesis === 'undefined') return;
  const utterance = new SpeechSynthesisUtterance(entry.content);
  speechSynthesis.speak(utterance);
}

const camera = createCameraCapture({
  video: document.getElementById('camera-video'),
  overlay: document.getElementById('camera-overlay'),
  onUtterance: (utterance) => communication.submit(utterance),
  onCandidate: (classification) => {
    els.cameraCandidate.textContent = classification
      ? `Current handshape: ${classification.letter} (model confidence ${classification.score.toFixed(2)})`
      : '';
  },
  onStatus: (message, tone) => {
    els.cameraStatus.textContent = message;
    els.cameraStatus.dataset.tone = tone ?? 'info';
  },
});

const speech = createSpeechCapture({
  onUtterance: (utterance) => communication.submit(utterance),
  onStatus: setStatus,
  onUnsupported: () => {
    els.speechUnsupported.hidden = false;
  },
});

const handoff = createHandoffView({ session, onStatus: setStatus });

// ---------------------------------------------------------------------
// Stage switching — the session decides whether a transition is legal;
// the switcher mirrors the result.
// ---------------------------------------------------------------------

function renderStage() {
  const { stage } = session;
  for (const button of els.stageButtons) {
    const target = button.dataset.stage;
    button.setAttribute('aria-pressed', String(target === stage));
    // The switcher mirrors the machine: stages the session cannot legally
    // enter are disabled rather than allowed to throw.
    const reachable =
      target === session.stage ||
      (target === 'communication' && (stage === 'handoff' || stage === 'intake')) ||
      (target === 'handoff' && stage === 'communication');
    button.disabled = !reachable;
  }
  for (const panel of document.querySelectorAll('[data-stage-panel]')) {
    panel.hidden = panel.dataset.stagePanel !== stage;
  }
  if (stage === 'handoff') handoff.render();
}

function readIntakeForm() {
  const prefs = {
    signDisplay: document.getElementById('pref-sign-display').checked,
    tts: document.getElementById('pref-tts').checked,
  };
  return {
    patientLabel: els.intakeForm.patientLabel.value.trim(),
    providerLabel: els.intakeForm.providerLabel.value.trim(),
    visitContext: els.intakeForm.visitContext.value.trim(),
    communicationPrefs: prefs,
    consentAcknowledged: els.consent.checked,
  };
}

// ---------------------------------------------------------------------
// Delegated actions (kept in sync with the allowlist invariant test)
// ---------------------------------------------------------------------

const ACTIONS = {
  'switch-stage': (target) => {
    const targetStage = target.dataset.stage;
    try {
      if (targetStage === 'communication') {
        if (session.stage === 'intake') {
          // Coming through the switcher still requires consent: the intake
          // form is the only path that sets it.
          session.setIntake(readIntakeForm());
          session.startCommunication();
        } else {
          session.backToCommunication();
        }
      } else if (targetStage === 'handoff') {
        session.startHandoff();
      } else if (targetStage === 'intake') {
        // Intake is only ever reachable by ending the session.
        if (session.stage !== 'intake') session.end();
      }
    } catch (err) {
      setStatus(`Blocked: ${err.message}`, 'blocked');
    }
    renderStage();
  },

  'start-communication': () => {
    try {
      session.setIntake(readIntakeForm());
      session.startCommunication();
    } catch (err) {
      els.intakeError.textContent = `Cannot start: ${err.message}`;
      els.intakeError.hidden = false;
      return;
    }
    setStatus('Encounter started — communicate through any channel.', 'ok');
    renderStage();
  },

  'switch-channel': (target) => communication.switchChannel(target.dataset.channel),

  'start-camera': async () => {
    const ok = await camera.start();
    els.cameraStart.hidden = ok;
    els.cameraStop.hidden = !ok;
  },

  'stop-camera': () => {
    camera.stop();
    els.cameraStart.hidden = false;
    els.cameraStop.hidden = true;
  },

  'start-speech': () => {
    speech.start();
  },

  send: (target) => {
    if (target.dataset.channel === 'text') communication.sendText();
  },

  confirm: (target) => communication.confirmReview(target.dataset.id),

  discard: (target) => communication.discardReview(target.dataset.id),

  'start-handoff': () => {
    try {
      session.startHandoff();
    } catch (err) {
      setStatus(`Handoff blocked: ${err.message}`, 'blocked');
      return;
    }
    renderStage();
  },

  'back-to-communication': () => {
    session.backToCommunication();
    renderStage();
  },

  'download-transcript': (target) => communication.downloadTranscript(target.dataset.format),

  'download-handoff': (target) => handoff.download(target.dataset.format),

  'end-session': () => {
    camera.stop();
    session.end();
    // Local-first means nothing survives the session — including the intake
    // form fields on a shared workstation.
    els.intakeForm.reset();
    els.intakeError.hidden = true;
    setStatus('Session ended. Everything was cleared from this tab.', 'ok');
    renderStage();
  },
};

document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const handler = ACTIONS[target.dataset.action];
  if (!handler) return;
  // A data-action submit button (the intake form's "Start communication")
  // must run its handler, not reload the page via native form submission.
  if (target.type === 'submit') event.preventDefault();
  handler(target);
});

communication.renderAll();
renderStage();
setStatus('Welcome. Start with intake — nothing leaves this tab.', 'info');
