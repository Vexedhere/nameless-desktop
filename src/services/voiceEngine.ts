interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstanceLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export async function listAudioInputDevices(): Promise<MediaDeviceInfo[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'audioinput');
  } catch {
    return [];
  }
}

export function getAvailableVoices(): SpeechSynthesisVoice[] {
  if (!isSpeechSynthesisSupported()) return [];
  return window.speechSynthesis.getVoices();
}

export class VoiceEngine {
  private recognition: SpeechRecognitionInstanceLike | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private micStream: MediaStream | null = null;
  private rafId: number | null = null;
  private listening = false;
  private speakingQueue: string[] = [];
  private isSpeakingNow = false;
  private shouldKeepListening = false;
  private wakePhraseArmed = false;
  private restartTimer: number | null = null;
  private restartAttempts = 0;

  async startAudioMeter(
    deviceId: string | undefined,
    onLevels: (bands: number[], rms: number) => void,
  ): Promise<void> {
    this.stopAudioMeter();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return;
    }
    const constraints: MediaStreamConstraints = {
      audio: deviceId ? { deviceId: { exact: deviceId } } : true,
    };
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    this.micStream = stream;

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.audioCtx = new AudioCtx();
    const source = this.audioCtx.createMediaStreamSource(stream);
    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 128;
    this.analyser.smoothingTimeConstant = 0.72;
    source.connect(this.analyser);

    const freqData = new Uint8Array(this.analyser.frequencyBinCount);
    const loop = () => {
      if (!this.analyser) return;
      this.analyser.getByteFrequencyData(freqData);
      const bands: number[] = [];
      const bandCount = 24;
      const step = Math.max(1, Math.floor(freqData.length / bandCount));
      let sum = 0;
      for (let i = 0; i < bandCount; i += 1) {
        const val = freqData[i * step] / 255;
        bands.push(val);
        sum += val * val;
      }
      const rms = Math.sqrt(sum / bandCount);
      onLevels(bands, rms);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stopAudioMeter(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
  }

  async startListening(options: {
    deviceId?: string;
    continuous?: boolean;
    wakePhraseEnabled?: boolean;
    wakePhrase?: string;
    language?: string;
    onInterim: (text: string) => void;
    onFinal: (text: string) => void;
    onLevels: (bands: number[], rms: number) => void;
    onError: (message: string) => void;
    onEnd: () => void;
  }): Promise<void> {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      options.onError(
        'Speech recognition is unavailable in this Windows WebView. Check the installed WebView2 Runtime; typing remains available.',
      );
      return;
    }

    this.stopListening();
    this.shouldKeepListening = true;
    this.wakePhraseArmed = false;
    this.restartAttempts = 0;

    try {
      await this.startAudioMeter(options.deviceId, options.onLevels);
    } catch (err) {
      const error = err as DOMException;
      const messages: Record<string, string> = {
        NotAllowedError: 'Microphone permission was denied. Enable microphone access for desktop apps in Windows Settings > Privacy & security > Microphone.',
        NotFoundError: 'No microphone was found. Connect a microphone or select an available input device.',
        NotReadableError: 'The microphone is busy or unavailable. Close apps using it (Teams, Discord, browser tabs) and try again.',
        OverconstrainedError: 'The selected microphone is unavailable. Choose Default microphone in Nameless settings.',
        SecurityError: 'Windows blocked microphone access for this app.',
      };
      this.shouldKeepListening = false;
      options.onError(messages[error?.name] || `Microphone setup failed: ${error?.message || String(err)}`);
      options.onEnd();
      return;
    }

    const wakePhrase = (options.wakePhrase || 'Hey Nameless').trim();
    const normalize = (value: string) =>
      value.toLocaleLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const wakeNormalized = normalize(wakePhrase);
    const keepOpen = Boolean(options.continuous || options.wakePhraseEnabled);

    const createRecognition = () => {
      if (!this.shouldKeepListening) return;
      const rec = new Ctor();
      rec.continuous = keepOpen;
      rec.interimResults = true;
      // Indian English is a better default for this app's primary audience; callers can override it.
      rec.lang = options.language || 'en-IN';

      rec.onstart = () => {
        this.listening = true;
      };

      rec.onresult = (event) => {
        let interimTranscript = '';
        let finalTranscript = '';

        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const transcript = result[0]?.transcript ?? '';
          if (result.isFinal) finalTranscript += transcript;
          else interimTranscript += transcript;
        }

        if (interimTranscript.trim()) {
          options.onInterim(interimTranscript.trim());
        }

        const cleaned = finalTranscript.trim();
        if (!cleaned) return;
        this.restartAttempts = 0;

        if (options.wakePhraseEnabled) {
          const normalizedText = normalize(cleaned);
          const wakeIndex = normalizedText.indexOf(wakeNormalized);
          if (this.wakePhraseArmed && wakeIndex === -1) {
            this.wakePhraseArmed = false;
            options.onFinal(cleaned);
            return;
          }

          if (wakeIndex === -1) {
            options.onInterim(`Waiting for "${wakePhrase}"...`);
            return;
          }

          // Match the phrase in the original transcript so preceding filler words are not lost.
          const escapedPhrase = wakePhrase
            .split(/\s+/)
            .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\          // Use the normalized phrase position to find the command without relying on punctuation.
          const words = cleaned.trim().split(/\s+/);
          const phraseWords = wakePhrase.split(/\s+/).length;
          const commandAfterWake = words.slice(phraseWords).join(' ').replace(/^[,.:;\s-]+/, '').trim();'))
            .join('[\\s,.:;-]+');
          const phraseMatch = new RegExp(escapedPhrase, 'i').exec(cleaned);
          const commandAfterWake = phraseMatch
            ? cleaned.slice(phraseMatch.index + phraseMatch[0].length).replace(/^[,.:;\s-]+/, '').trim()
            : '';
          if (commandAfterWake) {
            this.wakePhraseArmed = false;
            options.onFinal(commandAfterWake);
          } else {
            this.wakePhraseArmed = true;
            options.onInterim('Wake phrase detected — go ahead, I am listening...');
          }
        } else {
          options.onFinal(cleaned);
          if (!keepOpen) {
            this.shouldKeepListening = false;
            try { rec.stop(); } catch { /* already stopped */ }
          }
        }
      };

      rec.onerror = (ev) => {
        if (ev.error === 'aborted') return;
        if (ev.error === 'no-speech') {
          if (!keepOpen) options.onError('I did not hear anything. Check your microphone level and try speaking a little closer.');
          return;
        }
        const friendly: Record<string, string> = {
          'not-allowed': 'Microphone permission denied by Windows. Enable microphone access for desktop apps.',
          'service-not-allowed': 'Windows speech recognition service is blocked or unavailable.',
          'audio-capture': 'No active microphone was detected. Check the selected input device.',
          network: 'Windows speech recognition could not reach its recognition service. Check your internet connection.',
          'language-not-supported': 'The selected speech recognition language is not installed or supported.',
        };
        options.onError(friendly[ev.error] || `Speech recognition error: ${ev.error}`);
        if (['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported'].includes(ev.error)) {
          this.shouldKeepListening = false;
        }
      };

      rec.onend = () => {
        this.listening = false;
        if (this.shouldKeepListening && keepOpen && this.restartAttempts < 3) {
          this.restartAttempts += 1;
          this.restartTimer = window.setTimeout(() => {
            this.restartTimer = null;
            createRecognition();
          }, 350);
          return;
        }
        this.shouldKeepListening = false;
        this.stopAudioMeter();
        if (this.restartAttempts >= 3) {
          options.onError('Speech recognition kept stopping. Check Windows speech recognition and microphone privacy settings, then retry.');
        }
        options.onEnd();
      };

      this.recognition = rec;
      try {
        rec.start();
      } catch (err) {
        this.shouldKeepListening = false;
        this.stopAudioMeter();
        options.onError(err instanceof Error ? err.message : 'Unable to start speech recognition.');
        options.onEnd();
      }
    };

    createRecognition();
  }

  private stopRecognitionOnly(): void {
    this.shouldKeepListening = false;
    this.wakePhraseArmed = false;
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.stop();
      } catch {
        // ignore stop errors
      }
      this.recognition = null;
    }
    this.listening = false;
  }

  stopListening(): void {
    this.stopRecognitionOnly();
    this.stopAudioMeter();
  }

  isListening(): boolean {
    return this.listening;
  }

  speak(
    text: string,
    options: {
      voiceName?: string;
      rate?: number;
      pitch?: number;
      onStart?: () => void;
      onEnd?: () => void;
      onError?: (err: string) => void;
    },
  ): void {
    if (!isSpeechSynthesisSupported()) {
      options.onEnd?.();
      return;
    }
    const clean = text
      .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
      .replace(/[#*_`>]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!clean) {
      options.onEnd?.();
      return;
    }

    // Split into natural sentences for low-latency playback and clean interruption
    const sentences = clean.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [clean];
    this.speakingQueue.push(...sentences.map((s) => s.trim()).filter(Boolean));

    if (!this.isSpeakingNow) {
      this.flushSpeechQueue(options);
    }
  }

  private flushSpeechQueue(options: {
    voiceName?: string;
    rate?: number;
    pitch?: number;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (err: string) => void;
  }): void {
    const next = this.speakingQueue.shift();
    if (!next) {
      this.isSpeakingNow = false;
      options.onEnd?.();
      return;
    }

    if (!this.isSpeakingNow) {
      this.isSpeakingNow = true;
      options.onStart?.();
    }

    const utterance = new SpeechSynthesisUtterance(next);
    const voices = window.speechSynthesis.getVoices();
    if (options.voiceName) {
      const matched = voices.find((v) => v.name === options.voiceName);
      if (matched) utterance.voice = matched;
    }
    utterance.rate = Math.min(Math.max(options.rate ?? 1.0, 0.6), 1.8);
    utterance.pitch = Math.min(Math.max(options.pitch ?? 1.0, 0.7), 1.3);

    utterance.onend = () => {
      this.flushSpeechQueue(options);
    };

    utterance.onerror = (ev) => {
      if (ev.error !== 'interrupted' && ev.error !== 'canceled') {
        options.onError?.(`Text-to-speech error: ${ev.error}`);
      }
      this.speakingQueue = [];
      this.isSpeakingNow = false;
      options.onEnd?.();
    };

    window.speechSynthesis.speak(utterance);
  }

  cancelSpeech(): void {
    this.speakingQueue = [];
    this.isSpeakingNow = false;
    if (isSpeechSynthesisSupported()) {
      window.speechSynthesis.cancel();
    }
  }
}

export const voiceEngine = new VoiceEngine();
