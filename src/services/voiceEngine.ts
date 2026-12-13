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
    onInterim: (text: string) => void;
    onFinal: (text: string) => void;
    onLevels: (bands: number[], rms: number) => void;
    onError: (message: string) => void;
    onEnd: () => void;
  }): Promise<void> {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      options.onError(
        'Speech recognition is not supported by this browser engine. Use Microsoft Edge/WebView2 (Windows) or Chrome, or type directly below.',
      );
      return;
    }

    // Request real microphone access first so waveform meter and permissions are verified
    try {
      await this.startAudioMeter(options.deviceId, options.onLevels);
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow microphone access in browser or Windows Privacy Settings.'
          : 'Unable to access microphone input device.';
      options.onError(msg);
      return;
    }

    this.stopRecognitionOnly();
    const rec = new Ctor();
    rec.continuous = Boolean(options.continuous || options.wakePhraseEnabled);
    rec.interimResults = true;
    rec.lang = 'en-US';

    const wakeNormalized = (options.wakePhrase || 'hey nameless').trim().toLowerCase();

    rec.onstart = () => {
      this.listening = true;
    };

    rec.onresult = (event) => {
      let interimTranscript = '';
      let finalTranscript = '';

      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const text = result[0]?.transcript ?? '';
        if (result.isFinal) {
          finalTranscript += text;
        } else {
          interimTranscript += text;
        }
      }

      if (interimTranscript.trim()) {
        options.onInterim(interimTranscript.trim());
      }

      if (finalTranscript.trim()) {
        const cleaned = finalTranscript.trim();
        if (options.wakePhraseEnabled) {
          const lower = cleaned.toLowerCase();
          const wakeIdx = lower.indexOf(wakeNormalized);
          if (wakeIdx === -1) {
            options.onInterim(`Listening for "${options.wakePhrase || 'Hey Nameless'}"...`);
            return;
          }
          const commandAfterWake = cleaned.slice(wakeIdx + wakeNormalized.length).replace(/^[,:\s]+/, '').trim();
          if (commandAfterWake) {
            options.onFinal(commandAfterWake);
          } else {
            options.onInterim('Wake phrase detected — speak your request...');
          }
        } else {
          options.onFinal(cleaned);
        }
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === 'no-speech' || ev.error === 'aborted') {
        return;
      }
      const friendly: Record<string, string> = {
        'not-allowed': 'Microphone permission denied.',
        'audio-capture': 'No active microphone was detected.',
        network: 'Speech recognition service requires network connectivity in this engine.',
      };
      options.onError(friendly[ev.error] || `Speech recognition error: ${ev.error}`);
    };

    rec.onend = () => {
      this.listening = false;
      this.stopAudioMeter();
      options.onEnd();
    };

    this.recognition = rec;
    try {
      rec.start();
    } catch (err) {
      this.stopAudioMeter();
      options.onError(err instanceof Error ? err.message : 'Unable to start speech recognition.');
    }
  }

  private stopRecognitionOnly(): void {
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
