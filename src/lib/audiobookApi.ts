import { auth } from './firebase';

export const DEFAULT_ELEVENLABS_VOICE_ID = 'bfGb7JTLUnZebZRiFYyq';

export interface AudiobookBackendStatus {
  elevenLabsConfigured: boolean;
  cloudinaryConfigured: boolean;
  ready: boolean;
  missingSecrets: string[];
  defaultVoiceId: string;
  supportedLanguages: string[];
}

export interface ElevenLabsModel {
  modelId: string;
  name: string;
  description: string;
  maxCharsPerRequest: number;
  languagesCount: number;
}

export interface ElevenLabsVoice {
  voiceId: string;
  name: string;
  category: string;
  description: string;
  previewUrl: string;
  accent: string;
  gender: string;
  age: string;
  useCase: string;
  languages: string[];
  available: boolean;
  isDefaultPreset?: boolean;
}

export interface GeneratedChapterAudioResponse {
  ok: boolean;
  deduplicated?: boolean;
  chapterId: string;
  audioUrl: string;
  cloudinaryPublicId: string;
  durationSec: number;
  bytes: number;
  charsUsed: number;
  chunksCount: number;
  estimatedCostUsd: number;
  voiceId: string;
  modelId: string;
  language: string;
  generatedAt: string;
}

export interface GenerateChapterAudioPayload {
  bookId: string;
  bookOwnerId: string;
  chapterId: string;
  chapterTitle: string;
  chapterText: string;
  voiceId: string;
  modelId: string;
  language: string;
  previousChapterTail?: string;
  nextChapterHead?: string;
  includeTitle?: boolean;
  paragraphPauseMs?: number;
  stability?: number;
  similarityBoost?: number;
  style?: number;
  speed?: number;
  speakerBoost?: boolean;
  forceRegenerate?: boolean;
  idempotencyKey?: string;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Faça login com sua conta Google para usar o Estúdio de Audiolivros.');
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

async function parseJsonError(resp: Response, fallback: string): Promise<string> {
  try {
    const data = (await resp.json()) as { error?: string };
    if (data?.error) return data.error;
  } catch {
    // ignore
  }
  return fallback;
}

export async function fetchAudiobookBackendStatus(): Promise<AudiobookBackendStatus> {
  const resp = await fetch('/api/audiobooks/status');
  if (!resp.ok) {
    throw new Error('Não foi possível verificar o status do servidor de áudio.');
  }
  return (await resp.json()) as AudiobookBackendStatus;
}

export async function fetchElevenLabsModels(): Promise<ElevenLabsModel[]> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/audiobooks/models', { headers });
  if (!resp.ok) {
    throw new Error(await parseJsonError(resp, 'Erro ao carregar modelos da ElevenLabs.'));
  }
  const data = (await resp.json()) as { models: ElevenLabsModel[] };
  return data.models || [];
}

export async function fetchElevenLabsVoices(): Promise<{
  voices: ElevenLabsVoice[];
  defaultVoiceId: string;
  defaultVoiceStatus: { available: boolean; message: string; voice?: ElevenLabsVoice };
}> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/audiobooks/voices', { headers });
  if (!resp.ok) {
    throw new Error(await parseJsonError(resp, 'Erro ao carregar vozes autorizadas da ElevenLabs.'));
  }
  return (await resp.json()) as {
    voices: ElevenLabsVoice[];
    defaultVoiceId: string;
    defaultVoiceStatus: { available: boolean; message: string; voice?: ElevenLabsVoice };
  };
}

export async function checkElevenLabsVoice(voiceId: string): Promise<ElevenLabsVoice> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/audiobooks/voices/check', {
    method: 'POST',
    headers,
    body: JSON.stringify({ voiceId }),
  });
  if (!resp.ok) {
    throw new Error(await parseJsonError(resp, 'Não foi possível validar esta Voice ID.'));
  }
  const data = (await resp.json()) as { voice: ElevenLabsVoice };
  return data.voice;
}

export async function previewElevenLabsVoice(params: {
  voiceId: string;
  modelId: string;
  language: string;
  stability?: number;
  similarityBoost?: number;
  style?: number;
  speed?: number;
  speakerBoost?: boolean;
  text?: string;
}): Promise<Blob> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/audiobooks/voices/preview', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  if (!resp.ok) {
    throw new Error(await parseJsonError(resp, 'Não foi possível gerar a prévia de áudio.'));
  }
  return resp.blob();
}

export async function generateChapterAudio(
  payload: GenerateChapterAudioPayload,
  signal?: AbortSignal
): Promise<GeneratedChapterAudioResponse> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/audiobooks/generate-chapter', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  });
  if (!resp.ok) {
    throw new Error(await parseJsonError(resp, 'Falha ao gerar narração do capítulo.'));
  }
  return (await resp.json()) as GeneratedChapterAudioResponse;
}

export async function deleteCloudinaryAudio(publicId: string, bookOwnerId: string): Promise<boolean> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/audiobooks/delete-asset', {
    method: 'POST',
    headers,
    body: JSON.stringify({ publicId, bookOwnerId }),
  });
  if (!resp.ok) {
    throw new Error(await parseJsonError(resp, 'Erro ao excluir arquivo de áudio no Cloudinary.'));
  }
  const data = (await resp.json()) as { ok: boolean };
  return Boolean(data.ok);
}

export function estimateNarrationCostUsd(chars: number, modelId: string): number {
  const lower = modelId.toLowerCase();
  const ratePerChar = lower.includes('flash') || lower.includes('turbo') ? 0.00009 : 0.00018;
  return Number((chars * ratePerChar).toFixed(4));
}

export function estimateSpeechDurationSec(text: string, speed = 1.0): number {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const baseWordsPerMin = 145 * Math.max(0.7, Math.min(1.2, speed));
  return Math.max(1, Math.round((words / baseWordsPerMin) * 60));
}
