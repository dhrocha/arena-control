import { useEffect, useRef, useState } from "react";
import {
  formatCountdownMs,
  getPeladaGameRemainingMs,
  getPeladaSessionRemainingMs,
} from "@shared/pelada/clock";
import { useArenaSocket } from "../../hooks/useArenaSocket";
import { Scoreboard } from "../../components/scoreboard/Scoreboard";
import { VolleyballScoreboard } from "../../components/scoreboard/VolleyballScoreboard";
import {
  PeladaAdOverlay,
  PeladaScoreboard,
} from "../../components/scoreboard/PeladaScoreboard";
import { EffectLayer } from "../../components/effects/EffectLayer";
import {
  HorizontalSponsorLayout,
  useLocalClock,
} from "../../components/sponsors/HorizontalSponsorLayout";
import { TimeoutSponsorSplit } from "../../components/sponsors/TimeoutSponsorSplit";
import { SponsorMedia } from "../../components/sponsors/SponsorMedia";
import { audioManager } from "../../infrastructure/audio/AudioManager";
import { useCountdownEndsAt } from "../../hooks/useCountdownEndsAt";
import "./arena.css";

const AUDIO_URLS = [
  "/audio/goal.mp3",
  "/audio/match-start.mp3",
  "/audio/europa-league-intro.mp3",
  "/audio/countdown.mp3",
  "/audio/halftime.mp3",
  "/audio/match-end.mp3",
  "/audio/mvp.mp3",
  "/audio/card.mp3",
  "/audio/penalty.mp3",
  "/audio/volleyball-point.mp3",
  "/audio/volleyball-set-point.mp3",
  "/audio/volleyball-deuce.mp3",
  "/audio/volleyball-set-win.mp3",
  "/audio/volleyball-match-point.mp3",
  "/audio/volleyball-timeout.mp3",
  "/audio/volleyball-match-win.mp3",
  "/audio/volleyball-mvp.mp3",
  "/audio/volleyball-set-start.mp3",
  "/audio/volleyball-match-start.mp3",
];

function useNow(tickMs = 250): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), tickMs);
    return () => clearInterval(id);
  }, [tickMs]);
  return now;
}

function isKioskLaunch(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  return params.has("kiosk") || params.get("mode") === "kiosk";
}

export function ArenaPage() {
  const { connected, state, lastEffect, send } = useArenaSocket({ role: "arena" });
  const kiosk = useRef(isKioskLaunch()).current;
  const [ready, setReady] = useState(kiosk);
  const playedKeyRef = useRef<string | null>(null);
  const clock = useLocalClock();
  const now = useNow();

  const reportSponsorVideoEnded = (sponsorId: string) => {
    send({ type: "SPONSOR_VIDEO_ENDED", payload: { sponsorId } });
  };

  useEffect(() => {
    void audioManager.preload(AUDIO_URLS);
  }, []);

  // Kiosk (--kiosk / ?kiosk=1): skip gate and unlock audio without a click.
  useEffect(() => {
    if (!kiosk) return;
    audioManager.unlock();
    setReady(true);
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }, [kiosk]);

  useEffect(() => {
    if (state?.settings) {
      audioManager.setVolumes(state.settings.volumeMaster, state.settings.volumeEffects);
    }
  }, [state?.settings]);

  useEffect(() => {
    if (!ready || state?.overlayVideo) {
      playedKeyRef.current = null;
      audioManager.stop();
      return;
    }
    if (!lastEffect) {
      playedKeyRef.current = null;
      audioManager.stop();
      return;
    }

    const durationMs = Number(lastEffect.duration);
    const startedAt = Number(lastEffect.startedAt);
    // TEAM_INTRO: music spans opening → teams; cap to full track window, not one phase.
    const musicDurationMs = Number(lastEffect.metadata?.musicDurationMs);
    const spanningMusic = Number.isFinite(musicDurationMs) && musicDurationMs > 0;
    const audioCapMs = spanningMusic ? musicDurationMs : durationMs;
    const audioEndsAt = startedAt + audioCapMs;
    const remainingMs = Math.max(0, audioEndsAt - Date.now());
    const key = `${lastEffect.type}-${startedAt}`;

    // Hard-stop only when this effect owns the audio start (has sound).
    // Multi-phase intros keep music across sound:null phases — don't stop on phase end.
    let hardStop: ReturnType<typeof window.setTimeout> | undefined;
    if (lastEffect.sound && Number.isFinite(audioCapMs) && remainingMs > 0) {
      hardStop = window.setTimeout(() => {
        audioManager.stop();
      }, remainingMs + 30);
    }

    if (key !== playedKeyRef.current) {
      playedKeyRef.current = key;
      if (!lastEffect.sound) {
        // Keep current playback (e.g. TEAM_INTRO presented/master/teams after opening).
        return;
      }
      if (!Number.isFinite(audioCapMs) || remainingMs <= 0) {
        audioManager.stop();
      } else {
        audioManager.play(lastEffect.sound, remainingMs);
      }
    }

    return () => {
      if (hardStop != null) window.clearTimeout(hardStop);
    };
  }, [lastEffect, ready, state?.overlayVideo]);

  const match = state?.match ?? null;
  const pelada = state?.peladaSession ?? null;
  const home = match ? state?.teams.find((t) => t.id === match.homeTeamId) : null;
  const away = match ? state?.teams.find((t) => t.id === match.awayTeamId) : null;
  const volley = match?.sport === "VOLLEYBALL" ? match.sportState : null;
  const isTimeout = volley?.status === "TIMEOUT";
  const timeoutLeft = useCountdownEndsAt(isTimeout ? volley?.timeoutEndsAt : null);

  const isMicroPoint = lastEffect?.type === "VOLLEY_POINT";
  const isPeladaBuzzer = Boolean(lastEffect?.metadata?.peladaBuzzer);
  const idleFx = !lastEffect || isMicroPoint || isPeladaBuzzer;
  const arenaView = state?.arenaView ?? "scoreboard";
  const sponsorDisplay = state?.sponsorDisplay ?? null;

  const currentCarouselItem =
    sponsorDisplay && sponsorDisplay.playlist.length
      ? sponsorDisplay.playlist[sponsorDisplay.index]
      : null;
  const currentSponsor = currentCarouselItem
    ? state?.sponsors.find((s) => s.id === currentCarouselItem.sponsorId)
    : null;
  const currentForceImageUrl = currentCarouselItem?.imageUrl ?? null;
  const timeoutSponsor = state?.timeoutSponsorId
    ? state.sponsors.find((s) => s.id === state.timeoutSponsorId)
    : null;

  const peladaAdSponsor = pelada?.ad
    ? state?.sponsors.find((s) => s.id === pelada.ad!.sponsorId)
    : null;
  /** Current rotated sponsor for lobby / pause / between_games (server advances every 60s). */
  const peladaMaster = pelada?.masterSponsorId
    ? state?.sponsors.find((s) => s.id === pelada.masterSponsorId)
    : null;

  const showPelada =
    Boolean(pelada) &&
    idleFx &&
    pelada!.phase !== "expired";

  const showPeladaAd = showPelada && Boolean(pelada?.ad) && pelada!.phase === "playing";
  const showPeladaMaster =
    showPelada &&
    !showPeladaAd &&
    (pelada!.phase === "lobby" ||
      pelada!.phase === "paused" ||
      pelada!.phase === "between_games");
  const showPeladaScoreboard =
    showPelada && !showPeladaAd && !showPeladaMaster && pelada!.phase === "playing";

  const showSponsorCarousel =
    !showPelada &&
    idleFx &&
    arenaView === "sponsor_carousel" &&
    sponsorDisplay &&
    currentSponsor;
  const showTimeoutSplit =
    !showPelada &&
    idleFx &&
    match &&
    isTimeout &&
    arenaView === "scoreboard" &&
    !showSponsorCarousel;
  const showScoreboard =
    !showPelada &&
    idleFx &&
    match &&
    arenaView === "scoreboard" &&
    !isTimeout &&
    !showSponsorCarousel;
  // Legacy name/clock screen only when idle with no sponsor carousel (no idle sponsors configured).
  const showIdle =
    !showPelada &&
    !lastEffect &&
    !showSponsorCarousel &&
    !showTimeoutSplit &&
    arenaView === "idle";

  const timeoutTeam =
    isTimeout && volley?.timeoutTeamId
      ? state?.teams.find((t) => t.id === volley.timeoutTeamId)
      : null;

  const enterFullscreen = async () => {
    audioManager.unlock();
    setReady(true);
    try {
      await document.documentElement.requestFullscreen();
    } catch {
      // fullscreen may be blocked; still unlock audio
    }
  };

  const arenaName = state?.settings.arenaName ?? "ARENA";
  const advertisePhone = state?.settings.advertisePhone ?? "(11) 99999-9999";
  const overlayVideo = state?.overlayVideo ?? null;

  useEffect(() => {
    if (!overlayVideo) return;
    audioManager.unlock();
    audioManager.stop();
  }, [overlayVideo?.id]);

  const halftimeTop = {
    left: "INTERVALO",
    center: currentSponsor
      ? `Apresentado por · ${currentSponsor.name}`
      : "Apresentado por",
    right: clock.time,
  };

  const halftimeBottom = match
    ? {
        left: home?.shortName ?? "CASA",
        center: `${match.homeScore} — ${match.awayScore}`,
        right: away?.shortName ?? "FORA",
      }
    : {
        left: arenaName,
        center: clock.date,
        right: clock.time,
      };

  return (
    <div className="arena-root">
      <div className="arena-bg" />
      {!ready && (
        <div className="arena-gate">
          <h1>ARENA SCREEN</h1>
          <p>{arenaName}</p>
          <button className="btn-primary btn-lg" type="button" onClick={() => void enterFullscreen()}>
            ENTRAR EM TELA CHEIA
          </button>
          <div className="conn-pill" style={{ marginTop: "1rem" }}>
            <span className={`conn-dot ${connected ? "on" : ""}`} />
            {connected ? "CONECTADO" : "DESCONECTADO"}
          </div>
        </div>
      )}

      {ready && (
        <>
          <div className="arena-stage">
            {overlayVideo ? (
              <div className="arena-promo-overlay">
                <video
                  key={overlayVideo.id}
                  className="sponsor-media"
                  src={overlayVideo.mediaUrl}
                  autoPlay
                  playsInline
                  controls={false}
                  onLoadedData={(e) => {
                    audioManager.unlock();
                    const el = e.currentTarget;
                    el.muted = false;
                    el.volume = 1;
                    void el.play().catch(() => {
                      // Retry once after unlock (autoplay policies)
                      audioManager.unlock();
                      el.muted = false;
                      void el.play().catch(() => undefined);
                    });
                  }}
                  onEnded={() => send({ type: "PROMO_VIDEO_ENDED" })}
                />
              </div>
            ) : (
              <>
            {showPeladaAd && pelada && (
              <PeladaAdOverlay
                session={pelada}
                now={now}
                sponsorNode={
                  <SponsorMedia
                    sponsor={peladaAdSponsor}
                    prefer="video"
                    forceImageUrl={pelada.ad?.imageUrl ?? null}
                    playOnce={Boolean(peladaAdSponsor?.videoUrl && !pelada.ad?.imageUrl)}
                    onVideoEnded={() => {
                      if (peladaAdSponsor?.id) reportSponsorVideoEnded(peladaAdSponsor.id);
                    }}
                  />
                }
              />
            )}
            {showPeladaMaster && pelada && (
              <HorizontalSponsorLayout
                mode="idle"
                sponsor={peladaMaster}
                preferVideo
                forceImageUrl={pelada.masterSponsorImageUrl}
                onSponsorVideoEnded={reportSponsorVideoEnded}
                bottomStrip={{
                  cells: [
                    {
                      text:
                        pelada.phase === "paused"
                          ? "PAUSADO"
                          : pelada.phase === "lobby"
                            ? "AGUARDANDO"
                            : "TROCA DE TIMES",
                    },
                    { text: `${pelada.team1Score} — ${pelada.team2Score}` },
                    {
                      text: formatCountdownMs(getPeladaGameRemainingMs(pelada, now)),
                      strong: true,
                    },
                    { text: clock.time },
                    { text: `GERAL ${formatCountdownMs(getPeladaSessionRemainingMs(pelada, now))}` },
                  ],
                }}
              />
            )}
            {showPeladaScoreboard && pelada && (
              <PeladaScoreboard session={pelada} advertisePhone={advertisePhone} now={now} />
            )}

            {showSponsorCarousel && sponsorDisplay && (
              <HorizontalSponsorLayout
                mode={sponsorDisplay.mode}
                sponsor={currentSponsor}
                preferVideo
                forceImageUrl={currentForceImageUrl}
                onSponsorVideoEnded={reportSponsorVideoEnded}
                topStrip={sponsorDisplay.mode === "halftime" ? halftimeTop : undefined}
                bottomStrip={
                  sponsorDisplay.mode === "halftime"
                    ? halftimeBottom
                    : {
                        left: arenaName,
                        center: clock.date,
                        right: clock.time,
                      }
                }
              />
            )}
            {showTimeoutSplit && match && (
              <TimeoutSponsorSplit
                match={match}
                home={home}
                away={away}
                sponsor={timeoutSponsor}
                countdownSeconds={timeoutLeft}
                timeoutTeamName={timeoutTeam?.shortName}
              />
            )}
            {showScoreboard &&
              (match.sport === "VOLLEYBALL" ? (
                <VolleyballScoreboard home={home} away={away} match={match} />
              ) : (
                <Scoreboard home={home} away={away} match={match} />
              ))}
            {showIdle && (
              <div className="arena-idle">
                <div className="arena-idle-title">{arenaName}</div>
                <div className="arena-idle-sub">{clock.time}</div>
              </div>
            )}
            <EffectLayer effect={isPeladaBuzzer ? null : lastEffect} state={state} />
              </>
            )}
          </div>
          <div className="arena-hud">
            <span className={`conn-dot ${connected ? "on" : ""}`} />
            {!document.fullscreenElement && (
              <button type="button" className="btn-ghost" onClick={() => void enterFullscreen()}>
                TELA CHEIA
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
