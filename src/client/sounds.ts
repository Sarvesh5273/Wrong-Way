type Sound = "swap" | "step" | "success" | "failure";

const muteKey = "wrong-way-sound-muted";

function storedMute(): boolean {
  try {
    return localStorage.getItem(muteKey) !== "false";
  } catch {
    return true;
  }
}

let muted = storedMute();
let audio: AudioContext | null = null;

export function isMuted(): boolean {
  return muted;
}

function getAudio(): AudioContext | null {
  if (audio) return audio;
  try {
    const Audio = window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Audio) audio = new Audio();
  } catch {
    return null;
  }
  return audio;
}

export function setMuted(value: boolean): void {
  muted = value;
  try {
    localStorage.setItem(muteKey, String(value));
  } catch {
    // The current session still respects the preference.
  }
  if (!value) {
    const context = getAudio();
    if (context && context.state !== "running") void context.resume().catch(() => {});
  }
}

function tone(
  context: AudioContext,
  start: number,
  length: number,
  from: number,
  to: number,
  volume: number,
  shape: OscillatorType = "sine",
): void {
  const source = context.createOscillator();
  const envelope = context.createGain();
  source.type = shape;
  source.frequency.setValueAtTime(from, start);
  source.frequency.exponentialRampToValueAtTime(to, start + length);
  envelope.gain.setValueAtTime(0.001, start);
  envelope.gain.exponentialRampToValueAtTime(volume, start + 0.008);
  envelope.gain.exponentialRampToValueAtTime(0.001, start + length);
  source.connect(envelope);
  envelope.connect(context.destination);
  source.onended = () => {
    source.disconnect();
    envelope.disconnect();
  };
  source.start(start);
  source.stop(start + length);
}

export function playSound(kind: Sound, delayMs = 0): void {
  if (muted) return;
  const context = getAudio();
  if (!context) return;
  if (context.state !== "running") {
    void context.resume().then(() => {
      if (kind === "swap" && context.state === "running") playSound(kind, delayMs);
    }).catch(() => {});
    return;
  }
  const start = context.currentTime + delayMs / 1000;
  switch (kind) {
    case "swap":
      tone(context, start, 0.06, 490, 260, 0.042, "triangle");
      tone(context, start + 0.035, 0.05, 350, 215, 0.036, "triangle");
      break;
    case "step":
      tone(context, start, 0.045, 130, 61, 0.024, "triangle");
      break;
    case "success":
      tone(context, start, 0.18, 523, 523, 0.044);
      tone(context, start + 0.085, 0.26, 659, 659, 0.042);
      tone(context, start + 0.17, 0.32, 784, 784, 0.038);
      break;
    case "failure":
      tone(context, start, 0.19, 217, 117, 0.045, "triangle");
      tone(context, start + 0.08, 0.14, 144, 102, 0.027);
      break;
  }
}
