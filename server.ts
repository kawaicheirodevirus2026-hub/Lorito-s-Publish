import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DEFAULT_VOICE_ID = 'bfGb7JTLUnZebZRiFYyq';
const ALLOWED_LANG_CODES = new Set([
  'pt-BR',
  'en-US',
  'fr-FR',
  'es-ES',
  'ja-JP',
  'ko-KR',
  'ru-RU',
]);

// Load Firebase projectId and firestoreDatabaseId from the public applet config JSON
let FIREBASE_PROJECT_ID = '';
let FIRESTORE_DATABASE_ID = '(default)';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
    projectId?: string;
    firestoreDatabaseId?: string;
  };
  FIREBASE_PROJECT_ID = String(raw.projectId || '').trim();
  FIRESTORE_DATABASE_ID = String(raw.firestoreDatabaseId || '(default)').trim() || '(default)';
} catch {
  FIREBASE_PROJECT_ID = String(process.env.FIREBASE_PROJECT_ID || '').trim();
  FIRESTORE_DATABASE_ID = String(process.env.FIRESTORE_DATABASE_ID || '(default)').trim() || '(default)';
}

const OWNER_EMAILS = new Set([
  'estelarion8@gmail.com',
  'banco.de.dados2050@gmail.com',
]);

// Read-only env helpers (never logged or returned verbatim to the client)
function getElevenLabsKey(): string {
  return String(process.env.ELEVENLABS_API_KEY || '').trim();
}

function getCloudinaryConfig() {
  const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = String(process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = String(process.env.CLOUDINARY_API_SECRET || '').trim();
  return {
    cloudName,
    apiKey,
    apiSecret,
    configured: Boolean(cloudName && apiKey && apiSecret),
  };
}

function getMissingSecrets(): string[] {
  const missing: string[] = [];
  if (!getElevenLabsKey()) missing.push('ELEVENLABS_API_KEY');
  const cloud = getCloudinaryConfig();
  if (!cloud.cloudName) missing.push('CLOUDINARY_CLOUD_NAME');
  if (!cloud.apiKey) missing.push('CLOUDINARY_API_KEY');
  if (!cloud.apiSecret) missing.push('CLOUDINARY_API_SECRET');
  return missing;
}

// Validation regexes (allowlists prevent SSRF / path injection)
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_VOICE_ID_RE = /^[a-zA-Z0-9]{10,40}$/;
const SAFE_MODEL_ID_RE = /^[a-zA-Z0-9_.-]{3,64}$/;

// --- Google x509 public certificate cache for Firebase ID token verification ---
interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}
let certCache: CertCache = { certs: {}, expiresAtMs: 0 };

async function getGoogleCerts(): Promise<Record<string, string>> {
  if (Date.now() < certCache.expiresAtMs && Object.keys(certCache.certs).length > 0) {
    return certCache.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Não foi possível obter certificados públicos do Firebase Auth.');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cc = resp.headers.get('cache-control') || '';
  const match = cc.match(/max-age=(\d+)/i);
  const maxAgeSec = match ? Math.min(3600, Math.max(60, Number(match[1]))) : 300;
  certCache = { certs, expiresAtMs: Date.now() + maxAgeSec * 1000 };
  return certs;
}

function base64UrlDecode(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

interface VerifiedUser {
  uid: string;
  email: string;
  isOwner: boolean;
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedUser> {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Projeto Firebase não configurado no servidor.');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Token de autenticação inválido.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Algoritmo de token não suportado.');
  }

  const certs = await getGoogleCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Chave de assinatura do token não reconhecida.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const isSigValid = verifier.verify(certPem, base64UrlDecode(sigB64));
  if (!isSigValid) {
    throw new Error('Assinatura do token inválida.');
  }

  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
  };
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Token não pertence a este projeto.');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Emissor de token inválido.');
  }
  if (!payload.sub || !SAFE_ID_RE.test(payload.sub)) {
    throw new Error('Identificador de usuário inválido.');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Sessão expirada. Faça login novamente.');
  }
  if (payload.iat && payload.iat > nowSec + 120) {
    throw new Error('Token emitido no futuro.');
  }

  const email = String(payload.email || '').trim().toLowerCase();
  return {
    uid: payload.sub,
    email,
    isOwner: OWNER_EMAILS.has(email),
  };
}

interface AuthedRequest extends Request {
  authUser?: VerifiedUser;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = String(req.headers.authorization || '');
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Autenticação necessária. Entre com sua conta Google.' });
      return;
    }
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({ error: 'Token ausente.' });
      return;
    }
    const user = await verifyFirebaseIdToken(token);
    req.authUser = user;
    next();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Falha ao validar autenticação.',
    });
  }
}

// --- Idempotency / duplicate generation guard (bounded in-memory map) ---
interface CachedGenerationResult {
  status: 'in_flight' | 'done';
  promise?: Promise<Record<string, unknown>>;
  result?: Record<string, unknown>;
  createdAt: number;
}
const generationCache = new Map<string, CachedGenerationResult>();
const IDEMPOTENCY_TTL_MS = 30 * 60 * 1000;

function pruneGenerationCache() {
  const now = Date.now();
  for (const [k, v] of generationCache.entries()) {
    if (now - v.createdAt > IDEMPOTENCY_TTL_MS) {
      generationCache.delete(k);
    }
  }
  while (generationCache.size > 400) {
    const oldestKey = generationCache.keys().next().value;
    if (!oldestKey) break;
    generationCache.delete(oldestKey);
  }
}

// --- Operation log ring buffer (no secrets, no full manuscript text) ---
interface ServerOpLog {
  id: string;
  timestamp: string;
  uid: string;
  action: string;
  status: 'ok' | 'erro';
  details: string;
}
const recentServerLogs: ServerOpLog[] = [];
function logServerOp(uid: string, action: string, status: 'ok' | 'erro', details: string) {
  recentServerLogs.unshift({
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    uid,
    action,
    status,
    details: details.slice(0, 240),
  });
  if (recentServerLogs.length > 60) {
    recentServerLogs.length = 60;
  }
}

// --- Sentence-aware manuscript chunking (preserves 100% of original text) ---
interface TextSegment {
  text: string;
  isParagraphEnd: boolean;
}

function splitChapterIntoSegments(rawText: string, maxChars = 1500): TextSegment[] {
  const paragraphs = rawText
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.replace(/[ \t]+\n/g, '\n').trim())
    .filter(Boolean);

  const segments: TextSegment[] = [];

  for (const paragraph of paragraphs) {
    if (paragraph.length <= maxChars) {
      segments.push({ text: paragraph, isParagraphEnd: true });
      continue;
    }

    // Split long paragraph on sentence boundaries without cutting words
    const sentences = paragraph.match(/[^.!?…]+[.!?…]+["'”’)\]]*\s*|[^.!?…]+$/g) || [paragraph];
    let current = '';
    for (const sentence of sentences) {
      const piece = sentence.trim();
      if (!piece) continue;
      if (current && current.length + 1 + piece.length > maxChars) {
        segments.push({ text: current, isParagraphEnd: false });
        current = piece;
      } else {
        current = current ? `${current} ${piece}` : piece;
      }
      // Guard against single giant run-on sentence without punctuation
      while (current.length > maxChars) {
        const cut = current.lastIndexOf(' ', maxChars);
        const splitAt = cut > maxChars * 0.4 ? cut : maxChars;
        segments.push({ text: current.slice(0, splitAt).trim(), isParagraphEnd: false });
        current = current.slice(splitAt).trim();
      }
    }
    if (current) {
      segments.push({ text: current, isParagraphEnd: true });
    }
  }

  return segments;
}

// Minimal valid MPEG-1 Layer 3 silent frame (44.1 kHz, 128 kbps, ~26.122ms/frame, 417 bytes)
// Used only to insert clean, natural pauses between paragraphs when concatenating MP3 buffers.
const SILENT_MP3_FRAME_44K = (() => {
  const frame = Buffer.alloc(417, 0);
  // Header: FF FB 90 64 (sync, MPEG-1, Layer 3, no CRC, 128 kbps, 44.1 kHz, stereo)
  frame[0] = 0xff;
  frame[1] = 0xfb;
  frame[2] = 0x90;
  frame[3] = 0x64;
  return frame;
})();

function makeSilenceMp3(pauseMs: number): Buffer {
  const clampedMs = Math.max(0, Math.min(2000, Math.round(pauseMs)));
  if (clampedMs <= 0) return Buffer.alloc(0);
  const framesCount = Math.max(1, Math.round(clampedMs / 26.122));
  return Buffer.concat(Array.from({ length: framesCount }, () => SILENT_MP3_FRAME_44K));
}

function estimateMp3DurationSec(bytesLength: number, bitrateKbps = 128): number {
  if (bytesLength <= 0) return 0;
  return Math.max(1, Math.round((bytesLength * 8) / (bitrateKbps * 1000)));
}

// Estimate approximate ElevenLabs character cost in USD (~$0.00018/char on Creator-tier baseline)
function estimateCostUsd(chars: number, modelId: string): number {
  const lower = modelId.toLowerCase();
  const ratePerChar = lower.includes('flash') || lower.includes('turbo') ? 0.00009 : 0.00018;
  return Number((chars * ratePerChar).toFixed(4));
}

// --- ElevenLabs API helpers ---
interface ElevenLabsVoiceRaw {
  voice_id: string;
  name: string;
  category?: string;
  description?: string;
  preview_url?: string;
  labels?: Record<string, string>;
  verified_languages?: Array<{ language?: string; accent?: string; locale?: string; model_id?: string; preview_url?: string }>;
  sharing?: { status?: string; enabled_in_library?: boolean };
}

function formatVoice(v: ElevenLabsVoiceRaw) {
  const labels = v.labels || {};
  const languages = new Set<string>();
  if (labels.language) languages.add(String(labels.language));
  if (Array.isArray(v.verified_languages)) {
    for (const vl of v.verified_languages) {
      if (vl.locale) languages.add(String(vl.locale));
      else if (vl.language) languages.add(String(vl.language));
    }
  }
  return {
    voiceId: v.voice_id,
    name: v.name || v.voice_id,
    category: v.category || 'custom',
    description: v.description || '',
    previewUrl: v.preview_url || '',
    accent: labels.accent || '',
    gender: labels.gender || '',
    age: labels.age || '',
    useCase: labels.use_case || '',
    languages: Array.from(languages),
    available: true,
    isDefaultPreset: v.voice_id === DEFAULT_VOICE_ID,
  };
}

async function fetchElevenLabsVoiceById(apiKey: string, voiceId: string) {
  const resp = await fetch(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(voiceId)}`, {
    headers: { 'xi-api-key': apiKey },
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(
      resp.status === 404
        ? `Voice ID "${voiceId}" não encontrada ou sem permissão na sua conta ElevenLabs.`
        : `Erro ElevenLabs (${resp.status}): ${errText.slice(0, 180) || resp.statusText}`
    );
  }
  const data = (await resp.json()) as ElevenLabsVoiceRaw;
  return formatVoice(data);
}

// --- Cloudinary Signed API helpers ---
function signCloudinaryParams(params: Record<string, string>, apiSecret: string): string {
  const sorted = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return crypto.createHash('sha1').update(`${sorted}${apiSecret}`).digest('hex');
}

async function uploadMp3ToCloudinary(
  mp3Buffer: Buffer,
  folder: string,
  publicId: string
): Promise<{ secureUrl: string; publicId: string; durationSec: number; bytes: number }> {
  const cloud = getCloudinaryConfig();
  if (!cloud.configured) {
    throw new Error('Cloudinary não está configurado no servidor.');
  }
  const timestamp = String(Math.floor(Date.now() / 1000));
  const fullPublicId = publicId;
  const signature = signCloudinaryParams(
    { folder, overwrite: 'true', public_id: fullPublicId, timestamp },
    cloud.apiSecret
  );

  const form = new FormData();
  const blob = new Blob([new Uint8Array(mp3Buffer)], { type: 'audio/mpeg' });
  form.append('file', blob, `${publicId}.mp3`);
  form.append('api_key', cloud.apiKey);
  form.append('timestamp', timestamp);
  form.append('folder', folder);
  form.append('public_id', fullPublicId);
  form.append('overwrite', 'true');
  form.append('signature', signature);

  const uploadUrl = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud.cloudName)}/video/upload`;
  const resp = await fetch(uploadUrl, { method: 'POST', body: form });
  const body = (await resp.json().catch(() => ({}))) as {
    secure_url?: string;
    public_id?: string;
    duration?: number;
    bytes?: number;
    error?: { message?: string };
  };
  if (!resp.ok || !body.secure_url) {
    throw new Error(body.error?.message || `Falha no upload para Cloudinary (${resp.status}).`);
  }
  return {
    secureUrl: body.secure_url,
    publicId: body.public_id || `${folder}/${publicId}`,
    durationSec:
      typeof body.duration === 'number' && Number.isFinite(body.duration) && body.duration > 0
        ? Math.round(body.duration)
        : estimateMp3DurationSec(mp3Buffer.length),
    bytes: typeof body.bytes === 'number' && body.bytes > 0 ? body.bytes : mp3Buffer.length,
  };
}

type CloudinaryResourceType = 'raw' | 'image' | 'video';

async function uploadFileToCloudinary(
  buffer: Buffer,
  folder: string,
  publicId: string,
  fileName: string,
  mimeType: string,
  resourceType: CloudinaryResourceType
): Promise<{ secureUrl: string; publicId: string; resourceType: CloudinaryResourceType; bytes: number }> {
  const cloud = getCloudinaryConfig();
  if (!cloud.configured) {
    throw new Error('Cloudinary não está configurado no servidor.');
  }
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = signCloudinaryParams(
    { folder, overwrite: 'true', public_id: publicId, timestamp },
    cloud.apiSecret
  );

  const form = new FormData();
  const blob = new Blob([new Uint8Array(buffer)], { type: mimeType || 'application/octet-stream' });
  form.append('file', blob, fileName);
  form.append('api_key', cloud.apiKey);
  form.append('timestamp', timestamp);
  form.append('folder', folder);
  form.append('public_id', publicId);
  form.append('overwrite', 'true');
  form.append('signature', signature);

  const uploadUrl = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud.cloudName)}/${resourceType}/upload`;
  const resp = await fetch(uploadUrl, { method: 'POST', body: form });
  const body = (await resp.json().catch(() => ({}))) as {
    secure_url?: string;
    public_id?: string;
    bytes?: number;
    error?: { message?: string };
  };
  if (!resp.ok || !body.secure_url) {
    throw new Error(body.error?.message || `Falha no upload para Cloudinary (${resp.status}).`);
  }
  return {
    secureUrl: body.secure_url,
    publicId: body.public_id || `${folder}/${publicId}`,
    resourceType,
    bytes: typeof body.bytes === 'number' && body.bytes > 0 ? body.bytes : buffer.length,
  };
}

async function deleteCloudinaryAsset(
  publicId: string,
  resourceType: CloudinaryResourceType
): Promise<{ ok: boolean; result: string }> {
  const cloud = getCloudinaryConfig();
  if (!cloud.configured) {
    throw new Error('Cloudinary não está configurado no servidor.');
  }
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = signCloudinaryParams(
    { invalidate: 'true', public_id: publicId, timestamp },
    cloud.apiSecret
  );
  const form = new FormData();
  form.append('public_id', publicId);
  form.append('api_key', cloud.apiKey);
  form.append('timestamp', timestamp);
  form.append('invalidate', 'true');
  form.append('signature', signature);

  const destroyUrl = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud.cloudName)}/${resourceType}/destroy`;
  const resp = await fetch(destroyUrl, { method: 'POST', body: form });
  const data = (await resp.json().catch(() => ({}))) as { result?: string; error?: { message?: string } };
  if (!resp.ok) {
    throw new Error(data.error?.message || `Erro ao excluir no Cloudinary (${resp.status}).`);
  }
  const result = String(data.result || 'unknown');
  return {
    ok: result === 'ok' || result === 'not found',
    result,
  };
}

async function deleteCloudinaryAudioAsset(publicId: string): Promise<boolean> {
  const res = await deleteCloudinaryAsset(publicId, 'video');
  return res.ok;
}

const ALLOWED_DOCUMENT_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/epub+zip',
  'application/vnd.oasis.opendocument.text',
  'application/rtf',
  'text/rtf',
  'text/plain',
  'text/markdown',
  'text/html',
  'application/xml',
  'text/xml',
  'application/octet-stream',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

function isSafePublicId(publicId: string): boolean {
  if (!publicId || publicId.length > 260) return false;
  if (publicId.startsWith('/') || publicId.includes('..') || publicId.includes('//') || publicId.includes('\\')) {
    return false;
  }
  return /^[a-zA-Z0-9/_.-]+$/.test(publicId);
}

function isAuthorizedAssetPrefix(
  publicId: string,
  callerUid: string,
  bookOwnerId: string,
  isPlatformOwner: boolean
): boolean {
  const allowedRoots = ['loritos-documents', 'loritos-covers', 'loritos-audiobooks'];
  for (const root of allowedRoots) {
    if (publicId.startsWith(`${root}/${callerUid}/`)) return true;
    if (isPlatformOwner && SAFE_ID_RE.test(bookOwnerId) && publicId.startsWith(`${root}/${bookOwnerId}/`)) {
      return true;
    }
  }
  return false;
}

// --- Express App ---
async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  const json4mb = express.json({ limit: '4mb' });
  const json6mb = express.json({ limit: '6mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/files/upload' || req.path === '/api/payments/webhook/stripe') {
      next();
      return;
    }
    if (req.path === '/api/admin/upload-pix-qr') {
      json6mb(req, res, next);
      return;
    }
    json4mb(req, res, next);
  });

  // 1. Public status endpoint (honestly reports config flags; zero secrets leaked)
  app.get('/api/audiobooks/status', (_req, res) => {
    const elevenConfigured = Boolean(getElevenLabsKey());
    const cloud = getCloudinaryConfig();
    res.json({
      elevenLabsConfigured: elevenConfigured,
      cloudinaryConfigured: cloud.configured,
      ready: elevenConfigured && cloud.configured,
      missingSecrets: getMissingSecrets(),
      defaultVoiceId: DEFAULT_VOICE_ID,
      supportedLanguages: Array.from(ALLOWED_LANG_CODES),
    });
  });

  // 2. Models list (authenticated)
  app.get('/api/audiobooks/models', requireAuth, async (_req, res) => {
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
      res.status(503).json({
        code: 'MISSING_CONFIG',
        missing: getMissingSecrets(),
        error: 'Configure a variável secreta ELEVENLABS_API_KEY no painel de Secrets para consultar os modelos.',
      });
      return;
    }
    try {
      const resp = await fetch('https://api.elevenlabs.io/v1/models', {
        headers: { 'xi-api-key': apiKey },
      });
      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        res.status(resp.status).json({
          error: `Erro ao consultar modelos da ElevenLabs: ${text.slice(0, 180) || resp.statusText}`,
        });
        return;
      }
      const rawModels = (await resp.json()) as Array<{
        model_id: string;
        name: string;
        description?: string;
        can_do_text_to_speech?: boolean;
        languages?: Array<{ language_id: string; name: string }>;
        maximum_text_length_per_request?: number;
      }>;
      const ttsModels = rawModels
        .filter((m) => m.can_do_text_to_speech !== false)
        .map((m) => ({
          modelId: m.model_id,
          name: m.name || m.model_id,
          description: m.description || '',
          maxCharsPerRequest: m.maximum_text_length_per_request || 2500,
          languagesCount: Array.isArray(m.languages) ? m.languages.length : 0,
        }));
      res.json({ models: ttsModels });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao buscar modelos na ElevenLabs.',
      });
    }
  });

  // 3. Authorized voices + automatic check for default voice bfGb7JTLUnZebZRiFYyq
  app.get('/api/audiobooks/voices', requireAuth, async (req: AuthedRequest, res) => {
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
      res.status(503).json({
        code: 'MISSING_CONFIG',
        missing: getMissingSecrets(),
        error: 'Configure ELEVENLABS_API_KEY nos Secrets do servidor para carregar suas vozes autorizadas.',
      });
      return;
    }
    try {
      const resp = await fetch('https://api.elevenlabs.io/v1/voices', {
        headers: { 'xi-api-key': apiKey },
      });
      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        res.status(resp.status).json({
          error: `Erro ElevenLabs ao listar vozes (${resp.status}): ${text.slice(0, 180)}`,
        });
        return;
      }
      const data = (await resp.json()) as { voices?: ElevenLabsVoiceRaw[] };
      const voices = (data.voices || []).map(formatVoice);

      // Ensure default Voice ID is checked explicitly
      let defaultVoiceStatus: { available: boolean; message: string; voice?: ReturnType<typeof formatVoice> } = {
        available: false,
        message: '',
      };
      const existingDefault = voices.find((v) => v.voiceId === DEFAULT_VOICE_ID);
      if (existingDefault) {
        defaultVoiceStatus = {
          available: true,
          message: 'Voz padrão verificada na sua conta ElevenLabs.',
          voice: existingDefault,
        };
      } else {
        try {
          const checked = await fetchElevenLabsVoiceById(apiKey, DEFAULT_VOICE_ID);
          voices.unshift(checked);
          defaultVoiceStatus = {
            available: true,
            message: 'Voz padrão disponível via consulta direta ElevenLabs.',
            voice: checked,
          };
        } catch (err) {
          defaultVoiceStatus = {
            available: false,
            message:
              err instanceof Error
                ? err.message
                : `Voice ID ${DEFAULT_VOICE_ID} indisponível na sua conta.`,
          };
        }
      }

      logServerOp(
        req.authUser?.uid || 'unknown',
        'listar_vozes',
        'ok',
        `${voices.length} vozes autorizadas carregadas.`
      );
      res.json({ voices, defaultVoiceId: DEFAULT_VOICE_ID, defaultVoiceStatus });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao consultar vozes na ElevenLabs.',
      });
    }
  });

  // 4. Verify a custom Voice ID (availability, permissions, languages)
  app.post('/api/audiobooks/voices/check', requireAuth, async (req: AuthedRequest, res) => {
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
      res.status(503).json({
        code: 'MISSING_CONFIG',
        missing: getMissingSecrets(),
        error: 'Configure ELEVENLABS_API_KEY nos Secrets do servidor.',
      });
      return;
    }
    const voiceId = String(req.body?.voiceId || '').trim();
    if (!SAFE_VOICE_ID_RE.test(voiceId)) {
      res.status(400).json({ error: 'Voice ID inválida. Informe apenas letras e números (10 a 40 caracteres).' });
      return;
    }
    try {
      const voice = await fetchElevenLabsVoiceById(apiKey, voiceId);
      res.json({ ok: true, voice });
    } catch (err) {
      res.status(404).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Voz não encontrada ou sem permissão.',
      });
    }
  });

  // 5. Voice preview (returns MP3 bytes from ElevenLabs for a short sample sentence)
  app.post('/api/audiobooks/voices/preview', requireAuth, async (req: AuthedRequest, res) => {
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
      res.status(503).json({
        code: 'MISSING_CONFIG',
        missing: getMissingSecrets(),
        error: 'Configure ELEVENLABS_API_KEY nos Secrets do servidor.',
      });
      return;
    }
    const voiceId = String(req.body?.voiceId || DEFAULT_VOICE_ID).trim();
    const modelId = String(req.body?.modelId || 'eleven_multilingual_v2').trim();
    const language = String(req.body?.language || 'pt-BR').trim();
    if (!SAFE_VOICE_ID_RE.test(voiceId) || !SAFE_MODEL_ID_RE.test(modelId)) {
      res.status(400).json({ error: 'Parâmetros de voz ou modelo inválidos.' });
      return;
    }
    const sampleByLang: Record<string, string> = {
      'pt-BR': 'Bem-vindo ao estúdio de audiolivros da Lorito’s Publish. Esta é uma prévia da voz selecionada.',
      'en-US': "Welcome to Lorito's Publish audiobook studio. This is a preview of the selected voice.",
      'fr-FR': "Bienvenue dans le studio de livres audio de Lorito's Publish. Ceci est un aperçu de la voix.",
      'es-ES': "Bienvenido al estudio de audiolibros de Lorito's Publish. Esta es una vista previa de la voz.",
      'ja-JP': 'ロリトス・パブリッシュのオーディオブックスタジオへようこそ。音声のプレビューです。',
      'ko-KR': '로리토스 퍼블리시 오디오북 스튜디오에 오신 것을 환영합니다. 선택한 음성 미리 듣기입니다.',
      'ru-RU': 'Добро пожаловать в студию аудиокниг Lorito’s Publish. Это предпрослушивание выбранного голоса.',
    };
    const customText = String(req.body?.text || '').trim().slice(0, 220);
    const previewText = customText || sampleByLang[language] || sampleByLang['pt-BR'];

    try {
      const ttsResp = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`,
        {
          method: 'POST',
          headers: {
            'xi-api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg',
          },
          body: JSON.stringify({
            text: previewText,
            model_id: modelId,
            voice_settings: {
              stability: Math.max(0, Math.min(1, Number(req.body?.stability ?? 0.5))),
              similarity_boost: Math.max(0, Math.min(1, Number(req.body?.similarityBoost ?? 0.75))),
              style: Math.max(0, Math.min(1, Number(req.body?.style ?? 0.15))),
              use_speaker_boost: req.body?.speakerBoost !== false,
              speed: Math.max(0.7, Math.min(1.2, Number(req.body?.speed ?? 1.0))),
            },
          }),
        }
      );
      if (!ttsResp.ok) {
        const errText = await ttsResp.text().catch(() => '');
        res.status(ttsResp.status).json({
          error: `Erro ElevenLabs na prévia (${ttsResp.status}): ${errText.slice(0, 180)}`,
        });
        return;
      }
      const audioBuf = Buffer.from(await ttsResp.arrayBuffer());
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'no-store');
      res.send(audioBuf);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao gerar prévia da voz.',
      });
    }
  });

  // 6. Generate full chapter MP3 via ElevenLabs (with continuity & idempotency) -> Cloudinary
  app.post('/api/audiobooks/generate-chapter', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const missing = getMissingSecrets();
    if (missing.length > 0) {
      res.status(503).json({
        code: 'MISSING_CONFIG',
        missing,
        error: `Integração incompleta. Configure no painel de Secrets: ${missing.join(', ')}.`,
      });
      return;
    }

    const bookId = String(req.body?.bookId || '').trim();
    const bookOwnerId = String(req.body?.bookOwnerId || '').trim();
    const chapterId = String(req.body?.chapterId || '').trim();
    const chapterTitle = String(req.body?.chapterTitle || '').trim().slice(0, 180);
    const chapterText = String(req.body?.chapterText || '').trim();
    const voiceId = String(req.body?.voiceId || DEFAULT_VOICE_ID).trim();
    const modelId = String(req.body?.modelId || 'eleven_multilingual_v2').trim();
    const language = String(req.body?.language || 'pt-BR').trim();
    const previousChapterTail = String(req.body?.previousChapterTail || '').trim().slice(-400);
    const nextChapterHead = String(req.body?.nextChapterHead || '').trim().slice(0, 400);
    const includeTitle = req.body?.includeTitle !== false;
    const paragraphPauseMs = Math.max(0, Math.min(2000, Math.round(Number(req.body?.paragraphPauseMs ?? 600))));
    const stability = Math.max(0, Math.min(1, Number(req.body?.stability ?? 0.5)));
    const similarityBoost = Math.max(0, Math.min(1, Number(req.body?.similarityBoost ?? 0.75)));
    const style = Math.max(0, Math.min(1, Number(req.body?.style ?? 0.15)));
    const speed = Math.max(0.7, Math.min(1.2, Number(req.body?.speed ?? 1.0)));
    const speakerBoost = req.body?.speakerBoost !== false;
    const forceRegenerate = Boolean(req.body?.forceRegenerate);
    const clientKey = String(req.body?.idempotencyKey || '').trim().slice(0, 128);

    // Ownership authorization check
    if (!SAFE_ID_RE.test(bookId) || !SAFE_ID_RE.test(chapterId) || !SAFE_ID_RE.test(bookOwnerId)) {
      res.status(400).json({ error: 'Identificadores de livro ou capítulo inválidos.' });
      return;
    }
    if (bookOwnerId !== user.uid && !user.isOwner) {
      res.status(403).json({ error: 'Sem permissão para narrar capítulos de outro autor.' });
      return;
    }
    if (!SAFE_VOICE_ID_RE.test(voiceId) || !SAFE_MODEL_ID_RE.test(modelId)) {
      res.status(400).json({ error: 'Voice ID ou Model ID inválido.' });
      return;
    }
    if (!ALLOWED_LANG_CODES.has(language)) {
      res.status(400).json({ error: 'Idioma não suportado. Use PT, EN, FR, ES, JA, KO ou RU.' });
      return;
    }
    if (!chapterText || chapterText.length < 2) {
      res.status(400).json({ error: 'O capítulo está vazio e não pode ser narrado.' });
      return;
    }
    if (chapterText.length > 200000) {
      res.status(400).json({ error: 'Capítulo excede o limite de 200.000 caracteres.' });
      return;
    }

    // Preserve exact original text verbatim
    const fullNarrationText =
      includeTitle && chapterTitle ? `${chapterTitle}.\n\n${chapterText}` : chapterText;

    const textHash = crypto.createHash('sha256').update(fullNarrationText).digest('hex').slice(0, 16);
    const cacheKey = clientKey
      ? `${user.uid}:${clientKey}`
      : `${user.uid}:${bookId}:${chapterId}:${voiceId}:${modelId}:${textHash}`;

    pruneGenerationCache();

    // Prevent duplicate billing if same request is in-flight or already completed
    const existing = generationCache.get(cacheKey);
    if (existing && !forceRegenerate) {
      if (existing.status === 'in_flight' && existing.promise) {
        try {
          const waited = await existing.promise;
          res.json({ ...waited, deduplicated: true });
          return;
        } catch (err) {
          res.status(500).json({
            error: err instanceof Error ? err.message : 'Falha na geração em andamento.',
          });
          return;
        }
      }
      if (existing.status === 'done' && existing.result) {
        res.json({ ...existing.result, deduplicated: true });
        return;
      }
    }

    const apiKey = getElevenLabsKey();
    const jobPromise = (async (): Promise<Record<string, unknown>> => {
      // 1. Validate voice availability before consuming characters
      await fetchElevenLabsVoiceById(apiKey, voiceId);

      // 2. Sentence-aware chunking preserving every word
      const segments = splitChapterIntoSegments(fullNarrationText, 1500);
      const mp3Parts: Buffer[] = [];
      let totalChars = 0;

      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        const prevText =
          i === 0 ? previousChapterTail : segments[i - 1].text.slice(-400);
        const nextText =
          i === segments.length - 1 ? nextChapterHead : segments[i + 1].text.slice(0, 400);

        const bodyPayload: Record<string, unknown> = {
          text: seg.text,
          model_id: modelId,
          voice_settings: {
            stability,
            similarity_boost: similarityBoost,
            style,
            use_speaker_boost: speakerBoost,
            speed,
          },
        };
        // ElevenLabs textual continuity fields (preserve prosody & pronunciation across chunks)
        if (prevText) bodyPayload.previous_text = prevText;
        if (nextText) bodyPayload.next_text = nextText;
        // Language code hint supported on flash/turbo v2.5 models
        if (modelId.includes('v2_5')) {
          bodyPayload.language_code = language.split('-')[0];
        }

        const ttsResp = await fetch(
          `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`,
          {
            method: 'POST',
            headers: {
              'xi-api-key': apiKey,
              'Content-Type': 'application/json',
              Accept: 'audio/mpeg',
            },
            body: JSON.stringify(bodyPayload),
          }
        );

        if (!ttsResp.ok) {
          const errText = await ttsResp.text().catch(() => '');
          throw new Error(
            `ElevenLabs retornou erro (${ttsResp.status}) no segmento ${i + 1}/${segments.length}: ${
              errText.slice(0, 180) || ttsResp.statusText
            }`
          );
        }

        const partBuf = Buffer.from(await ttsResp.arrayBuffer());
        if (partBuf.length === 0) {
          throw new Error(`Segmento ${i + 1} retornou áudio vazio.`);
        }
        mp3Parts.push(partBuf);
        totalChars += seg.text.length;

        if (seg.isParagraphEnd && i < segments.length - 1 && paragraphPauseMs > 0) {
          mp3Parts.push(makeSilenceMp3(paragraphPauseMs));
        }
      }

      const finalMp3 = Buffer.concat(mp3Parts);

      // 3. Upload final concatenated MP3 to Cloudinary (no Firebase Storage)
      const folder = `loritos-audiobooks/${user.uid}/${bookId}`;
      const publicId = `ch_${chapterId}`;
      const uploaded = await uploadMp3ToCloudinary(finalMp3, folder, publicId);

      const result = {
        ok: true,
        chapterId,
        audioUrl: uploaded.secureUrl,
        cloudinaryPublicId: uploaded.publicId,
        durationSec: uploaded.durationSec,
        bytes: uploaded.bytes,
        charsUsed: totalChars,
        chunksCount: segments.length,
        estimatedCostUsd: estimateCostUsd(totalChars, modelId),
        voiceId,
        modelId,
        language,
        generatedAt: new Date().toISOString(),
      };
      logServerOp(
        user.uid,
        'gerar_capitulo',
        'ok',
        `Livro ${bookId} / Cap ${chapterId}: ${segments.length} seg., ${totalChars} chars, ${uploaded.durationSec}s.`
      );
      return result;
    })();

    generationCache.set(cacheKey, {
      status: 'in_flight',
      promise: jobPromise,
      createdAt: Date.now(),
    });

    try {
      const result = await jobPromise;
      generationCache.set(cacheKey, {
        status: 'done',
        result,
        createdAt: Date.now(),
      });
      res.json(result);
    } catch (err) {
      generationCache.delete(cacheKey);
      const msg = err instanceof Error ? err.message : 'Falha ao gerar capítulo.';
      logServerOp(user.uid, 'gerar_capitulo', 'erro', msg);
      res.status(502).json({ error: msg });
    }
  });

  // 7. Delete Cloudinary audio asset (strictly scoped to caller's own folder)
  app.post('/api/audiobooks/delete-asset', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const cloud = getCloudinaryConfig();
    if (!cloud.configured) {
      res.status(503).json({
        code: 'MISSING_CONFIG',
        missing: getMissingSecrets().filter((s) => s.startsWith('CLOUDINARY_')),
        error: 'Cloudinary não está configurado nos Secrets do servidor.',
      });
      return;
    }
    const publicId = String(req.body?.publicId || '').trim();
    const bookOwnerId = String(req.body?.bookOwnerId || user.uid).trim();
    if (!isSafePublicId(publicId)) {
      res.status(400).json({ error: 'Identificador de arquivo inválido.' });
      return;
    }
    const ownPrefix = `loritos-audiobooks/${user.uid}/`;
    const ownerPrefix = SAFE_ID_RE.test(bookOwnerId) ? `loritos-audiobooks/${bookOwnerId}/` : '';
    const allowed =
      publicId.startsWith(ownPrefix) || (user.isOwner && ownerPrefix && publicId.startsWith(ownerPrefix));
    if (!allowed) {
      res.status(403).json({ error: 'Sem permissão para excluir este arquivo de áudio.' });
      return;
    }
    try {
      const deleted = await deleteCloudinaryAudioAsset(publicId);
      logServerOp(user.uid, 'excluir_audio', deleted ? 'ok' : 'erro', `Asset ${publicId}`);
      res.json({ ok: deleted });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Erro ao excluir áudio no Cloudinary.',
      });
    }
  });

  // 8. Public Cloudinary document storage status (zero secrets leaked)
  app.get('/api/files/status', (_req, res) => {
    const cloud = getCloudinaryConfig();
    res.json({
      cloudinaryConfigured: cloud.configured,
      missingSecrets: getMissingSecrets().filter((s) => s.startsWith('CLOUDINARY_')),
    });
  });

  // 9. Upload book document / generated PDF / cover to Cloudinary (owner-scoped)
  app.post(
    '/api/files/upload',
    express.json({ limit: '16mb' }),
    requireAuth,
    async (req: AuthedRequest, res) => {
      const user = req.authUser!;
      const cloud = getCloudinaryConfig();
      if (!cloud.configured) {
        res.status(503).json({
          code: 'MISSING_CONFIG',
          missing: getMissingSecrets().filter((s) => s.startsWith('CLOUDINARY_')),
          error: 'Cloudinary não está configurado no servidor.',
        });
        return;
      }

      const bookId = String(req.body?.bookId || '').trim();
      const bookOwnerId = String(req.body?.bookOwnerId || user.uid).trim();
      const docId = String(req.body?.docId || '').trim();
      const rawFileName = String(req.body?.fileName || 'documento.pdf').trim();
      const mimeType = String(req.body?.mimeType || 'application/pdf').trim().toLowerCase().split(';')[0];
      const kind = String(req.body?.kind || 'pdf_gerado').trim();
      const contentBase64 = String(req.body?.contentBase64 || '').trim();

      if (!SAFE_ID_RE.test(bookId) || !SAFE_ID_RE.test(bookOwnerId) || !SAFE_ID_RE.test(docId)) {
        res.status(400).json({ error: 'Identificadores de livro ou documento inválidos.' });
        return;
      }
      if (bookOwnerId !== user.uid && !user.isOwner) {
        res.status(403).json({ error: 'Sem permissão para enviar arquivos para o livro de outro autor.' });
        return;
      }
      if (!ALLOWED_DOCUMENT_MIMES.has(mimeType)) {
        res.status(400).json({ error: 'Tipo de arquivo não suportado para armazenamento.' });
        return;
      }
      if (!contentBase64) {
        res.status(400).json({ error: 'Conteúdo do arquivo vazio.' });
        return;
      }

      const buffer = Buffer.from(contentBase64, 'base64');
      if (buffer.length === 0 || buffer.length > 12 * 1024 * 1024) {
        res.status(400).json({ error: 'Tamanho de arquivo inválido (máx. 12 MB por envio na nuvem).' });
        return;
      }

      const safeExtMatch = rawFileName.toLowerCase().match(/\.([a-z0-9]{1,8})$/);
      const safeExt = safeExtMatch ? safeExtMatch[1] : 'bin';
      const safeFileName = rawFileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
      const isImage = kind === 'cover' && mimeType.startsWith('image/');
      const resourceType: CloudinaryResourceType = isImage ? 'image' : 'raw';
      const rootFolder = isImage ? 'loritos-covers' : 'loritos-documents';
      const folder = `${rootFolder}/${user.uid}/${bookId}`;
      const publicId = resourceType === 'raw' ? `${docId}.${safeExt}` : docId;

      try {
        const uploaded = await uploadFileToCloudinary(
          buffer,
          folder,
          publicId,
          safeFileName,
          mimeType,
          resourceType
        );
        logServerOp(
          user.uid,
          'enviar_arquivo',
          'ok',
          `${safeFileName} (${uploaded.bytes} bytes) -> ${uploaded.publicId}`
        );
        res.json({
          ok: true,
          secureUrl: uploaded.secureUrl,
          publicId: uploaded.publicId,
          resourceType: uploaded.resourceType,
          bytes: uploaded.bytes,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Falha ao salvar arquivo no Cloudinary.';
        logServerOp(user.uid, 'enviar_arquivo', 'erro', msg);
        res.status(502).json({ error: msg });
      }
    }
  );

  // 10. Unified delete endpoint for ANY author-owned Cloudinary asset (documents, PDFs, covers, audio)
  app.post('/api/files/delete', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const cloud = getCloudinaryConfig();
    if (!cloud.configured) {
      res.status(503).json({
        code: 'MISSING_CONFIG',
        missing: getMissingSecrets().filter((s) => s.startsWith('CLOUDINARY_')),
        error: 'Cloudinary não está configurado nos Secrets do servidor.',
      });
      return;
    }

    const publicId = String(req.body?.publicId || '').trim();
    const bookOwnerId = String(req.body?.bookOwnerId || user.uid).trim();
    const rawType = String(req.body?.resourceType || 'raw').trim();
    const resourceType: CloudinaryResourceType =
      rawType === 'image' || rawType === 'video' ? rawType : 'raw';

    if (!isSafePublicId(publicId)) {
      res.status(400).json({ error: 'Identificador de arquivo inválido.' });
      return;
    }

    if (!isAuthorizedAssetPrefix(publicId, user.uid, bookOwnerId, user.isOwner)) {
      logServerOp(
        user.uid,
        'excluir_arquivo_negado',
        'erro',
        `Tentativa negada para asset ${publicId}`
      );
      res.status(403).json({
        error: 'Sem permissão para excluir arquivos pertencentes a outro autor.',
      });
      return;
    }

    try {
      const outcome = await deleteCloudinaryAsset(publicId, resourceType);
      logServerOp(
        user.uid,
        'excluir_arquivo',
        outcome.ok ? 'ok' : 'erro',
        `Asset (${resourceType}) ${publicId} -> ${outcome.result}`
      );
      if (!outcome.ok) {
        res.status(502).json({
          ok: false,
          result: outcome.result,
          error: `Cloudinary não confirmou a exclusão (status: ${outcome.result}).`,
        });
        return;
      }
      res.json({ ok: true, deleted: true, result: outcome.result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao excluir arquivo no Cloudinary.';
      logServerOp(user.uid, 'excluir_arquivo', 'erro', msg);
      res.status(502).json({ error: msg });
    }
  });

  // 11. Recent server operation logs scoped to authenticated user
  app.get('/api/audiobooks/logs', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const logs = user.isOwner
      ? recentServerLogs.slice(0, 30)
      : recentServerLogs.filter((l) => l.uid === user.uid).slice(0, 20);
    res.json({ logs });
  });

  // --- Server-side Access Control, Protected eBook Download & Signed Audio Streaming ---
  const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents`;
  const AUDIO_TOKEN_SECRET =
    process.env.AUDIO_TOKEN_SECRET || crypto.randomBytes(32).toString('hex');
  const AUDIO_TOKEN_TTL_SEC = 600;
  const AUDIO_TOKEN_CACHE_MAX = 500;
  const SAFE_HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
  const audioTokenCache = new Map<string, { url: string; exp: number }>();

  interface FirestoreRestDoc {
    name?: string;
    fields?: Record<string, any>;
  }

  function decodeFirestoreValue(val: any): any {
    if (!val || typeof val !== 'object') return null;
    if ('stringValue' in val) return val.stringValue;
    if ('integerValue' in val) return Number(val.integerValue);
    if ('doubleValue' in val) return Number(val.doubleValue);
    if ('booleanValue' in val) return Boolean(val.booleanValue);
    if ('nullValue' in val) return null;
    if ('timestampValue' in val) return val.timestampValue;
    if ('arrayValue' in val) {
      const items = val.arrayValue?.values;
      return Array.isArray(items) ? items.map(decodeFirestoreValue) : [];
    }
    if ('mapValue' in val) {
      const out: Record<string, any> = {};
      const fields = val.mapValue?.fields;
      if (fields && typeof fields === 'object') {
        for (const [k, v] of Object.entries(fields)) {
          out[k] = decodeFirestoreValue(v);
        }
      }
      return out;
    }
    return null;
  }

  function firestoreDocToObject(doc: FirestoreRestDoc): Record<string, any> {
    const id = typeof doc.name === 'string' ? doc.name.split('/').pop() || '' : '';
    const out: Record<string, any> = { id };
    if (doc.fields && typeof doc.fields === 'object') {
      for (const [k, v] of Object.entries(doc.fields)) {
        out[k] = decodeFirestoreValue(v);
      }
    }
    return out;
  }

  function encodeDocPath(docPath: string): string {
    return docPath
      .split('/')
      .filter(Boolean)
      .map((seg) => encodeURIComponent(seg))
      .join('/');
  }

  async function firestoreGetDoc(
    docPath: string,
    idToken?: string
  ): Promise<Record<string, any> | null> {
    const headers: Record<string, string> = {};
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
    const resp = await fetch(`${FIRESTORE_REST_BASE}/${encodeDocPath(docPath)}`, {
      method: 'GET',
      headers,
    });
    if (resp.status === 404) return null;
    if (!resp.ok) {
      const err: any = new Error(`Firestore read failed (${resp.status})`);
      err.status = resp.status;
      throw err;
    }
    const json = (await resp.json()) as FirestoreRestDoc;
    return firestoreDocToObject(json);
  }

  async function firestoreListChapters(
    bookId: string,
    idToken?: string
  ): Promise<Record<string, any>[]> {
    const headers: Record<string, string> = {};
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
    const results: Record<string, any>[] = [];
    let pageToken = '';
    for (let page = 0; page < 20; page += 1) {
      const params = new URLSearchParams({ pageSize: '300' });
      if (pageToken) params.set('pageToken', pageToken);
      const url = `${FIRESTORE_REST_BASE}/books/${encodeURIComponent(bookId)}/chapters?${params.toString()}`;
      const resp = await fetch(url, { method: 'GET', headers });
      if (resp.status === 404) break;
      if (!resp.ok) {
        const err: any = new Error(`Firestore chapters read failed (${resp.status})`);
        err.status = resp.status;
        throw err;
      }
      const json = (await resp.json()) as {
        documents?: FirestoreRestDoc[];
        nextPageToken?: string;
      };
      if (Array.isArray(json.documents)) {
        for (const doc of json.documents) {
          results.push(firestoreDocToObject(doc));
        }
      }
      if (!json.nextPageToken) break;
      pageToken = json.nextPageToken;
    }
    results.sort((a, b) => (Number(a.orderIndex) || 0) - (Number(b.orderIndex) || 0));
    return results;
  }

  async function tryVerifyAuth(
    req: Request
  ): Promise<{ user: VerifiedUser; token: string } | null> {
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      return null;
    }
    const token = authHeader.slice(7).trim();
    if (!token) return null;
    try {
      const user = await verifyFirebaseIdToken(token);
      return { user, token };
    } catch {
      return null;
    }
  }

  function escapeHtml(raw: unknown): string {
    return String(raw ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeHexColor(raw: unknown, fallback: string): string {
    return typeof raw === 'string' && SAFE_HEX_COLOR_RE.test(raw.trim())
      ? raw.trim()
      : fallback;
  }

  function safeFileSlug(title: unknown): string {
    const normalized = String(title ?? 'ebook')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80);
    return normalized || 'ebook';
  }

  function isAllowedAudioUrl(raw: unknown): raw is string {
    if (typeof raw !== 'string' || !raw.trim()) return false;
    try {
      const parsed = new URL(raw.trim());
      return parsed.protocol === 'https:' && parsed.hostname === 'res.cloudinary.com';
    } catch {
      return false;
    }
  }

  function formatChapterContentHtml(rawContent: unknown): string {
    const text = String(rawContent ?? '').replace(/\r\n/g, '\n').trim();
    if (!text) return '<p></p>';
    // Strip any raw HTML tags before escaping so untrusted markup is never injected.
    const sanitized = text.replace(/<[^>]+>/g, '');
    return sanitized
      .split(/\n{2,}/)
      .map((block) => block.trim())
      .filter(Boolean)
      .map((block) => {
        if (block.startsWith('### ')) {
          return `<h3>${escapeHtml(block.slice(4))}</h3>`;
        }
        if (block.startsWith('> ')) {
          const lines = block
            .split('\n')
            .map((l) => escapeHtml(l.replace(/^>\s?/, '')))
            .join('<br />');
          return `<blockquote>${lines}</blockquote>`;
        }
        return `<p>${escapeHtml(block).replace(/\n/g, '<br />')}</p>`;
      })
      .join('\n');
  }

  function formatChapterTypeLabel(rawType: unknown): string {
    const labels: Record<string, string> = {
      chapter: 'Capítulo',
      prologue: 'Prólogo',
      epilogue: 'Epílogo',
      introduction: 'Introdução',
      preface: 'Prefácio',
      dedication: 'Dedicatória',
      acknowledgments: 'Agradecimentos',
      appendix: 'Apêndice',
      afterword: 'Posfácio',
      frontmatter: 'Abertura',
      backmatter: 'Encerramento',
    };
    const key = typeof rawType === 'string' ? rawType : 'chapter';
    return labels[key] || 'Capítulo';
  }

  interface AudioTokenPayload {
    b: string;
    c: string;
    jti: string;
    canDownload: boolean;
    exp: number;
  }

  function pruneAudioTokenCache(nowSec: number): void {
    for (const [key, entry] of audioTokenCache.entries()) {
      if (entry.exp <= nowSec) {
        audioTokenCache.delete(key);
      }
    }
    while (audioTokenCache.size >= AUDIO_TOKEN_CACHE_MAX) {
      const oldestKey = audioTokenCache.keys().next().value;
      if (!oldestKey) break;
      audioTokenCache.delete(oldestKey);
    }
  }

  function signAudioPayload(payloadB64: string): string {
    return crypto
      .createHmac('sha256', AUDIO_TOKEN_SECRET)
      .update(payloadB64)
      .digest('base64url');
  }

  function mintAudioToken(
    bookId: string,
    chapterId: string,
    audioUrl: string,
    canDownload: boolean
  ): string {
    const nowSec = Math.floor(Date.now() / 1000);
    const exp = nowSec + AUDIO_TOKEN_TTL_SEC;
    pruneAudioTokenCache(nowSec);
    const jti = crypto.randomBytes(16).toString('base64url');
    audioTokenCache.set(jti, { url: audioUrl, exp });
    const payload: AudioTokenPayload = { b: bookId, c: chapterId, jti, canDownload, exp };
    const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sigB64 = signAudioPayload(payloadB64);
    return `${payloadB64}.${sigB64}`;
  }

  function verifyAudioToken(
    token: string,
    bookId: string,
    chapterId: string
  ): { payload: AudioTokenPayload; url: string } | null {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payloadB64, sigB64] = parts;
    if (!payloadB64 || !sigB64) return null;
    const expectedSig = signAudioPayload(payloadB64);
    const sigBuf = Buffer.from(sigB64, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    let payload: AudioTokenPayload;
    try {
      payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    } catch {
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      !payload ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec ||
      payload.b !== bookId ||
      payload.c !== chapterId ||
      typeof payload.jti !== 'string'
    ) {
      return null;
    }
    const cached = audioTokenCache.get(payload.jti);
    if (!cached || cached.exp <= nowSec) {
      audioTokenCache.delete(payload.jti);
      return null;
    }
    return { payload, url: cached.url };
  }

  app.get('/api/books/:bookId/access', async (req: Request, res: Response) => {
    const bookId = String(req.params.bookId || '');
    if (!SAFE_ID_RE.test(bookId)) {
      return res.status(400).json({ error: 'Identificador de livro inválido.' });
    }
    const auth = await tryVerifyAuth(req);
    try {
      const book = await firestoreGetDoc(`books/${bookId}`, auth?.token);
      if (!book) {
        return res.status(404).json({ error: 'Livro não encontrado.' });
      }
      let ent: Record<string, any> | null = null;
      if (auth) {
        ent = await firestoreGetDoc(
          `entitlements/${auth.user.uid}_${bookId}`,
          auth.token
        ).catch(() => null);
      }
      const isOwner = Boolean(
        auth && (auth.user.isOwner || book.ownerId === auth.user.uid)
      );
      const clubSub = auth
        ? await firestoreGetDoc(`clubSubscriptions/${auth.user.uid}`, auth.token).catch(() => null)
        : null;
      const hasClubAccess = Boolean(
        clubSub && clubSub.status === 'ativo' && Number(clubSub.expiresAtMs) > Date.now()
      );
      const stripeEnt = auth
        ? await getStripeBookEntitlement(auth.user.uid, bookId).catch(() => null)
        : null;
      const hasEbook = Boolean(
        ent?.hasEbook === true || stripeEnt?.hasEbook === true || hasClubAccess
      );
      const hasAudiobook = Boolean(
        ent?.hasAudiobook === true || stripeEnt?.hasAudiobook === true || hasClubAccess
      );
      const hasPrint = Boolean(ent?.hasPrint === true || stripeEnt?.hasPrint === true);
      return res.json({
        isOwner,
        hasEbook,
        hasAudiobook,
        hasPrint,
        canDownloadEbook: isOwner || hasEbook,
        canListenFullAudio: isOwner || hasAudiobook,
        allowSampleRead: Boolean(book.allowSampleRead === true),
      });
    } catch (err: any) {
      if (err?.status === 403 && !auth) {
        return res.json({
          isOwner: false,
          hasEbook: false,
          hasAudiobook: false,
          hasPrint: false,
          canDownloadEbook: false,
          canListenFullAudio: false,
          allowSampleRead: false,
        });
      }
      const status = err?.status === 403 ? 403 : 502;
      return res.status(status).json({ error: 'Não foi possível verificar o acesso ao livro.' });
    }
  });

  app.get(
    '/api/books/:bookId/ebook',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const bookId = String(req.params.bookId || '');
      if (!SAFE_ID_RE.test(bookId)) {
        return res.status(400).json({ error: 'Identificador de livro inválido.' });
      }
      const user = req.authUser;
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!user || !token) {
        return res.status(401).json({ error: 'Autenticação necessária.' });
      }
      try {
        const book = await firestoreGetDoc(`books/${bookId}`, token);
        if (!book) {
          return res.status(404).json({ error: 'Livro não encontrado.' });
        }
        const ent = await firestoreGetDoc(
          `entitlements/${user.uid}_${bookId}`,
          token
        ).catch(() => null);
        const clubSub = await firestoreGetDoc(`clubSubscriptions/${user.uid}`, token).catch(
          () => null
        );
        const hasClubAccess = Boolean(
          clubSub && clubSub.status === 'ativo' && Number(clubSub.expiresAtMs) > Date.now()
        );
        const stripeEnt = await getStripeBookEntitlement(user.uid, bookId).catch(() => null);
        const canDownload =
          user.isOwner ||
          book.ownerId === user.uid ||
          ent?.hasEbook === true ||
          stripeEnt?.hasEbook === true ||
          hasClubAccess;
        if (!canDownload) {
          return res
            .status(403)
            .json({ error: 'Compra confirmada do eBook necessária para baixar o livro completo.' });
        }
        const chapters = await firestoreListChapters(bookId, token);
        const accentColor = safeHexColor(book.printSpec?.chapterHeadingColor, '#1D4ED8');
        const bodyColor = safeHexColor(book.printSpec?.bodyTextColor, '#1F2937');
        const navLinks = chapters
          .map((ch, i) => `<a href="#cap-${i + 1}">${escapeHtml(ch.title || `Capítulo ${i + 1}`)}</a>`)
          .join('\n      ');
        const bodyHtml = chapters
          .map((ch, i) => {
            const titleColor = safeHexColor(ch.titleColor, accentColor);
            return `
    <article id="cap-${i + 1}">
      <p class="kicker">${escapeHtml(formatChapterTypeLabel(ch.type))}</p>
      <h2 style="color:${escapeHtml(titleColor)};">${escapeHtml(ch.title || `Capítulo ${i + 1}`)}</h2>
      ${formatChapterContentHtml(ch.content)}
    </article>`;
          })
          .join('\n');

        const lang = escapeHtml(book.language || 'pt-BR');
        const title = escapeHtml(book.title || 'eBook');
        const subtitle = book.subtitle
          ? `<p class="subtitle">${escapeHtml(book.subtitle)}</p>`
          : '';
        const author = escapeHtml(book.authorName || 'Autor Independente');
        const publisher = escapeHtml(book.publisher || 'Edição Independente');
        const year = book.year ? ` · ${escapeHtml(book.year)}` : '';
        const synopsis = book.synopsis
          ? `<p class="synopsis">${escapeHtml(book.synopsis)}</p>`
          : '';

        const html = `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} — eBook</title>
  <style>
    body { font-family: Georgia, serif; background: #FAF9F6; color: ${escapeHtml(bodyColor)}; margin: 0; line-height: 1.75; }
    .wrap { max-width: 68ch; margin: 0 auto; padding: 48px 24px 96px; }
    header { border-bottom: 1px solid #DDD; padding-bottom: 32px; margin-bottom: 40px; }
    h1 { font-size: 2.2rem; margin: 0 0 10px; line-height: 1.15; }
    .subtitle { font-size: 1.15rem; color: #4B5563; font-style: italic; margin: 0 0 12px; }
    .author { font-family: system-ui, sans-serif; color: #4B5563; font-size: 0.95rem; margin: 0 0 16px; }
    .synopsis { color: #374151; margin: 0; }
    nav { display: flex; flex-direction: column; gap: 6px; margin-bottom: 48px; font-family: system-ui, sans-serif; font-size: 0.95rem; }
    nav a { color: ${escapeHtml(accentColor)}; text-decoration: none; }
    article { margin-bottom: 64px; border-top: 1px solid #EAEAEA; padding-top: 32px; }
    .kicker { font-family: system-ui, sans-serif; font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.1em; color: #6B7280; margin: 0 0 6px; }
    h2 { font-size: 1.6rem; margin: 0 0 20px; text-wrap: balance; }
    h3 { font-size: 1.2rem; margin: 20px 0 8px; }
    p { margin: 0 0 16px; }
    blockquote { border-left: 2px solid #9CA3AF; padding-left: 16px; margin: 20px 0; font-style: italic; color: #374151; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>${title}</h1>
      ${subtitle}
      <p class="author">${author} · ${publisher}${year}</p>
      ${synopsis}
    </header>
    <nav aria-label="Sumário">
      ${navLinks}
    </nav>
    ${bodyHtml}
  </div>
</body>
</html>`;

        const slug = safeFileSlug(book.title);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${slug}-ebook.html"`);
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).send(html);
      } catch (err: any) {
        const status = err?.status === 403 ? 403 : 502;
        return res.status(status).json({ error: 'Não foi possível gerar o download do eBook.' });
      }
    }
  );

  app.post('/api/books/:bookId/audio-token', async (req: Request, res: Response) => {
    const bookId = String(req.params.bookId || '');
    const chapterId = String(req.body?.chapterId || '');
    if (!SAFE_ID_RE.test(bookId) || !SAFE_ID_RE.test(chapterId)) {
      return res.status(400).json({ error: 'Identificadores de livro ou capítulo inválidos.' });
    }
    const auth = await tryVerifyAuth(req);
    try {
      const book = await firestoreGetDoc(`books/${bookId}`, auth?.token);
      if (!book) {
        return res.status(404).json({ error: 'Livro não encontrado.' });
      }
      const chapter = await firestoreGetDoc(
        `books/${bookId}/chapters/${chapterId}`,
        auth?.token
      );
      if (!chapter) {
        return res.status(404).json({ error: 'Capítulo não encontrado.' });
      }
      let ent: Record<string, any> | null = null;
      if (auth) {
        ent = await firestoreGetDoc(
          `entitlements/${auth.user.uid}_${bookId}`,
          auth.token
        ).catch(() => null);
      }
      const clubSub = auth
        ? await firestoreGetDoc(`clubSubscriptions/${auth.user.uid}`, auth.token).catch(() => null)
        : null;
      const hasClubAccess = Boolean(
        clubSub && clubSub.status === 'ativo' && Number(clubSub.expiresAtMs) > Date.now()
      );
      const stripeEnt = auth
        ? await getStripeBookEntitlement(auth.user.uid, bookId).catch(() => null)
        : null;
      const isOwnerOrBuyerAudio = Boolean(
        auth &&
          (auth.user.isOwner ||
            book.ownerId === auth.user.uid ||
            ent?.hasAudiobook === true ||
            stripeEnt?.hasAudiobook === true ||
            hasClubAccess)
      );
      const isAllowedSample = Boolean(
        book.allowSampleRead === true && chapter.isSample === true
      );
      if (!isOwnerOrBuyerAudio && !isAllowedSample) {
        if (!auth) {
          return res
            .status(401)
            .json({ error: 'Faça login e conclua a compra para ouvir este capítulo.' });
        }
        return res
          .status(403)
          .json({ error: 'Este capítulo está bloqueado até a confirmação do pagamento.' });
      }
      const rawAudioUrl = chapter.audioUrl || chapter.audiobookUrl;
      if (!isAllowedAudioUrl(rawAudioUrl)) {
        return res
          .status(404)
          .json({ error: 'Áudio não disponível para este capítulo.' });
      }
      const canDownload = Boolean(
        isOwnerOrBuyerAudio && book.audiobookInfo?.allowDownload !== false
      );
      const signedToken = mintAudioToken(bookId, chapterId, rawAudioUrl, canDownload);
      const baseStreamUrl = `/api/books/${encodeURIComponent(bookId)}/chapters/${encodeURIComponent(chapterId)}/audio?token=${encodeURIComponent(signedToken)}`;
      return res.json({
        streamUrl: baseStreamUrl,
        canDownload,
        ...(canDownload ? { downloadUrl: `${baseStreamUrl}&download=1` } : {}),
        expiresInSec: AUDIO_TOKEN_TTL_SEC,
      });
    } catch (err: any) {
      if (err?.status === 403 && !auth) {
        return res
          .status(401)
          .json({ error: 'Autenticação necessária para acessar este áudio.' });
      }
      const status = err?.status === 403 ? 403 : 502;
      return res.status(status).json({ error: 'Não foi possível autorizar a reprodução do áudio.' });
    }
  });

  app.get(
    '/api/books/:bookId/chapters/:chapterId/audio',
    async (req: Request, res: Response) => {
      const bookId = String(req.params.bookId || '');
      const chapterId = String(req.params.chapterId || '');
      if (!SAFE_ID_RE.test(bookId) || !SAFE_ID_RE.test(chapterId)) {
        return res.status(400).json({ error: 'Identificadores inválidos.' });
      }
      const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
      if (!token) {
        return res.status(401).json({ error: 'Token de acesso ao áudio ausente.' });
      }
      const verified = verifyAudioToken(token, bookId, chapterId);
      if (!verified) {
        return res.status(403).json({ error: 'Token de áudio inválido ou expirado.' });
      }
      const wantsDownload = req.query.download === '1';
      if (wantsDownload && !verified.payload.canDownload) {
        return res
          .status(403)
          .json({ error: 'Download do áudio não autorizado para esta prévia.' });
      }
      if (!isAllowedAudioUrl(verified.url)) {
        return res.status(403).json({ error: 'Origem de áudio não autorizada.' });
      }
      try {
        const upstreamHeaders: Record<string, string> = {};
        if (typeof req.headers.range === 'string' && req.headers.range.trim()) {
          upstreamHeaders.Range = req.headers.range.trim();
        }
        const upstream = await fetch(verified.url, {
          method: 'GET',
          headers: upstreamHeaders,
          redirect: 'error',
        });
        if (!upstream.ok && upstream.status !== 206) {
          return res.status(502).json({ error: 'Falha ao carregar o fluxo de áudio.' });
        }
        res.status(upstream.status);
        const contentType = upstream.headers.get('content-type');
        const contentLength = upstream.headers.get('content-length');
        const contentRange = upstream.headers.get('content-range');
        const acceptRanges = upstream.headers.get('accept-ranges');
        if (contentType) res.setHeader('Content-Type', contentType);
        if (contentLength) res.setHeader('Content-Length', contentLength);
        if (contentRange) res.setHeader('Content-Range', contentRange);
        if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
        res.setHeader('Cache-Control', 'no-store');
        if (wantsDownload) {
          res.setHeader(
            'Content-Disposition',
            `attachment; filename="${safeFileSlug(chapterId)}.mp3"`
          );
        }
        if (!upstream.body) {
          return res.end();
        }
        const reader = upstream.body.getReader();
        let closed = false;
        req.on('close', () => {
          closed = true;
          reader.cancel().catch(() => {});
        });
        while (!closed) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            const canContinue = res.write(Buffer.from(value));
            if (!canContinue && !closed) {
              await new Promise<void>((resolve) => {
                const onDone = () => {
                  res.off('drain', onDone);
                  res.off('close', onDone);
                  resolve();
                };
                res.once('drain', onDone);
                res.once('close', onDone);
              });
            }
          }
        }
        if (!res.writableEnded) {
          res.end();
        }
      } catch {
        if (!res.headersSent) {
          return res.status(502).json({ error: 'Erro ao transmitir o áudio autorizado.' });
        }
        if (!res.writableEnded) {
          res.end();
        }
      }
    }
  );

  interface FreeNeuralVoiceServer {
    id: string;
    label: string;
    gender: 'Feminina' | 'Masculina';
    locale: string;
    langs: string[];
    style: string;
  }

  const FREE_NEURAL_VOICES: FreeNeuralVoiceServer[] = [
    // Português (Brasil / Portugal)
    { id: 'pt-BR-FranciscaNeural', label: 'Francisca Neural', gender: 'Feminina', locale: 'pt-BR', langs: ['pt-BR'], style: 'Natural e expressiva (Brasil)' },
    { id: 'pt-PT-DuarteNeural', label: 'Duarte Neural', gender: 'Masculina', locale: 'pt-PT', langs: ['pt-BR'], style: 'Narrativa e estável (Portugal)' },
    { id: 'pt-BR-AntonioNeural', label: 'Antônio Neural', gender: 'Masculina', locale: 'pt-BR', langs: ['pt-BR'], style: 'Grave e narrativa (Brasil)' },
    // Inglês
    { id: 'en-US-AriaNeural', label: 'Aria Neural', gender: 'Feminina', locale: 'en-US', langs: ['en-US'], style: 'Natural' },
    { id: 'en-US-JennyNeural', label: 'Jenny Neural', gender: 'Feminina', locale: 'en-US', langs: ['en-US'], style: 'Amigável e clara' },
    { id: 'en-US-GuyNeural', label: 'Guy Neural', gender: 'Masculina', locale: 'en-US', langs: ['en-US'], style: 'Narração profissional' },
    { id: 'en-US-ChristopherNeural', label: 'Christopher Neural', gender: 'Masculina', locale: 'en-US', langs: ['en-US'], style: 'Profunda e clássica' },
    { id: 'en-US-BrianMultilingualNeural', label: 'Brian Multilíngue', gender: 'Masculina', locale: 'en-US', langs: ['en-US'], style: 'Equilibrada e estável · Multilíngue' },
    { id: 'en-US-EmmaMultilingualNeural', label: 'Emma Multilíngue', gender: 'Feminina', locale: 'en-US', langs: ['en-US'], style: 'Clara e suave · Multilíngue' },
    { id: 'en-US-AvaMultilingualNeural', label: 'Ava Multilíngue', gender: 'Feminina', locale: 'en-US', langs: ['en-US'], style: 'Ultra natural · Multilíngue' },
    { id: 'en-US-AndrewMultilingualNeural', label: 'Andrew Multilíngue', gender: 'Masculina', locale: 'en-US', langs: ['en-US'], style: 'Quente e envolvente · Multilíngue' },
    // Francês
    { id: 'fr-FR-YvetteNeural', label: 'Yvette Neural', gender: 'Feminina', locale: 'fr-FR', langs: ['fr-FR'], style: 'Expressiva (França)' },
    { id: 'fr-FR-YvesNeural', label: 'Yves Neural', gender: 'Masculina', locale: 'fr-FR', langs: ['fr-FR'], style: 'Narrativa (França)' },
    { id: 'fr-CA-SylvieNeural', label: 'Sylvie Neural', gender: 'Feminina', locale: 'fr-CA', langs: ['fr-FR'], style: 'Natural (Canadá)' },
    { id: 'fr-CA-AntoineNeural', label: 'Antoine Neural', gender: 'Masculina', locale: 'fr-CA', langs: ['fr-FR'], style: 'Calma (Canadá)' },
    // Espanhol
    { id: 'es-ES-ElviraNeural', label: 'Elvira Neural', gender: 'Feminina', locale: 'es-ES', langs: ['es-ES'], style: 'Natural (Espanha)' },
    { id: 'es-ES-AlvaroNeural', label: 'Álvaro Neural', gender: 'Masculina', locale: 'es-ES', langs: ['es-ES'], style: 'Narrativa (Espanha)' },
    { id: 'es-ES-XimenaNeural', label: 'Ximena Neural', gender: 'Feminina', locale: 'es-ES', langs: ['es-ES'], style: 'Suave (Espanha)' },
    { id: 'es-MX-DaliaNeural', label: 'Dalia Neural', gender: 'Feminina', locale: 'es-MX', langs: ['es-ES'], style: 'Expressiva (México)' },
    { id: 'es-MX-JorgeNeural', label: 'Jorge Neural', gender: 'Masculina', locale: 'es-MX', langs: ['es-ES'], style: 'Profunda (México)' },
    // Japonês
    { id: 'ja-JP-NanamiNeural', label: 'Nanami Neural', gender: 'Feminina', locale: 'ja-JP', langs: ['ja-JP'], style: 'Natural' },
    { id: 'ja-JP-KeitaNeural', label: 'Keita Neural', gender: 'Masculina', locale: 'ja-JP', langs: ['ja-JP'], style: 'Narrativa' },
    // Coreano
    { id: 'ko-KR-SunHiNeural', label: 'SunHi Neural', gender: 'Feminina', locale: 'ko-KR', langs: ['ko-KR'], style: 'Natural' },
    { id: 'ko-KR-InJoonNeural', label: 'InJoon Neural', gender: 'Masculina', locale: 'ko-KR', langs: ['ko-KR'], style: 'Narrativa' },
    { id: 'ko-KR-HyunsuMultilingualNeural', label: 'Hyunsu Multilíngue', gender: 'Masculina', locale: 'ko-KR', langs: ['ko-KR'], style: 'Multilíngue natural' },
    // Russo
    { id: 'ru-RU-DmitryNeural', label: 'Dmitry Neural', gender: 'Masculina', locale: 'ru-RU', langs: ['ru-RU'], style: 'Narrativa e estável' },
    { id: 'ru-RU-SvetlanaNeural', label: 'Svetlana Neural', gender: 'Feminina', locale: 'ru-RU', langs: ['ru-RU'], style: 'Natural' },
  ];

  const FREE_NEURAL_VOICE_MAP = new Map(FREE_NEURAL_VOICES.map((v) => [v.id, v]));
  const FREE_TTS_MAX_TEXT_LEN = 900;
  const FREE_TTS_MAX_AUDIO_BYTES = 2 * 1024 * 1024;
  const FREE_TTS_MIN_AUDIO_BYTES = 501;
  const FREE_TTS_TIMEOUT_MS = 16000;
  const FREE_TTS_CACHE_MAX = 100;
  const FREE_TTS_RATE_WINDOW_MS = 60000;
  const FREE_TTS_RATE_LIMIT = 60;

  // Ordered by measured connection stability per language for transparent same-gender backup
  const FREE_TTS_STABLE_FALLBACKS: Record<string, string[]> = {
    'pt-BR': [
      'pt-BR-FranciscaNeural',
      'en-US-EmmaMultilingualNeural',
      'en-US-AvaMultilingualNeural',
      'pt-PT-DuarteNeural',
      'en-US-BrianMultilingualNeural',
      'en-US-AndrewMultilingualNeural',
      'ko-KR-HyunsuMultilingualNeural',
    ],
    'en-US': [
      'en-US-AriaNeural',
      'en-US-JennyNeural',
      'en-US-EmmaMultilingualNeural',
      'en-US-AvaMultilingualNeural',
      'en-US-GuyNeural',
      'en-US-ChristopherNeural',
      'en-US-BrianMultilingualNeural',
      'en-US-AndrewMultilingualNeural',
    ],
    'fr-FR': ['fr-FR-YvetteNeural', 'fr-CA-SylvieNeural', 'fr-FR-YvesNeural', 'fr-CA-AntoineNeural'],
    'es-ES': ['es-ES-ElviraNeural', 'es-MX-DaliaNeural', 'es-ES-AlvaroNeural', 'es-MX-JorgeNeural'],
    'ja-JP': ['ja-JP-NanamiNeural', 'ja-JP-KeitaNeural'],
    'ko-KR': ['ko-KR-SunHiNeural', 'ko-KR-HyunsuMultilingualNeural', 'ko-KR-InJoonNeural'],
    'ru-RU': [
      'ru-RU-DmitryNeural',
      'en-US-BrianMultilingualNeural',
      'en-US-AndrewMultilingualNeural',
      'ru-RU-SvetlanaNeural',
      'en-US-EmmaMultilingualNeural',
      'en-US-AvaMultilingualNeural',
    ],
  };

  const FREE_TTS_TARGET_LANG_MAP: Record<string, string> = {
    'pt-BR': 'pt',
    'en-US': 'en',
    'fr-FR': 'fr',
    'es-ES': 'es',
    'ja-JP': 'ja',
    'ko-KR': 'ko',
    'ru-RU': 'ru',
  };
  const FREE_TRANSLATE_CACHE_MAX = 200;
  const freeTranslateCache = new Map<string, { text: string; translated: boolean }>();
  const freeTtsCache = new Map<string, Buffer>();
  const freeTtsRateBuckets = new Map<string, number[]>();

  function getCachedTranslation(key: string): { text: string; translated: boolean } | null {
    const hit = freeTranslateCache.get(key);
    if (!hit) return null;
    freeTranslateCache.delete(key);
    freeTranslateCache.set(key, hit);
    return hit;
  }

  function setCachedTranslation(key: string, value: { text: string; translated: boolean }): void {
    if (freeTranslateCache.has(key)) freeTranslateCache.delete(key);
    freeTranslateCache.set(key, value);
    while (freeTranslateCache.size > FREE_TRANSLATE_CACHE_MAX) {
      const oldest = freeTranslateCache.keys().next().value;
      if (oldest === undefined) break;
      freeTranslateCache.delete(oldest);
    }
  }

  function normalizeLangBase(raw?: string): string {
    const lower = String(raw || '').trim().toLowerCase();
    if (!lower) return '';
    if (lower.startsWith('pt') || lower.includes('portug')) return 'pt';
    if (lower.startsWith('en') || lower.includes('ingl') || lower.includes('english')) return 'en';
    if (lower.startsWith('fr') || lower.includes('franc')) return 'fr';
    if (lower.startsWith('es') || lower.includes('espan') || lower.includes('spanish')) return 'es';
    if (lower.startsWith('ja') || lower.includes('japon') || lower.includes('japan')) return 'ja';
    if (lower.startsWith('ko') || lower.includes('corean') || lower.includes('korean')) return 'ko';
    if (lower.startsWith('ru') || lower.includes('russ')) return 'ru';
    return '';
  }

  async function translateViaMyMemory(
    rawText: string,
    sl: string,
    tl: string
  ): Promise<string | null> {
    if (!sl || sl === tl) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(rawText)}&langpair=${encodeURIComponent(`${sl}|${tl}`)}`;
      const resp = await fetch(url, { signal: controller.signal });
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        responseStatus?: number;
        responseData?: { translatedText?: string };
      };
      if (data?.responseStatus !== 200) return null;
      const out = String(data?.responseData?.translatedText || '').trim();
      if (!out || /MYMEMORY WARNING/i.test(out)) return null;
      if (out.toLowerCase() === rawText.trim().toLowerCase()) return null;
      if (tl === 'ru' && !/[А-Яа-яЁё]/.test(out) && !/[А-Яа-яЁё]/.test(rawText)) return null;
      return out;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function translateViaClients5(
    rawText: string,
    tl: string,
    sl?: string
  ): Promise<{ text: string; detectedSource: string } | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      const sourceParam = sl && sl !== tl ? sl : 'auto';
      const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(sourceParam)}&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(rawText)}`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: controller.signal,
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as any;
      if (Array.isArray(data) && Array.isArray(data[0]) && typeof data[0][0] === 'string') {
        return {
          text: String(data[0][0]).trim(),
          detectedSource: typeof data[0][1] === 'string' ? data[0][1].toLowerCase() : '',
        };
      }
      if (Array.isArray(data) && typeof data[0] === 'string') {
        return { text: String(data[0]).trim(), detectedSource: '' };
      }
      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function hasTargetScript(text: string, source: string, tl: string): boolean {
    if (tl === 'ru') return /[А-Яа-яЁё]/.test(text) && !/[А-Яа-яЁё]/.test(source);
    if (tl === 'ja') return /[\u3040-\u30ff\u4e00-\u9faf]/.test(text) && !/[\u3040-\u30ff\u4e00-\u9faf]/.test(source);
    if (tl === 'ko') return /[\uac00-\ud7af]/.test(text) && !/[\uac00-\ud7af]/.test(source);
    return false;
  }

  async function translateTextForSpeech(
    rawText: string,
    targetLangCode: string,
    sourceLangRaw: string | undefined,
    textHash: string
  ): Promise<{ text: string; translated: boolean }> {
    const tl = FREE_TTS_TARGET_LANG_MAP[targetLangCode];
    if (!tl) return { text: rawText, translated: false };

    const sl = normalizeLangBase(sourceLangRaw);
    // Zero external calls when user is listening in the book's own language
    if (sl && sl === tl) {
      return { text: rawText, translated: false };
    }

    const cacheKey = `${sl || 'auto'}|${tl}|${textHash}`;
    const cached = getCachedTranslation(cacheKey);
    if (cached) return cached;

    // 1. Primary: MyMemory (when explicit source language differs from target)
    if (sl && sl !== tl) {
      const mm = await translateViaMyMemory(rawText, sl, tl);
      if (mm) {
        const out = { text: mm.slice(0, 880), translated: true };
        setCachedTranslation(cacheKey, out);
        return out;
      }
    }

    // 2. Backup: clients5 translator (passes explicit sl when known)
    const c5 = await translateViaClients5(rawText, tl, sl);
    if (c5?.text) {
      const srcBase = c5.detectedSource.split('-')[0];
      const differsFromInput = c5.text.trim().toLowerCase() !== rawText.trim().toLowerCase();
      const translated = Boolean(
        differsFromInput &&
          ((sl && sl !== tl) ||
            (srcBase && srcBase !== tl) ||
            hasTargetScript(c5.text, rawText, tl))
      );
      const out = {
        text: (translated ? c5.text : rawText).slice(0, 880),
        translated,
      };
      setCachedTranslation(cacheKey, out);
      return out;
    }

    console.error(`[free-tts-translate] unavailable for ${sl || 'auto'}->${tl}`);
    return { text: rawText, translated: false };
  }

  function romanToInt(romanRaw: string): number | null {
    const roman = romanRaw.toUpperCase();
    if (!/^(?=[MDCLXVI])M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/.test(roman)) {
      return null;
    }
    const vals: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
    let total = 0;
    for (let i = 0; i < roman.length; i += 1) {
      const cur = vals[roman[i]] || 0;
      const next = vals[roman[i + 1]] || 0;
      total += cur < next ? -cur : cur;
    }
    return total > 0 && total <= 399 ? total : null;
  }

  const HEADING_ROMAN_RE =
    /\b(parte|cap[ií]tulo|cap\.|livro|libro|volume|volumen|vol\.|tomo|se[cç][aã]o|secci[oó]n|ato|acto|cena|escena|s[eé]culo|siglo|fase|etapa|[eé]poca|era|artigo|art[ií]culo|art\.|anexo|ap[eê]ndice|vers[ií]culo|salmo|canto|quadro|li[cç][aã]o|lecci[oó]n|m[oó]dulo|aula|classe|n[ií]vel|nivel|grau|grado|s[eé]rie|serie|edi[cç][aã]o|edici[oó]n|tabela|figura|gr[aá]fico|nota|part|chapter|ch\.|book|section|act|scene|century|phase|stage|article|appendix|verse|psalm|lesson|module|level|grade|series|edition|table|partie|chapitre|livre|tome|acte|sc[eè]ne|si[eè]cle|annexe|appendice|verset|psaume|chant|le[cç]on|niveau|tableau)(\s+)([IVXLCDM]+)\b(\s+)([^\s.,;:!?—–\-)]+)?/gi;

  function normalizeTextForSpeech(input: string): string {
    return input
      .replace(/[\u201C\u201D\u00AB\u00BB]/g, '"')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(
        HEADING_ROMAN_RE,
        (full, keyword, sp1, roman, sp2, nextWord) => {
          const num = romanToInt(roman);
          if (!num) return full;
          // Insert a brief natural pause when a title word follows immediately (e.g. "PARTE I A DESCOBERTA" -> "PARTE 1, A DESCOBERTA")
          if (nextWord) {
            return `${keyword}${sp1}${num},${sp2}${nextWord}`;
          }
          return `${keyword}${sp1}${num}${sp2}`;
        }
      )
      // Also handle heading + Roman numeral right at end of string or before punctuation
      .replace(
        /\b(parte|cap[ií]tulo|cap\.|livro|libro|volume|volumen|vol\.|tomo|se[cç][aã]o|secci[oó]n|ato|acto|cena|escena|s[eé]culo|siglo|fase|etapa|artigo|art[ií]culo|anexo|ap[eê]ndice|vers[ií]culo|salmo|canto|li[cç][aã]o|m[oó]dulo|aula|n[ií]vel|grau|s[eé]rie|edi[cç][aã]o|part|chapter|book|section|act|scene|century|phase|article|appendix|verse|psalm|lesson|module|level|grade|series|edition|partie|chapitre|livre|tome|acte|sc[eè]ne|si[eè]cle)(\s+)([IVXLCDM]+)(?=$|[\s.,;:!?—–\-)])/gi,
        (full, keyword, sp, roman) => {
          const num = romanToInt(roman);
          return num ? `${keyword}${sp}${num}` : full;
        }
      );
  }

  function escapeSsmlText(input: string): string {
    return normalizeTextForSpeech(input)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
      .replace(/\.{2,}/g, (m) => (m.length >= 3 ? '…' : '.'))
      .replace(/([!?…:;])\s*\./g, '$1')
      .replace(/\s{2,}/g, ' ')
      .trim()
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function isFreeTtsRateLimited(key: string): boolean {
    const now = Date.now();
    const cutoff = now - FREE_TTS_RATE_WINDOW_MS;
    const prev = freeTtsRateBuckets.get(key) || [];
    const active = prev.filter((ts) => ts > cutoff);
    if (active.length >= FREE_TTS_RATE_LIMIT) {
      freeTtsRateBuckets.set(key, active);
      return true;
    }
    active.push(now);
    freeTtsRateBuckets.set(key, active);
    if (freeTtsRateBuckets.size > 500) {
      for (const [k, list] of freeTtsRateBuckets.entries()) {
        if (!list.some((ts) => ts > cutoff)) freeTtsRateBuckets.delete(k);
      }
    }
    return false;
  }

  function getCachedFreeTts(key: string): Buffer | null {
    const hit = freeTtsCache.get(key);
    if (!hit) return null;
    freeTtsCache.delete(key);
    freeTtsCache.set(key, hit);
    return hit;
  }

  function setCachedFreeTts(key: string, buf: Buffer): void {
    if (freeTtsCache.has(key)) freeTtsCache.delete(key);
    freeTtsCache.set(key, buf);
    while (freeTtsCache.size > FREE_TTS_CACHE_MAX) {
      const oldest = freeTtsCache.keys().next().value;
      if (oldest === undefined) break;
      freeTtsCache.delete(oldest);
    }
  }

  function buildFreeNeuralCandidates(requestedVoiceId: string, targetLang?: string): string[] {
    const requested = FREE_NEURAL_VOICE_MAP.get(requestedVoiceId);
    if (!requested) return [requestedVoiceId];
    const primaryLang =
      targetLang && FREE_TTS_STABLE_FALLBACKS[targetLang]
        ? targetLang
        : requested.langs[0] || 'pt-BR';
    const pool = FREE_TTS_STABLE_FALLBACKS[primaryLang] || [];
    // STRICTLY keep backup voices the same gender as requested so a female voice never becomes male (or vice versa)
    const sameGender = pool.filter(
      (id) => id !== requestedVoiceId && FREE_NEURAL_VOICE_MAP.get(id)?.gender === requested.gender
    );
    return [requestedVoiceId, ...sameGender.slice(0, 2)];
  }

  async function synthesizeFreeNeuralOnce(
    voiceId: string,
    escapedText: string,
    targetLang?: string
  ): Promise<Buffer> {
    const voiceMeta = FREE_NEURAL_VOICE_MAP.get(voiceId);
    if (!voiceMeta) {
      throw new Error(`Voz neural desconhecida: ${voiceId}`);
    }
    const isMultilingual = /MultilingualNeural$/i.test(voiceMeta.id);
    const effectiveLocale =
      isMultilingual && targetLang && FREE_TTS_TARGET_LANG_MAP[targetLang]
        ? targetLang
        : voiceMeta.locale;
    const tts = new MsEdgeTTS({
      connectionTimeoutMs: 7000,
      synthesisTimeoutMs: FREE_TTS_TIMEOUT_MS,
    });
    try {
      await tts.setMetadata(voiceMeta.id, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, {
        voiceLocale: effectiveLocale,
      });
      // Clean raw SSML without extra <prosody> wrapper halves latency and improves stability
      const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${effectiveLocale}"><voice name="${voiceMeta.id}">${escapedText}</voice></speak>`;
      const { audioStream } = tts.rawToStream(ssml);
      const chunks: Buffer[] = [];
      let totalBytes = 0;

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = (err?: Error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (err) reject(err);
          else resolve();
        };
        const timer = setTimeout(() => {
          try {
            audioStream.destroy();
          } catch {
            // ignore
          }
          finish(new Error('Tempo esgotado na síntese de voz.'));
        }, FREE_TTS_TIMEOUT_MS);

        audioStream.on('data', (chunk: Buffer | Uint8Array) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          totalBytes += buf.length;
          if (totalBytes > FREE_TTS_MAX_AUDIO_BYTES) {
            try {
              audioStream.destroy();
            } catch {
              // ignore
            }
            finish(new Error('Áudio gerado excedeu o limite permitido.'));
            return;
          }
          chunks.push(buf);
        });
        audioStream.on('end', () => finish());
        audioStream.on('error', (err: Error) => finish(err));
      });

      const merged = Buffer.concat(chunks);
      if (merged.length < FREE_TTS_MIN_AUDIO_BYTES) {
        throw new Error('Áudio sintetizado incompleto.');
      }
      return merged;
    } finally {
      try {
        tts.close();
      } catch {
        // ignore close errors
      }
    }
  }

  async function synthesizeFreeNeuralMp3WithFallback(
    requestedVoiceId: string,
    rawText: string,
    textHash: string,
    targetLang?: string
  ): Promise<{ mp3: Buffer; usedVoiceId: string; usedFallback: boolean }> {
    const escapedText = escapeSsmlText(rawText);
    const candidates = buildFreeNeuralCandidates(requestedVoiceId, targetLang);
    let lastError: unknown = null;

    for (let cIdx = 0; cIdx < candidates.length; cIdx += 1) {
      const candidateId = candidates[cIdx];
      const cacheKey = `${candidateId}|${targetLang || 'default'}|${textHash}`;
      const cached = getCachedFreeTts(cacheKey);
      if (cached) {
        return {
          mp3: cached,
          usedVoiceId: candidateId,
          usedFallback: candidateId !== requestedVoiceId,
        };
      }

      const maxAttempts = cIdx === 0 ? 2 : 1;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          const mp3 = await synthesizeFreeNeuralOnce(candidateId, escapedText, targetLang);
          setCachedFreeTts(cacheKey, mp3);
          return {
            mp3,
            usedVoiceId: candidateId,
            usedFallback: candidateId !== requestedVoiceId,
          };
        } catch (err: any) {
          lastError = err;
          const msg = String(err?.message || err || '');
          const isTransient =
            /turn\.end|truncated|closed before|ECONNRESET|socket|tempo esgotado|timeout|incompleto/i.test(
              msg
            );
          console.error(
            `[free-tts] voice=${candidateId} lang=${targetLang || 'default'} attempt=${attempt}/${maxAttempts} err=${msg}`
          );
          if (!isTransient) break;
          if (attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, attempt * 140));
          }
        }
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error('Falha na síntese neural gratuita.');
  }

  app.get('/api/tts/free/voices', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.json({ voices: FREE_NEURAL_VOICES });
  });

  const FREE_TTS_PREVIEW_PHRASES: Record<string, string> = {
    'pt-BR': 'Bem-vindo a este audiolivro. Prepare-se para uma ótima leitura em voz alta.',
    'en-US': 'Welcome to this audiobook. Get ready for a clear and engaging narration.',
    'fr-FR': 'Bienvenue dans ce livre audio. Préparez-vous à une écoute agréable.',
    'es-ES': 'Bienvenido a este audiolibro. Prepárate para una narración clara y envolvente.',
    'ja-JP': 'このオーディオブックへようこそ。心地よい朗読をお楽しみください。',
    'ko-KR': '이 오디오북에 오신 것을 환영합니다. 편안한 낭독을 즐겨 보세요.',
    'ru-RU': 'Добро пожаловать в эту аудиокнигу. Приятного прослушивания.',
  };

  app.post('/api/tts/free/preview', async (req: Request, res: Response) => {
    const voiceId = String(req.body?.voiceId || '').trim();
    const requestedLang = String(req.body?.lang || 'pt-BR').trim();
    if (!FREE_NEURAL_VOICE_MAP.has(voiceId)) {
      return res.status(400).json({ error: 'Voz neural não reconhecida.' });
    }
    const auth = await tryVerifyAuth(req);
    const rateKey = auth?.user.uid ? `preview:uid:${auth.user.uid}` : `preview:ip:${req.ip || 'unknown'}`;
    if (isFreeTtsRateLimited(rateKey)) {
      return res.status(429).json({ error: 'Muitas prévias solicitadas. Aguarde um instante.' });
    }
    const safePreviewLang = FREE_TTS_TARGET_LANG_MAP[requestedLang] ? requestedLang : 'pt-BR';
    const phrase = FREE_TTS_PREVIEW_PHRASES[safePreviewLang];
    try {
      const textHash = crypto.createHash('sha256').update(phrase).digest('hex');
      const result = await synthesizeFreeNeuralMp3WithFallback(
        voiceId,
        phrase,
        textHash,
        safePreviewLang
      );
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Content-Length', String(result.mp3.length));
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Neural-Voice-Used', result.usedVoiceId);
      if (result.usedFallback) res.setHeader('X-Neural-Fallback', '1');
      return res.status(200).send(result.mp3);
    } catch (err: any) {
      console.error('[free-tts-preview] failed:', err?.message || err);
      return res.status(502).json({ error: 'Não foi possível gerar a prévia neural agora.' });
    }
  });

  app.post('/api/tts/free/synthesize', async (req: Request, res: Response) => {
    const bookId = String(req.body?.bookId || '').trim();
    const chapterId = String(req.body?.chapterId || '').trim();
    const voiceId = String(req.body?.voiceId || '').trim();
    const requestedTargetLang = String(req.body?.targetLang || '').trim();
    const targetLang = FREE_TTS_TARGET_LANG_MAP[requestedTargetLang] ? requestedTargetLang : '';
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';

    if (!SAFE_ID_RE.test(bookId) || !SAFE_ID_RE.test(chapterId)) {
      return res.status(400).json({ error: 'Identificadores de livro ou capítulo inválidos.' });
    }
    if (!FREE_NEURAL_VOICE_MAP.has(voiceId)) {
      return res.status(400).json({ error: 'Voz neural não reconhecida.' });
    }
    if (rawText.length < 1 || rawText.length > FREE_TTS_MAX_TEXT_LEN) {
      return res.status(400).json({
        error: `O trecho de texto deve ter entre 1 e ${FREE_TTS_MAX_TEXT_LEN} caracteres.`,
      });
    }

    const auth = await tryVerifyAuth(req);
    const rateKey = auth?.user.uid ? `uid:${auth.user.uid}` : `ip:${req.ip || 'unknown'}`;
    if (isFreeTtsRateLimited(rateKey)) {
      return res.status(429).json({ error: 'Muitas solicitações de áudio. Aguarde um instante.' });
    }

    try {
      const book = await firestoreGetDoc(`books/${bookId}`, auth?.token);
      if (!book) {
        return res.status(404).json({ error: 'Livro não encontrado.' });
      }
      const chapter = await firestoreGetDoc(
        `books/${bookId}/chapters/${chapterId}`,
        auth?.token
      );
      if (!chapter) {
        return res.status(404).json({ error: 'Capítulo não encontrado.' });
      }
      let ent: Record<string, any> | null = null;
      if (auth) {
        ent = await firestoreGetDoc(
          `entitlements/${auth.user.uid}_${bookId}`,
          auth.token
        ).catch(() => null);
      }
      const clubSub = auth
        ? await firestoreGetDoc(`clubSubscriptions/${auth.user.uid}`, auth.token).catch(() => null)
        : null;
      const hasClubAccess = Boolean(
        clubSub && clubSub.status === 'ativo' && Number(clubSub.expiresAtMs) > Date.now()
      );
      const stripeEnt = auth
        ? await getStripeBookEntitlement(auth.user.uid, bookId).catch(() => null)
        : null;
      const isOwnerOrBuyerAudio = Boolean(
        auth &&
          (auth.user.isOwner ||
            book.ownerId === auth.user.uid ||
            ent?.hasAudiobook === true ||
            stripeEnt?.hasAudiobook === true ||
            hasClubAccess)
      );
      const isAllowedSample = Boolean(
        book.allowSampleRead === true && chapter.isSample === true
      );
      if (!isOwnerOrBuyerAudio && !isAllowedSample) {
        if (!auth) {
          return res
            .status(401)
            .json({ error: 'Faça login e conclua a compra para ouvir este capítulo.' });
        }
        return res
          .status(403)
          .json({ error: 'Este capítulo está bloqueado até a confirmação do pagamento.' });
      }

      const normalizedSourceText = normalizeTextForSpeech(rawText);
      const rawHash = crypto.createHash('sha256').update(normalizedSourceText).digest('hex');
      const finalLang = targetLang || FREE_NEURAL_VOICE_MAP.get(voiceId)?.locale || '';
      const txResult = FREE_TTS_TARGET_LANG_MAP[finalLang]
        ? await translateTextForSpeech(normalizedSourceText, finalLang, book.language, rawHash)
        : { text: normalizedSourceText, translated: false };
      const speakTextHash = txResult.translated
        ? crypto.createHash('sha256').update(`${finalLang}|${txResult.text}`).digest('hex')
        : rawHash;
      const result = await synthesizeFreeNeuralMp3WithFallback(
        voiceId,
        txResult.text,
        speakTextHash,
        finalLang || undefined
      );

      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Content-Length', String(result.mp3.length));
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Neural-Voice-Used', result.usedVoiceId);
      if (txResult.translated) {
        res.setHeader('X-Neural-Translated', '1');
        res.setHeader('X-Neural-Target-Lang', finalLang);
      }
      if (result.usedFallback) {
        res.setHeader('X-Neural-Fallback', '1');
      }
      return res.status(200).send(result.mp3);
    } catch (err: any) {
      if (err?.status === 403 && !auth) {
        return res
          .status(401)
          .json({ error: 'Autenticação necessária para acessar este áudio.' });
      }
      if (err?.status === 403) {
        return res
          .status(403)
          .json({ error: 'Este capítulo está bloqueado até a confirmação do pagamento.' });
      }
      console.error('[free-tts] request failed:', err?.message || err);
      return res.status(502).json({
        error: 'Serviço de voz neural temporariamente indisponível. Usando voz do navegador.',
      });
    }
  });

  // --- Stripe Checkout, Webhook Verification & Authoritative Entitlement Sync ---
  interface StripeEntitlementRecord {
    buyerId: string;
    bookId: string;
    hasEbook: boolean;
    hasAudiobook: boolean;
    hasPrint: boolean;
    orderId: string;
    sessionId: string;
    paidAt: number;
  }

  const stripeWebhookConfirmedMap = new Map<string, StripeEntitlementRecord>();
  const stripeBuyerSyncCache = new Map<
    string,
    { syncedAt: number; records: Map<string, StripeEntitlementRecord> }
  >();
  const STRIPE_SYNC_TTL_MS = 30_000;

  function mergeStripeRecord(
    target: Map<string, StripeEntitlementRecord>,
    rec: StripeEntitlementRecord
  ) {
    const key = `${rec.buyerId}_${rec.bookId}`;
    const prev = target.get(key);
    target.set(key, {
      buyerId: rec.buyerId,
      bookId: rec.bookId,
      hasEbook: Boolean(prev?.hasEbook || rec.hasEbook),
      hasAudiobook: Boolean(prev?.hasAudiobook || rec.hasAudiobook),
      hasPrint: Boolean(prev?.hasPrint || rec.hasPrint),
      orderId: rec.orderId || prev?.orderId || '',
      sessionId: rec.sessionId || prev?.sessionId || '',
      paidAt: Math.max(prev?.paidAt || 0, rec.paidAt || 0),
    });
  }

  interface StripeSubscriptionRecord {
    buyerId: string;
    subscriptionId: string;
    customerId: string;
    status: string;
    currentPeriodEnd: number;
    planPriceBrl: number;
    updatedAt: number;
  }

  const stripeActiveSubsMap = new Map<string, StripeSubscriptionRecord>();
  const stripeSubSyncCache = new Map<
    string,
    { syncedAt: number; record: StripeSubscriptionRecord | null }
  >();

  function getSubscriptionPriceBrl(): number {
    const raw = Number((process.env.SUBSCRIPTION_PRICE_BRL || '').trim().replace(',', '.'));
    if (Number.isFinite(raw) && raw >= 5 && raw <= 500) {
      return Math.round(raw * 100) / 100;
    }
    return 10.4;
  }

  function isSubRecordActive(rec: StripeSubscriptionRecord | null | undefined): boolean {
    if (!rec) return false;
    const statusOk = rec.status === 'active' || rec.status === 'trialing';
    if (!statusOk) return false;
    return rec.currentPeriodEnd === 0 || rec.currentPeriodEnd > Date.now();
  }

  function recordStripeSubscriptionObject(sub: any): StripeSubscriptionRecord | null {
    if (!sub || typeof sub !== 'object') return null;
    const meta = sub.metadata || {};
    const buyerId = typeof meta.buyerId === 'string' ? meta.buyerId.trim() : '';
    const subId = typeof sub.id === 'string' ? sub.id.trim() : '';
    if (!SAFE_ID_RE.test(buyerId) || !subId) return null;
    const unitAmt = Number(sub?.items?.data?.[0]?.price?.unit_amount) || 0;
    const rec: StripeSubscriptionRecord = {
      buyerId,
      subscriptionId: subId,
      customerId: typeof sub.customer === 'string' ? sub.customer.trim() : '',
      status: String(sub.status || ''),
      currentPeriodEnd: (Number(sub.current_period_end) || 0) * 1000,
      planPriceBrl: unitAmt > 0 ? Math.round(unitAmt) / 100 : getSubscriptionPriceBrl(),
      updatedAt: Date.now(),
    };
    stripeActiveSubsMap.set(buyerId, rec);
    stripeSubSyncCache.set(buyerId, { syncedAt: Date.now(), record: rec });
    return rec;
  }

  async function syncBuyerStripeSubscription(
    buyerId: string
  ): Promise<StripeSubscriptionRecord | null> {
    if (!buyerId || !SAFE_ID_RE.test(buyerId)) return null;
    const cached = stripeSubSyncCache.get(buyerId);
    if (cached && Date.now() - cached.syncedAt < STRIPE_SYNC_TTL_MS) {
      return cached.record || stripeActiveSubsMap.get(buyerId) || null;
    }

    const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
    if (!stripeKey) {
      return stripeActiveSubsMap.get(buyerId) || null;
    }

    try {
      const resp = await fetch('https://api.stripe.com/v1/subscriptions?status=all&limit=50', {
        headers: { Authorization: `Bearer ${stripeKey}` },
      });
      if (resp.ok) {
        const data = (await resp.json().catch(() => ({}))) as { data?: any[] };
        let best: StripeSubscriptionRecord | null = null;
        for (const sub of data.data || []) {
          if (sub?.metadata?.buyerId !== buyerId) continue;
          const rec = recordStripeSubscriptionObject(sub);
          if (!rec) continue;
          if (!best || (isSubRecordActive(rec) && !isSubRecordActive(best)) || rec.currentPeriodEnd > best.currentPeriodEnd) {
            best = rec;
          }
        }
        stripeSubSyncCache.set(buyerId, { syncedAt: Date.now(), record: best });
        if (best) return best;
      }
    } catch {
      // Keep webhook-confirmed record on transient network error
    }
    return stripeActiveSubsMap.get(buyerId) || null;
  }

  function recordStripeSessionPaid(session: any): StripeEntitlementRecord | null {
    if (!session) return null;
    const meta = session.metadata || {};
    if (session.mode === 'subscription' || meta.kind === 'club_monthly') {
      const buyerId = typeof meta.buyerId === 'string' ? meta.buyerId.trim() : '';
      const subId = typeof session.subscription === 'string' ? session.subscription.trim() : '';
      if (SAFE_ID_RE.test(buyerId) && (session.payment_status === 'paid' || session.status === 'complete')) {
        const existing = stripeActiveSubsMap.get(buyerId);
        const rec: StripeSubscriptionRecord = {
          buyerId,
          subscriptionId: subId || existing?.subscriptionId || '',
          customerId: typeof session.customer === 'string' ? session.customer.trim() : existing?.customerId || '',
          status: 'active',
          currentPeriodEnd:
            existing?.currentPeriodEnd && existing.currentPeriodEnd > Date.now()
              ? existing.currentPeriodEnd
              : Date.now() + 32 * 24 * 60 * 60 * 1000,
          planPriceBrl: (Number(session.amount_total) || 0) > 0
            ? Math.round(Number(session.amount_total)) / 100
            : getSubscriptionPriceBrl(),
          updatedAt: Date.now(),
        };
        stripeActiveSubsMap.set(buyerId, rec);
        stripeSubSyncCache.set(buyerId, { syncedAt: Date.now(), record: rec });
      }
      return null;
    }
    if (session.payment_status !== 'paid') return null;
    const buyerId = typeof meta.buyerId === 'string' ? meta.buyerId.trim() : '';
    const bookId = typeof meta.bookId === 'string' ? meta.bookId.trim() : '';
    const format = typeof meta.format === 'string' ? meta.format.trim() : '';
    if (!SAFE_ID_RE.test(buyerId) || !SAFE_ID_RE.test(bookId)) return null;
    if (!['ebook', 'audiobook', 'fisico'].includes(format)) return null;
    const rec: StripeEntitlementRecord = {
      buyerId,
      bookId,
      hasEbook: format === 'ebook',
      hasAudiobook: format === 'audiobook',
      hasPrint: format === 'fisico',
      orderId: typeof meta.orderId === 'string' ? meta.orderId.trim() : '',
      sessionId: typeof session.id === 'string' ? session.id.trim() : '',
      paidAt: Date.now(),
    };
    mergeStripeRecord(stripeWebhookConfirmedMap, rec);
    stripeBuyerSyncCache.delete(buyerId);
    return rec;
  }

  async function syncBuyerStripePurchases(
    buyerId: string
  ): Promise<Map<string, StripeEntitlementRecord>> {
    const out = new Map<string, StripeEntitlementRecord>();
    for (const rec of stripeWebhookConfirmedMap.values()) {
      if (rec.buyerId === buyerId) mergeStripeRecord(out, rec);
    }

    const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
    if (!stripeKey) return out;

    const cached = stripeBuyerSyncCache.get(buyerId);
    if (cached && Date.now() - cached.syncedAt < STRIPE_SYNC_TTL_MS) {
      for (const rec of cached.records.values()) mergeStripeRecord(out, rec);
      return out;
    }

    try {
      const resp = await fetch('https://api.stripe.com/v1/checkout/sessions?limit=50', {
        headers: { Authorization: `Bearer ${stripeKey}` },
      });
      if (resp.ok) {
        const data = (await resp.json().catch(() => ({}))) as { data?: any[] };
        const fresh = new Map<string, StripeEntitlementRecord>();
        for (const s of data.data || []) {
          if (s?.payment_status !== 'paid') continue;
          const m = s?.metadata || {};
          if (m.buyerId !== buyerId) continue;
          const rec: StripeEntitlementRecord = {
            buyerId,
            bookId: String(m.bookId || ''),
            hasEbook: m.format === 'ebook',
            hasAudiobook: m.format === 'audiobook',
            hasPrint: m.format === 'fisico',
            orderId: String(m.orderId || ''),
            sessionId: String(s.id || ''),
            paidAt: (Number(s.created) || 0) * 1000,
          };
          if (SAFE_ID_RE.test(rec.bookId)) {
            mergeStripeRecord(fresh, rec);
            mergeStripeRecord(out, rec);
          }
        }
        stripeBuyerSyncCache.set(buyerId, { syncedAt: Date.now(), records: fresh });
      }
    } catch {
      // Keep any webhook-confirmed purchases on transient network error
    }
    return out;
  }

  async function getStripeBookEntitlement(
    buyerId: string,
    bookId: string
  ): Promise<StripeEntitlementRecord | null> {
    if (!buyerId || !bookId) return null;
    const direct = stripeWebhookConfirmedMap.get(`${buyerId}_${bookId}`);
    if (direct && direct.hasEbook && direct.hasAudiobook) return direct;
    const sub = await syncBuyerStripeSubscription(buyerId);
    if (isSubRecordActive(sub)) {
      return {
        buyerId,
        bookId,
        hasEbook: true,
        hasAudiobook: true,
        hasPrint: Boolean(direct?.hasPrint),
        orderId: direct?.orderId || sub?.subscriptionId || 'club_monthly',
        sessionId: direct?.sessionId || sub?.subscriptionId || '',
        paidAt: direct?.paidAt || sub?.updatedAt || Date.now(),
      };
    }
    if (direct) return direct;
    const all = await syncBuyerStripePurchases(buyerId);
    return all.get(`${buyerId}_${bookId}`) || null;
  }

  function verifyStripeWebhookSignature(
    rawBody: Buffer,
    sigHeader: string,
    secret: string
  ): boolean {
    if (!sigHeader || !secret) return false;
    const parts = sigHeader.split(',').map((p) => p.trim());
    const tPart = parts.find((p) => p.startsWith('t='));
    const v1Parts = parts.filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
    if (!tPart || v1Parts.length === 0) return false;
    const ts = tPart.slice(2);
    const tsNum = Number(ts);
    if (!Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
      return false;
    }
    const payload = `${ts}.${rawBody.toString('utf8')}`;
    const expectedHex = crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    return v1Parts.some((candidate) => {
      try {
        const candBuf = Buffer.from(candidate, 'hex');
        return candBuf.length === expectedBuf.length && crypto.timingSafeEqual(candBuf, expectedBuf);
      } catch {
        return false;
      }
    });
  }

  function isNoValidPaymentMethodError(message: string): boolean {
    return /no valid payment method|activated payment methods|payment_method_types/i.test(message);
  }

  function formatStripeCheckoutError(rawMessage: string, fallback: string): string {
    if (!rawMessage) return fallback;
    if (
      /no valid payment method|activated payment methods|payment_method_type.*invalid|not activated/i.test(
        rawMessage
      )
    ) {
      return 'Nenhuma forma de pagamento compatível com BRL (Real) está ativa na Stripe. No painel da Stripe (modo Live), ative "Cartões" em Configurações → Formas de pagamento (dashboard.stripe.com/settings/payment_methods).';
    }
    if (/cannot currently make live charges|activation|onboarding/i.test(rawMessage)) {
      return 'A conta Stripe ainda não está liberada para cobranças reais (Live). Conclua a verificação pendente no painel da Stripe.';
    }
    return rawMessage;
  }

  async function createStripeCheckoutSession(
    stripeKey: string,
    params: URLSearchParams,
    contextLabel: string
  ): Promise<{ ok: boolean; id?: string; url?: string; error?: string }> {
    const postSession = async (bodyParams: URLSearchParams) => {
      const resp = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: bodyParams.toString(),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        id?: string;
        url?: string;
        error?: { message?: string; code?: string };
      };
      return { resp, data };
    };

    let { resp, data } = await postSession(params);
    if (!resp.ok || !data.url) {
      const firstErr = String(data.error?.message || '');
      if (isNoValidPaymentMethodError(firstErr) && !params.has('payment_method_types[0]')) {
        console.warn(
          `[stripe-checkout:${contextLabel}] Dynamic payment methods unavailable, retrying with card:`,
          firstErr
        );
        const retryParams = new URLSearchParams(params);
        retryParams.set('payment_method_types[0]', 'card');
        ({ resp, data } = await postSession(retryParams));
      }
    }

    if (!resp.ok || !data.url) {
      const errMsg = String(data.error?.message || '');
      console.error(`[stripe-checkout:${contextLabel}] failed:`, resp.status, data.error?.code || '', errMsg);
      return { ok: false, error: errMsg };
    }
    return { ok: true, id: data.id || '', url: data.url };
  }

  app.get('/api/payments/config', (_req: Request, res: Response) => {
    const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
    const stripeConfigured = Boolean(stripeKey);
    const webhookConfigured = Boolean((process.env.STRIPE_WEBHOOK_SECRET || '').trim());
    const stripeLiveMode = stripeKey.startsWith('sk_live_') || stripeKey.startsWith('rk_live_');
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      stripeConfigured,
      webhookConfigured,
      stripeLiveMode,
      subscriptionPriceBrl: getSubscriptionPriceBrl(),
      mode: stripeConfigured ? 'gateway' : 'manual',
    });
  });

  app.post('/api/payments/checkout', async (req: Request, res: Response) => {
    const auth = await tryVerifyAuth(req);
    if (!auth) {
      return res.status(401).json({ error: 'Faça login para iniciar o pagamento.' });
    }
    const bookId = String(req.body?.bookId || '').trim();
    const format = String(req.body?.format || '').trim();
    const orderId = typeof req.body?.orderId === 'string' && SAFE_ID_RE.test(req.body.orderId.trim())
      ? req.body.orderId.trim()
      : '';
    const quantity = Math.max(1, Math.min(100, Math.round(Number(req.body?.quantity) || 1)));

    if (!SAFE_ID_RE.test(bookId) || !['ebook', 'audiobook', 'fisico'].includes(format)) {
      return res.status(400).json({ error: 'Dados do item de checkout inválidos.' });
    }

    const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
    if (!stripeKey) {
      return res.status(501).json({
        error:
          'Checkout automático não está configurado neste servidor. Utilize Pix ou o link cadastrado e confirme manualmente na tabela de pedidos.',
      });
    }

    try {
      const book = await firestoreGetDoc(`books/${bookId}`, auth.token);
      if (!book || book.status !== 'publicado') {
        return res.status(404).json({ error: 'Livro não encontrado ou não publicado.' });
      }
      const formats = book.formats || {};
      const pricing = book.pricing || {};
      const enabled =
        (format === 'ebook' && formats.ebook === true) ||
        (format === 'audiobook' && formats.audiobook === true) ||
        (format === 'fisico' && formats.print === true);
      if (!enabled) {
        return res.status(400).json({ error: 'Este formato não está disponível para venda.' });
      }
      const unitPriceRaw =
        format === 'ebook'
          ? Number(pricing.ebook)
          : format === 'audiobook'
            ? Number(pricing.audiobook)
            : Number(pricing.print);
      if (!Number.isFinite(unitPriceRaw) || unitPriceRaw <= 0) {
        return res.status(400).json({ error: 'Preço do item inválido para checkout online.' });
      }
      const unitPrice = Math.round(unitPriceRaw * 100) / 100;

      let shippingFee = 0;
      if (format === 'fisico' && typeof book.ownerId === 'string' && SAFE_ID_RE.test(book.ownerId)) {
        const store = await firestoreGetDoc(`stores/${book.ownerId}`, auth.token).catch(() => null);
        const rawShip = Number(store?.printShippingFlatFee) || 0;
        if (rawShip > 0) shippingFee = Math.round(rawShip * 100) / 100;
      }

      const rawOrigin = String(process.env.APP_URL || '').trim();
      const host = req.get('x-forwarded-host') || req.get('host') || '';
      const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
      const fallbackBase = host ? `${proto}://${host}` : '';
      const appBaseUrl = (rawOrigin || fallbackBase).replace(/\/+$/, '');
      const formatLabel =
        format === 'ebook' ? 'eBook' : format === 'audiobook' ? 'Audiolivro' : 'Livro físico';

      const stripeParams = new URLSearchParams({
        mode: 'payment',
        client_reference_id: orderId || `${auth.user.uid}_${bookId}_${format}`,
        'line_items[0][price_data][currency]': 'brl',
        'line_items[0][price_data][product_data][name]': `${String(book.title || 'Obra').slice(0, 100)} (${formatLabel})`,
        'line_items[0][price_data][unit_amount]': String(Math.round(unitPrice * 100)),
        'line_items[0][quantity]': String(quantity),
        'metadata[buyerId]': auth.user.uid,
        'metadata[bookId]': bookId,
        'metadata[format]': format,
        'metadata[orderId]': orderId,
        'metadata[quantity]': String(quantity),
      });
      if (shippingFee > 0) {
        stripeParams.set('line_items[1][price_data][currency]', 'brl');
        stripeParams.set('line_items[1][price_data][product_data][name]', 'Frete físico');
        stripeParams.set('line_items[1][price_data][unit_amount]', String(Math.round(shippingFee * 100)));
        stripeParams.set('line_items[1][quantity]', '1');
      }
      if (auth.user.email) {
        stripeParams.set('customer_email', auth.user.email);
      }
      if (/^https?:\/\//i.test(appBaseUrl)) {
        stripeParams.set(
          'success_url',
          `${appBaseUrl}/?checkout=sucesso&session_id={CHECKOUT_SESSION_ID}`
        );
        stripeParams.set('cancel_url', `${appBaseUrl}/?checkout=cancelado`);
      }

      const stripeResult = await createStripeCheckoutSession(stripeKey, stripeParams, 'book');
      if (!stripeResult.ok || !stripeResult.url) {
        return res.status(502).json({
          error: formatStripeCheckoutError(
            stripeResult.error || '',
            'Falha ao criar checkout online.'
          ),
        });
      }
      return res.json({
        provider: 'stripe',
        sessionId: stripeResult.id || '',
        checkoutUrl: stripeResult.url,
        unitPrice,
        shippingFee,
        totalAmount: Math.round((unitPrice * quantity + shippingFee) * 100) / 100,
        quantity,
      });
    } catch (err: any) {
      console.error('[payments-checkout] error:', err?.message || err);
      return res.status(502).json({ error: 'Não foi possível iniciar o checkout agora.' });
    }
  });

  app.post(
    '/api/payments/webhook/stripe',
    express.raw({ type: 'application/json', limit: '2mb' }),
    (req: Request, res: Response) => {
      const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
      if (!webhookSecret) {
        return res.status(503).json({ error: 'Webhook Stripe não configurado.' });
      }
      const sigHeader = String(req.headers['stripe-signature'] || '');
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
      if (!verifyStripeWebhookSignature(rawBody, sigHeader, webhookSecret)) {
        return res.status(400).json({ error: 'Assinatura Stripe inválida.' });
      }
      try {
        const event = JSON.parse(rawBody.toString('utf8')) as {
          type?: string;
          data?: { object?: any };
        };
        if (
          event?.type === 'checkout.session.completed' ||
          event?.type === 'checkout.session.async_payment_succeeded'
        ) {
          recordStripeSessionPaid(event.data?.object);
        } else if (
          event?.type === 'customer.subscription.created' ||
          event?.type === 'customer.subscription.updated' ||
          event?.type === 'customer.subscription.deleted'
        ) {
          recordStripeSubscriptionObject(event.data?.object);
        }
        return res.json({ received: true });
      } catch {
        return res.status(400).json({ error: 'Payload de webhook inválido.' });
      }
    }
  );

  app.get('/api/payments/stripe/verify', async (req: Request, res: Response) => {
    const auth = await tryVerifyAuth(req);
    if (!auth) {
      return res.status(401).json({ error: 'Autenticação necessária.' });
    }
    const sessionId = String(req.query?.sessionId || '').trim();
    if (!/^cs_(?:test|live)_[A-Za-z0-9_]+$/.test(sessionId)) {
      return res.status(400).json({ error: 'Identificador de sessão inválido.' });
    }
    const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
    if (!stripeKey) {
      return res.status(501).json({ error: 'Stripe não configurada no servidor.' });
    }
    try {
      const resp = await fetch(
        `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
        { headers: { Authorization: `Bearer ${stripeKey}` } }
      );
      if (!resp.ok) {
        return res.status(404).json({ error: 'Sessão de pagamento não encontrada.' });
      }
      const session = (await resp.json()) as any;
      const buyerId = String(session?.metadata?.buyerId || '');
      if (!auth.user.isOwner && buyerId !== auth.user.uid) {
        return res.status(403).json({ error: 'Acesso negado a esta sessão de pagamento.' });
      }
      const paid = session?.payment_status === 'paid';
      if (paid) {
        recordStripeSessionPaid(session);
      }
      return res.json({
        paid,
        status: String(session?.status || ''),
        paymentStatus: String(session?.payment_status || ''),
        amountTotal: (Number(session?.amount_total) || 0) / 100,
        currency: String(session?.currency || 'brl').toUpperCase(),
        bookId: String(session?.metadata?.bookId || ''),
        format: String(session?.metadata?.format || ''),
        orderId: String(session?.metadata?.orderId || ''),
      });
    } catch {
      return res.status(502).json({ error: 'Não foi possível verificar o pagamento agora.' });
    }
  });

  app.get('/api/payments/stripe/my-purchases', async (req: Request, res: Response) => {
    const auth = await tryVerifyAuth(req);
    if (!auth) {
      return res.status(401).json({ error: 'Autenticação necessária.' });
    }
    const map = await syncBuyerStripePurchases(auth.user.uid);
    return res.json({
      purchases: Array.from(map.values()).map((r) => ({
        bookId: r.bookId,
        hasEbook: r.hasEbook,
        hasAudiobook: r.hasAudiobook,
        hasPrint: r.hasPrint,
        orderId: r.orderId,
        paidAt: r.paidAt,
      })),
    });
  });

  app.get('/api/payments/subscription/status', async (req: Request, res: Response) => {
    const auth = await tryVerifyAuth(req);
    if (!auth) {
      return res.status(401).json({ error: 'Autenticação necessária.' });
    }
    const sub = await syncBuyerStripeSubscription(auth.user.uid);
    const active = isSubRecordActive(sub);
    return res.json({
      active,
      status: sub?.status || 'none',
      currentPeriodEnd: sub?.currentPeriodEnd || 0,
      planPriceBrl: sub?.planPriceBrl || getSubscriptionPriceBrl(),
      subscriptionId: sub?.subscriptionId || '',
    });
  });

  app.post('/api/payments/subscription/checkout', async (req: Request, res: Response) => {
    const auth = await tryVerifyAuth(req);
    if (!auth) {
      return res.status(401).json({ error: 'Faça login para assinar o clube.' });
    }
    const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
    if (!stripeKey) {
      return res.status(501).json({
        error: 'A assinatura mensal pela Stripe ainda não está configurada neste servidor.',
      });
    }
    try {
      const priceBrl = getSubscriptionPriceBrl();
      const rawOrigin = String(process.env.APP_URL || '').trim();
      const host = req.get('x-forwarded-host') || req.get('host') || '';
      const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
      const fallbackBase = host ? `${proto}://${host}` : '';
      const appBaseUrl = (rawOrigin || fallbackBase).replace(/\/+$/, '');

      const params = new URLSearchParams({
        mode: 'subscription',
        client_reference_id: `sub_${auth.user.uid}`,
        'line_items[0][price_data][currency]': 'brl',
        'line_items[0][price_data][unit_amount]': String(Math.round(priceBrl * 100)),
        'line_items[0][price_data][recurring][interval]': 'month',
        'line_items[0][price_data][product_data][name]': "Clube Lorito's Publish — Acesso Total",
        'line_items[0][price_data][product_data][description]':
          'Leitura completa de todos os eBooks e audiolivros publicados no catálogo.',
        'line_items[0][quantity]': '1',
        'metadata[kind]': 'club_monthly',
        'metadata[buyerId]': auth.user.uid,
        'subscription_data[metadata][kind]': 'club_monthly',
        'subscription_data[metadata][buyerId]': auth.user.uid,
      });
      if (auth.user.email) {
        params.set('customer_email', auth.user.email);
      }
      if (/^https?:\/\//i.test(appBaseUrl)) {
        params.set('success_url', `${appBaseUrl}/?checkout=assinatura&session_id={CHECKOUT_SESSION_ID}`);
        params.set('cancel_url', `${appBaseUrl}/?checkout=cancelado`);
      }

      const stripeResult = await createStripeCheckoutSession(stripeKey, params, 'subscription');
      if (!stripeResult.ok || !stripeResult.url) {
        return res.status(502).json({
          error: formatStripeCheckoutError(
            stripeResult.error || '',
            'Não foi possível criar a assinatura na Stripe.'
          ),
        });
      }
      return res.json({
        sessionId: stripeResult.id || '',
        checkoutUrl: stripeResult.url,
        planPriceBrl: priceBrl,
      });
    } catch (err: any) {
      console.error('[subscription-checkout] error:', err?.message || err);
      return res.status(502).json({ error: 'Falha ao iniciar a assinatura mensal agora.' });
    }
  });

  app.post('/api/payments/subscription/portal', async (req: Request, res: Response) => {
    const auth = await tryVerifyAuth(req);
    if (!auth) {
      return res.status(401).json({ error: 'Autenticação necessária.' });
    }
    const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
    if (!stripeKey) {
      return res.status(501).json({ error: 'Stripe não configurada neste servidor.' });
    }
    const sub = await syncBuyerStripeSubscription(auth.user.uid);
    if (!sub?.customerId) {
      return res.status(404).json({ error: 'Nenhuma assinatura encontrada para esta conta.' });
    }
    try {
      const rawOrigin = String(process.env.APP_URL || '').trim();
      const host = req.get('x-forwarded-host') || req.get('host') || '';
      const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
      const returnUrl = (rawOrigin || (host ? `${proto}://${host}` : '')).replace(/\/+$/, '');
      const params = new URLSearchParams({ customer: sub.customerId });
      if (/^https?:\/\//i.test(returnUrl)) {
        params.set('return_url', `${returnUrl}/livros`);
      }
      const resp = await fetch('https://api.stripe.com/v1/billing_portal/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
      });
      const data = (await resp.json().catch(() => ({}))) as { url?: string; error?: { message?: string } };
      if (!resp.ok || !data.url) {
        return res.status(502).json({
          error:
            data.error?.message ||
            'Ative o Portal do Cliente no painel da Stripe para gerenciar assinaturas.',
        });
      }
      return res.json({ portalUrl: data.url });
    } catch {
      return res.status(502).json({ error: 'Não foi possível abrir o portal da assinatura.' });
    }
  });

  app.get('/api/payments/stripe/summary', async (req: Request, res: Response) => {
    const auth = await tryVerifyAuth(req);
    if (!auth) {
      return res.status(401).json({ error: 'Autenticação necessária.' });
    }
    if (!auth.user.isOwner) {
      const adminDoc = await firestoreGetDoc(`admins/${auth.user.uid}`, auth.token).catch(() => null);
      if (!adminDoc || adminDoc.active !== true) {
        return res.status(403).json({ error: 'Acesso restrito ao proprietário.' });
      }
    }
    const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
    if (!stripeKey) {
      return res.json({
        configured: false,
        liveMode: false,
        activeSubscribers: 0,
        mrrBrl: 0,
        paidOrdersRevenueBrl: 0,
        paidOrdersCount: 0,
        subscriptionPriceBrl: getSubscriptionPriceBrl(),
      });
    }
    try {
      const [subsResp, sessionsResp] = await Promise.all([
        fetch('https://api.stripe.com/v1/subscriptions?status=active&limit=100', {
          headers: { Authorization: `Bearer ${stripeKey}` },
        }),
        fetch('https://api.stripe.com/v1/checkout/sessions?limit=100', {
          headers: { Authorization: `Bearer ${stripeKey}` },
        }),
      ]);
      let activeSubscribers = 0;
      let mrrCents = 0;
      if (subsResp.ok) {
        const subsData = (await subsResp.json().catch(() => ({}))) as { data?: any[] };
        for (const s of subsData.data || []) {
          if (s?.status === 'active' || s?.status === 'trialing') {
            activeSubscribers += 1;
            const unit = Number(s?.items?.data?.[0]?.price?.unit_amount) || 0;
            const qty = Number(s?.items?.data?.[0]?.quantity) || 1;
            mrrCents += unit * qty;
          }
        }
      }
      let paidOrdersCount = 0;
      let paidOrdersCents = 0;
      if (sessionsResp.ok) {
        const sessData = (await sessionsResp.json().catch(() => ({}))) as { data?: any[] };
        for (const s of sessData.data || []) {
          if (s?.payment_status === 'paid' && s?.mode === 'payment') {
            paidOrdersCount += 1;
            paidOrdersCents += Number(s?.amount_total) || 0;
          }
        }
      }
      return res.json({
        configured: true,
        liveMode: stripeKey.startsWith('sk_live_') || stripeKey.startsWith('rk_live_'),
        activeSubscribers,
        mrrBrl: Math.round(mrrCents) / 100,
        paidOrdersRevenueBrl: Math.round(paidOrdersCents) / 100,
        paidOrdersCount,
        subscriptionPriceBrl: getSubscriptionPriceBrl(),
      });
    } catch {
      return res.status(502).json({ error: 'Não foi possível consultar o resumo da Stripe.' });
    }
  });

  app.post('/api/admin/upload-pix-qr', async (req: Request, res: Response) => {
    const auth = await tryVerifyAuth(req);
    if (!auth) {
      return res.status(401).json({ error: 'Autenticação necessária.' });
    }
    let isAllowedAdmin = auth.user.isOwner;
    if (!isAllowedAdmin) {
      const adminDoc = await firestoreGetDoc(`admins/${auth.user.uid}`, auth.token).catch(() => null);
      isAllowedAdmin = Boolean(adminDoc && adminDoc.active === true);
    }
    if (!isAllowedAdmin) {
      return res.status(403).json({ error: 'Acesso restrito a administradores.' });
    }

    const cloud = getCloudinaryConfig();
    if (!cloud.configured) {
      return res.status(501).json({
        error:
          'Armazenamento em nuvem (Cloudinary) não está configurado. Informe uma URL HTTPS pública no campo do QR Code.',
      });
    }

    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
    const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) {
      return res.status(400).json({ error: 'Envie uma imagem PNG, JPEG ou WEBP válida.' });
    }
    const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
    const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length < 100 || buffer.length > 3 * 1024 * 1024) {
      return res.status(400).json({ error: 'A imagem do QR Code deve ter até 3 MB.' });
    }

    try {
      const uploaded = await uploadFileToCloudinary(
        buffer,
        'loritos/platform',
        'pix_qr_code',
        `pix-qr.${ext}`,
        mimeType,
        'image'
      );
      return res.json({ url: uploaded.secureUrl, publicId: uploaded.publicId });
    } catch (err: any) {
      console.error('[admin-qr-upload] error:', err?.message || err);
      return res.status(502).json({ error: 'Não foi possível enviar o QR Code para a nuvem agora.' });
    }
  });

  // Mount Vite middleware in dev or serve built static files in production
  const isProduction = process.env.NODE_ENV === 'production';
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Rota não encontrada.' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Lorito's Publish server listening on http://localhost:${PORT}`);
  });
}

void startServer();
