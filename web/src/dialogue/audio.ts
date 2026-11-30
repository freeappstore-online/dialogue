// Prerecorded audio lives at public/audio/zh/<key>.mp3, keyed by who speaks and
// the exact Mandarin text (scripts/generate-audio.py uses the same key).
// Lines contributors' devices generated and the platform verified (dialogue#10) play in
// their place: the same key is the job key in the sets of community-sets.json.
import communitySets from './community-sets.json';

export type Voice = 'them' | 'you';

export function audioKey(voice: Voice, zh: string): string {
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(`${voice}:${zh}`)) {
    h ^= byte;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export const audioPath = (voice: Voice, zh: string) => `audio/zh/${audioKey(voice, zh)}.mp3`;

const MANIFEST = 'https://api.freeappstore.online/v1/apps/dialogue/generation/sets';

/** Accepted community audio by job key, from the sets' public manifests (`{artifacts: [{key, url}]}`). */
export function communityUrls(manifests: unknown[]): Map<string, string> {
  const urls = new Map<string, string>();
  for (const m of manifests) {
    const artifacts = (m as { artifacts?: unknown } | null)?.artifacts;
    if (!Array.isArray(artifacts)) continue;
    for (const a of artifacts as { key?: unknown; url?: unknown }[]) {
      if (typeof a?.key === 'string' && typeof a.url === 'string') urls.set(a.key, a.url);
    }
  }
  return urls;
}

// Fetched once per visit. Until it arrives, or when it can't (offline), the bundled MP3s play.
let community = new Map<string, string>();
void Promise.all(Object.values(communitySets as Record<string, string>).map(set =>
  fetch(`${MANIFEST}/${set}/manifest`).then(r => (r.ok ? r.json() : null)).catch(() => null),
)).then(manifests => { community = communityUrls(manifests); });

// One shared element for every line. iOS Safari lets an element start playing without a tap only
// after it has played during one, and lines after Send start from an effect, not the tap itself.
let shared: HTMLAudioElement | null = null;
const element = () => (shared ??= new Audio());
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
let unlocked = false;

/** Play silence on the shared element during the user's first tap or key press, so later lines may autoplay. */
export function unlockAudio(): void {
  if (unlocked) return;
  unlocked = true;
  const el = element();
  if (el.src) return; // a line already played from a tap
  el.src = SILENCE;
  // Only a refusal re-arms the unlock; an abort means a real line took the element over.
  el.play()?.catch((e: unknown) => { if (e instanceof DOMException && e.name === 'NotAllowedError') unlocked = false; });
}
if (typeof document !== 'undefined') {
  for (const type of ['pointerdown', 'keydown'] as const) document.addEventListener(type, unlockAudio, { capture: true, once: true });
}

let current: { abort: AbortController; done: () => void } | null = null;

/** Stop the playing line. Its playLine promise resolves, as if it had ended. */
export function stopAudio(): void {
  const playing = current;
  current = null;
  if (!playing) return;
  element().pause();
  if (canSpeakText()) speechSynthesis.cancel();
  playing.abort.abort();
  playing.done();
}

type Clip = { primary: string; fallback: string };

/**
 * Play one line; resolves when it ends or is stopped. Only one line plays at a time.
 * Community audio that fails to load (offline, withdrawn) falls back to the bundled MP3.
 */
export function playLine(voice: Voice, zh: string, rate = 1): Promise<void> {
  const bundled = import.meta.env.BASE_URL + audioPath(voice, zh);
  return playClips([{ primary: community.get(audioKey(voice, zh)) ?? bundled, fallback: bundled }], rate, 0);
}

export const wordPath = (voice: Voice, word: string) => `audio/words/${audioKey(voice, word)}.mp3`;

/** Play a line word by word with `gapMs` of silence between words (#13); rejects if a word clip is missing. */
export function playWords(voice: Voice, words: string[], rate = 1, gapMs = 0): Promise<void> {
  return playClips(words.map(w => { const src = import.meta.env.BASE_URL + wordPath(voice, w); return { primary: src, fallback: src }; }), rate, gapMs);
}

function playClips(clips: Clip[], rate: number, gapMs: number): Promise<void> {
  stopAudio();
  const player = element();
  const abort = new AbortController();
  let index = 0;
  let src = '';
  return new Promise((resolve, reject) => {
    const entry = { abort, done: () => resolve() };
    current = entry;
    const finish = (fn: () => void) => { if (current === entry) current = null; abort.abort(); fn(); };
    const start = (from: string) => {
      src = from;
      player.src = from;
      player.defaultPlaybackRate = rate; // a new source resets playbackRate to this
      player.playbackRate = rate;
      player.preservesPitch = true;
      player.play().catch(e => failed(from, e));
    };
    // The error event and play()'s rejection both report a failed source: act once per source
    const failed = (from: string, e: unknown) => {
      if (current !== entry || from !== src) return;
      if (src === clips[index].fallback) return finish(() => reject(e));
      start(clips[index].fallback);
    };
    const next = () => {
      if (++index >= clips.length) return finish(resolve);
      const timer = window.setTimeout(() => { if (current === entry) start(clips[index].primary); }, gapMs);
      abort.signal.addEventListener('abort', () => window.clearTimeout(timer));
    };
    // Listeners end with this playback, so the shared element never reports to an old one
    player.addEventListener('ended', () => next(), { signal: abort.signal });
    player.addEventListener('error', () => failed(src, new Error('Audio unavailable')), { signal: abort.signal });
    start(clips[0].primary);
  });
}

/** Typed Mandarin has no recording: the device's own Mandarin voice reads it, where there is one. */
export const canSpeakText = () => typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';

export function speakText(text: string, rate = 1): Promise<void> {
  stopAudio();
  if (!canSpeakText()) return Promise.reject(new Error('No device voice'));
  return new Promise((resolve, reject) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-CN';
    u.rate = rate;
    const entry = { abort: new AbortController(), done: () => { speechSynthesis.cancel(); resolve(); } };
    current = entry;
    u.onend = () => { if (current === entry) current = null; resolve(); };
    u.onerror = e => { if (current === entry) current = null; if (e.error === 'interrupted' || e.error === 'canceled') resolve(); else reject(new Error(e.error)); };
    speechSynthesis.speak(u);
  });
}
