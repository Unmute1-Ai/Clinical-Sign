// Clinical Sign — structured handoff.
//
// Pure builders and serializers for the handoff artifact. The handoff is
// built from committed transcript entries + intake context ONLY: review-queue
// and discarded items never appear (tested in test/handoff.test.js). The
// export contains communication content — never EHR writes, orders, or
// prescriptions, per the README "Intended boundary".

import { CHANNEL_LABELS } from '../engine/encounter.js';

function confidenceLabel(entry) {
  return entry.confidence === 1 ? 'human-confirmed' : `confidence ${entry.confidence.toFixed(2)}`;
}

// handoff = { generatedAt, session: { startedAt, endedAt, intake },
//             communication: [committed entries], reviewExcluded: count }
export function buildHandoff({ intake, committedEntries, reviewQueueSize = 0, startedAt, endedAt }) {
  if (!intake || typeof intake !== 'object') {
    throw new TypeError('intake context is required');
  }
  if (!Array.isArray(committedEntries)) {
    throw new TypeError('committedEntries must be the committed transcript array');
  }
  if (committedEntries.some((e) => e.status !== 'committed')) {
    throw new TypeError('handoff accepts committed entries only — review items never appear');
  }
  return {
    generatedAt: endedAt,
    session: {
      startedAt: startedAt ?? null,
      endedAt: endedAt ?? null,
      intake: { ...intake, communicationPrefs: { ...intake.communicationPrefs } },
    },
    communication: committedEntries.map(({ id, channel, content, confidence, status }) => ({
      id,
      channel,
      content,
      confidence,
      status,
    })),
    reviewExcluded: reviewQueueSize,
  };
}

// `text` yields the provider-facing plain rendering; `json` round-trips the
// whole handoff object. The transcript serializer carries the entries so the
// per-entry format stays identical between transcript and handoff exports.
export function serializeHandoff(handoff, { format = 'text' } = {}) {
  if (format === 'json') {
    return `${JSON.stringify(handoff, null, 2)}\n`;
  }
  if (format !== 'text') {
    throw new TypeError(`unknown handoff format: ${format}`);
  }
  const { session, communication, reviewExcluded } = handoff;
  const { intake } = session;
  const lines = [
    'Clinical Sign encounter handoff',
    '',
    'Session',
    `  Patient: ${intake.patientLabel || 'not provided'}`,
    `  Provider: ${intake.providerLabel || 'not provided'}`,
    `  Visit context: ${intake.visitContext || 'not provided'}`,
    `  Started: ${session.startedAt ?? 'unknown'}`,
    `  Ended: ${session.endedAt ?? 'unknown'}`,
    `  Consent acknowledged: ${intake.consentAcknowledged ? 'yes' : 'no'}`,
    '',
    `Communication (${communication.length} committed ${
      communication.length === 1 ? 'entry' : 'entries'
    }${reviewExcluded > 0 ? `; ${reviewExcluded} low-confidence ${reviewExcluded === 1 ? 'entry' : 'entries'} excluded pending review` : ''})`,
    '',
  ];
  communication.forEach((entry, i) => {
    lines.push(`[${i + 1}] ${CHANNEL_LABELS[entry.channel]} · ${confidenceLabel(entry)}`);
    lines.push(entry.content);
    lines.push('');
  });
  lines.push('Communication only — this handoff contains no orders, records changes, or prescriptions.');
  return lines.join('\n');
}
