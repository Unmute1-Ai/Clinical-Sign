// Clinical Sign — handoff stage renderer.
//
// Shows the generated handoff preview and drives the .txt/.json downloads.

import { serializeHandoff } from '../handoff/handoff.js';
import { downloadBlob } from './dom.js';

const DOWNLOADS = {
  text: { extension: 'txt', mimeType: 'text/plain' },
  json: { extension: 'json', mimeType: 'application/json' },
};

export function createHandoffView({ session, onStatus }) {
  const els = {
    preview: document.getElementById('handoff-preview'),
    empty: document.getElementById('handoff-empty'),
    downloadButtons: [...document.querySelectorAll('[data-action="download-handoff"]')],
  };

  function render() {
    const handoff = session.handoff;
    els.empty.hidden = handoff !== null;
    els.preview.hidden = handoff === null;
    for (const button of els.downloadButtons) button.disabled = handoff === null;
    els.preview.textContent = handoff
      ? serializeHandoff(handoff, { format: 'text' })
      : '';
  }

  function download(format) {
    const spec = DOWNLOADS[format];
    if (!spec) throw new TypeError(`unknown handoff format: ${format}`);
    const handoff = session.handoff;
    if (!handoff) {
      onStatus('Nothing to hand off yet.', 'info');
      return;
    }
    downloadBlob(
      serializeHandoff(handoff, { format }),
      `clinical-sign-handoff.${spec.extension}`,
      spec.mimeType
    );
    onStatus(`Handoff downloaded as .${spec.extension}.`, 'ok');
  }

  return { render, download };
}
