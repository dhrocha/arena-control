import type { PromoVideo } from "@shared/types/index";
import "./promo-picker.css";

interface Props {
  open: boolean;
  videos: PromoVideo[];
  playingId?: string | null;
  onClose: () => void;
  onPlay: (id: string) => void;
  onStop?: () => void;
}

/** Modal to pick a manual fullscreen promo video. */
export function PromoVideoPicker({ open, videos, playingId, onClose, onPlay, onStop }: Props) {
  if (!open) return null;
  const enabled = videos.filter((v) => v.enabled && v.mediaUrl);

  return (
    <div className="promo-picker-backdrop" role="dialog" aria-modal="true" aria-label="Vídeos avulsos">
      <div className="promo-picker">
        <header className="promo-picker-head">
          <h2>Exibir vídeo</h2>
          <button type="button" className="btn-ghost" onClick={onClose}>
            Fechar
          </button>
        </header>
        {playingId && onStop && (
          <button type="button" className="btn-danger btn-lg promo-picker-stop" onClick={onStop}>
            Parar vídeo atual
          </button>
        )}
        {enabled.length === 0 ? (
          <p className="promo-picker-empty">Nenhum vídeo avulso cadastrado. Cadastre em Patrocinadores.</p>
        ) : (
          <ul className="promo-picker-list">
            {enabled.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  className={`promo-picker-item${playingId === v.id ? " on" : ""}`}
                  onClick={() => onPlay(v.id)}
                >
                  <strong>{v.name}</strong>
                  <span>{playingId === v.id ? "Em exibição" : "Exibir"}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
