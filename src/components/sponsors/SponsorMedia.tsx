import type { Sponsor } from "@shared/types/index";

interface Props {
  sponsor: Sponsor | null | undefined;
  className?: string;
  /** image = “apresentado por”; video = carousel when videoUrl exists. */
  prefer?: "image" | "video";
  /** Force a still URL (extra carousel image); skips video. */
  forceImageUrl?: string | null;
  /** When true (carousel video), play once and notify on end. */
  playOnce?: boolean;
  onVideoEnded?: () => void;
}

/** Renders sponsor still image or optional muted video for arena TV. */
export function SponsorMedia({
  sponsor,
  className,
  prefer = "image",
  forceImageUrl = null,
  playOnce = false,
  onVideoEnded,
}: Props) {
  if (forceImageUrl) {
    return (
      <img
        className={`sponsor-media ${className ?? ""}`}
        src={forceImageUrl}
        alt={sponsor?.name ?? ""}
      />
    );
  }
  const useVideo = prefer === "video" && Boolean(sponsor?.videoUrl);
  const videoSrc = useVideo ? sponsor!.videoUrl! : null;
  const imageSrc = sponsor?.mediaUrl ?? null;

  if (useVideo && videoSrc) {
    return (
      <video
        key={videoSrc}
        className={`sponsor-media ${className ?? ""}`}
        src={videoSrc}
        autoPlay
        muted
        loop={!playOnce}
        playsInline
        onEnded={() => {
          if (playOnce) onVideoEnded?.();
        }}
      />
    );
  }

  if (imageSrc) {
    return (
      <img className={`sponsor-media ${className ?? ""}`} src={imageSrc} alt={sponsor?.name ?? ""} />
    );
  }

  // Fallback: legacy/no still — show video if any, else empty
  if (sponsor?.videoUrl) {
    return (
      <video
        key={sponsor.videoUrl}
        className={`sponsor-media ${className ?? ""}`}
        src={sponsor.videoUrl}
        autoPlay
        muted
        loop={!playOnce}
        playsInline
        onEnded={() => {
          if (playOnce) onVideoEnded?.();
        }}
      />
    );
  }

  return <div className={`sponsor-media empty ${className ?? ""}`}>{sponsor?.name ?? ""}</div>;
}
