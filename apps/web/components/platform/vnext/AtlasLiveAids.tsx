"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./AtlasLiveAids.module.css";

type ScreenProps = { active: boolean; onFrame: (jpeg: string | null) => void };
type Capture = {
  stream?: MediaStream;
  video?: HTMLVideoElement;
  timer?: ReturnType<typeof setTimeout>;
};

function jpegFrame(video: HTMLVideoElement, canvas: HTMLCanvasElement): string {
  const scale = Math.min(1, 1280 / video.videoWidth, 800 / video.videoHeight);
  const prefix = "data:image/jpeg;base64,";
  for (const factor of [1, 0.75, 0.5, 0.3]) {
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale * factor));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale * factor));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) break;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const result = canvas.toDataURL("image/jpeg", 0.76);
    if (
      result.startsWith(prefix) &&
      result.length > prefix.length &&
      result.length - prefix.length < 145000
    ) {
      return result.slice(prefix.length);
    }
  }
  throw new Error("frame");
}

export function LiveScreen({ active, onFrame }: ScreenProps) {
  const current = useRef<Capture | null>(null);
  const deliver = useRef(onFrame);
  const lastFrame = useRef(-Infinity);
  const [state, setState] = useState<"idle" | "choosing" | "sharing">("idle");
  const [message, setMessage] = useState("");
  useEffect(() => {
    deliver.current = onFrame;
  }, [onFrame]);

  const stop = useCallback((note = "") => {
    const capture = current.current;
    if (!capture) return;
    current.current = null;
    clearTimeout(capture.timer);
    capture.stream?.getTracks().forEach((track) => track.stop());
    if (capture.video) capture.video.srcObject = null;
    setState("idle");
    setMessage(note);
    deliver.current(null);
  }, []);

  useEffect(() => {
    if (!active) return;
    const leave = () => stop();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      stop();
    };
  }, [active, stop]);

  async function start() {
    if (!active || current.current) return;
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setMessage("Skärmdelning stöds inte här. Prova Brave på datorn.");
      return;
    }
    const capture: Capture = {};
    current.current = capture;
    setMessage("");
    setState("choosing");
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      // A late picker result must not reopen an ended call or replace a new session.
      if (current.current !== capture) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      capture.stream = stream;
      const track = stream.getVideoTracks()[0];
      if (!track || track.readyState !== "live") throw new Error("track");
      track.addEventListener(
        "ended",
        () => {
          if (current.current === capture) stop("Skärmdelningen är avslutad.");
        },
        { once: true },
      );
      const video = document.createElement("video");
      capture.video = video;
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      await video.play();
      if (current.current !== capture) return;
      const canvas = document.createElement("canvas");
      setState("sharing");
      function sample() {
        if (current.current !== capture) return;
        if (track.readyState !== "live")
          return stop("Skärmdelningen är avslutad.");
        try {
          if (
            !track.muted &&
            video.readyState >= 2 &&
            video.videoWidth &&
            video.videoHeight &&
            performance.now() - lastFrame.current >= 2000
          ) {
            const jpeg = jpegFrame(video, canvas);
            lastFrame.current = performance.now();
            deliver.current(jpeg);
          }
          if (current.current === capture)
            capture.timer = setTimeout(sample, 2050);
        } catch {
          stop("Bilden kunde inte delas. Skärmdelningen har stoppats.");
        }
      }
      sample();
    } catch (error) {
      if (current.current !== capture) return;
      stop(
        error instanceof DOMException &&
          ["NotAllowedError", "AbortError"].includes(error.name)
          ? "Ingen skärm delas."
          : "Kunde inte starta skärmdelningen. Välj en annan flik eller ett annat fönster.",
      );
    }
  }

  if (!active) return null;
  return (
    <div
      className={styles.card}
      data-live-aid=""
      role="group"
      aria-label="Skärmdelning"
    >
      {state === "idle" ? (
        <>
          <small>
            Google Gemini får en bild av det du väljer ungefär varannan sekund.
            Dela helst bara en flik och dölj känsliga uppgifter.
          </small>
          <button type="button" className={styles.action} onClick={start}>
            Dela skärm med Gemini
          </button>
        </>
      ) : (
        <>
          <strong role="status">
            {state === "sharing"
              ? "Du delar bild med Google Gemini"
              : "Välj vad du vill dela i webbläsaren"}
          </strong>
          <button
            type="button"
            className={styles.stop}
            onClick={() => stop("Ingen skärm delas.")}
          >
            {state === "sharing" ? "Sluta dela skärmen" : "Avbryt skärmdelning"}
          </button>
        </>
      )}
      {message && <small role="status">{message}</small>}
    </div>
  );
}

type Draft = { subject: string; body: string };

function encodeField(value: string) {
  return encodeURIComponent(value.replace(/[\uD800-\uDFFF]/gu, "\uFFFD"));
}

// Deliberately limited to known editors. Omnira also has textareas for API keys and code.
function fieldName(field: HTMLTextAreaElement): string | null {
  if (
    !field.isConnected ||
    !field.closest("main[data-ui-generation]") ||
    field.closest(
      '[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"],[aria-readonly="true"],[data-live-aid]',
    ) ||
    field.matches(":disabled,:read-only") ||
    field.autocomplete ||
    field.name ||
    !field.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true })
  )
    return null;
  const rect = field.getBoundingClientRect();
  if (
    !rect.width ||
    !rect.height ||
    rect.right <= 0 ||
    rect.bottom <= 0 ||
    rect.left >= window.innerWidth ||
    rect.top >= window.innerHeight
  )
    return null;
  if (field.id === "atlas-chat-composer" || field.id === "atlas-chat-launcher")
    return "Atlas-chatten";
  if (
    field.id.startsWith("caption-") &&
    field.closest('section[aria-label="Redigera utkastet"]')
  )
    return "Bildtext";
  if (field.id) return null;
  if (
    field.getAttribute("aria-label") === "Meddelande till Atlas" &&
    field.getAttribute("aria-describedby") === "atlas-composer-hint"
  )
    return "Meddelande till Atlas";
  if (
    field.placeholder ===
    "Skriv ett meddelande… (Enter för att skicka, Shift+Enter för ny rad)"
  )
    return "Chattmeddelande";
  if (
    field.placeholder.startsWith(
      "Klistra in hela artikeltexten, eller skriv en beskrivning av nyheten.",
    )
  )
    return "Artikel / nyhet";
  return null;
}

type Destination = {
  field: HTMLTextAreaElement;
  name: string;
  url: string;
  before: string;
  offset: number;
};

function insertBody(destination: Destination, body: string) {
  const { field, name, url, before, offset } = destination;
  if (
    location.href !== url ||
    fieldName(field) !== name ||
    field.value !== before
  )
    return false;
  const result = before.slice(0, offset) + body + before.slice(offset);
  const set = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )?.set;
  if (!set || (field.maxLength >= 0 && result.length > field.maxLength))
    return false;
  set.call(field, result);
  field.setSelectionRange(offset + body.length, offset + body.length);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  return field.value === result;
}

export function LiveDraft({
  draft,
  onDismiss,
}: {
  draft: Draft;
  onDismiss: () => void;
}) {
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const [notice, setNotice] = useState("");
  const [choice, setChoice] = useState<"picking" | Destination | null>(null);
  useEffect(() => {
    if (choice !== "picking") return;
    const select = (event: MouseEvent) => {
      if (
        !event.isTrusted ||
        !(event.target instanceof HTMLTextAreaElement) ||
        event.target.closest("[data-live-aid]")
      )
        return;
      const field = event.target;
      const name = fieldName(field);
      if (!name) {
        setNotice(
          "Det fältet stöds inte. Välj ett skrivfält i chatten, en bildtext eller en artikel.",
        );
        return;
      }
      setChoice({
        field,
        name,
        url: location.href,
        before: field.value,
        offset: field.selectionEnd,
      });
      setNotice("");
    };
    const timer = setTimeout(() => setChoice(null), 30000);
    document.addEventListener("click", select, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("click", select, true);
    };
  }, [choice]);

  useEffect(() => {
    setChoice(null);
    setSubject(draft.subject);
    setBody(draft.body);
    setNotice("");
  }, [draft.subject, draft.body]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(
        subject ? subject + "\n\n" + body : body,
      );
      setNotice("Utkastet är kopierat.");
    } catch {
      setNotice("Kopiera texten manuellt genom att markera den i fälten.");
    }
  }

  // User-initiated compose only. No address, extra headers, markup or send capability.
  const title = subject.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ");
  const text = body.replace(/\r\n?|\n/g, "\r\n");
  const mailto =
    "mailto:?subject=" + encodeField(title) + "&body=" + encodeField(text);
  return (
    <div
      className={styles.card}
      data-live-aid=""
      role="group"
      aria-label="Mejlutkast"
    >
      <div className={styles.row}>
        <strong>Mejlutkast</strong>
        <button type="button" className={styles.dismiss} onClick={onDismiss}>
          Stäng utkast
        </button>
      </div>
      <label className={styles.field}>
        Ämne
        <input
          type="text"
          autoComplete="off"
          value={subject}
          onChange={(e) => {
            setSubject(e.target.value);
            setNotice("");
          }}
        />
      </label>
      <label className={styles.field}>
        Meddelande
        <textarea
          rows={5}
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
            setChoice(null);
            setNotice("");
          }}
        />
      </label>
      <small>Du väljer mottagare och skickar själv i mejlappen.</small>
      <div className={styles.row}>
        <button type="button" className={styles.action} onClick={copy}>
          Kopiera
        </button>
        <a
          className={styles.action}
          href={mailto}
          target="_blank"
          rel="noopener noreferrer"
        >
          Öppna i mejlapp
        </a>
      </div>
      {!choice ? (
        <button
          type="button"
          className={styles.action}
          disabled={!body.trim()}
          onClick={() => {
            setNotice("");
            setChoice("picking");
          }}
        >
          Fyll i fält
        </button>
      ) : (
        <>
          <small role="status">
            {choice === "picking"
              ? "Klicka inom 30 sekunder där du vill lägga in mejltexten i Omnira. Välj en chatt, bildtext eller artikel."
              : "Infoga mejltexten i ”" +
                choice.name +
                "” vid markören? Inget skickas."}
          </small>
          <div className={styles.row}>
            {choice !== "picking" && (
              <button
                type="button"
                className={styles.action}
                onClick={(event) => {
                  if (!event.isTrusted) return;
                  setChoice(null);
                  setNotice(
                    insertBody(choice, body)
                      ? "Texten är infogad. Inget har skickats."
                      : "Fältet har ändrats eller texten får inte plats. Välj igen eller kopiera texten.",
                  );
                }}
              >
                Infoga text
              </button>
            )}
            <button
              type="button"
              className={styles.dismiss}
              onClick={() => {
                setChoice(null);
                setNotice("");
              }}
            >
              Avbryt
            </button>
          </div>
        </>
      )}
      {notice && <small role="status">{notice}</small>}
    </div>
  );
}
