import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { PromoVideo, Sponsor, SponsorSlot, SponsorTier } from "@shared/types/index";
import {
  ALL_SPONSOR_SLOTS,
  SPONSOR_TIER_LABELS,
  SPONSOR_TIER_LIMITS,
  SPONSOR_TIER_ORDER,
  countEnabledByTier,
  normalizeSponsorTier,
  tierVacancyError,
} from "@shared/sponsors/playlist";
import "./sponsors.css";

const SLOT_LABELS: Record<SponsorSlot, string> = {
  idle: "Tela sem jogos",
  timeout: "Timeout",
  halftime: "Intervalo",
  mvp: "Craque da Partida",
  manual: "Botão manual",
};

const emptyForm = {
  name: "",
  tier: "amigo" as SponsorTier,
  slots: ["idle"] as SponsorSlot[],
  enabled: true,
};

export function SponsorsPage() {
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [promoVideos, setPromoVideos] = useState<PromoVideo[]>([]);
  const [promoName, setPromoName] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const listRes = await fetch("/api/sponsors");
    const list = (await listRes.json()) as Sponsor[];
    setSponsors(list);

    const promoRes = await fetch("/api/promo-videos");
    if (!promoRes.ok) {
      setPromoVideos([]);
      setErr(
        `API de vídeos avulsos indisponível (${promoRes.status}). Reinicie o servidor (npm run dev ou build + start).`
      );
      return;
    }
    const promos = (await promoRes.json()) as PromoVideo[];
    setPromoVideos(Array.isArray(promos) ? promos : []);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const vacancySummary = useMemo(
    () =>
      SPONSOR_TIER_ORDER.map((tier) => {
        const used = countEnabledByTier(sponsors, tier);
        const limit = SPONSOR_TIER_LIMITS[tier];
        return {
          tier,
          used,
          limit,
          label: SPONSOR_TIER_LABELS[tier],
          text: limit == null ? `${used} ativos` : `${used}/${limit} vagas`,
        };
      }),
    [sponsors]
  );

  const toggleSlot = (slot: SponsorSlot) => {
    setForm((prev) => {
      const has = prev.slots.includes(slot);
      const slots = has ? prev.slots.filter((s) => s !== slot) : [...prev.slots, slot];
      return { ...prev, slots: slots.length ? slots : (["idle"] as SponsorSlot[]) };
    });
  };

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
  };

  const startEdit = (s: Sponsor) => {
    setEditingId(s.id);
    setForm({
      name: s.name,
      tier: normalizeSponsorTier(s.tier),
      slots: [...s.slots],
      enabled: s.enabled,
    });
    setErr(null);
    setMsg(null);
  };

  return (
    <div className="sponsors-root">
      <header>
        <div>
          <Link to="/admin">← Admin</Link>
          <h1>Patrocinadores</h1>
        </div>
      </header>

      {err && <p className="sponsors-err">{err}</p>}
      {msg && <p className="sponsors-ok">{msg}</p>}

      <section className="panel">
        <h2>Vagas por nível</h2>
        <div className="sponsors-vacancy">
          {vacancySummary.map((row) => (
            <div key={row.tier} className={`sponsors-vacancy-chip ${row.tier}`}>
              <strong>{row.label}</strong>
              <span>{row.text}</span>
            </div>
          ))}
        </div>
        <small>Prioridade na exibição: Master → Oficial → Parceiro → Amigo da casa.</small>
      </section>

      <section className="panel" id="promo-videos">
        <h2>Vídeos avulsos (manual)</h2>
        <p className="sponsors-promo-help">
          Disparados pelo botão VÍDEO no Admin/Control. Tela cheia, pausam o carrossel e retomam depois.
        </p>
        <div className="field">
          <label>Nome do vídeo</label>
          <input
            value={promoName}
            onChange={(e) => setPromoName(e.target.value)}
            placeholder="Ex.: Abertura, Hino, Institucional"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                document.getElementById("promo-create-btn")?.click();
              }
            }}
          />
        </div>
        <button
          id="promo-create-btn"
          type="button"
          className="btn-primary"
          onClick={() => {
            void (async () => {
              const name = promoName.trim();
              if (!name) {
                setErr("Informe o nome do vídeo avulso");
                setMsg(null);
                return;
              }
              setErr(null);
              setMsg(null);
              try {
                const res = await fetch("/api/promo-videos", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ name, enabled: true, mediaUrl: "" }),
                });
                const body = (await res.json().catch(() => null)) as
                  | { error?: string; id?: string }
                  | null;
                if (!res.ok) {
                  setErr(
                    body?.error ??
                      `Falha ao criar vídeo (${res.status}). Reinicie o servidor com o código novo.`
                  );
                  return;
                }
                setPromoName("");
                setMsg(`Vídeo "${name}" cadastrado. Envie o arquivo MP4 abaixo.`);
                await reload();
                document.getElementById("promo-videos")?.scrollIntoView({ behavior: "smooth", block: "start" });
              } catch (e) {
                setErr(e instanceof Error ? e.message : "Falha de rede ao criar vídeo avulso");
              }
            })();
          }}
        >
          Cadastrar vídeo avulso
        </button>
        {err && <p className="sponsors-err">{err}</p>}
        {msg && <p className="sponsors-ok">{msg}</p>}
        <div className="sponsors-list" style={{ marginTop: "1rem" }}>
          {promoVideos.length === 0 && <p>Nenhum vídeo avulso.</p>}
          {promoVideos.map((v) => (
            <article key={v.id} className={`sponsors-card ${v.enabled ? "" : "off"}`}>
              <div className="sponsors-card-media">
                {v.mediaUrl ? (
                  <video src={v.mediaUrl} muted playsInline />
                ) : (
                  <div className="sponsors-card-placeholder">Sem arquivo</div>
                )}
              </div>
              <div className="sponsors-card-body">
                <strong>{v.name}</strong>
                <label className="file-btn btn-ghost">
                  Enviar vídeo
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime"
                    hidden
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setErr(null);
                      setMsg(null);
                      try {
                        const fd = new FormData();
                        fd.append("media", file);
                        const res = await fetch(`/api/promo-videos/${v.id}/media`, {
                          method: "POST",
                          body: fd,
                        });
                        if (!res.ok) {
                          const body = (await res.json().catch(() => null)) as { error?: string } | null;
                          setErr(body?.error ?? "Falha no upload");
                          return;
                        }
                        setMsg(`Arquivo de "${v.name}" atualizado.`);
                        await reload();
                      } catch (err) {
                        setErr(err instanceof Error ? err.message : "Falha de rede no upload");
                      }
                    }}
                  />
                </label>
                <div className="sponsors-actions">
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={async () => {
                      await fetch(`/api/promo-videos/${v.id}`, {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ enabled: !v.enabled }),
                      });
                      await reload();
                    }}
                  >
                    {v.enabled ? "Desativar" : "Ativar"}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={async () => {
                      if (!confirm(`Excluir "${v.name}"?`)) return;
                      await fetch(`/api/promo-videos/${v.id}`, { method: "DELETE" });
                      await reload();
                    }}
                  >
                    Excluir
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="panel">
        <h2>{editingId ? "Editar patrocinador" : "Novo patrocinador"}</h2>
        <div className="field">
          <label>Nome</label>
          <input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Ex.: Empresa XYZ"
          />
        </div>
        <div className="field">
          <label>Nível</label>
          <select
            value={form.tier}
            onChange={(e) => setForm({ ...form, tier: e.target.value as SponsorTier })}
          >
            <option value="master">Master (1 vaga)</option>
            <option value="oficial">Oficial (4 vagas)</option>
            <option value="parceiro">Parceiro (4 vagas)</option>
            <option value="amigo">Amigo da casa (ilimitado)</option>
          </select>
          <small>
            {(() => {
              const limit = SPONSOR_TIER_LIMITS[form.tier];
              const used = countEnabledByTier(sponsors, form.tier, editingId ?? undefined);
              if (limit == null) return `${SPONSOR_TIER_LABELS[form.tier]}: ${used} ativos · vagas livres`;
              const full = used >= limit && form.enabled;
              return full
                ? `${SPONSOR_TIER_LABELS[form.tier]}: ${used}/${limit} — vagas esgotadas (desative outro ou escolha outro nível)`
                : `${SPONSOR_TIER_LABELS[form.tier]}: ${used}/${limit} vagas usadas`;
            })()}
          </small>
        </div>
        <div className="field">
          <label>Onde exibir</label>
          <div className="sponsors-slots">
            {ALL_SPONSOR_SLOTS.map((slot) => (
              <label key={slot} className="sponsors-slot-chip">
                <input
                  type="checkbox"
                  checked={form.slots.includes(slot)}
                  onChange={() => toggleSlot(slot)}
                />
                {SLOT_LABELS[slot]}
              </label>
            ))}
          </div>
          <small>Arte horizontal (16:9) para idle/intervalo; timeout usa o painel direito.</small>
        </div>
        <div className="field">
          <label className="sponsors-slot-chip">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
            />
            Ativo
          </label>
        </div>
        <div className="sponsors-actions">
          <button
            type="button"
            className="btn-primary"
            onClick={async () => {
              setErr(null);
              setMsg(null);
              const name = form.name.trim();
              if (!name) {
                setErr("Informe o nome.");
                return;
              }
              if (form.enabled) {
                const vacancy = tierVacancyError(sponsors, form.tier, editingId ?? undefined);
                if (vacancy) {
                  setErr(vacancy);
                  return;
                }
              }
              const payload = {
                name,
                tier: form.tier,
                slots: form.slots,
                enabled: form.enabled,
              };
              const res = editingId
                ? await fetch(`/api/sponsors/${editingId}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                  })
                : await fetch("/api/sponsors", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                  });
              const body = (await res.json().catch(() => null)) as { error?: string; id?: string } | null;
              if (!res.ok) {
                setErr(body?.error ?? "Falha ao salvar");
                return;
              }
              setMsg(editingId ? "Patrocinador atualizado." : "Patrocinador criado. Envie a arte abaixo.");
              if (!editingId && body?.id) setEditingId(body.id);
              else resetForm();
              await reload();
            }}
          >
            {editingId ? "Salvar alterações" : "Criar"}
          </button>
          {editingId && (
            <button type="button" className="btn-ghost" onClick={resetForm}>
              Cancelar edição
            </button>
          )}
        </div>
      </section>

      <section className="panel">
        <h2>Cadastrados ({sponsors.length})</h2>
        {sponsors.length === 0 && <p>Nenhum patrocinador ainda.</p>}
        <div className="sponsors-list">
          {sponsors
            .slice()
            .sort(
              (a, b) =>
                SPONSOR_TIER_ORDER.indexOf(a.tier) - SPONSOR_TIER_ORDER.indexOf(b.tier) ||
                a.name.localeCompare(b.name, "pt-BR")
            )
            .map((s) => (
              <article key={s.id} className={`sponsors-card ${s.enabled ? "" : "off"}`}>
                <div className="sponsors-card-media">
                  {s.mediaUrl ? (
                    <img src={s.mediaUrl} alt={s.name} />
                  ) : s.videoUrl ? (
                    <video src={s.videoUrl} muted playsInline />
                  ) : (
                    <div className="sponsors-card-placeholder">Sem mídia</div>
                  )}
                </div>
                <div className="sponsors-card-body">
                  <strong>{s.name}</strong>
                  <span className={`sponsors-tier ${s.tier}`}>{SPONSOR_TIER_LABELS[s.tier]}</span>
                  <div className="sponsors-card-slots">
                    {s.slots.map((slot) => (
                      <em key={slot}>{SLOT_LABELS[slot]}</em>
                    ))}
                  </div>
                  <p className="sponsors-media-hint">
                    Imagem principal: {s.mediaUrl ? "ok" : "—"}.
                    {s.tier === "master" ? " (obrigatória no master)" : ""} Vídeo carrossel:{" "}
                    {s.videoUrl ? "ok" : "—"}
                    {(s.extraImageUrls ?? []).length
                      ? ` · ${s.extraImageUrls.length} imagem(ns) extra(s) no carrossel`
                      : ""}
                  </p>
                  <label className="file-btn btn-ghost">
                    Enviar imagem principal
                    <input
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setErr(null);
                        const fd = new FormData();
                        fd.append("media", file);
                        const res = await fetch(`/api/sponsors/${s.id}/media`, {
                          method: "POST",
                          body: fd,
                        });
                        if (!res.ok) {
                          const body = (await res.json().catch(() => null)) as { error?: string } | null;
                          setErr(body?.error ?? "Falha no upload");
                          return;
                        }
                        setMsg(`Imagem principal de "${s.name}" atualizada.`);
                        await reload();
                      }}
                    />
                  </label>
                  <label className="file-btn btn-ghost">
                    {s.tier === "master" ? "Adicionar imagem ao carrossel" : "Adicionar imagem extra"}
                    <input
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (!file) return;
                        setErr(null);
                        const fd = new FormData();
                        fd.append("media", file);
                        const res = await fetch(`/api/sponsors/${s.id}/extra-images`, {
                          method: "POST",
                          body: fd,
                        });
                        if (!res.ok) {
                          const body = (await res.json().catch(() => null)) as { error?: string } | null;
                          setErr(body?.error ?? "Falha no upload da imagem extra");
                          return;
                        }
                        setMsg(`Imagem extra de "${s.name}" adicionada ao carrossel.`);
                        await reload();
                      }}
                    />
                  </label>
                  {(s.extraImageUrls ?? []).length > 0 && (
                    <div className="sponsors-extra-gallery">
                      {s.extraImageUrls.map((url) => (
                        <div key={url} className="sponsors-extra-item">
                          <img src={url} alt="" />
                          <button
                            type="button"
                            className="btn-ghost"
                            onClick={async () => {
                              const res = await fetch(`/api/sponsors/${s.id}/extra-images`, {
                                method: "DELETE",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ url }),
                              });
                              if (!res.ok) {
                                const body = (await res.json().catch(() => null)) as {
                                  error?: string;
                                } | null;
                                setErr(body?.error ?? "Falha ao remover imagem");
                                return;
                              }
                              setMsg("Imagem extra removida.");
                              await reload();
                            }}
                          >
                            Remover
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <label className="file-btn btn-ghost">
                    Enviar vídeo (carrossel)
                    <input
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime"
                      hidden
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setErr(null);
                        const fd = new FormData();
                        fd.append("media", file);
                        const res = await fetch(`/api/sponsors/${s.id}/video`, {
                          method: "POST",
                          body: fd,
                        });
                        if (!res.ok) {
                          const body = (await res.json().catch(() => null)) as { error?: string } | null;
                          setErr(body?.error ?? "Falha no upload de vídeo");
                          return;
                        }
                        setMsg(`Vídeo de "${s.name}" atualizado.`);
                        await reload();
                      }}
                    />
                  </label>
                  {s.videoUrl && (
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={async () => {
                        await fetch(`/api/sponsors/${s.id}/video`, { method: "DELETE" });
                        setMsg(`Vídeo de "${s.name}" removido.`);
                        await reload();
                      }}
                    >
                      Remover vídeo
                    </button>
                  )}
                  <div className="sponsors-actions">
                    <button type="button" className="btn-ghost" onClick={() => startEdit(s)}>
                      Editar
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={async () => {
                        const nextEnabled = !s.enabled;
                        if (nextEnabled) {
                          const vacancy = tierVacancyError(sponsors, s.tier, s.id);
                          if (vacancy) {
                            setErr(vacancy);
                            return;
                          }
                        }
                        await fetch(`/api/sponsors/${s.id}`, {
                          method: "PUT",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ enabled: nextEnabled }),
                        });
                        await reload();
                      }}
                    >
                      {s.enabled ? "Desativar" : "Ativar"}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={async () => {
                        if (!confirm(`Excluir "${s.name}"?`)) return;
                        await fetch(`/api/sponsors/${s.id}`, { method: "DELETE" });
                        if (editingId === s.id) resetForm();
                        await reload();
                      }}
                    >
                      Excluir
                    </button>
                  </div>
                </div>
              </article>
            ))}
        </div>
      </section>
    </div>
  );
}
