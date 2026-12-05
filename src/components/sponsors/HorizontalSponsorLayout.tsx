import { useEffect, useState } from "react";
import type { Sponsor } from "@shared/types/index";
import { SponsorMedia } from "./SponsorMedia";
import "./sponsors-display.css";

interface StripProps {
  left?: string;
  center?: string;
  right?: string;
  /** Multi-cell strip (pelada pause / ads) — when set, replaces left/center/right. */
  cells?: Array<{ text: string; strong?: boolean }>;
}

interface Props {
  sponsor: Sponsor | null | undefined;
  topStrip?: StripProps;
  bottomStrip: StripProps;
  /** Extra class for mode-specific styling */
  mode?: "idle" | "halftime" | "manual";
  /** Prefer video media when available (carousel). */
  preferVideo?: boolean;
  /** Force a still URL (extra carousel image); skips video. */
  forceImageUrl?: string | null;
  /** Play carousel video once; call when clip ends. */
  onSponsorVideoEnded?: (sponsorId: string) => void;
}

function formatNow(): { date: string; time: string } {
  const now = new Date();
  return {
    date: now.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }),
    time: now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
  };
}

export function useLocalClock(tickMs = 1000): { date: string; time: string } {
  const [clock, setClock] = useState(formatNow);
  useEffect(() => {
    const id = setInterval(() => setClock(formatNow()), tickMs);
    return () => clearInterval(id);
  }, [tickMs]);
  return clock;
}

function StripContent({ strip }: { strip: StripProps }) {
  if (strip.cells?.length) {
    return (
      <>
        {strip.cells.map((cell, i) =>
          cell.strong ? (
            <strong key={`${cell.text}-${i}`}>{cell.text}</strong>
          ) : (
            <span key={`${cell.text}-${i}`}>{cell.text}</span>
          )
        )}
      </>
    );
  }
  return (
    <>
      {strip.left && <span>{strip.left}</span>}
      {strip.center && <strong>{strip.center}</strong>}
      {strip.right && <span>{strip.right}</span>}
    </>
  );
}

export function HorizontalSponsorLayout({
  sponsor,
  topStrip,
  bottomStrip,
  mode = "idle",
  preferVideo = false,
  forceImageUrl = null,
  onSponsorVideoEnded,
}: Props) {
  const dense = Boolean(bottomStrip.cells?.length);
  const playOnce = Boolean(
    !forceImageUrl && preferVideo && sponsor?.videoUrl && onSponsorVideoEnded
  );
  return (
    <div className={`sponsor-h-layout mode-${mode}`}>
      {topStrip && (
        <div className="sponsor-h-strip top">
          <StripContent strip={topStrip} />
        </div>
      )}
      <div className="sponsor-h-stage">
        <SponsorMedia
          sponsor={sponsor}
          prefer={preferVideo ? "video" : "image"}
          forceImageUrl={forceImageUrl}
          playOnce={playOnce}
          onVideoEnded={() => {
            if (sponsor?.id) onSponsorVideoEnded?.(sponsor.id);
          }}
        />
      </div>
      <div className={`sponsor-h-strip bottom${dense ? " dense" : ""}`}>
        <StripContent strip={bottomStrip} />
      </div>
    </div>
  );
}
