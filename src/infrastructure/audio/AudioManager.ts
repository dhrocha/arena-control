export class AudioManager {
  private sounds = new Map<string, HTMLAudioElement>();
  private unlocked = false;
  private masterVolume = 0.8;
  private effectsVolume = 1;
  private muted = false;
  private current: HTMLAudioElement | null = null;
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private playGeneration = 0;
  private timeUpdateHandler: ((this: HTMLAudioElement, ev: Event) => void) | null = null;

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
          this.sounds.set(url, audio);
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
   * When maxDurationMs is set, audio is force-stopped at that mark so a longer
   * file cannot outlive the on-screen art (effect duration).
   */
  play(url: string | null | undefined, maxDurationMs?: number): void {
    if (!url || this.muted) {
      this.stop();
      return;
    }
    this.unlock();
    this.stop();

    try {
      // Fresh element per play — avoids cloneNode quirks and leftover buffers.
      const cached = this.sounds.get(url);
      const audio = new Audio(cached?.src || url);
      audio.preload = "auto";
      audio.volume = Math.max(0, Math.min(1, this.masterVolume * this.effectsVolume));
      this.current = audio;
      const generation = ++this.playGeneration;

      void audio.play().catch((err) => {
        console.warn("[AudioManager] play bloqueado:", err);
      });

      if (maxDurationMs != null && maxDurationMs > 0) {
        const limitSec = maxDurationMs / 1000;
        const onTimeUpdate = () => {
          if (this.playGeneration !== generation || this.current !== audio) return;
          if (audio.currentTime >= limitSec) {
            this.stop();
          }
        };
        this.timeUpdateHandler = onTimeUpdate;
        audio.addEventListener("timeupdate", onTimeUpdate);

        this.stopTimer = setTimeout(() => {
          this.stopTimer = null;
          if (this.playGeneration === generation && this.current === audio) {
            this.stop();
          }
        }, maxDurationMs);
      }
    } catch (err) {
      console.warn("[AudioManager] erro ao reproduzir:", err);
    }
  }

  stop(): void {
    this.clearStopTimer();
    const audio = this.current;
    if (audio && this.timeUpdateHandler) {
      audio.removeEventListener("timeupdate", this.timeUpdateHandler);
    }
    this.timeUpdateHandler = null;
    this.playGeneration += 1;
    if (audio) {
      try {
        audio.pause();
        audio.currentTime = 0;
        audio.volume = 0;
      } catch {
        // ignore teardown errors
      }
      this.current = null;
    }
  }

  private clearStopTimer(): void {
    if (this.stopTimer) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
  }
}

export const audioManager = new AudioManager();
