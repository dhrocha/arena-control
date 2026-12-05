import type {
  EffectPayload,
  PeladaSession,
  SponsorCarouselItem,
} from "../../shared/types/index.ts";
import { buildPriorityPlaylist, sponsorsForSlot } from "../../shared/sponsors/playlist.ts";
import type { ArenaDatabase } from "../db/database.ts";
import { eventBus } from "./EventBus.ts";

const AD_INTERVAL_MS = 60_000;
const AD_DURATION_MS = 10_000;
/** Rotate sponsor shown on lobby / pause / between_games (images). */
const IDLE_SPONSOR_ROTATE_MS = 60_000;
/** Safety timeout when idle/ad item is a video (Arena reports real end). */
const VIDEO_FALLBACK_MS = 5 * 60_000;
const DEFAULT_GAME_DURATION_SEC = 5 * 60;
const DEFAULT_TEAM1_COLOR = "#1e88e5";
const DEFAULT_TEAM2_COLOR = "#e53935";
const TICK_MS = 250;

export class PeladaEngine {
  private session: PeladaSession | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private peladaControllerId: string | null = null;
  /** Accumulated playing ms in current game (updated on pause / finish). */
  private playedMsTotal = 0;
  private lastAdIndex = 0;
  /** Playlist for lobby/pause/between sponsor rotation. */
  private idlePlaylist: SponsorCarouselItem[] = [];
  private idlePlaylistIndex = 0;
  private idleSponsorSince = 0;
  /** Sequential playlist for in-game 60s ads. */
  private adPlaylist: SponsorCarouselItem[] = [];
  private adPlaylistIndex = 0;

  constructor(
    private readonly db: ArenaDatabase,
    private readonly hooks: {
      hasActiveMatch: () => boolean;
      onSessionEnded: () => void;
      onSessionStarted: () => void;
    }
  ) {}

  getSession(): PeladaSession | null {
    return this.session ? this.snapshotSession() : null;
  }

  getPeladaControllerId(): string | null {
    return this.peladaControllerId;
  }

  setPeladaControllerId(id: string | null): void {
    this.peladaControllerId = id;
  }

  canControlPelada(clientId: string, role: string): boolean {
    if (role === "admin") return true;
    if (role !== "pelada") return false;
    if (!this.peladaControllerId) {
      this.peladaControllerId = clientId;
      return true;
    }
    return this.peladaControllerId === clientId;
  }

  claimPeladaControl(clientId: string): void {
    this.peladaControllerId = clientId;
    eventBus.emit("STATE_CHANGED", null);
  }

  startSession(bookingId: string): PeladaSession {
    if (this.session && this.session.phase !== "expired") {
      throw new Error("Já existe uma pelada ativa");
    }
    if (this.hooks.hasActiveMatch()) {
      throw new Error("Finalize a partida Game Day antes de iniciar uma pelada");
    }

    const booking = this.db.getPeladaBooking(bookingId);
    if (!booking) throw new Error("Pelada não encontrada");
    if (booking.status !== "scheduled") {
      throw new Error("Só é possível iniciar peladas agendadas");
    }

    const active = this.db.getActivePeladaBooking();
    if (active && active.id !== bookingId) {
      throw new Error("Já existe outra pelada ativa");
    }

    const now = Date.now();
    const sessionEndsAt = now + booking.durationMinutes * 60_000;
    this.db.updatePeladaBooking(bookingId, {
      status: "active",
      sessionStartedAt: now,
      sessionEndsAt,
    });

    this.playedMsTotal = 0;
    this.lastAdIndex = 0;
    this.adPlaylist = [];
    this.adPlaylistIndex = 0;
    this.session = {
      bookingId,
      sport: booking.sport,
      sessionEndsAt,
      phase: "lobby",
      gameDurationSec: DEFAULT_GAME_DURATION_SEC,
      team1Color: DEFAULT_TEAM1_COLOR,
      team2Color: DEFAULT_TEAM2_COLOR,
      team1Score: 0,
      team2Score: 0,
      gameRemainingMs: DEFAULT_GAME_DURATION_SEC * 1000,
      gameStartedAt: null,
      playedSinceAdMs: 0,
      ad: null,
      masterSponsorId: null,
      masterSponsorImageUrl: null,
    };
    this.startIdleSponsorRotation();

    this.ensureTick();
    this.hooks.onSessionStarted();
    eventBus.emit("STATE_CHANGED", null);
    return this.snapshotSession()!;
  }

  stopSession(markFinished = true): void {
    if (!this.session) return;
    const bookingId = this.session.bookingId;
    if (markFinished) {
      this.db.updatePeladaBooking(bookingId, {
        status: "finished",
        sessionEndsAt: Date.now(),
      });
    }
    this.clearTick();
    this.session = null;
    this.playedMsTotal = 0;
    this.lastAdIndex = 0;
    this.idlePlaylist = [];
    this.idlePlaylistIndex = 0;
    this.idleSponsorSince = 0;
    this.adPlaylist = [];
    this.adPlaylistIndex = 0;
    this.hooks.onSessionEnded();
    eventBus.emit("STATE_CHANGED", null);
  }

  configure(input: { gameDurationSec: number; team1Color: string; team2Color: string }): void {
    const session = this.requireLiveSession();
    if (session.phase === "playing") {
      throw new Error("Pause ou finalize o jogo antes de reconfigurar");
    }
    const gameDurationSec = Math.max(30, Math.min(60 * 60, Math.floor(input.gameDurationSec)));
    session.gameDurationSec = gameDurationSec;
    session.team1Color = input.team1Color || DEFAULT_TEAM1_COLOR;
    session.team2Color = input.team2Color || DEFAULT_TEAM2_COLOR;
    if (session.phase === "lobby" || session.phase === "between_games") {
      session.gameRemainingMs = gameDurationSec * 1000;
    }
    this.startIdleSponsorRotation();
    eventBus.emit("STATE_CHANGED", null);
  }

  startGame(): void {
    const session = this.requireLiveSession();
    this.assertSessionNotExpired();
    if (session.phase === "playing") return;

    if (session.phase === "lobby" || session.phase === "between_games") {
      session.team1Score = 0;
      session.team2Score = 0;
      session.gameRemainingMs = session.gameDurationSec * 1000;
      session.ad = null;
      this.playedMsTotal = 0;
      this.lastAdIndex = 0;
      this.adPlaylist = [];
      this.adPlaylistIndex = 0;
    }

    session.phase = "playing";
    session.gameStartedAt = Date.now();
    session.masterSponsorId = null;
    session.masterSponsorImageUrl = null;
    this.ensureTick();
    eventBus.emit("STATE_CHANGED", null);
  }

  pauseGame(): void {
    const session = this.requireLiveSession();
    if (session.phase !== "playing") return;
    this.freezePlayingClock(session);
    session.phase = "paused";
    session.gameStartedAt = null;
    session.ad = null;
    this.startIdleSponsorRotation();
    eventBus.emit("STATE_CHANGED", null);
  }

  resumeGame(): void {
    const session = this.requireLiveSession();
    this.assertSessionNotExpired();
    if (session.phase !== "paused") {
      throw new Error("Só é possível retomar com a pelada pausada");
    }
    session.phase = "playing";
    session.gameStartedAt = Date.now();
    session.masterSponsorId = null;
    session.masterSponsorImageUrl = null;
    this.ensureTick();
    eventBus.emit("STATE_CHANGED", null);
  }

  finishGame(playBuzzer = false): void {
    const session = this.requireLiveSession();
    if (session.phase === "lobby" || session.phase === "between_games") return;

    if (session.phase === "playing") {
      this.freezePlayingClock(session);
    }

    session.phase = "between_games";
    session.gameStartedAt = null;
    session.ad = null;
    session.team1Score = 0;
    session.team2Score = 0;
    session.gameRemainingMs = session.gameDurationSec * 1000;
    session.playedSinceAdMs = 0;
    this.playedMsTotal = 0;
    this.lastAdIndex = 0;
    this.adPlaylist = [];
    this.adPlaylistIndex = 0;
    this.startIdleSponsorRotation();

    if (playBuzzer) {
      this.emitBuzzer();
    }
    eventBus.emit("STATE_CHANGED", null);
  }

  adjustScore(team: 1 | 2, delta: 1 | -1): void {
    const session = this.requireLiveSession();
    if (session.phase !== "playing" && session.phase !== "paused") {
      throw new Error("Placar só durante o jogo");
    }
    if (team === 1) {
      session.team1Score = Math.max(0, session.team1Score + delta);
    } else {
      session.team2Score = Math.max(0, session.team2Score + delta);
    }
    eventBus.emit("STATE_CHANGED", null);
  }

  getGameRemainingMs(now = Date.now()): number {
    if (!this.session) return 0;
    if (this.session.phase === "playing" && this.session.gameStartedAt != null) {
      return Math.max(0, this.session.gameRemainingMs - (now - this.session.gameStartedAt));
    }
    return Math.max(0, this.session.gameRemainingMs);
  }

  private getPlayedMs(now = Date.now()): number {
    if (!this.session) return 0;
    if (this.session.phase === "playing" && this.session.gameStartedAt != null) {
      return this.playedMsTotal + (now - this.session.gameStartedAt);
    }
    return this.playedMsTotal;
  }

  private snapshotSession(): PeladaSession | null {
    if (!this.session) return null;
    const played = this.getPlayedMs();
    return {
      ...this.session,
      // gameRemainingMs stays frozen at gameStartedAt; clients subtract elapsed
      playedSinceAdMs: played % AD_INTERVAL_MS,
    };
  }

  private requireLiveSession(): PeladaSession {
    if (!this.session || this.session.phase === "expired") {
      throw new Error("Nenhuma pelada ativa");
    }
    return this.session;
  }

  private assertSessionNotExpired(): void {
    if (!this.session) return;
    if (Date.now() >= this.session.sessionEndsAt) {
      this.expireSession();
      throw new Error("Tempo da pelada esgotado");
    }
  }

  private freezePlayingClock(session: PeladaSession): void {
    if (session.phase !== "playing" || session.gameStartedAt == null) return;
    const now = Date.now();
    const elapsed = now - session.gameStartedAt;
    session.gameRemainingMs = Math.max(0, session.gameRemainingMs - elapsed);
    this.playedMsTotal += elapsed;
    session.gameStartedAt = null;
  }

  private ensureTick(): void {
    if (this.tickTimer) return;
    this.tickTimer = setInterval(() => this.tick(), TICK_MS);
  }

  private clearTick(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private tick(): void {
    if (!this.session) {
      this.clearTick();
      return;
    }

    const now = Date.now();

    if (now >= this.session.sessionEndsAt) {
      this.expireSession();
      return;
    }

    if (this.session.ad && now >= this.session.ad.endsAt) {
      this.session.ad = null;
      eventBus.emit("STATE_CHANGED", null);
    }

    this.advanceIdleSponsorRotation(now);

    if (this.session.phase === "playing" && this.session.gameStartedAt != null) {
      const remaining = this.getGameRemainingMs(now);
      const played = this.getPlayedMs(now);
      const adIndex = Math.floor(played / AD_INTERVAL_MS);

      if (adIndex > this.lastAdIndex && !this.session.ad) {
        this.lastAdIndex = adIndex;
        const item = this.nextAdItem();
        if (item) {
          const sponsor = this.db.listSponsors().find((s) => s.id === item.sponsorId);
          const duration =
            !item.imageUrl && sponsor?.videoUrl ? VIDEO_FALLBACK_MS : AD_DURATION_MS;
          this.session.ad = {
            sponsorId: item.sponsorId,
            imageUrl: item.imageUrl,
            endsAt: now + duration,
          };
          eventBus.emit("STATE_CHANGED", null);
        }
      }

      if (remaining <= 0) {
        this.finishGame(true);
      }
    }
  }

  private expireSession(): void {
    if (!this.session) return;
    const bookingId = this.session.bookingId;
    this.db.updatePeladaBooking(bookingId, {
      status: "finished",
      sessionEndsAt: Date.now(),
    });
    this.clearTick();
    this.session = null;
    this.playedMsTotal = 0;
    this.lastAdIndex = 0;
    this.idlePlaylist = [];
    this.idlePlaylistIndex = 0;
    this.idleSponsorSince = 0;
    this.adPlaylist = [];
    this.adPlaylistIndex = 0;
    this.hooks.onSessionEnded();
    eventBus.emit("STATE_CHANGED", null);
  }

  private applyIdleItem(item: SponsorCarouselItem | undefined): void {
    if (!this.session) return;
    this.session.masterSponsorId = item?.sponsorId ?? null;
    this.session.masterSponsorImageUrl = item?.imageUrl ?? null;
  }

  private startIdleSponsorRotation(): void {
    if (!this.session) return;
    this.idlePlaylist = this.buildSponsorPlaylist();
    this.idlePlaylistIndex = 0;
    this.idleSponsorSince = Date.now();
    this.applyIdleItem(this.idlePlaylist[0]);
  }

  private advanceIdleSponsorRotation(now: number): void {
    if (!this.session) return;
    const { phase } = this.session;
    if (phase !== "lobby" && phase !== "paused" && phase !== "between_games") return;
    if (this.idlePlaylist.length === 0) {
      this.startIdleSponsorRotation();
      if (this.session.masterSponsorId) eventBus.emit("STATE_CHANGED", null);
      return;
    }
    if (this.idlePlaylist.length === 1) {
      const only = this.idlePlaylist[0]!;
      if (
        this.session.masterSponsorId !== only.sponsorId ||
        this.session.masterSponsorImageUrl !== only.imageUrl
      ) {
        this.applyIdleItem(only);
        eventBus.emit("STATE_CHANGED", null);
      }
      return;
    }
    const currentItem = this.idlePlaylist[this.idlePlaylistIndex];
    const current = currentItem
      ? this.db.listSponsors().find((s) => s.id === currentItem.sponsorId)
      : null;
    const waitMs =
      !currentItem?.imageUrl && current?.videoUrl ? VIDEO_FALLBACK_MS : IDLE_SPONSOR_ROTATE_MS;
    if (now - this.idleSponsorSince < waitMs) return;

    this.stepIdleSponsor(now);
  }

  /** Advance idle/ad when Arena reports video ended. */
  onSponsorMediaEnded(sponsorId: string): void {
    if (!this.session) return;
    if (this.session.ad?.sponsorId === sponsorId && !this.session.ad.imageUrl) {
      this.session.ad = null;
      eventBus.emit("STATE_CHANGED", null);
      return;
    }
    const { phase } = this.session;
    if (phase !== "lobby" && phase !== "paused" && phase !== "between_games") return;
    if (this.session.masterSponsorId !== sponsorId || this.session.masterSponsorImageUrl) return;
    const current = this.db.listSponsors().find((s) => s.id === sponsorId);
    if (!current?.videoUrl) return;
    this.stepIdleSponsor(Date.now());
  }

  private stepIdleSponsor(now: number): void {
    if (!this.session || this.idlePlaylist.length === 0) return;
    this.idlePlaylistIndex = (this.idlePlaylistIndex + 1) % this.idlePlaylist.length;
    this.idleSponsorSince = now;
    this.applyIdleItem(this.idlePlaylist[this.idlePlaylistIndex]);
    eventBus.emit("STATE_CHANGED", null);
  }

  private buildSponsorPlaylist(): SponsorCarouselItem[] {
    const idle = sponsorsForSlot(this.db.listSponsors(), "idle");
    const manual = sponsorsForSlot(this.db.listSponsors(), "manual");
    const all = this.db.listSponsors().filter((s) => s.enabled && s.mediaUrl);
    const pool = idle.length ? idle : manual.length ? manual : all;
    return buildPriorityPlaylist(pool);
  }

  private nextAdItem(): SponsorCarouselItem | null {
    if (this.adPlaylist.length === 0) {
      this.adPlaylist = this.buildSponsorPlaylist();
      this.adPlaylistIndex = 0;
    }
    if (this.adPlaylist.length === 0) return null;
    const item = this.adPlaylist[this.adPlaylistIndex % this.adPlaylist.length]!;
    this.adPlaylistIndex += 1;
    return item;
  }

  private emitBuzzer(): void {
    const payload: EffectPayload = {
      effectId: "pelada-buzzer",
      type: "CUSTOM",
      duration: 2500,
      sound: "/audio/match-end.mp3",
      text: null,
      primaryColor: "#0a0e14",
      secondaryColor: "#f5c518",
      startedAt: Date.now(),
      metadata: { peladaBuzzer: true },
    };
    eventBus.emit("EFFECT_TRIGGER", payload);
  }
}
