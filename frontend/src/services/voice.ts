/**
 * Voice Service & Speech Utilities.
 *
 * Implements:
 * 1. Web Speech API (SpeechRecognition) for voice question input.
 * 2. SpeechSynthesis for natural voice responses.
 * 3. Text cleaning: strips citation tokens like [doc p.N] and Markdown formatting
 *    before speech synthesis, preserving them in the written response.
 * 4. Privacy: this app never records, stores or sends audio to its own server. The browser
 *    turns speech into text, and some browsers send the audio to their own online service to
 *    do so. Some voices for reading aloud are online too.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

/**
 * Cleans Markdown and citation tokens for speech synthesis so the mascot
 * speaks naturally without reciting punctuation, code syntax, or citation markers.
 */
export function cleanTextForSpeech(text: string): string {
  if (!text) return "";

  let cleaned = text;

  // 1. Remove citation markers like [doc p.12], [doc p. 12], [doc p.12-14], [1], [2]
  cleaned = cleaned.replace(/\s*\[doc\s+p\.?\s*\d+(?:-\d+)?\]/gi, "");
  cleaned = cleaned.replace(/\s*\[\d+\]/g, "");

  // 2. Remove fenced code blocks (replace with brief spoken placeholder)
  cleaned = cleaned.replace(/```[\s\S]*?```/g, " code snippet ");

  // 3. Remove inline code backticks `code` -> code
  cleaned = cleaned.replace(/`([^`]+)`/g, "$1");

  // 4. Remove Markdown headers (### Header -> Header)
  cleaned = cleaned.replace(/^#{1,6}\s+/gm, "");

  // 5. Remove bold and italic markers (**text** or *text* or __text__ or _text_)
  cleaned = cleaned.replace(/\*\*([^*]+)\*\*/g, "$1");
  cleaned = cleaned.replace(/\*([^*]+)\*/g, "$1");
  cleaned = cleaned.replace(/__([^_]+)__/g, "$1");
  cleaned = cleaned.replace(/_([^_]+)_/g, "$1");

  // 6. Convert Markdown links [Title](url) -> Title
  cleaned = cleaned.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");

  // 7. Remove blockquotes and list markers (> quote, - item, * item, 1. item)
  cleaned = cleaned.replace(/^>\s+/gm, "");
  cleaned = cleaned.replace(/^[-*+]\s+/gm, "");
  cleaned = cleaned.replace(/^\d+\.\s+/gm, "");

  // 8. Remove raw HTML tags if any slipped through
  cleaned = cleaned.replace(/<[^>]*>/g, "");

  // 9. Normalize whitespace and clean spaces before punctuation
  cleaned = cleaned.replace(/\s+([.,;:!?])/g, "$1");
  cleaned = cleaned.replace(/\s+/g, " ").trim();

  return cleaned;
}

// Words that mark Tamil-English slang written in Latin letters.
const TANGLISH = /\b(da|dei|macha|thambi|vaa|vaanga|panna|pannu|pannalam|padikka|padikanum|solren|sollu|innum|indha|enna|epdi|eppadi|illa|irukku|iruku|seri|romba|konjam|podu|paaru|puriyalaya|purinjudha|nalla)\b/i;

// The browser does not say whether a voice is a man's or a woman's, so this goes by name.
const WOMAN = /Neerja|Pallavi|Heera|Kalpana|Swara|Aria|Jenny|Ava|Emma|Michelle|Zira|Hazel|Susan|Sonia|Libby|Samantha|Veena|\bFemale\b|Google US English|Google हिन्दी/;

/**
 * She always sounds like a woman if the browser has such a voice, with a different one for
 * Tanglish: Indian English, or Hindi where that is missing. Tamil script needs a Tamil voice.
 */
export function pickVoice(text: string, voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const langs = /[\u0B80-\u0BFF]/.test(text) ? ["ta-in"] : TANGLISH.test(text) ? ["en-in", "hi-in", "en"] : ["en-us", "en-gb", "en"];
  const byLang = langs.flatMap((l) => voices.filter((v) => v.lang.replace("_", "-").toLowerCase().startsWith(l)));
  const women = byLang.filter((v) => WOMAN.test(v.name));
  const first = women.filter((v) => v.lang === women[0].lang);
  return first.find((v) => /Natural|Google/.test(v.name)) ?? first[0] ?? byLang[0] ?? voices[0] ?? null;
}

export interface SpeechOptions {
  rate?: number;
  pitch?: number;
  volume?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (err: any) => void;
}

const MUTE_KEY = "voice_muted";
function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === "true";
  } catch {
    return false;
  }
}

export class SpeechService {
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private isMuted = readMuted();
  private muteListeners = new Set<() => void>();

  public isSupported(): boolean {
    return typeof window !== "undefined" && "speechSynthesis" in window;
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    try {
      localStorage.setItem(MUTE_KEY, String(muted));
    } catch {
      // Private browsing: the choice lasts until the page closes.
    }
    if (muted) {
      this.cancel();
    }
    this.muteListeners.forEach((l) => l());
  }

  public subscribeMuted = (listener: () => void): (() => void) => {
    this.muteListeners.add(listener);
    return () => this.muteListeners.delete(listener);
  };

  public getMuted(): boolean {
    return this.isMuted;
  }

  public getCurrentUtterance(): SpeechSynthesisUtterance | null {
    return this.currentUtterance;
  }

  public isSpeaking(): boolean {
    if (!this.isSupported()) return false;
    return window.speechSynthesis.speaking;
  }

  public isPaused(): boolean {
    if (!this.isSupported()) return false;
    return window.speechSynthesis.paused;
  }

  public pause(): void {
    if (this.isSupported() && this.isSpeaking()) {
      window.speechSynthesis.pause();
    }
  }

  public resume(): void {
    if (this.isSupported() && this.isPaused()) {
      window.speechSynthesis.resume();
    }
  }

  public cancel(): void {
    if (this.isSupported()) {
      window.speechSynthesis.cancel();
      this.currentUtterance = null;
    }
  }

  public speak(text: string, options: SpeechOptions = {}): SpeechSynthesisUtterance | null {
    if (!this.isSupported() || this.isMuted) {
      options.onEnd?.();
      return null;
    }

    const cleanedText = cleanTextForSpeech(text);
    if (!cleanedText) {
      options.onEnd?.();
      return null;
    }

    // Cancel any in-flight utterance first to avoid overlap
    this.cancel();

    try {
      const utterance = new SpeechSynthesisUtterance(cleanedText);
      utterance.rate = options.rate ?? 1.0;
      utterance.pitch = options.pitch ?? 1.0;
      utterance.volume = options.volume ?? 1.0;

      const voice = pickVoice(cleanedText, window.speechSynthesis.getVoices());
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      }

      utterance.onstart = () => {
        options.onStart?.();
      };

      utterance.onend = () => {
        this.currentUtterance = null;
        options.onEnd?.();
      };

      utterance.onerror = (e) => {
        this.currentUtterance = null;
        options.onError?.(e);
      };

      this.currentUtterance = utterance;
      window.speechSynthesis.speak(utterance);
      return utterance;
    } catch (err) {
      console.warn("[SpeechService] Speech synthesis error:", err);
      options.onError?.(err);
      return null;
    }
  }
}

export const speechService = new SpeechService();
/** Whether she is muted, the same on every screen. */
export const useMuted = () => useSyncExternalStore(speechService.subscribeMuted, () => speechService.getMuted());
// The first call only starts loading the voices. Without it, her first words use the default voice, often a man's.
if (speechService.isSupported()) window.speechSynthesis.getVoices?.();

/** Languages the microphone can listen for. */
export const VOICE_LANGS = [
  { id: "en-IN", label: "English" },
  { id: "ta-IN", label: "Tamil" },
] as const;
export type VoiceLang = (typeof VOICE_LANGS)[number]["id"];
const LANG_KEY = "voice_input_lang";

function savedLang(): VoiceLang {
  try {
    return localStorage.getItem(LANG_KEY) === "ta-IN" ? "ta-IN" : "en-IN";
  } catch {
    return "en-IN";
  }
}

/**
 * Speech Recognition Hook
 * Provides microphone-driven voice input for the study companion using Web Speech API.
 */
export function useSpeechRecognition() {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [lang, setLangState] = useState<VoiceLang>(savedLang);

  const recognitionRef = useRef<any>(null);
  const isSupported =
    typeof window !== "undefined" &&
    (Boolean((window as any).SpeechRecognition) || Boolean((window as any).webkitSpeechRecognition));

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.onend = null; // stopped for good: a pending language switch must not restart it
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore errors on stopping an already stopped instance
      }
    }
    setIsListening(false);
  }, []);

  const resetTranscript = useCallback(() => {
    // The browser can deliver the last words after stop(); they must not refill a sent box.
    if (recognitionRef.current) recognitionRef.current.onresult = null;
    setTranscript("");
    setError(null);
  }, []);

  const startListening = useCallback(() => {
    if (!isSupported) {
      setError("Speech recognition is not supported in this browser. Please type your message.");
      return;
    }

    // Stop any existing session
    stopListening();
    setError(null);

    try {
      const SpeechRecognitionClass =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      const recognition = new SpeechRecognitionClass();

      recognition.continuous = false;
      recognition.interimResults = true;
      // Read at the start, so a choice made in another question box counts here too.
      const spoken = savedLang();
      setLangState(spoken);
      recognition.lang = spoken;

      recognition.onstart = () => {
        setIsListening(true);
        setError(null);
      };

      recognition.onresult = (event: any) => {
        let currentTranscript = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const item = event.results[i];
          if (item[0]?.transcript) {
            currentTranscript += item[0].transcript;
          }
        }
        setTranscript(currentTranscript);
      };

      recognition.onerror = (event: any) => {
        const errType = event.error;
        if (errType === "not-allowed" || errType === "service-not-allowed") {
          setError("Microphone permission was denied. Please allow microphone access to use voice input.");
        } else if (errType === "no-speech") {
          setError("No speech was detected. Please try speaking again.");
        } else if (errType === "network") {
          setError("Speech recognition network error. Please verify your connection.");
        } else {
          setError(`Speech recognition error (${errType || "unknown"}).`);
        }
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err: any) {
      setError(err?.message || "Could not start speech recognition.");
      setIsListening(false);
    }
  }, [isSupported, stopListening]);

  /** Remembers the language. While listening, starts again in the new one. */
  const setLang = (next: VoiceLang) => {
    setLangState(next);
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {
      // Private browsing: the default is used next time.
    }
    const current = recognitionRef.current;
    if (!isListening || !current) return;
    current.onresult = null;
    current.onerror = null; // stopping on purpose is not an error
    // A browser runs one recognition at a time, so the next starts when this one has ended.
    current.onend = startListening;
    current.abort();
  };

  // Clean up on component unmount
  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null; // so a language switch cannot restart it
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  return {
    isSupported,
    isListening,
    transcript,
    error,
    lang,
    setLang,
    startListening,
    stopListening,
    resetTranscript,
    setTranscript,
  };
}
