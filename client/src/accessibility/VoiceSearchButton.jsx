import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Info, Mic, MicOff } from 'lucide-react';
import { startSingleShotRecognition } from './speech/stt.js';
import { useSpeechSupport } from './speech/useSpeechSupport.js';
import { VoicePrivacyNotice } from './VoicePrivacyNotice.jsx';
import { MicPermissionHelp } from './MicPermissionHelp.jsx';
import { cn } from '../utils/format.js';

const NOTICE_KEY = 'mks_voice_notice_ack';

function hasAckNotice() {
  try {
    return localStorage.getItem(NOTICE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function VoiceSearchButton({ onTranscript, onFocusInput }) {
  const { t, i18n } = useTranslation('a11y');
  const lang = i18n.language === 'hi' ? 'hi' : 'en';
  const { canListen } = useSpeechSupport(lang);
  const [listening, setListening] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [helpCode, setHelpCode] = useState(null);
  const stopRef = useRef(null);

  useEffect(() => {
    const onHidden = () => {
      if (document.hidden) {
        stopRef.current?.();
        setListening(false);
      }
    };
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      stopRef.current?.();
    };
  }, []);

  if (!canListen) return null;

  const beginListening = () => {
    setListening(true);
    stopRef.current = startSingleShotRecognition({
      lang,
      onInterim: (txt) => onTranscript?.(txt, { final: false }),
      onResult: (txt) => {
        onTranscript?.(txt, { final: true });
        setListening(false);
      },
      onError: (code) => {
        setListening(false);
        if (code && code !== 'aborted') setHelpCode(code);
      },
      onEnd: () => {
        setListening(false);
        stopRef.current = null;
      },
    });
  };

  const handleMicTap = () => {
    if (listening) {
      stopRef.current?.();
      setListening(false);
      return;
    }
    if (!hasAckNotice()) {
      setNoticeOpen(true);
      return;
    }
    beginListening();
  };

  const handleContinue = () => {
    try {
      localStorage.setItem(NOTICE_KEY, 'true');
    } catch {
      /* ignore */
    }
    setNoticeOpen(false);
    beginListening();
  };

  return (
    <>
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => setNoticeOpen(true)}
          aria-label={t('voiceInfo')}
          className="grid h-11 w-11 place-items-center rounded-full text-ink-500 hover:bg-ink-100"
        >
          <Info className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={handleMicTap}
          aria-label={listening ? t('stopVoiceSearch') : t('voiceSearch')}
          aria-pressed={listening}
          className={cn(
            'grid h-11 w-11 place-items-center rounded-full text-brand-700 hover:bg-brand-50',
            listening && 'animate-pulse bg-red-50 text-red-700',
          )}
        >
          {listening ? <MicOff className="h-5 w-5" aria-hidden="true" /> : <Mic className="h-5 w-5" aria-hidden="true" />}
        </button>
      </div>

      <VoicePrivacyNotice
        open={noticeOpen}
        onContinue={handleContinue}
        onClose={() => {
          setNoticeOpen(false);
          onFocusInput?.();
        }}
      />
      <MicPermissionHelp
        open={Boolean(helpCode)}
        errorCode={helpCode}
        onClose={() => {
          setHelpCode(null);
          onFocusInput?.();
        }}
      />
    </>
  );
}
