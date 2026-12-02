// Clinical Sign — encounter engine.
//
// Zero-dependency ES module, pure and importable headless (`node --test`).
// Absorbed nearly verbatim from the engine half of the retired `support.js`;
// the confidence gate, review flow, and boundary guard semantics are unchanged.
//
// The one rule that shapes the flow: nothing enters the transcript without
// either at-threshold confidence or an explicit human confirmation.

export const CHANNELS = ['asl', 'text', 'speech', 'sign'];

// README "Intended boundary": communication only — never these.
export const PROHIBITED_INTENTS = [
  'ehr.write',
  'prescription',
  'insurance.submit',
  'clinical.order',
  'phi.transmit',
];

export function guardIntent(intent) {
  if (PROHIBITED_INTENTS.includes(intent)) {
    throw new Error(
      `Boundary violation: "${intent}" is outside Clinical Sign's communication-only scope (README "Intended boundary")`
    );
  }
  return true;
}

function makeId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Headless fallback — uniqueness is what matters, not cryptography.
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createEncounter({ confidenceThreshold = 0.7 } = {}) {
  if (!(confidenceThreshold > 0 && confidenceThreshold <= 1)) {
    throw new RangeError('confidenceThreshold must be in (0, 1]');
  }
  const transcript = [];
  const reviewQueue = [];

  return {
    confidenceThreshold,

    get transcript() {
      return [...transcript];
    },

    get reviewQueue() {
      return [...reviewQueue];
    },

    submit({ channel, content, confidence, id = makeId() }) {
      if (!CHANNELS.includes(channel)) {
        throw new TypeError(`unknown channel: ${channel}`);
      }
      if (typeof content !== 'string' || content.trim() === '') {
        throw new TypeError('content must be a non-empty string');
      }
      if (typeof confidence !== 'number' || !(confidence >= 0 && confidence <= 1)) {
        throw new RangeError('confidence must be within [0, 1]');
      }
      const entry = { id, channel, content, confidence, status: '' };
      if (confidence >= confidenceThreshold) {
        entry.status = 'committed';
        transcript.push(entry);
        return { status: 'committed', id };
      }
      entry.status = 'needs-review';
      reviewQueue.push(entry);
      return { status: 'needs-review', id };
    },

    confirm(id, edit) {
      const i = reviewQueue.findIndex((e) => e.id === id);
      if (i === -1) throw new Error(`no review entry ${id}`);
      const [entry] = reviewQueue.splice(i, 1);
      if (edit) entry.content = edit;
      entry.status = 'committed';
      entry.confidence = 1; // human-confirmed
      transcript.push(entry);
      return { ...entry };
    },

    discard(id) {
      const i = reviewQueue.findIndex((e) => e.id === id);
      if (i === -1) throw new Error(`no review entry ${id}`);
      reviewQueue.splice(i, 1);
    },
  };
}

export const CHANNEL_LABELS = { asl: 'ASL', text: 'Text', speech: 'Speech', sign: 'Sign' };

function confidenceLabel(entry) {
  return entry.confidence === 1 ? 'human-confirmed' : `confidence ${entry.confidence.toFixed(2)}`;
}

// Pure transcript serialization for the one-click download. `text` yields a
// human-readable plain-text rendering; `json` yields the exact committed
// entries (same shape the engine keeps) so the download round-trips.
export function serializeTranscript(entries, { format = 'text' } = {}) {
  if (format === 'json') {
    const json = JSON.stringify(
      entries.map(({ id, channel, content, confidence, status }) => ({
        id,
        channel,
        content,
        confidence,
        status,
      })),
      null,
      2
    );
    return json ? `${json}\n` : '';
  }
  if (format !== 'text') {
    throw new TypeError(`unknown transcript format: ${format}`);
  }
  if (entries.length === 0) return '';
  const lines = [
    'Clinical Sign transcript',
    `${entries.length} committed ${entries.length === 1 ? 'entry' : 'entries'}`,
    '',
  ];
  entries.forEach((entry, i) => {
    lines.push(`[${i + 1}] ${CHANNEL_LABELS[entry.channel]} · ${confidenceLabel(entry)}`);
    lines.push(entry.content);
    lines.push('');
  });
  return lines.join('\n');
}
