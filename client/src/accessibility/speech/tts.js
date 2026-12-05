const LANG_TAGS = { en: 'en-IN', hi: 'hi-IN' };

export function isTtsSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
}

export function getVoicesSafe() {
  if (!isTtsSupported()) return [];
  try {
    return window.speechSynthesis.getVoices() || [];
  } catch {
    return [];
  }
}

/**
 * Picks a voice matching the UI language (preferring localService voices).
 * Returns null if no voice matches `lang` so Hindi is never read by an English voice (§23.3).
 */
export function pickVoiceForLang(voices, lang = 'en') {
  const prefix = lang === 'hi' ? 'hi' : 'en';
  const target = LANG_TAGS[lang] || 'en-IN';
  const matching = (voices || []).filter((v) => String(v.lang || '').toLowerCase().startsWith(prefix));
  if (!matching.length) return null;

  const exactLocal = matching.find((v) => v.localService && v.lang.toLowerCase() === target.toLowerCase());
  if (exactLocal) return exactLocal;
  const anyLocal = matching.find((v) => v.localService);
  if (anyLocal) return anyLocal;
  const exactRemote = matching.find((v) => v.lang.toLowerCase() === target.toLowerCase());
  return exactRemote || matching[0];
}

export function hasVoiceForLanguage(lang = 'en') {
  if (!isTtsSupported()) return false;
  return Boolean(pickVoiceForLang(getVoicesSafe(), lang));
}

export function cancelSpeech() {
  if (!isTtsSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    /* ignore */
  }
}

export function speakText(text, lang = 'en', { onEnd } = {}) {
  if (!isTtsSupported() || !text) return false;
  const voice = pickVoiceForLang(getVoicesSafe(), lang);
  if (!voice) return false;
  try {
    window.speechSynthesis.cancel();
    const utt = new window.SpeechSynthesisUtterance(String(text));
    utt.voice = voice;
    utt.lang = voice.lang || LANG_TAGS[lang] || 'en-IN';
    utt.rate = 0.95;
    if (onEnd) {
      utt.onend = onEnd;
      utt.onerror = onEnd;
    }
    window.speechSynthesis.speak(utt);
    return true;
  } catch {
    return false;
  }
}
