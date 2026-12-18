import type { VoiceLanguageOption } from '../shared/types';

export const VOICE_LANGUAGES: VoiceLanguageOption[] = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'es-ES', label: 'Spanish' },
  { code: 'fr-FR', label: 'French' },
  { code: 'de-DE', label: 'German' },
];

export type VoiceListeningState =
  | 'idle'
  | 'requesting_permission'
  | 'listening'
  | 'unsupported'
  | 'error';

export interface ISpeechToTextProvider {
  readonly id: string;
  isSupported(): boolean;
  startListening(options: {
    lang: string;
    onTranscript: (text: string, isFinal: boolean) => void;
    onStateChange: (state: VoiceListeningState) => void;
    onError: (message: string) => void;
  }): () => void;
}

export interface ITextToSpeechProvider {
  readonly id: string;
  isSupported(): boolean;
  speak(text: string, lang: string): void;
  stop(): void;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

/**
 * Modular Browser Speech Recognition Adapter (Push-to-Talk only, zero continuous background capture).
 * Can be swapped cleanly for Whisper or native OS speech engines via ISpeechToTextProvider.
 */
export class BrowserSpeechToTextProvider implements ISpeechToTextProvider {
  readonly id = 'web_speech_recognition';

  isSupported(): boolean {
    return getSpeechRecognitionCtor() !== null;
  }

  startListening(options: {
    lang: string;
    onTranscript: (text: string, isFinal: boolean) => void;
    onStateChange: (state: VoiceListeningState) => void;
    onError: (message: string) => void;
  }): () => void {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      options.onStateChange('unsupported');
      options.onError(
        'Browser SpeechRecognition is unavailable here. Use the text input box instead.',
      );
      return () => undefined;
    }

    const recognition = new Ctor();
    recognition.lang = options.lang;
    recognition.continuous = false; // Push-to-talk only: stops cleanly after utterance
    recognition.interimResults = true;

    let manuallyStopped = false;
    options.onStateChange('requesting_permission');

    recognition.onstart = () => {
      options.onStateChange('listening');
    };

    recognition.onresult = (event) => {
      let combined = '';
      let finalFlag = false;
      for (let i = 0; i < event.results.length; i += 1) {
        const res = event.results[i];
        combined += res[0]?.transcript ?? '';
        if (res.isFinal) finalFlag = true;
      }
      if (combined.trim()) {
        options.onTranscript(combined.trim(), finalFlag);
      }
    };

    recognition.onerror = (event) => {
      if (manuallyStopped) return;
      const code = event.error || 'unknown';
      const friendly =
        code === 'not-allowed' || code === 'service-not-allowed'
          ? 'Microphone permission was denied. Allow mic access or continue typing.'
          : code === 'no-speech'
            ? 'No speech detected. Try speaking again or type your command.'
            : `Voice recognition error (${code}). Use text input as fallback.`;
      options.onStateChange('error');
      options.onError(friendly);
    };

    recognition.onend = () => {
      if (!manuallyStopped) {
        options.onStateChange('idle');
      }
    };

    try {
      recognition.start();
    } catch (err) {
      options.onStateChange('error');
      options.onError(
        err instanceof Error
          ? err.message
          : 'Unable to start speech recognition.',
      );
    }

    return () => {
      manuallyStopped = true;
      try {
        recognition.stop();
      } catch {
        // Ignore already stopped
      }
      options.onStateChange('idle');
    };
  }
}

export class BrowserTextToSpeechProvider implements ITextToSpeechProvider {
  readonly id = 'web_speech_synthesis';

  isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined'
    );
  }

  speak(text: string, lang: string): void {
    if (!this.isSupported() || !text.trim()) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.slice(0, 1500));
    utterance.lang = lang;
    utterance.rate = 1.0;
    window.speechSynthesis.speak(utterance);
  }

  stop(): void {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }
}

export const defaultSpeechToText: ISpeechToTextProvider =
  new BrowserSpeechToTextProvider();
export const defaultTextToSpeech: ITextToSpeechProvider =
  new BrowserTextToSpeechProvider();
