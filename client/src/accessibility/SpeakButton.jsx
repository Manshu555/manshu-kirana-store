import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Volume2, VolumeX } from 'lucide-react';
import { cancelSpeech, speakText } from './speech/tts.js';
import { useSpeechSupport } from './speech/useSpeechSupport.js';
import { cn } from '../utils/format.js';

/**
 * Optional read-aloud button (ARCHITECTURE.md §23.3).
 * Hidden automatically when Web Speech has no voice for the current language.
 * Never pass address, phone, or payment text to `text`.
 */
export function SpeakButton({ text, className }) {
  const { t, i18n } = useTranslation('a11y');
  const lang = i18n.language === 'hi' ? 'hi' : 'en';
  const { canSpeak } = useSpeechSupport(lang);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => () => cancelSpeech(), []);

  if (!canSpeak || !text) return null;

  const toggle = () => {
    if (speaking) {
      cancelSpeech();
      setSpeaking(false);
      return;
    }
    const ok = speakText(text, lang, { onEnd: () => setSpeaking(false) });
    if (ok) setSpeaking(true);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={speaking ? t('stopSpeaking') : t('speakLabel')}
      aria-pressed={speaking}
      className={cn(
        'inline-grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-ink-200 bg-white text-brand-700 hover:bg-brand-50',
        speaking && 'border-brand-700 bg-brand-50',
        className,
      )}
    >
      {speaking ? <VolumeX className="h-5 w-5" aria-hidden="true" /> : <Volume2 className="h-5 w-5" aria-hidden="true" />}
    </button>
  );
}
