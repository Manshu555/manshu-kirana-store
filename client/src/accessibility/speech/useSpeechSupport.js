import { useEffect, useState } from 'react';
import { getVoicesSafe, isTtsSupported, pickVoiceForLang } from './tts.js';
import { isSttSupported } from './stt.js';

export function useSpeechSupport(lang = 'en') {
  const [voices, setVoices] = useState(getVoicesSafe);

  useEffect(() => {
    if (!isTtsSupported()) return undefined;
    const update = () => setVoices(getVoicesSafe());
    update();
    window.speechSynthesis.addEventListener?.('voiceschanged', update);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', update);
  }, []);

  return {
    canSpeak: isTtsSupported() && Boolean(pickVoiceForLang(voices, lang)),
    canListen: isSttSupported(),
  };
}
