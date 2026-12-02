// Clinical Sign — communication stage renderer.
//
// Pure render functions over the session's encounter (absorbed pattern from
// the demo wiring): transcript, review queue, sign display, channel panels.

import { CHANNEL_LABELS, guardIntent, serializeTranscript } from '../engine/encounter.js';
import { textUtterance } from '../capture/text-capture.js';
import { downloadBlob, el } from './dom.js';

const CHANNEL_DOWNLOADS = {
  text: { extension: 'txt', mimeType: 'text/plain' },
  json: { extension: 'json', mimeType: 'application/json' },
};

export function createCommunicationView({ session, onStatus, onCommit }) {
  const els = {
    status: document.getElementById('status'),
    transcript: document.getElementById('transcript'),
    transcriptEmpty: document.getElementById('transcript-empty'),
    transcriptButtons: [...document.querySelectorAll('[data-action="download-transcript"]')],
    review: document.getElementById('review-queue'),
    reviewEmpty: document.getElementById('review-empty'),
    signDisplay: document.getElementById('sign-display'),
    textInput: document.getElementById('text-input'),
    channelButtons: [...document.querySelectorAll('[data-action="switch-channel"]')],
  };

  function confidenceLabel(entry) {
    return entry.confidence === 1 ? 'human-confirmed' : `confidence ${entry.confidence.toFixed(2)}`;
  }

  function renderTranscript() {
    const items = session.encounter.transcript;
    els.transcript.textContent = '';
    els.transcriptEmpty.hidden = items.length > 0;
    // Nothing committed yet → nothing to download, so the affordance is off.
    for (const button of els.transcriptButtons) button.disabled = items.length === 0;
    for (const entry of items) {
      els.transcript.append(
        el(
          'li',
          { className: 'entry' },
          el('span', { className: `channel-tag channel-${entry.channel}`, textContent: CHANNEL_LABELS[entry.channel] }),
          el('span', { className: 'content', textContent: entry.content }),
          el('span', { className: 'confidence', textContent: confidenceLabel(entry) })
        )
      );
    }
  }

  function renderReview() {
    const items = session.encounter.reviewQueue;
    els.review.textContent = '';
    els.reviewEmpty.hidden = items.length > 0;
    for (const entry of items) {
      const confirmBtn = el('button', {
        type: 'button',
        dataset: { action: 'confirm', id: entry.id },
        textContent: 'Confirm',
      });
      const discardBtn = el('button', {
        type: 'button',
        dataset: { action: 'discard', id: entry.id },
        textContent: 'Discard',
      });
      const editInput = el('input', {
        type: 'text',
        className: 'review-edit',
        value: entry.content,
        'aria-label': 'Confirm as (edit if needed)',
      });
      els.review.append(
        el(
          'li',
          { className: 'review-item', dataset: { id: entry.id } },
          el('p', { className: 'content', textContent: entry.content }),
          el('p', {
            className: 'meta',
            textContent:
              `${CHANNEL_LABELS[entry.channel]} · confidence ${entry.confidence.toFixed(2)} — below the ` +
              `${session.encounter.confidenceThreshold.toFixed(2)} gate, so it is not in the transcript.`,
          }),
          el('label', { className: 'review-edit-label' }, 'Confirm as (edit if needed) ', editInput),
          el('div', { className: 'review-actions' }, confirmBtn, discardBtn)
        )
      );
    }
  }

  function renderSignDisplay() {
    const items = session.encounter.transcript;
    const last = items[items.length - 1];
    const prefs = session.intake.communicationPrefs;
    els.signDisplay.textContent = last && prefs.signDisplay !== false ? last.content : 'Nothing committed yet.';
  }

  function renderAll() {
    renderTranscript();
    renderReview();
    renderSignDisplay();
  }

  function switchChannel(channel) {
    for (const button of els.channelButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.channel === channel));
    }
    for (const panel of document.querySelectorAll('[data-panel]')) {
      panel.hidden = panel.dataset.panel !== channel;
    }
  }

  function sendText() {
    const content = els.textInput.value.trim();
    if (!content) {
      onStatus('Type a message first.', 'info');
      return;
    }
    submit(textUtterance(content));
    els.textInput.value = '';
  }

  // The one entry point into the engine for every channel. Boundary first:
  // a prohibited intent never reaches the engine at all.
  function submit(utterance) {
    try {
      if (utterance.intent) guardIntent(utterance.intent);
    } catch (err) {
      onStatus(`Blocked: ${err.message}`, 'blocked');
      return;
    }
    let result;
    try {
      result = session.encounter.submit(utterance);
    } catch (err) {
      onStatus(`Rejected: ${err.message}`, 'error');
      return;
    }
    renderAll();
    if (utterance.humanTyped) {
      onStatus('Committed your text to the transcript.', 'ok');
    } else if (result.status === 'committed') {
      onStatus(`Committed to transcript (confidence ${utterance.confidence.toFixed(2)}).`, 'ok');
    } else {
      onStatus('Low confidence — placed in Needs review for a human decision.', 'warn');
    }
    onCommit?.(session.encounter.transcript[session.encounter.transcript.length - 1]);
  }

  function confirmReview(id) {
    const item = [...els.review.children].find((li) => li.dataset.id === id);
    const raw = item?.querySelector('.review-edit')?.value ?? '';
    const edit = raw.trim() === '' ? undefined : raw.trim();
    session.encounter.confirm(id, edit);
    renderAll();
    onStatus('Confirmed by human — moved to the transcript.', 'ok');
  }

  function discardReview(id) {
    session.encounter.discard(id);
    renderAll();
    onStatus('Discarded — removed from review.', 'info');
  }

  function downloadTranscript(format) {
    const spec = CHANNEL_DOWNLOADS[format];
    if (!spec) throw new TypeError(`unknown transcript format: ${format}`);
    downloadBlob(
      serializeTranscript(session.encounter.transcript, { format }),
      `clinical-sign-transcript.${spec.extension}`,
      spec.mimeType
    );
    onStatus(`Transcript downloaded as .${spec.extension}.`, 'ok');
  }

  return { renderAll, renderSignDisplay, switchChannel, sendText, submit, confirmReview, discardReview, downloadTranscript };
}
