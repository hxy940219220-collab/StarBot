import { createSignal } from "solid-js";

export const COMPANION_VOICE_MUTED_STORAGE_KEY = "starbot:companion-voice-muted";

function readInitialMuted(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(COMPANION_VOICE_MUTED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

const [companionVoiceMuted, setMutedSignal] = createSignal<boolean>(readInitialMuted());
const muteListeners = new Set<() => void>();

function notifyMuted(): void {
  for (const listener of muteListeners) {
    try {
      listener();
    } catch {}
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== COMPANION_VOICE_MUTED_STORAGE_KEY) return;
    const muted = event.newValue === "true";
    setMutedSignal(muted);
    if (muted) notifyMuted();
  });
}

export function onCompanionVoiceMuted(listener: () => void): () => void {
  muteListeners.add(listener);
  return () => muteListeners.delete(listener);
}

export function isCompanionVoiceMuted(): boolean {
  return companionVoiceMuted();
}

export function setCompanionVoiceMuted(muted: boolean): void {
  setMutedSignal(muted);
  try {
    window.localStorage.setItem(COMPANION_VOICE_MUTED_STORAGE_KEY, muted ? "true" : "false");
  } catch {}
  if (muted) notifyMuted();
}

export function toggleCompanionVoiceMuted(): boolean {
  const next = !companionVoiceMuted();
  setCompanionVoiceMuted(next);
  return next;
}
