// Clinical Sign — text capture adapter.
//
// The simplest channel: human-typed input has no recognition uncertainty, so
// it commits at confidence 1 and is marked humanTyped. Pure core here (the
// utterance shape), DOM wiring in the UI layer that reads the textarea.

// Pure: turn typed text into the utterance shape the engine consumes.
export function textUtterance(content) {
  if (typeof content !== 'string' || content.trim() === '') {
    throw new TypeError('text content must be a non-empty string');
  }
  return { channel: 'text', content: content.trim(), confidence: 1, humanTyped: true };
}
