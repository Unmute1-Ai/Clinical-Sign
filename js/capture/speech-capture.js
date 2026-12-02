// Clinical Sign — speech capture adapter.
//
// Web Speech API (`SpeechRecognition`) where available. Final results submit
// at the API-reported confidence (1.0 when the API omits it, which Chrome
// does for final results). Where the API is unsupported (e.g. Firefox), the
// adapter reports the degradation honestly via `onUnsupported` so the UI can
// route the user to the text channel — never a dead panel.
//
// Pure core (result → utterance) is separated from the browser edge so the
// logic is testable headless with a mocked recognition constructor.

// Pure: a Web Speech final result into the engine's utterance shape.
export function speechUtterance(transcript, confidence) {
  if (typeof transcript !== 'string' || transcript.trim() === '') {
    throw new TypeError('speech transcript must be a non-empty string');
  }
  const conf =
    typeof confidence === 'number' && confidence >= 0 && confidence <= 1 ? confidence : 1;
  return { channel: 'speech', content: transcript.trim(), confidence: conf };
}

export function speechSupported(scope = globalThis) {
  return Boolean(
    scope.SpeechRecognition || scope.webkitSpeechRecognition
  );
}

// Browser edge. `recognitionCtor` is injectable for tests; production reads
// the Web Speech API from the window.
export function createSpeechCapture({
  recognitionCtor = null,
  onUtterance,
  onStatus,
  onUnsupported,
  lang = 'en-US',
} = {}) {
  if (typeof onUtterance !== 'function') throw new TypeError('onUtterance callback is required');

  const scope = globalThis;
  const Ctor = recognitionCtor ?? scope.SpeechRecognition ?? scope.webkitSpeechRecognition;

  function start() {
    if (!Ctor) {
      // Honest degradation: the caller routes the user to the text channel.
      onUnsupported?.();
      onStatus?.(
        'Speech recognition is not supported in this browser. Please use the text channel instead.',
        'warn'
      );
      return false;
    }
    const recognition = new Ctor();
    recognition.lang = lang;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const result = event.results?.[event.results.length - 1];
      if (!result || !result.isFinal) return;
      const alternative = result[0];
      try {
        // Web Speech omits confidence on some engines; omitting means the
        // engine gave no signal, which we treat as full confidence in the
        // transcript the human spoke (same convention as the spec).
        const utterance = speechUtterance(alternative.transcript, alternative.confidence);
        onStatus?.(`Heard: “${utterance.content}”`, 'info');
        onUtterance(utterance);
      } catch (err) {
        onStatus?.(`Speech result rejected: ${err.message}`, 'warn');
      }
    };

    recognition.onerror = (event) => {
      onStatus?.(`Speech recognition error: ${event.error}`, 'error');
    };

    recognition.onend = () => {
      onStatus?.('Speech recognition stopped.', 'info');
    };

    onStatus?.('Listening… speak now.', 'info');
    recognition.start();
    return true;
  }

  return { start, supported: Boolean(Ctor) };
}
