import express, { type Express, type Request, type Response } from "express";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { v4 as uuid } from "uuid";
import type { ArenaDatabase } from "../db/database.ts";
import { UPLOADS_DIR } from "../db/database.ts";
import type { MatchEngine } from "../domain/MatchEngine.ts";
import { eventBus } from "../domain/EventBus.ts";
import type {
  Settings,
  Team,
  Player,
  Effect,
  PromoVideo,
  Sponsor,
  SponsorMediaType,
  Sport,
  PeladaBooking,
} from "../../shared/types/index.ts";
import { resolveSport } from "../../shared/types/index.ts";
import {
  normalizeSponsorSlots,
  normalizeSponsorTier,
  tierVacancyError,
} from "../../shared/sponsors/playlist.ts";

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || ".bin";
    cb(null, `${uuid()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
});

/** Sponsor / promo videos — arena clips can exceed 50MB (e.g. ~84MB MP4). */
const MEDIA_UPLOAD_MAX_BYTES = 200 * 1024 * 1024;
/** Custom effect sounds (mp3/wav/ogg). */
const AUDIO_UPLOAD_MAX_BYTES = 20 * 1024 * 1024;

const mediaUpload = multer({
  storage,
  limits: { fileSize: MEDIA_UPLOAD_MAX_BYTES },
});

const audioUpload = multer({
  storage,
  limits: { fileSize: AUDIO_UPLOAD_MAX_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const mime = (file.mimetype || "").toLowerCase();
    const okExt = [".mp3", ".wav", ".ogg", ".m4a", ".aac"].includes(ext);
    const okMime = mime.startsWith("audio/") || mime === "application/octet-stream";
    if (okExt || okMime) {
      cb(null, true);
      return;
    }
    cb(new Error("Envie um áudio (mp3, wav, ogg, m4a)"));
  },
});

function detectMediaType(
  filename: string,
  mimetype?: string,
  originalname?: string
): SponsorMediaType {
  const ext = path.extname(originalname || filename || "").toLowerCase();
  if ([".mp4", ".webm", ".mov", ".m4v"].includes(ext)) return "video";
  const mime = (mimetype ?? "").toLowerCase();
  if (mime.startsWith("video/") || mime.includes("mp4") || mime.includes("quicktime")) {
    return "video";
  }
  return "image";
}

function multerErrorMessage(err: unknown, maxBytes = MEDIA_UPLOAD_MAX_BYTES): string | null {
  if (!err || typeof err !== "object") return null;
  const code = "code" in err ? String((err as { code?: string }).code) : "";
  if (code === "LIMIT_FILE_SIZE") {
    return `Arquivo muito grande (máx. ${Math.round(maxBytes / (1024 * 1024))} MB)`;
  }
  if (err instanceof multer.MulterError) {
    return err.message || "Falha no upload";
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return null;
}

export function createApiRouter(db: ArenaDatabase, engine: MatchEngine): Express {
  const api = express();
  api.use(express.json({ limit: "10mb" }));

  // Autenticação da API: tudo exige o header X-Arena-Pin, exceto as rotas públicas abaixo.
  // /state é público para Arena/Pelada/telas de leitura (não contém PIN).
  const PUBLIC_API_ROUTES = new Set(["GET /health", "GET /state", "POST /auth/verify"]);
  api.use((req, res, next) => {
    if (PUBLIC_API_ROUTES.has(`${req.method} ${req.path}`)) {
      next();
      return;
    }
    const pin = req.get("x-arena-pin") ?? "";
    if (pin && engine.verifyPin(pin)) {
      next();
      return;
    }
    res.status(401).json({ error: "PIN necessário" });
  });

  api.get("/health", (_req, res) => {
    res.json({ ok: true, time: Date.now() });
  });

  api.post("/auth/verify", (req, res) => {
    const body = req.body as { pin?: string } | null;
    const pin = typeof body?.pin === "string" ? body.pin : "";
    if (!engine.verifyPin(pin)) {
      res.status(401).json({ ok: false, error: "PIN inválido" });
      return;
    }
    res.json({ ok: true });
  });


  api.get("/network", (_req, res) => {
    res.json(engine.getNetwork());
  });

  api.get("/state", (_req, res) => {
    res.json(engine.getState());
  });

  api.get("/settings", (_req, res) => {
    res.json(db.getSettings());
  });

  api.put("/settings", (req, res) => {
    const updated = engine.updateSettings(req.body as Partial<Settings>);
    res.json(updated);
  });

  api.get("/teams", (_req, res) => {
    res.json(db.listTeams());
  });

  api.post("/teams", (req, res) => {
    const body = req.body as Partial<Team>;
    if (!body.name || !body.shortName || !body.primaryColor || !body.secondaryColor) {
      res.status(400).json({ error: "Campos obrigatórios ausentes" });
      return;
    }
    const team = db.createTeam({
      name: body.name,
      shortName: body.shortName,
      logo: body.logo ?? null,
      primaryColor: body.primaryColor,
      secondaryColor: body.secondaryColor,
    });
    eventBus.emit("STATE_CHANGED", null);
    res.status(201).json(team);
  });

  api.put("/teams/:id", (req, res) => {
    const team = db.updateTeam(req.params.id, req.body as Partial<Team>);
    if (!team) {
      res.status(404).json({ error: "Time não encontrado" });
      return;
    }
    eventBus.emit("STATE_CHANGED", null);
    res.json(team);
  });

  api.delete("/teams/:id", (req, res) => {
    const ok = db.deleteTeam(req.params.id);
    if (!ok) {
      res.status(404).json({ error: "Time não encontrado" });
      return;
    }
    eventBus.emit("STATE_CHANGED", null);
    res.json({ ok: true });
  });

  api.post("/teams/:id/logo", upload.single("logo"), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: "Arquivo ausente" });
      return;
    }
    const logo = `/uploads/${req.file.filename}`;
    const team = db.updateTeam(req.params.id, { logo });
    if (!team) {
      res.status(404).json({ error: "Time não encontrado" });
      return;
    }
    eventBus.emit("STATE_CHANGED", null);
    res.json(team);
  });

  api.get("/players", (req, res) => {
    const teamId = typeof req.query.teamId === "string" ? req.query.teamId : undefined;
    res.json(db.listPlayers(teamId));
  });

  api.post("/players", (req, res) => {
    const body = req.body as Partial<Player>;
    if (!body.teamId || !body.name || body.shirtNumber == null) {
      res.status(400).json({ error: "Campos obrigatórios ausentes" });
      return;
    }
    const player = db.createPlayer({
      teamId: body.teamId,
      name: body.name,
      nickname: body.nickname ?? body.name,
      shirtNumber: Number(body.shirtNumber),
      photo: body.photo ?? null,
      active: body.active ?? true,
    });
    eventBus.emit("STATE_CHANGED", null);
    res.status(201).json(player);
  });

  api.put("/players/:id", (req, res) => {
    const player = db.updatePlayer(req.params.id, req.body as Partial<Player>);
    if (!player) {
      res.status(404).json({ error: "Jogador não encontrado" });
      return;
    }
    eventBus.emit("STATE_CHANGED", null);
    res.json(player);
  });

  api.delete("/players/:id", (req, res) => {
    const ok = db.deletePlayer(req.params.id);
    if (!ok) {
      res.status(404).json({ error: "Jogador não encontrado" });
      return;
    }
    eventBus.emit("STATE_CHANGED", null);
    res.json({ ok: true });
  });

  api.post("/players/:id/photo", upload.single("photo"), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: "Arquivo ausente" });
      return;
    }
    const photo = `/uploads/${req.file.filename}`;
    const player = db.updatePlayer(req.params.id, { photo });
    if (!player) {
      res.status(404).json({ error: "Jogador não encontrado" });
      return;
    }
    eventBus.emit("STATE_CHANGED", null);
    res.json(player);
  });

  api.get("/sponsors", (_req, res) => {
    res.json(db.listSponsors());
  });

  api.post("/sponsors", (req, res) => {
    const body = req.body as Partial<Sponsor>;
    if (!body.name) {
      res.status(400).json({ error: "Nome obrigatório" });
      return;
    }
    const tier = normalizeSponsorTier(body.tier);
    const enabled = body.enabled ?? true;
    if (enabled) {
      const vacancy = tierVacancyError(db.listSponsors(), tier);
      if (vacancy) {
        res.status(400).json({ error: vacancy });
        return;
      }
    }
    const sponsor = db.createSponsor({
      name: body.name,
      mediaUrl: body.mediaUrl ?? null,
      mediaType: "image",
      videoUrl: body.videoUrl ?? null,
      extraImageUrls: Array.isArray(body.extraImageUrls) ? body.extraImageUrls : [],
      tier,
      slots: normalizeSponsorSlots(body.slots),
      enabled,
    });
    eventBus.emit("STATE_CHANGED", null);
    engine.refreshIdleSponsors();
    res.status(201).json(sponsor);
  });

  api.put("/sponsors/:id", (req, res) => {
    const body = req.body as Partial<Sponsor>;
    const existing = db.getSponsor(req.params.id);
    if (!existing) {
      res.status(404).json({ error: "Patrocinador não encontrado" });
      return;
    }
    const patch: Partial<Sponsor> = { ...body };
    if (body.slots !== undefined) patch.slots = normalizeSponsorSlots(body.slots);
    if (body.tier !== undefined) patch.tier = normalizeSponsorTier(body.tier);
    patch.mediaType = "image";
    const nextTier = normalizeSponsorTier(patch.tier ?? existing.tier);
    const nextEnabled = patch.enabled ?? existing.enabled;
    if (nextEnabled) {
      const vacancy = tierVacancyError(db.listSponsors(), nextTier, existing.id);
      if (vacancy) {
        res.status(400).json({ error: vacancy });
        return;
      }
    }
    const sponsor = db.updateSponsor(req.params.id, patch);
    if (!sponsor) {
      res.status(404).json({ error: "Patrocinador não encontrado" });
      return;
    }
    eventBus.emit("STATE_CHANGED", null);
    engine.refreshIdleSponsors();
    res.json(sponsor);
  });

  api.delete("/sponsors/:id", (req, res) => {
    const ok = db.deleteSponsor(req.params.id);
    if (!ok) {
      res.status(404).json({ error: "Patrocinador não encontrado" });
      return;
    }
    eventBus.emit("STATE_CHANGED", null);
    engine.refreshIdleSponsors();
    res.json({ ok: true });
  });

  api.post("/sponsors/:id/media", mediaUpload.single("media"), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: "Arquivo ausente" });
      return;
    }
    const kind = detectMediaType(req.file.filename, req.file.mimetype, req.file.originalname);
    if (kind === "video") {
      res.status(400).json({ error: "Use o upload de vídeo do carrossel para arquivos de vídeo" });
      return;
    }
    const mediaUrl = `/uploads/${req.file.filename}`;
    const sponsor = db.updateSponsor(req.params.id, { mediaUrl, mediaType: "image" });
    if (!sponsor) {
      res.status(404).json({ error: "Patrocinador não encontrado" });
      return;
    }
    eventBus.emit("STATE_CHANGED", null);
    engine.refreshIdleSponsors();
    res.json(sponsor);
  });

  /** Append an extra still for the carousel (same tier role as the sponsor). */
  api.post("/sponsors/:id/extra-images", mediaUpload.single("media"), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: "Arquivo ausente" });
      return;
    }
    const existing = db.getSponsor(req.params.id);
    if (!existing) {
      res.status(404).json({ error: "Patrocinador não encontrado" });
      return;
    }
    const kind = detectMediaType(req.file.filename, req.file.mimetype, req.file.originalname);
    if (kind === "video") {
      res.status(400).json({ error: "Imagens extras aceitam apenas imagem (não vídeo)" });
      return;
    }
    const url = `/uploads/${req.file.filename}`;
    if (!existing.mediaUrl) {
      const sponsor = db.updateSponsor(req.params.id, { mediaUrl: url, mediaType: "image" });
      eventBus.emit("STATE_CHANGED", null);
      engine.refreshIdleSponsors();
      res.json(sponsor);
      return;
    }
    if (url === existing.mediaUrl || existing.extraImageUrls.includes(url)) {
      res.status(400).json({ error: "Esta imagem já está cadastrada" });
      return;
    }
    const sponsor = db.updateSponsor(req.params.id, {
      extraImageUrls: [...existing.extraImageUrls, url],
    });
    eventBus.emit("STATE_CHANGED", null);
    engine.refreshIdleSponsors();
    res.json(sponsor);
  });

  api.delete("/sponsors/:id/extra-images", (req, res) => {
    const existing = db.getSponsor(req.params.id);
    if (!existing) {
      res.status(404).json({ error: "Patrocinador não encontrado" });
      return;
    }
    const body = req.body as { url?: string };
    const url = typeof body?.url === "string" ? body.url.trim() : "";
    if (!url) {
      res.status(400).json({ error: "Informe a URL da imagem a remover" });
      return;
    }
    const sponsor = db.updateSponsor(req.params.id, {
      extraImageUrls: existing.extraImageUrls.filter((u) => u !== url),
    });
    eventBus.emit("STATE_CHANGED", null);
    engine.refreshIdleSponsors();
    res.json(sponsor);
  });

  api.post("/sponsors/:id/video", (req, res) => {
    mediaUpload.single("media")(req, res, (err) => {
      const multerMsg = multerErrorMessage(err);
      if (multerMsg) {
        res.status(400).json({ error: multerMsg });
        return;
      }
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Falha no upload" });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: "Arquivo ausente" });
        return;
      }
      const kind = detectMediaType(
        req.file.filename,
        req.file.mimetype,
        req.file.originalname
      );
      if (kind !== "video") {
        res.status(400).json({
          error: `Envie um vídeo (mp4, webm, mov). Recebido: ${req.file.originalname || req.file.filename} (${req.file.mimetype || "sem mime"})`,
        });
        return;
      }
      const videoUrl = `/uploads/${req.file.filename}`;
      const sponsor = db.updateSponsor(req.params.id, { videoUrl });
      if (!sponsor) {
        res.status(404).json({ error: "Patrocinador não encontrado" });
        return;
      }
      eventBus.emit("STATE_CHANGED", null);
      engine.refreshIdleSponsors();
      res.json(sponsor);
    });
  });

  api.delete("/sponsors/:id/video", (req, res) => {
    const sponsor = db.updateSponsor(req.params.id, { videoUrl: null });
    if (!sponsor) {
      res.status(404).json({ error: "Patrocinador não encontrado" });
      return;
    }
    eventBus.emit("STATE_CHANGED", null);
    engine.refreshIdleSponsors();
    res.json(sponsor);
  });

  api.get("/promo-videos", (_req, res) => {
    res.json(db.listPromoVideos());
  });

  api.post("/promo-videos", (req, res) => {
    try {
      const body = req.body as Partial<PromoVideo>;
      if (!body.name?.trim()) {
        res.status(400).json({ error: "Nome obrigatório" });
        return;
      }
      const video = db.createPromoVideo({
        name: body.name.trim(),
        mediaUrl: typeof body.mediaUrl === "string" ? body.mediaUrl : "",
        enabled: body.enabled ?? true,
      });
      eventBus.emit("STATE_CHANGED", null);
      res.status(201).json(video);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Falha ao criar vídeo avulso",
      });
    }
  });

  api.put("/promo-videos/:id", (req, res) => {
    const body = req.body as Partial<PromoVideo>;
    const patch: Partial<Pick<PromoVideo, "name" | "mediaUrl" | "enabled">> = {};
    if (body.name !== undefined) patch.name = String(body.name).trim();
    if (body.mediaUrl !== undefined) patch.mediaUrl = body.mediaUrl;
    if (body.enabled !== undefined) patch.enabled = Boolean(body.enabled);
    const video = db.updatePromoVideo(req.params.id, patch);
    if (!video) {
      res.status(404).json({ error: "Vídeo não encontrado" });
      return;
    }
    eventBus.emit("STATE_CHANGED", null);
    res.json(video);
  });

  api.delete("/promo-videos/:id", (req, res) => {
    const ok = db.deletePromoVideo(req.params.id);
    if (!ok) {
      res.status(404).json({ error: "Vídeo não encontrado" });
      return;
    }
    eventBus.emit("STATE_CHANGED", null);
    res.json({ ok: true });
  });

  api.post("/promo-videos/:id/media", (req, res) => {
    mediaUpload.single("media")(req, res, (err) => {
      const multerMsg = multerErrorMessage(err);
      if (multerMsg) {
        res.status(400).json({ error: multerMsg });
        return;
      }
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Falha no upload" });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: "Arquivo ausente" });
        return;
      }
      const kind = detectMediaType(
        req.file.filename,
        req.file.mimetype,
        req.file.originalname
      );
      if (kind !== "video") {
        res.status(400).json({
          error: `Envie um vídeo (mp4, webm, mov). Recebido: ${req.file.originalname || req.file.filename} (${req.file.mimetype || "sem mime"})`,
        });
        return;
      }
      const mediaUrl = `/uploads/${req.file.filename}`;
      const video = db.updatePromoVideo(req.params.id, { mediaUrl });
      if (!video) {
        res.status(404).json({ error: "Vídeo não encontrado" });
        return;
      }
      eventBus.emit("STATE_CHANGED", null);
      res.json(video);
    });
  });

  api.get("/peladas", (_req, res) => {
    res.json(db.listPeladaBookings());
  });

  api.get("/peladas/:id", (req, res) => {
    const booking = db.getPeladaBooking(req.params.id);
    if (!booking) {
      res.status(404).json({ error: "Pelada não encontrada" });
      return;
    }
    res.json(booking);
  });

  api.post("/peladas", (req, res) => {
    const body = req.body as Partial<PeladaBooking> & { sport?: Sport };
    if (!body.name || !body.phone || body.scheduledAt == null || body.durationMinutes == null) {
      res.status(400).json({ error: "Campos obrigatórios ausentes" });
      return;
    }
    const durationMinutes = Number(body.durationMinutes);
    if (!Number.isFinite(durationMinutes) || durationMinutes < 1) {
      res.status(400).json({ error: "Duração inválida" });
      return;
    }
    const booking = db.createPeladaBooking({
      name: String(body.name).trim(),
      phone: String(body.phone).trim(),
      scheduledAt: Number(body.scheduledAt),
      durationMinutes,
      sport: resolveSport(body.sport),
    });
    res.status(201).json(booking);
  });

  api.put("/peladas/:id", (req, res) => {
    const existing = db.getPeladaBooking(req.params.id);
    if (!existing) {
      res.status(404).json({ error: "Pelada não encontrada" });
      return;
    }
    if (existing.status === "active") {
      res.status(400).json({ error: "Não é possível editar uma pelada ativa" });
      return;
    }
    const body = req.body as Partial<PeladaBooking>;
    const booking = db.updatePeladaBooking(req.params.id, {
      name: body.name != null ? String(body.name).trim() : undefined,
      phone: body.phone != null ? String(body.phone).trim() : undefined,
      scheduledAt: body.scheduledAt != null ? Number(body.scheduledAt) : undefined,
      durationMinutes: body.durationMinutes != null ? Number(body.durationMinutes) : undefined,
      sport: body.sport != null ? resolveSport(body.sport) : undefined,
      status: body.status === "cancelled" ? "cancelled" : undefined,
    });
    res.json(booking);
  });

  api.delete("/peladas/:id", (req, res) => {
    const existing = db.getPeladaBooking(req.params.id);
    if (!existing) {
      res.status(404).json({ error: "Pelada não encontrada" });
      return;
    }
    if (existing.status === "active") {
      const session = engine.pelada.getSession();
      if (session?.bookingId === existing.id) {
        engine.pelada.stopSession(true);
      }
    }
    const ok = db.deletePeladaBooking(req.params.id);
    if (!ok) {
      res.status(404).json({ error: "Pelada não encontrada" });
      return;
    }
    res.json({ ok: true });
  });

  api.get("/matches", (_req, res) => {
    res.json(db.listMatches());
  });

  api.get("/matches/:id/events", (req, res) => {
    res.json(db.listEvents(req.params.id));
  });

  api.get("/effects", (_req, res) => {
    res.json(db.listEffects());
  });

  api.put("/effects/:id", (req, res) => {
    const effect = engine.updateEffect(req.params.id, req.body as Partial<Effect>);
    if (!effect) {
      res.status(404).json({ error: "Efeito não encontrado" });
      return;
    }
    res.json(effect);
  });

  api.post("/effects/:id/sound", (req, res) => {
    audioUpload.single("sound")(req, res, (err) => {
      const multerMsg = multerErrorMessage(err, AUDIO_UPLOAD_MAX_BYTES);
      if (multerMsg) {
        res.status(400).json({ error: multerMsg });
        return;
      }
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Falha no upload" });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: "Arquivo de áudio ausente" });
        return;
      }
      const sound = `/uploads/${req.file.filename}`;
      const effect = engine.updateEffect(req.params.id, { sound });
      if (!effect) {
        res.status(404).json({ error: "Efeito não encontrado" });
        return;
      }
      res.json(effect);
    });
  });

  api.delete("/effects/:id/sound", (req, res) => {
    const effect = engine.updateEffect(req.params.id, { sound: null });
    if (!effect) {
      res.status(404).json({ error: "Efeito não encontrado" });
      return;
    }
    res.json(effect);
  });

  api.post("/effects/:id/test", (req, res) => {
    const effects = db.listEffects();
    const effect = effects.find((e) => e.id === req.params.id);
    if (!effect) {
      res.status(404).json({ error: "Efeito não encontrado" });
      return;
    }
    const payload = engine.triggerEffect(effect.type, req.body ?? {});
    res.json(payload);
  });

  api.get("/backup", (_req, res) => {
    const backup = db.exportBackup();
    res.setHeader("Content-Disposition", `attachment; filename="arena-backup-${Date.now()}.json"`);
    res.json(backup);
  });

  api.post("/backup/import", (req, res) => {
    try {
      db.importBackup(req.body);
      eventBus.emit("STATE_CHANGED", null);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Import falhou" });
    }
  });

  api.post("/upload", upload.single("file"), (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: "Arquivo ausente" });
      return;
    }
    res.json({ url: `/uploads/${req.file.filename}` });
  });

  // Rota /api inexistente: 404 JSON. Sem isso, o fallback SPA (index.html, 200) mascara o erro
  // e clientes que confiam só no status HTTP podem interpretar como sucesso.
  api.use((_req, res) => {
    res.status(404).json({ error: "Rota não encontrada" });
  });

  // ensure uploads dir exists for static serve
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });

  return api;
}
