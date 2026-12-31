/** The sound and the device notification for something new. Both are extras: the app never waits for them. */
let audio: AudioContext | null = null;

function wakeAudio() {
  const Ctor = window.AudioContext || (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  try {
    audio = audio || new Ctor();
    if (audio.state !== 'running') void audio.resume().catch(() => {});
  } catch {
    audio = null;
  }
}

/** Browsers only allow sound after the first tap or key press, so the sound is prepared then. */
export function prepareSound(): () => void {
  if (typeof window === 'undefined') return () => {};
  const events = ['pointerdown', 'keydown'] as const;
  events.forEach((e) => window.addEventListener(e, wakeAudio, { passive: true }));
  // Someone who just signed in has already tapped, before this was listening.
  if (navigator.userActivation?.hasBeenActive) wakeAudio();
  return () => events.forEach((e) => window.removeEventListener(e, wakeAudio));
}

/** Two soft notes, a third of a second. Returns false when the browser does not allow sound yet. */
export function playChime(): boolean {
  if (!audio || audio.state !== 'running') return false;
  const t = audio.currentTime;
  [660, 880].forEach((hz, i) => {
    const osc = audio!.createOscillator();
    const vol = audio!.createGain();
    const at = t + i * 0.12;
    osc.type = 'sine';
    osc.frequency.value = hz;
    vol.gain.setValueAtTime(0.0001, at);
    vol.gain.exponentialRampToValueAtTime(0.08, at + 0.02);
    vol.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
    osc.connect(vol).connect(audio!.destination);
    osc.start(at);
    osc.stop(at + 0.24);
  });
  return true;
}

/** Only one open tab plays the sound for the same notification. */
export async function chimeOnce(key: string): Promise<void> {
  if (!navigator.locks) {
    playChime();
    return;
  }
  await navigator.locks
    .request(`evenly-sound:${key}`, { ifAvailable: true }, async (lock) => {
      if (lock && playChime()) await new Promise((r) => setTimeout(r, 3000));
    })
    .catch(() => {});
}

export type DevicePermission = 'granted' | 'denied' | 'default' | 'unsupported';

export function devicePermission(): DevicePermission {
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) return 'unsupported';
  return Notification.permission;
}

export async function askDevicePermission(): Promise<DevicePermission> {
  if (devicePermission() !== 'default') return devicePermission();
  try {
    await Notification.requestPermission();
  } catch {
    // some browsers refuse to ask; the in-app notifications still work
  }
  return devicePermission();
}

/** Shown while Evenly is open in the background. The device decides on sound and Do Not Disturb. */
export async function showOnDevice(text: string, key: string, silent: boolean): Promise<boolean> {
  if (devicePermission() !== 'granted') return false;
  try {
    await navigator.serviceWorker.register('/sw.js');
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification('Evenly · Test Mode', { body: text, tag: key, silent, icon: '/evenly-logo.svg' });
    return true;
  } catch {
    return false;
  }
}
