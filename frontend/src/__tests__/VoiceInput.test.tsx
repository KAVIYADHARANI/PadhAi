import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MicButton, VoiceStatus } from "../components/VoiceInput";
import { useSpeechRecognition } from "../services/voice";

const Box = () => {
  const voice = useSpeechRecognition();
  return <><MicButton voice={voice} /><VoiceStatus voice={voice} /></>;
};

describe("voice input", () => {
  const Original = (window as any).SpeechRecognition;
  let started: any[];
  beforeEach(() => {
    started = [];
    localStorage.removeItem("voice_input_lang");
    (window as any).SpeechRecognition = class {
      start() { started.push(this); (this as any).onstart(); }
      stop() { (this as any).onend?.(); }
      abort() { (this as any).onerror?.({ error: "aborted" }); (this as any).onend?.(); }
    };
  });
  afterEach(() => {
    (window as any).SpeechRecognition = Original;
    localStorage.removeItem("voice_input_lang");
    localStorage.setItem("voice_note_seen", "true");
  });

  it("listens in Indian English, switches to Tamil while listening, and remembers it", () => {
    const first = render(<Box />);
    fireEvent.click(screen.getByRole("button", { name: "Start microphone" }));
    expect(started.map((r) => r.lang)).toEqual(["en-IN"]);
    fireEvent.click(screen.getByRole("button", { name: "Switch to Tamil" }));
    expect(started.map((r) => r.lang)).toEqual(["en-IN", "ta-IN"]);
    expect(screen.getByRole("status")).toHaveTextContent("Listening in Tamil");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    first.unmount();
    expect(started).toHaveLength(2); // closing the box does not start it again

    render(<Box />);
    fireEvent.click(screen.getByRole("button", { name: "Start microphone" }));
    expect(started[2].lang).toBe("ta-IN");
  });

  it("explains where the sound goes before the first use, once", () => {
    localStorage.removeItem("voice_note_seen");
    render(<Box />);
    fireEvent.click(screen.getByRole("button", { name: "Start microphone" }));
    expect(screen.getByRole("dialog", { name: "Before you speak" })).toHaveTextContent(/Some browsers send the sound to their own online service/);
    expect(started).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Tamil" }));
    fireEvent.click(screen.getByRole("button", { name: "Start speaking" }));
    expect(started.map((r) => r.lang)).toEqual(["ta-IN"]);

    fireEvent.click(screen.getByRole("button", { name: "Stop microphone" }));
    fireEvent.click(screen.getByRole("button", { name: "Start microphone" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(started).toHaveLength(2);
  });

  it("shows a denied microphone as an error", () => {
    render(<Box />);
    fireEvent.click(screen.getByRole("button", { name: "Start microphone" }));
    act(() => started[0].onerror({ error: "not-allowed" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Microphone permission was denied");
  });
});
