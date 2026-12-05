import { describe, expect, it, vi } from 'vitest';
import { pickVoiceForLang } from '../src/accessibility/speech/tts.js';
import { startSingleShotRecognition } from '../src/accessibility/speech/stt.js';

describe('Phase 7A — audio assistance safety & language rules', () => {
  it('never picks an English voice for Hindi when no Hindi voice exists', () => {
    const englishOnly = [{ lang: 'en-IN', localService: true, name: 'English India' }];
    expect(pickVoiceForLang(englishOnly, 'hi')).toBeNull();
    expect(pickVoiceForLang(englishOnly, 'en')?.lang).toBe('en-IN');
  });

  it('prefers localService voices over remote voices', () => {
    const voices = [
      { lang: 'hi-IN', localService: false, name: 'Remote Hindi' },
      { lang: 'hi-IN', localService: true, name: 'Local Hindi' },
    ];
    expect(pickVoiceForLang(voices, 'hi')?.name).toBe('Local Hindi');
  });

  it('configures SpeechRecognition as single-shot (continuous=false) without MediaRecorder', () => {
    const startMock = vi.fn();
    const stopMock = vi.fn();
    const abortMock = vi.fn();
    const created = [];
    function FakeRecognition() {
      this.continuous = true;
      this.interimResults = false;
      this.maxAlternatives = 1;
      this.start = startMock;
      this.stop = stopMock;
      this.abort = abortMock;
      created.push(this);
    }
    vi.stubGlobal('window', { SpeechRecognition: FakeRecognition });

    const cancel = startSingleShotRecognition({ lang: 'hi' });
    expect(created).toHaveLength(1);
    expect(created[0].continuous).toBe(false);
    expect(created[0].lang).toBe('hi-IN');
    expect(startMock).toHaveBeenCalledTimes(1);
    cancel();
    expect(abortMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
