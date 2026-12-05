const LANG_TAGS = { en: 'en-IN', hi: 'hi-IN' };

export function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function isSttSupported() {
  return Boolean(getSpeechRecognitionCtor());
}

/**
 * Single-shot browser SpeechRecognition session (no MediaRecorder, no audio upload, 8 s cap).
 */
export function startSingleShotRecognition({ lang = 'en', onInterim, onResult, onError, onEnd, timeoutMs = 8000 }) {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) return null;

  const rec = new Ctor();
  rec.lang = LANG_TAGS[lang] || 'en-IN';
  rec.continuous = false;
  rec.interimResults = true;
  rec.maxAlternatives = 3;

  let finished = false;
  const timer = setTimeout(() => {
    try {
      rec.stop();
    } catch {
      /* ignore */
    }
  }, timeoutMs);

  const cleanup = () => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    onEnd?.();
  };

  rec.onresult = (event) => {
    let transcript = '';
    let isFinal = false;
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const r = event.results[i];
      transcript += r[0]?.transcript || '';
      if (r.isFinal) isFinal = true;
    }
    const clean = transcript.trim();
    if (isFinal && clean) {
      onResult?.(clean);
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
    } else if (clean) {
      onInterim?.(clean);
    }
  };

  rec.onerror = (e) => {
    onError?.(e?.error || 'unknown');
    cleanup();
  };
  rec.onend = cleanup;

  rec.start();
  return () => {
    clearTimeout(timer);
    try {
      rec.abort();
    } catch {
      /* ignore */
    }
  };
}
