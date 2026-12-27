import React, { useState } from "react";
import { Mic, MicOff, Volume2, VolumeX } from "lucide-react";
import { PRODUCT_NAME } from "../brand";
import { speechService, useMuted, useSpeechRecognition, VOICE_LANGS } from "../services/voice";
import { Dialog } from "./ui";

type Voice = ReturnType<typeof useSpeechRecognition>;
const NOTE_KEY = "voice_note_seen";

const noteSeen = () => {
  try {
    return localStorage.getItem(NOTE_KEY) === "true";
  } catch {
    return false;
  }
};

/** Turns her voice on or off everywhere, and is remembered. */
export const MuteButton: React.FC = () => {
  const muted = useMuted();
  const label = muted ? "Unmute voice" : "Mute voice";
  return (
    <button type="button" className="btn px-0 text-muted hover:text-heading" title={label} aria-label={label} onClick={() => speechService.setMuted(!muted)}>
      {muted ? <VolumeX size={20} aria-hidden /> : <Volume2 size={20} aria-hidden />}
    </button>
  );
};

/** The microphone button of every question box. The first use explains where the sound goes. */
export const MicButton: React.FC<{ voice: Voice; disabled?: boolean; onStart?: () => void }> = ({
  voice, disabled, onStart,
}) => {
  const [showNote, setShowNote] = useState(false);
  const start = () => {
    onStart?.();
    voice.startListening();
  };
  const accept = () => {
    try {
      localStorage.setItem(NOTE_KEY, "true");
    } catch {
      // Private browsing: the note shows again next time.
    }
    setShowNote(false);
    start();
  };
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        className={`btn ${voice.isListening ? "!text-error" : ""}`}
        onClick={voice.isListening ? voice.stopListening : () => (noteSeen() || !voice.isSupported ? start() : setShowNote(true))}
        aria-label={voice.isListening ? "Stop microphone" : "Start microphone"}
      >
        {voice.isListening ? <MicOff size={20} aria-hidden /> : <Mic size={20} aria-hidden />}
      </button>
      {showNote && (
        <Dialog label="Before you speak" onClose={() => setShowNote(false)} className="max-w-sm space-y-4">
          <h3 className="text-lg">Before you speak</h3>
          <p>Your browser turns your speech into text. Some browsers send the sound to their own online service to do it. {PRODUCT_NAME} gets only the text, and only when you send it.</p>
          <div role="group" aria-label="Language you will speak" className="grid grid-cols-2 gap-2">
            {VOICE_LANGS.map((l) => (
              <button key={l.id} type="button" aria-pressed={voice.lang === l.id} onClick={() => voice.setLang(l.id)}
                className={`btn border ${voice.lang === l.id ? "border-primary bg-primary-light text-heading" : "border-control-border"}`}>
                {l.label}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-quiet" onClick={() => setShowNote(false)}>Cancel</button>
            <button type="button" className="btn-primary" onClick={accept}>Start speaking</button>
          </div>
        </Dialog>
      )}
    </>
  );
};

/** What the microphone is doing, with the language choice while it listens. */
export const VoiceStatus: React.FC<{ voice: Voice; className?: string }> = ({ voice, className = "" }) => {
  if (voice.error) return <p role="alert" className={`text-sm text-error ${className}`}>{voice.error}</p>;
  if (!voice.isListening) return null;
  const now = VOICE_LANGS.find((l) => l.id === voice.lang)!;
  const other = VOICE_LANGS.find((l) => l.id !== voice.lang)!;
  return (
    <div className={`flex flex-wrap items-center gap-x-3 text-sm text-heading ${className}`}>
      <span role="status">Listening in {now.label}…</span>
      <button type="button" className="font-bold underline" onClick={() => voice.setLang(other.id)}>Switch to {other.label}</button>
    </div>
  );
};
