/**
 * Survives Vite HMR so orphaned players from a previous module instance
 * can still be force-stopped.
 */
type ArenaAudioGlobal = typeof globalThis & {
  __arenaLiveAudio?: Set<HTMLAudioElement>;
  __arenaAudioGeneration?: number;
};

const g = globalThis as ArenaAudioGlobal;
const liveAudio: Set<HTMLAudioElement> = g.__arenaLiveAudio ?? new Set();
g.__arenaLiveAudio = liveAudio;

function killElement(audio: HTMLAudioElement): void {
  try {
    audio.pause();
  } catch {
    // ignore
  }
  try {
    audio.volume = 0;
    audio.muted = true;
    audio.currentTime = 0;
    audio.removeAttribute("src");
    audio.src = "";
    audio.load();
  } catch {
    // ignore teardown errors
  }
}

function killAllLive(): void {
  for (const audio of [...liveAudio]) {
    killElement(audio);
  }
  liveAudio.clear();
}

export class AudioManager {
  private sounds = new Map<string, string>();
  private unlocked = false;
  private masterVolume = 0.8;
  private effectsVolume = 1;
  private muted = false;
  private current: HTMLAudioElement | null = null;
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  private get generation(): number {
    return g.__arenaAudioGeneration ?? 0;
  }

  private set generation(value: number) {
    g.__arenaAudioGeneration = value;
  }

  async preload(urls: string[]): Promise<void> {
    await Promise.all(
      urls.map(async (url) => {
        if (this.sounds.has(url)) return;
        const audio = new Audio(url);
        audio.preload = "auto";
        try {
          await new Promise<void>((resolve) => {
            audio.addEventListener("canplaythrough", () => resolve(), { once: true });
            audio.addEventListener("error", () => resolve(), { once: true });
            audio.load();
          });
          this.sounds.set(url, audio.currentSrc || url);
        } catch {
          console.warn("[AudioManager] falha ao carregar", url);
        }
      })
    );
  }

  unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    const silent = new Audio();
    silent.src =
      "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=";
    void silent.play().catch(() => undefined);
  }

  setVolumes(master: number, effects: number): void {
    this.masterVolume = master;
    this.effectsVolume = effects;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.stop();
  }

  /**
   * Play effect audio. Pass null/undefined to stop.
   * When maxDurationMs is set, playback is hard-capped so a longer file
   * (e.g. 4 min) cannot outlive the on-screen art.
   */
  play(url: string | null | undefined, maxDurationMs?: number): void {
    if (!url || this.muted) {
      this.stop();
      return;
    }
    this.unlock();
    this.stop();

    const capMs =
      maxDurationMs != null && Number.isFinite(maxDurationMs) && maxDurationMs > 0
        ? maxDurationMs
        : null;

    try {
      const baseUrl = (this.sounds.get(url) || url).split("#")[0];
      // Media Fragments (#t=start,end) — best-effort native end at cap.
      const src =
        capMs != null ? `${baseUrl}#t=0,${(capMs / 1000).toFixed(3)}` : baseUrl;

      const audio = new Audio();
      audio.preload = "auto";
      audio.volume = Math.max(0, Math.min(1, this.masterVolume * this.effectsVolume));
      audio.src = src;
      liveAudio.add(audio);
      this.current = audio;
      const generation = ++this.generation;
      const startedAt = performance.now();

      void audio
        .play()
        .then(() => {
          if (this.generation !== generation || this.current !== audio) {
            killElement(audio);
            liveAudio.delete(audio);
          }
        })
        .catch((err) => {
          console.warn("[AudioManager] play bloqueado:", err);
        });

      if (capMs != null) {
        const limitSec = capMs / 1000;
        this.pollTimer = setInterval(() => {
          if (this.generation !== generation) {
            this.clearPollTimer();
            return;
          }
          const elapsed = performance.now() - startedAt;
          if (
            elapsed >= capMs ||
            audio.ended ||
            (!audio.paused && audio.currentTime >= limitSec - 0.05)
          ) {
            this.stop();
          }
        }, 50);

        this.stopTimer = setTimeout(() => {
          this.stopTimer = null;
          if (this.generation === generation) this.stop();
        }, capMs);
      }
    } catch (err) {
      console.warn("[AudioManager] erro ao reproduzir:", err);
    }
  }

  stop(): void {
    this.clearStopTimer();
    this.clearPollTimer();
    this.generation += 1;
    this.current = null;
    killAllLive();
  }

  private clearStopTimer(): void {
    if (this.stopTimer) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
  }

  private clearPollTimer(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}

export const audioManager = new AudioManager();
