import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  Headphones,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
  Volume2,
  Wand2,
} from 'lucide-react';
import {
  AudiobookOperationLog,
  AudiobookProductionStatus,
  Book,
  CHAPTER_TYPE_LABEL,
  Chapter,
  ChapterAudioMeta,
  createSafeId,
  formatDuration,
} from '../types/publishing';
import {
  AudiobookBackendStatus,
  DEFAULT_ELEVENLABS_VOICE_ID,
  ElevenLabsModel,
  ElevenLabsVoice,
  checkElevenLabsVoice,
  deleteCloudinaryAudio,
  estimateNarrationCostUsd,
  estimateSpeechDurationSec,
  fetchAudiobookBackendStatus,
  fetchElevenLabsModels,
  fetchElevenLabsVoices,
  generateChapterAudio,
  previewElevenLabsVoice,
} from '../lib/audiobookApi';
import {
  fetchChaptersForOwner,
  saveBookUpdate,
  saveChapter,
} from '../lib/firestoreService';
import { SUPPORTED_VOICE_LANGS, SupportedVoiceLang, normalizeSupportedLang } from '../lib/voiceCatalog';
import { BookCoverPreview } from './BookCoverPreview';

interface AudiobookStudioViewProps {
  books: Book[];
  initialBookId?: string;
  onBookUpdated: (updated: Book) => void;
  onPlayBook: (book: Book, chapterId?: string) => void;
  onNotify: (msg: string) => void;
}

const STATUS_META: Record<AudiobookProductionStatus, { label: string; className: string }> = {
  nao_iniciado: { label: 'Não iniciado', className: 'bg-paper text-ink-muted border-hairline' },
  em_producao: { label: 'Em produção', className: 'bg-accent-soft text-accent border-accent/40' },
  pausado: { label: 'Pausado', className: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
  concluido: { label: 'Concluído', className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' },
  erro: { label: 'Com erro', className: 'bg-rose-500/15 text-rose-300 border-rose-500/35' },
};

const FALLBACK_MODELS: ElevenLabsModel[] = [
  {
    modelId: 'eleven_multilingual_v2',
    name: 'Eleven Multilingual v2',
    description: 'Alta naturalidade emocional para audiolivros em múltiplos idiomas.',
    maxCharsPerRequest: 2500,
    languagesCount: 29,
  },
  {
    modelId: 'eleven_flash_v2_5',
    name: 'Eleven Flash v2.5',
    description: 'Baixa latência e menor custo por caractere.',
    maxCharsPerRequest: 4000,
    languagesCount: 32,
  },
  {
    modelId: 'eleven_turbo_v2_5',
    name: 'Eleven Turbo v2.5',
    description: 'Equilíbrio entre velocidade e fidelidade.',
    maxCharsPerRequest: 4000,
    languagesCount: 32,
  },
];

function formatDatePt(raw: unknown): string {
  if (!raw) return '—';
  if (typeof raw === 'string') {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR');
  }
  if (typeof raw === 'object' && raw !== null && 'seconds' in raw) {
    const sec = Number((raw as { seconds: number }).seconds);
    if (Number.isFinite(sec)) {
      return new Date(sec * 1000).toLocaleDateString('pt-BR');
    }
  }
  return '—';
}

function getBookProductionStatus(book: Book): AudiobookProductionStatus {
  if (book.audiobookInfo.productionStatus) return book.audiobookInfo.productionStatus;
  const metaCount = Object.keys(book.audiobookInfo.chapterAudioMeta || {}).length;
  if (metaCount > 0 && book.chapterCount > 0 && metaCount >= book.chapterCount) return 'concluido';
  if (metaCount > 0) return 'pausado';
  return 'nao_iniciado';
}

export function AudiobookStudioView({
  books,
  initialBookId,
  onBookUpdated,
  onPlayBook,
  onNotify,
}: AudiobookStudioViewProps) {
  const [activeTab, setActiveTab] = useState<'estudio' | 'biblioteca'>('estudio');
  const [selectedBookId, setSelectedBookId] = useState<string>(
    initialBookId || books[0]?.id || ''
  );
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [loadingChapters, setLoadingChapters] = useState(false);
  const [selectedChapterIds, setSelectedChapterIds] = useState<Record<string, boolean>>({});

  // Backend status & ElevenLabs catalogs
  const [backendStatus, setBackendStatus] = useState<AudiobookBackendStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [models, setModels] = useState<ElevenLabsModel[]>(FALLBACK_MODELS);
  const [voices, setVoices] = useState<ElevenLabsVoice[]>([]);
  const [loadingVoices, setLoadingVoices] = useState(false);
  const [defaultVoiceMsg, setDefaultVoiceMsg] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [customVoiceIdInput, setCustomVoiceIdInput] = useState(DEFAULT_ELEVENLABS_VOICE_ID);
  const [checkingVoice, setCheckingVoice] = useState(false);

  // Voice preview state
  const [previewingVoice, setPreviewingVoice] = useState(false);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewObjectUrlRef = useRef<string>('');

  // Narration configuration
  const [voiceId, setVoiceId] = useState<string>(DEFAULT_ELEVENLABS_VOICE_ID);
  const [voiceName, setVoiceName] = useState<string>('');
  const [modelId, setModelId] = useState<string>('eleven_multilingual_v2');
  const [language, setLanguage] = useState<SupportedVoiceLang>('pt-BR');
  const [stability, setStability] = useState(0.5);
  const [similarityBoost, setSimilarityBoost] = useState(0.75);
  const [style, setStyle] = useState(0.15);
  const [speed, setSpeed] = useState(1.0);
  const [speakerBoost, setSpeakerBoost] = useState(true);
  const [paragraphPauseMs, setParagraphPauseMs] = useState(600);
  const [includeTitle, setIncludeTitle] = useState(true);
  const [allowDownload, setAllowDownload] = useState(true);

  // Sequential production queue state
  const [isProducing, setIsProducing] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [currentJobChapterId, setCurrentJobChapterId] = useState<string | null>(null);
  const [progressDone, setProgressDone] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);
  const [productionMessage, setProductionMessage] = useState('');
  const pauseFlagRef = useRef(false);
  const cancelFlagRef = useRef(false);
  const abortCtrlRef = useRef<AbortController | null>(null);

  // Inline deletion confirmation modal state
  const [confirmDelete, setConfirmDelete] = useState<
    | { mode: 'chapter'; book: Book; chapter: Chapter }
    | { mode: 'audiobook'; book: Book }
    | null
  >(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const selectedBook = useMemo(
    () => books.find((b) => b.id === selectedBookId) || null,
    [books, selectedBookId]
  );

  // Sync selectedBookId when books list changes
  useEffect(() => {
    if (!selectedBookId && books.length > 0) {
      setSelectedBookId(initialBookId || books[0].id);
    }
  }, [books, initialBookId, selectedBookId]);

  // Check backend status and load real ElevenLabs models + authorized voices
  const refreshBackendAndCatalog = async () => {
    setLoadingStatus(true);
    setVoiceError('');
    try {
      const st = await fetchAudiobookBackendStatus();
      setBackendStatus(st);
      if (st.elevenLabsConfigured) {
        setLoadingVoices(true);
        const [modelsRes, voicesRes] = await Promise.allSettled([
          fetchElevenLabsModels(),
          fetchElevenLabsVoices(),
        ]);
        if (modelsRes.status === 'fulfilled' && modelsRes.value.length > 0) {
          setModels(modelsRes.value);
        }
        if (voicesRes.status === 'fulfilled') {
          setVoices(voicesRes.value.voices);
          setDefaultVoiceMsg(voicesRes.value.defaultVoiceStatus.message);
          if (voicesRes.value.defaultVoiceStatus.voice && !voiceName) {
            setVoiceName(voicesRes.value.defaultVoiceStatus.voice.name);
          }
        } else {
          setVoiceError(
            voicesRes.reason instanceof Error
              ? voicesRes.reason.message
              : 'Não foi possível carregar vozes autorizadas.'
          );
        }
      }
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'Servidor de áudio indisponível.');
    } finally {
      setLoadingStatus(false);
      setLoadingVoices(false);
    }
  };

  useEffect(() => {
    void refreshBackendAndCatalog();
    return () => {
      if (previewObjectUrlRef.current) {
        URL.revokeObjectURL(previewObjectUrlRef.current);
      }
      abortCtrlRef.current?.abort();
    };
  }, []);

  // Load selected book chapters & saved audiobook parameters
  useEffect(() => {
    if (!selectedBook) {
      setChapters([]);
      return;
    }
    let cancelled = false;
    setLoadingChapters(true);

    // Restore persisted voice/model settings for this book
    const info = selectedBook.audiobookInfo;
    setVoiceId(info.voiceId || DEFAULT_ELEVENLABS_VOICE_ID);
    setVoiceName(info.voiceName || info.narrator || '');
    setCustomVoiceIdInput(info.voiceId || DEFAULT_ELEVENLABS_VOICE_ID);
    setModelId(info.modelId || 'eleven_multilingual_v2');
    setLanguage(normalizeSupportedLang(info.language || selectedBook.language));
    setStability(typeof info.stability === 'number' ? info.stability : 0.5);
    setSimilarityBoost(typeof info.similarityBoost === 'number' ? info.similarityBoost : 0.75);
    setStyle(typeof info.style === 'number' ? info.style : 0.15);
    setSpeed(typeof info.speed === 'number' ? info.speed : 1.0);
    setSpeakerBoost(info.speakerBoost !== false);
    setParagraphPauseMs(typeof info.paragraphPauseMs === 'number' ? info.paragraphPauseMs : 600);
    setAllowDownload(info.allowDownload !== false);

    fetchChaptersForOwner(selectedBook.id, selectedBook.ownerId)
      .then((list) => {
        if (cancelled) return;
        const sorted = [...list].sort((a, b) => a.orderIndex - b.orderIndex);
        setChapters(sorted);
        const sel: Record<string, boolean> = {};
        for (const ch of sorted) sel[ch.id] = Boolean(ch.content && ch.content.trim().length > 0);
        setSelectedChapterIds(sel);
      })
      .catch(() => {
        if (!cancelled) onNotify('Não foi possível importar os capítulos deste livro.');
      })
      .finally(() => {
        if (!cancelled) setLoadingChapters(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedBook?.id]);

  // Estimate cost & duration for selected chapters
  const estimates = useMemo(() => {
    const selectedList = chapters.filter((c) => selectedChapterIds[c.id] && c.content.trim());
    const totalChars = selectedList.reduce((sum, ch) => {
      const prefix = includeTitle ? `${ch.title}.\n\n` : '';
      return sum + prefix.length + ch.content.trim().length;
    }, 0);
    const totalEstSec = selectedList.reduce(
      (sum, ch) => sum + estimateSpeechDurationSec(`${includeTitle ? ch.title : ''} ${ch.content}`, speed),
      0
    );
    return {
      count: selectedList.length,
      totalChars,
      totalEstSec,
      costUsd: estimateNarrationCostUsd(totalChars, modelId),
    };
  }, [chapters, selectedChapterIds, includeTitle, speed, modelId]);

  const activeVoiceObj = useMemo(
    () => voices.find((v) => v.voiceId === voiceId) || null,
    [voices, voiceId]
  );

  // My Audiobooks library list
  const myAudiobooks = useMemo(
    () =>
      books.filter((b) => {
        const metaKeys = Object.keys(b.audiobookInfo.chapterAudioMeta || {});
        return (
          metaKeys.length > 0 ||
          b.audiobookInfo.hasUploadedAudio ||
          b.audiobookInfo.productionStatus === 'concluido' ||
          b.audiobookInfo.productionStatus === 'em_producao' ||
          b.audiobookInfo.productionStatus === 'pausado' ||
          b.formats.audiobook
        );
      }),
    [books]
  );

  const appendLog = (
    existing: AudiobookOperationLog[] | undefined,
    entry: Omit<AudiobookOperationLog, 'id' | 'timestamp'>
  ): AudiobookOperationLog[] => {
    const next: AudiobookOperationLog[] = [
      {
        id: createSafeId('alog'),
        timestamp: new Date().toISOString(),
        ...entry,
      },
      ...(existing || []),
    ];
    return next.slice(0, 25);
  };

  const handleCheckCustomVoice = async () => {
    const trimmed = customVoiceIdInput.trim();
    if (!trimmed) return;
    setCheckingVoice(true);
    setVoiceError('');
    try {
      const checked = await checkElevenLabsVoice(trimmed);
      setVoices((prev) => {
        const filtered = prev.filter((v) => v.voiceId !== checked.voiceId);
        return [checked, ...filtered];
      });
      setVoiceId(checked.voiceId);
      setVoiceName(checked.name);
      onNotify(`Voz verificada: ${checked.name} (${checked.voiceId}).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Voz indisponível.';
      setVoiceError(msg);
      onNotify(msg);
    } finally {
      setCheckingVoice(false);
    }
  };

  const handlePreviewVoice = async () => {
    if (previewingVoice) return;
    setPreviewingVoice(true);
    try {
      if (previewObjectUrlRef.current) {
        URL.revokeObjectURL(previewObjectUrlRef.current);
        previewObjectUrlRef.current = '';
      }
      const blob = await previewElevenLabsVoice({
        voiceId,
        modelId,
        language,
        stability,
        similarityBoost,
        style,
        speed,
        speakerBoost,
      });
      const url = URL.createObjectURL(blob);
      previewObjectUrlRef.current = url;
      if (previewAudioRef.current) {
        previewAudioRef.current.src = url;
        await previewAudioRef.current.play();
      }
      onNotify(`Reproduzindo prévia da voz ${activeVoiceObj?.name || voiceId}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Não foi possível gerar prévia da voz.');
    } finally {
      setPreviewingVoice(false);
    }
  };

  const persistBookAudiobookState = async (
    baseBook: Book,
    patch: Partial<Book['audiobookInfo']>,
    enableAudiobookFormat = false
  ): Promise<Book> => {
    const updated: Book = {
      ...baseBook,
      formats: enableAudiobookFormat
        ? { ...baseBook.formats, audiobook: true }
        : baseBook.formats,
      audiobookInfo: {
        ...baseBook.audiobookInfo,
        ...patch,
      },
    };
    await saveBookUpdate(updated);
    onBookUpdated(updated);
    return updated;
  };

  const handleSaveSettings = async () => {
    if (!selectedBook) return;
    try {
      await persistBookAudiobookState(selectedBook, {
        narrator: activeVoiceObj?.name || voiceName || voiceId,
        voiceHint: language,
        voiceId,
        voiceName: activeVoiceObj?.name || voiceName || voiceId,
        modelId,
        language,
        stability,
        similarityBoost,
        style,
        speed,
        speakerBoost,
        paragraphPauseMs,
        allowDownload,
      });
      onNotify('Configurações de narração salvas no livro.');
    } catch {
      onNotify('Erro ao salvar configurações no Firestore.');
    }
  };

  const runGenerationQueue = async (queue: Chapter[], forceRegenerate = false) => {
    if (!selectedBook || queue.length === 0) return;
    if (!backendStatus?.ready) {
      onNotify(
        `Configure os Secrets no servidor antes de gerar: ${(backendStatus?.missingSecrets || ['ELEVENLABS_API_KEY', 'CLOUDINARY_*']).join(', ')}.`
      );
      return;
    }

    setIsProducing(true);
    setIsPaused(false);
    pauseFlagRef.current = false;
    cancelFlagRef.current = false;
    setProgressDone(0);
    setProgressTotal(queue.length);

    let workingBook = await persistBookAudiobookState(
      selectedBook,
      {
        narrator: activeVoiceObj?.name || voiceName || voiceId,
        voiceId,
        voiceName: activeVoiceObj?.name || voiceName || voiceId,
        modelId,
        language,
        stability,
        similarityBoost,
        style,
        speed,
        speakerBoost,
        paragraphPauseMs,
        allowDownload,
        productionStatus: 'em_producao',
      },
      true
    );

    const workingMeta: Record<string, ChapterAudioMeta> = {
      ...(workingBook.audiobookInfo.chapterAudioMeta || {}),
    };
    let workingLogs = workingBook.audiobookInfo.operationLogs || [];
    let runningChars = workingBook.audiobookInfo.totalCharsUsed || 0;
    let runningCost = workingBook.audiobookInfo.estimatedCostUsd || 0;

    let completedInRun = 0;
    let hadError = false;

    for (let idx = 0; idx < queue.length; idx++) {
      // Handle pause loop
      while (pauseFlagRef.current && !cancelFlagRef.current) {
        setProductionMessage('Produção pausada pelo autor.');
        await new Promise((r) => window.setTimeout(r, 300));
      }
      if (cancelFlagRef.current) {
        workingBook = await persistBookAudiobookState(workingBook, {
          productionStatus: 'pausado',
          operationLogs: appendLog(workingLogs, {
            action: 'producao_interrompida',
            status: 'info',
            details: `Produção interrompida após ${completedInRun}/${queue.length} capítulo(s).`,
          }),
        });
        setProductionMessage('Produção interrompida. Você pode retomar quando quiser.');
        break;
      }

      const ch = queue[idx];
      const fullIdx = chapters.findIndex((c) => c.id === ch.id);
      const prevCh = fullIdx > 0 ? chapters[fullIdx - 1] : null;
      const nextCh = fullIdx >= 0 && fullIdx < chapters.length - 1 ? chapters[fullIdx + 1] : null;

      setCurrentJobChapterId(ch.id);
      setProductionMessage(`Narrando capítulo ${idx + 1}/${queue.length}: ${ch.title}...`);

      try {
        const ctrl = new AbortController();
        abortCtrlRef.current = ctrl;

        const resp = await generateChapterAudio(
          {
            bookId: workingBook.id,
            bookOwnerId: workingBook.ownerId,
            chapterId: ch.id,
            chapterTitle: ch.title,
            chapterText: ch.content,
            voiceId,
            modelId,
            language,
            previousChapterTail: prevCh?.content.slice(-400) || '',
            nextChapterHead: nextCh?.content.slice(0, 400) || '',
            includeTitle,
            paragraphPauseMs,
            stability,
            similarityBoost,
            style,
            speed,
            speakerBoost,
            forceRegenerate,
          },
          ctrl.signal
        );

        // Save Cloudinary HTTPS URL to Firestore chapter document
        const updatedChapter: Chapter = {
          ...ch,
          audioUrl: resp.audioUrl,
          audioDurationSec: resp.durationSec,
          audioSourceType: 'url',
        };
        await saveChapter(updatedChapter, false);
        setChapters((prev) => prev.map((c) => (c.id === ch.id ? updatedChapter : c)));

        workingMeta[ch.id] = {
          publicId: resp.cloudinaryPublicId,
          url: resp.audioUrl,
          durationSec: resp.durationSec,
          bytes: resp.bytes,
          charsUsed: resp.charsUsed,
          voiceId: resp.voiceId,
          modelId: resp.modelId,
          generatedAt: resp.generatedAt,
        };
        if (!resp.deduplicated) {
          runningChars += resp.charsUsed;
          runningCost = Number((runningCost + resp.estimatedCostUsd).toFixed(4));
        }

        const totalDurationSec = Object.values(workingMeta).reduce(
          (sum, m) => sum + (m.durationSec || 0),
          0
        );
        const completedCount = Object.keys(workingMeta).length;
        workingLogs = appendLog(workingLogs, {
          chapterId: ch.id,
          chapterTitle: ch.title,
          action: forceRegenerate ? 'capitulo_regenerado' : 'capitulo_gerado',
          status: 'ok',
          details: resp.deduplicated
            ? 'Áudio reaproveitado sem nova cobrança (idempotência).'
            : `Salvo no Cloudinary (${formatDuration(resp.durationSec)}, ${resp.chunksCount} seg.).`,
          charsUsed: resp.deduplicated ? 0 : resp.charsUsed,
        });

        workingBook = await persistBookAudiobookState(
          workingBook,
          {
            hasUploadedAudio: true,
            estimatedMinutes: Math.max(1, Math.round(totalDurationSec / 60)),
            totalDurationSec,
            totalCharsUsed: runningChars,
            estimatedCostUsd: runningCost,
            chaptersCompleted: completedCount,
            lastProducedAt: resp.generatedAt,
            chapterAudioMeta: workingMeta,
            operationLogs: workingLogs,
          },
          true
        );

        completedInRun += 1;
        setProgressDone(completedInRun);
      } catch (err) {
        hadError = true;
        const msg =
          err instanceof Error && err.name === 'AbortError'
            ? 'Operação cancelada pelo autor.'
            : err instanceof Error
              ? err.message
              : 'Erro desconhecido ao gerar narração.';
        workingLogs = appendLog(workingLogs, {
          chapterId: ch.id,
          chapterTitle: ch.title,
          action: 'erro_geracao',
          status: 'erro',
          details: msg,
        });
        workingBook = await persistBookAudiobookState(workingBook, {
          productionStatus: cancelFlagRef.current ? 'pausado' : 'erro',
          operationLogs: workingLogs,
        });
        setProductionMessage(`Erro no capítulo "${ch.title}": ${msg}`);
        onNotify(msg);
        break;
      } finally {
        abortCtrlRef.current = null;
      }
    }

    if (!cancelFlagRef.current && !hadError) {
      const allCompleted =
        chapters.length > 0 &&
        chapters.every((c) => !c.content.trim() || Boolean(workingMeta[c.id]?.url || c.audioUrl));
      await persistBookAudiobookState(workingBook, {
        productionStatus: allCompleted ? 'concluido' : 'pausado',
      });
      setProductionMessage(`Produção concluída: ${completedInRun} capítulo(s) narrado(s) e salvo(s) no Cloudinary.`);
      onNotify(`${completedInRun} capítulo(s) narrado(s) e salvo(s) com sucesso.`);
    }

    setCurrentJobChapterId(null);
    setIsProducing(false);
    setIsPaused(false);
  };

  const handleConfirmDeleteExecute = async () => {
    if (!confirmDelete) return;
    setDeletingBusy(true);
    try {
      if (confirmDelete.mode === 'chapter') {
        const { book, chapter } = confirmDelete;
        const meta = book.audiobookInfo.chapterAudioMeta?.[chapter.id];
        if (meta?.publicId && backendStatus?.cloudinaryConfigured) {
          await deleteCloudinaryAudio(meta.publicId, book.ownerId).catch(() => false);
        }
        const clearedChapter: Chapter = {
          ...chapter,
          audioUrl: '',
          audioDurationSec: 0,
          audioSourceType: 'nenhum',
        };
        await saveChapter(clearedChapter, false);
        setChapters((prev) => prev.map((c) => (c.id === chapter.id ? clearedChapter : c)));

        const nextMeta = { ...(book.audiobookInfo.chapterAudioMeta || {}) };
        delete nextMeta[chapter.id];
        const totalDurationSec = Object.values(nextMeta).reduce((s, m) => s + (m.durationSec || 0), 0);
        await persistBookAudiobookState(book, {
          chapterAudioMeta: nextMeta,
          totalDurationSec,
          chaptersCompleted: Object.keys(nextMeta).length,
          hasUploadedAudio: Object.keys(nextMeta).length > 0,
          productionStatus: Object.keys(nextMeta).length > 0 ? 'pausado' : 'nao_iniciado',
          operationLogs: appendLog(book.audiobookInfo.operationLogs, {
            chapterId: chapter.id,
            chapterTitle: chapter.title,
            action: 'audio_excluido',
            status: 'info',
            details: 'Áudio removido do capítulo e do Cloudinary.',
          }),
        });
        onNotify(`Áudio de "${chapter.title}" excluído.`);
      } else {
        const { book } = confirmDelete;
        const metaMap = book.audiobookInfo.chapterAudioMeta || {};
        if (backendStatus?.cloudinaryConfigured) {
          for (const meta of Object.values(metaMap)) {
            if (meta?.publicId) {
              await deleteCloudinaryAudio(meta.publicId, book.ownerId).catch(() => false);
            }
          }
        }
        const bookChapters = await fetchChaptersForOwner(book.id, book.ownerId);
        for (const ch of bookChapters) {
          if (ch.audioUrl || ch.audioSourceType === 'url') {
            await saveChapter(
              { ...ch, audioUrl: '', audioDurationSec: 0, audioSourceType: 'nenhum' },
              false
            );
          }
        }
        if (selectedBook?.id === book.id) {
          setChapters((prev) =>
            prev.map((c) => ({ ...c, audioUrl: '', audioDurationSec: 0, audioSourceType: 'nenhum' }))
          );
        }
        await persistBookAudiobookState(book, {
          chapterAudioMeta: {},
          totalDurationSec: 0,
          chaptersCompleted: 0,
          estimatedMinutes: 0,
          hasUploadedAudio: false,
          productionStatus: 'nao_iniciado',
          operationLogs: appendLog(book.audiobookInfo.operationLogs, {
            action: 'audiolivro_excluido',
            status: 'info',
            details: 'Todos os áudios gerados foram removidos (manuscrito preservado).',
          }),
        });
        onNotify(`Audiolivro de "${book.title}" excluído (texto preservado).`);
      }
      setConfirmDelete(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Falha ao excluir áudio.');
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleDownloadBookAudios = async (book: Book) => {
    if (book.audiobookInfo.allowDownload === false) {
      onNotify('O download não está habilitado para este audiolivro.');
      return;
    }
    const entries = Object.entries(book.audiobookInfo.chapterAudioMeta || {});
    if (entries.length === 0) {
      onNotify('Nenhum arquivo MP3 publicado para baixar ainda.');
      return;
    }
    const first = entries[0][1];
    if (first?.url) {
      const a = document.createElement('a');
      a.href = first.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.download = `${book.title.replace(/[^\w\-]+/g, '_')}.mp3`;
      a.click();
      onNotify(
        entries.length > 1
          ? `Abrindo download do 1º áudio (${entries.length} capítulos disponíveis no player).`
          : 'Download do áudio iniciado.'
      );
    }
  };

  const allSelected =
    chapters.length > 0 && chapters.every((c) => !c.content.trim() || selectedChapterIds[c.id]);

  return (
    <div className="max-w-7xl mx-auto px-5 sm:px-8 py-10 space-y-8">
      {/* Hidden audio element for ElevenLabs voice preview */}
      <audio ref={previewAudioRef} className="hidden" />

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-hairline">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">
            ElevenLabs + Cloudinary · Lorito&apos;s Publish
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-ink">
            Estúdio Profissional de Audiolivros
          </h1>
          <p className="text-sm text-ink-muted max-w-2xl">
            Transforme seus livros em audiolivros narrados com continuidade textual, controle de consumo e armazenamento seguro em nuvem.
          </p>
        </div>

        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-surface border border-hairline shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('estudio')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg cursor-pointer transition-colors ${
              activeTab === 'estudio'
                ? 'bg-accent text-on-accent font-semibold'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Wand2 className="w-4 h-4" />
            Estúdio de narração
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('biblioteca')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg cursor-pointer transition-colors ${
              activeTab === 'biblioteca'
                ? 'bg-accent text-on-accent font-semibold'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Headphones className="w-4 h-4" />
            Meus audiolivros ({myAudiobooks.length})
          </button>
        </div>
      </div>

      {/* Honest Server Secrets Status Banner */}
      {!loadingStatus && backendStatus && !backendStatus.ready && (
        <div className="p-4 sm:p-5 rounded-xl bg-amber-500/10 border border-amber-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 text-sm">
              <p className="font-semibold text-ink">
                Configuração pendente no servidor (Secrets)
              </p>
              <p className="text-xs text-ink-muted leading-relaxed">
                Para gerar e salvar audiolivros reais sem expor chaves no navegador, adicione estas variáveis secretas no painel <strong>Secrets</strong>:
                {' '}
                <span className="font-mono text-amber-300">
                  {backendStatus.missingSecrets.join(', ')}
                </span>
                .
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void refreshBackendAndCatalog()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-surface border border-hairline rounded-lg hover:bg-subtle cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Verificar novamente
          </button>
        </div>
      )}

      {!loadingStatus && backendStatus?.ready && (
        <div className="px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3 text-xs text-emerald-300">
          <span className="inline-flex items-center gap-2 font-medium">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            ElevenLabs e Cloudinary conectados exclusivamente pelo backend seguro.
          </span>
          <span className="font-mono opacity-80">Voice padrão: {DEFAULT_ELEVENLABS_VOICE_ID}</span>
        </div>
      )}

      {/* TAB 1: ESTÚDIO DE NARRAÇÃO */}
      {activeTab === 'estudio' && (
        <div className="grid lg:grid-cols-[1fr_360px] gap-8 items-start">
          {/* Left column: Book import + Chapters + Logs */}
          <div className="space-y-6 min-w-0">
            {/* Book selector */}
            <section className="bg-surface border border-hairline rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif text-xl font-semibold text-ink">
                    1. Importar livro e capítulos
                  </h2>
                  <p className="text-xs text-ink-muted mt-0.5">
                    Os capítulos são carregados diretamente da sua conta com o texto original preservado.
                  </p>
                </div>
                {selectedBook && (
                  <span
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-full border ${
                      STATUS_META[getBookProductionStatus(selectedBook)].className
                    }`}
                  >
                    {STATUS_META[getBookProductionStatus(selectedBook)].label}
                  </span>
                )}
              </div>

              {books.length === 0 ? (
                <p className="text-sm text-ink-muted py-4">
                  Você ainda não possui livros cadastrados. Crie um livro no Estúdio para narrá-lo aqui.
                </p>
              ) : (
                <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center">
                  {selectedBook && (
                    <div className="w-16 shrink-0">
                      <BookCoverPreview
                        bookId={selectedBook.id}
                        title={selectedBook.title}
                        authorName={selectedBook.authorName}
                        publisher={selectedBook.publisher}
                        cover={selectedBook.cover}
                        variant="digital"
                        size="sm"
                      />
                    </div>
                  )}
                  <div className="flex-1 w-full space-y-1.5">
                    <label htmlFor="ab-book-select" className="text-xs font-medium text-ink-muted">
                      Selecione o livro
                    </label>
                    <select
                      id="ab-book-select"
                      value={selectedBookId}
                      disabled={isProducing}
                      onChange={(e) => setSelectedBookId(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg text-ink"
                    >
                      {books.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.title} — {b.authorName} ({b.chapterCount} cap.)
                        </option>
                      ))}
                    </select>
                    {selectedBook && (
                      <p className="text-[11px] text-ink-muted tabular-nums">
                        Idioma original: {selectedBook.language} ·{' '}
                        {selectedBook.wordCount.toLocaleString('pt-BR')} palavras ·{' '}
                        {Object.keys(selectedBook.audiobookInfo.chapterAudioMeta || {}).length}/
                        {chapters.length} capítulos com áudio na nuvem
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Chapters list */}
              {selectedBook && (
                <div className="pt-3 border-t border-hairline space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        disabled={isProducing || chapters.length === 0}
                        onChange={(e) => {
                          const next: Record<string, boolean> = {};
                          for (const c of chapters) {
                            next[c.id] = e.target.checked && Boolean(c.content.trim());
                          }
                          setSelectedChapterIds(next);
                        }}
                        className="accent-accent"
                      />
                      Selecionar livro inteiro ({chapters.length} capítulos)
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs text-ink-muted cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeTitle}
                        disabled={isProducing}
                        onChange={(e) => setIncludeTitle(e.target.checked)}
                        className="accent-accent"
                      />
                      Narrar título do capítulo
                    </label>
                  </div>

                  {loadingChapters ? (
                    <div className="py-6 text-center text-xs text-ink-muted inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Importando capítulos...
                    </div>
                  ) : chapters.length === 0 ? (
                    <p className="text-xs text-ink-muted py-4">
                      Este livro ainda não possui capítulos salvos no manuscrito.
                    </p>
                  ) : (
                    <div className="divide-y divide-hairline border border-hairline rounded-xl overflow-hidden">
                      {chapters.map((ch) => {
                        const meta = selectedBook.audiobookInfo.chapterAudioMeta?.[ch.id];
                        const hasAudio = Boolean(meta?.url || (ch.audioUrl && /^https?:\/\//i.test(ch.audioUrl)));
                        const isBusy = currentJobChapterId === ch.id;
                        const charCount = ch.content.trim().length;
                        return (
                          <div
                            key={ch.id}
                            className={`p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-paper/40 ${
                              isBusy ? 'ring-1 ring-accent bg-accent-soft/20' : ''
                            }`}
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <input
                                type="checkbox"
                                checked={Boolean(selectedChapterIds[ch.id])}
                                disabled={isProducing || !ch.content.trim()}
                                onChange={(e) =>
                                  setSelectedChapterIds((prev) => ({
                                    ...prev,
                                    [ch.id]: e.target.checked,
                                  }))
                                }
                                className="mt-1 accent-accent"
                              />
                              <div className="min-w-0 space-y-0.5">
                                <p className="text-sm font-medium text-ink truncate">
                                  {CHAPTER_TYPE_LABEL[ch.type]} · {ch.title}
                                </p>
                                <p className="text-[11px] font-mono tabular-nums text-ink-muted">
                                  {charCount.toLocaleString('pt-BR')} chars ·{' '}
                                  {hasAudio
                                    ? `Áudio pronto (${formatDuration(meta?.durationSec || ch.audioDurationSec || 0)})`
                                    : 'Sem áudio em nuvem'}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                              {isBusy && (
                                <span className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-accent">
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  Gerando...
                                </span>
                              )}
                              {hasAudio && (
                                <button
                                  type="button"
                                  disabled={isProducing}
                                  onClick={() => onPlayBook(selectedBook, ch.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-surface border border-hairline rounded-lg hover:bg-subtle cursor-pointer"
                                >
                                  <Play className="w-3.5 h-3.5" />
                                  Ouvir
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isProducing || !ch.content.trim()}
                                onClick={() => void runGenerationQueue([ch], hasAudio)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover disabled:opacity-45 cursor-pointer"
                              >
                                {hasAudio ? (
                                  <>
                                    <RefreshCw className="w-3.5 h-3.5" />
                                    Regenerar
                                  </>
                                ) : (
                                  <>
                                    <Wand2 className="w-3.5 h-3.5" />
                                    Gerar
                                  </>
                                )}
                              </button>
                              {hasAudio && (
                                <button
                                  type="button"
                                  disabled={isProducing}
                                  onClick={() =>
                                    setConfirmDelete({
                                      mode: 'chapter',
                                      book: selectedBook,
                                      chapter: ch,
                                    })
                                  }
                                  className="p-1.5 text-ink-muted hover:text-danger bg-surface border border-hairline rounded-lg cursor-pointer"
                                  aria-label={`Excluir áudio de ${ch.title}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Production Progress Bar & Controls */}
            {selectedBook && (
              <section className="bg-surface border border-hairline rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-serif text-xl font-semibold text-ink">
                      2. Produção sequencial e consumo
                    </h2>
                    <p className="text-xs text-ink-muted mt-0.5 tabular-nums">
                      Selecionados: <strong>{estimates.count}</strong> cap. ·{' '}
                      <strong>{estimates.totalChars.toLocaleString('pt-BR')}</strong> caracteres ·{' '}
                      Duração est.: <strong>{formatDuration(estimates.totalEstSec)}</strong> ·{' '}
                      Custo est.: <strong>US$ {estimates.costUsd.toFixed(2)}</strong>
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowDownload}
                      onChange={(e) => setAllowDownload(e.target.checked)}
                      className="accent-accent"
                    />
                    Permitir download aos leitores
                  </label>
                </div>

                {/* Progress bar */}
                {(isProducing || progressTotal > 0 || productionMessage) && (
                  <div className="space-y-2 p-3.5 rounded-xl bg-paper border border-hairline">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-ink font-medium truncate">
                        {productionMessage || 'Aguardando produção'}
                      </span>
                      <span className="font-mono tabular-nums text-accent shrink-0 ml-2">
                        {progressDone}/{progressTotal}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-surface overflow-hidden">
                      <div
                        className="h-full bg-accent transition-all duration-300"
                        style={{
                          width: `${
                            progressTotal > 0 ? Math.min(100, (progressDone / progressTotal) * 100) : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  {!isProducing ? (
                    <button
                      type="button"
                      disabled={estimates.count === 0}
                      onClick={() => {
                        const queue = chapters.filter(
                          (c) => selectedChapterIds[c.id] && c.content.trim()
                        );
                        void runGenerationQueue(queue, false);
                      }}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover disabled:opacity-45 cursor-pointer"
                    >
                      <Wand2 className="w-4 h-4" />
                      Gerar livro selecionado ({estimates.count} cap.)
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const next = !isPaused;
                          setIsPaused(next);
                          pauseFlagRef.current = next;
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium bg-surface border border-hairline text-ink rounded-lg hover:bg-subtle cursor-pointer"
                      >
                        {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                        {isPaused ? 'Retomar' : 'Pausar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          cancelFlagRef.current = true;
                          pauseFlagRef.current = false;
                          abortCtrlRef.current?.abort();
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-danger bg-surface border border-hairline rounded-lg hover:bg-subtle cursor-pointer"
                      >
                        <Square className="w-4 h-4" />
                        Interromper
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={isProducing}
                    onClick={() => void handleSaveSettings()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium bg-surface border border-hairline text-ink rounded-lg hover:bg-subtle cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    Salvar ajustes
                  </button>
                </div>

                {/* Accumulated usage summary */}
                <div className="grid grid-cols-3 gap-3 pt-3 border-t border-hairline text-center">
                  <div className="p-3 rounded-xl bg-paper border border-hairline">
                    <p className="text-[11px] text-ink-muted">Caracteres usados</p>
                    <p className="font-mono text-sm sm:text-base font-semibold tabular-nums text-ink mt-0.5">
                      {(selectedBook.audiobookInfo.totalCharsUsed || 0).toLocaleString('pt-BR')}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-paper border border-hairline">
                    <p className="text-[11px] text-ink-muted">Custo estimado acum.</p>
                    <p className="font-mono text-sm sm:text-base font-semibold tabular-nums text-ink mt-0.5">
                      US$ {(selectedBook.audiobookInfo.estimatedCostUsd || 0).toFixed(2)}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-paper border border-hairline">
                    <p className="text-[11px] text-ink-muted">Duração total</p>
                    <p className="font-mono text-sm sm:text-base font-semibold tabular-nums text-ink mt-0.5">
                      {formatDuration(selectedBook.audiobookInfo.totalDurationSec || 0)}
                    </p>
                  </div>
                </div>
              </section>
            )}

            {/* Operation Logs */}
            {selectedBook && (selectedBook.audiobookInfo.operationLogs || []).length > 0 && (
              <section className="bg-surface border border-hairline rounded-2xl p-6 space-y-3">
                <h3 className="font-serif text-lg font-semibold text-ink">
                  Registro de operações
                </h3>
                <div className="divide-y divide-hairline max-h-64 overflow-y-auto pr-1">
                  {(selectedBook.audiobookInfo.operationLogs || []).map((log) => (
                    <div key={log.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-medium text-ink">
                          {log.chapterTitle ? `${log.chapterTitle} — ` : ''}
                          {log.action.replace(/_/g, ' ')}
                        </p>
                        <p className="text-ink-muted">{log.details}</p>
                      </div>
                      <div className="text-right shrink-0 space-y-0.5">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-medium ${
                            log.status === 'ok'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : log.status === 'erro'
                                ? 'bg-rose-500/15 text-rose-300'
                                : 'bg-paper text-ink-muted'
                          }`}
                        >
                          {log.status}
                        </span>
                        <p className="font-mono text-[10px] text-ink-muted">
                          {formatDatePt(log.timestamp)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Right column: Narrator, Model, Language, Continuity & Interpretation */}
          <aside className="bg-surface border border-hairline rounded-2xl p-6 space-y-5 lg:sticky lg:top-24">
            <div>
              <h2 className="font-serif text-xl font-semibold text-ink">
                Narrador e interpretação
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                A mesma voz é mantida em todos os capítulos para continuidade profissional.
              </p>
            </div>

            {/* Language */}
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-ink">Idioma da narração (7 idiomas)</span>
              <select
                value={language}
                disabled={isProducing}
                onChange={(e) => setLanguage(e.target.value as SupportedVoiceLang)}
                className="w-full px-3 py-2.5 text-sm bg-paper border border-hairline rounded-lg text-ink"
              >
                {SUPPORTED_VOICE_LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>

            {/* Model */}
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-ink">Modelo ElevenLabs</span>
              <select
                value={modelId}
                disabled={isProducing}
                onChange={(e) => setModelId(e.target.value)}
                className="w-full px-3 py-2.5 text-xs bg-paper border border-hairline rounded-lg text-ink"
              >
                {models.map((m) => (
                  <option key={m.modelId} value={m.modelId}>
                    {m.name} ({m.modelId})
                  </option>
                ))}
              </select>
            </label>

            {/* Authorized Voice Selection */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-ink">Voz autorizada</span>
                {loadingVoices && <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />}
              </div>
              {voices.length > 0 && (
                <select
                  value={voiceId}
                  disabled={isProducing}
                  onChange={(e) => {
                    const id = e.target.value;
                    setVoiceId(id);
                    setCustomVoiceIdInput(id);
                    const found = voices.find((v) => v.voiceId === id);
                    if (found) setVoiceName(found.name);
                  }}
                  className="w-full px-3 py-2 text-xs bg-paper border border-hairline rounded-lg text-ink"
                >
                  {voices.map((v) => (
                    <option key={v.voiceId} value={v.voiceId}>
                      {v.name} {v.isDefaultPreset ? '(Padrão)' : ''} — {v.category}
                    </option>
                  ))}
                </select>
              )}

              {/* Custom Voice ID verification */}
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={customVoiceIdInput}
                  disabled={isProducing}
                  onChange={(e) => setCustomVoiceIdInput(e.target.value)}
                  placeholder="Voice ID (ex.: bfGb7JTLUnZebZRiFYyq)"
                  className="flex-1 min-w-0 px-3 py-2 text-xs font-mono bg-paper border border-hairline rounded-lg text-ink"
                />
                <button
                  type="button"
                  disabled={checkingVoice || isProducing || !backendStatus?.elevenLabsConfigured}
                  onClick={() => void handleCheckCustomVoice()}
                  className="px-3 py-2 text-xs font-medium bg-surface border border-hairline rounded-lg hover:bg-subtle disabled:opacity-45 cursor-pointer shrink-0"
                >
                  {checkingVoice ? '...' : 'Verificar'}
                </button>
              </div>

              {defaultVoiceMsg && (
                <p className="text-[11px] text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  {defaultVoiceMsg}
                </p>
              )}
              {voiceError && <p className="text-[11px] text-danger">{voiceError}</p>}

              {activeVoiceObj && (
                <div className="p-2.5 rounded-lg bg-paper border border-hairline text-[11px] space-y-1">
                  <p className="font-semibold text-ink">{activeVoiceObj.name}</p>
                  <p className="text-ink-muted">
                    Idiomas: {activeVoiceObj.languages.length > 0 ? activeVoiceObj.languages.slice(0, 6).join(', ') : 'Multilíngue'}
                  </p>
                </div>
              )}

              <button
                type="button"
                disabled={previewingVoice || !backendStatus?.elevenLabsConfigured}
                onClick={() => void handlePreviewVoice()}
                className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium bg-surface border border-hairline text-ink rounded-lg hover:border-accent hover:text-accent disabled:opacity-45 cursor-pointer"
              >
                {previewingVoice ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
                Pré-visualizar voz selecionada
              </button>
            </div>

            {/* Voice Interpretation Controls */}
            <div className="space-y-3 pt-3 border-t border-hairline">
              {[
                {
                  label: 'Velocidade',
                  value: speed,
                  display: `${speed.toFixed(2)}x`,
                  min: 0.7,
                  max: 1.2,
                  step: 0.05,
                  set: setSpeed,
                },
                {
                  label: 'Estabilidade',
                  value: stability,
                  display: `${Math.round(stability * 100)}%`,
                  min: 0,
                  max: 1,
                  step: 0.05,
                  set: setStability,
                },
                {
                  label: 'Similaridade / Fidelidade',
                  value: similarityBoost,
                  display: `${Math.round(similarityBoost * 100)}%`,
                  min: 0,
                  max: 1,
                  step: 0.05,
                  set: setSimilarityBoost,
                },
                {
                  label: 'Expressividade (Style)',
                  value: style,
                  display: `${Math.round(style * 100)}%`,
                  min: 0,
                  max: 1,
                  step: 0.05,
                  set: setStyle,
                },
                {
                  label: 'Pausa entre parágrafos',
                  value: paragraphPauseMs,
                  display: `${paragraphPauseMs} ms`,
                  min: 200,
                  max: 2000,
                  step: 100,
                  set: setParagraphPauseMs,
                },
              ].map((ctrl) => (
                <label key={ctrl.label} className="block space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-ink-muted">{ctrl.label}</span>
                    <span className="font-mono tabular-nums text-ink">{ctrl.display}</span>
                  </div>
                  <input
                    type="range"
                    min={ctrl.min}
                    max={ctrl.max}
                    step={ctrl.step}
                    value={ctrl.value}
                    disabled={isProducing}
                    onChange={(e) => ctrl.set(Number(e.target.value))}
                    className="w-full accent-accent cursor-pointer"
                  />
                </label>
              ))}

              <label className="flex items-center gap-2 text-xs text-ink cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={speakerBoost}
                  disabled={isProducing}
                  onChange={(e) => setSpeakerBoost(e.target.checked)}
                  className="accent-accent"
                />
                Reforço de clareza da voz (Speaker Boost)
              </label>
            </div>
          </aside>
        </div>
      )}

      {/* TAB 2: MEUS AUDIOLIVROS */}
      {activeTab === 'biblioteca' && (
        <section className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-2xl font-semibold text-ink">
              MEUS AUDIOLIVROS
            </h2>
            <p className="text-xs text-ink-muted">
              {myAudiobooks.length} título(s) na sua biblioteca de áudio
            </p>
          </div>

          {myAudiobooks.length === 0 ? (
            <div className="bg-surface border border-hairline rounded-2xl p-12 text-center space-y-3">
              <Headphones className="w-10 h-10 text-accent mx-auto opacity-80" />
              <p className="font-serif text-xl font-semibold text-ink">
                Nenhum audiolivro produzido ainda
              </p>
              <p className="text-sm text-ink-muted max-w-md mx-auto">
                Abra a aba Estúdio de narração para importar seus capítulos e gerar seu primeiro audiolivro profissional.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('estudio')}
                className="px-5 py-2.5 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
              >
                Ir para o Estúdio
              </button>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {myAudiobooks.map((book) => {
                const status = getBookProductionStatus(book);
                const statusMeta = STATUS_META[status];
                const metaCount = Object.keys(book.audiobookInfo.chapterAudioMeta || {}).length;
                const totalDur = book.audiobookInfo.totalDurationSec || book.audiobookInfo.estimatedMinutes * 60 || 0;
                const canDownload = book.audiobookInfo.allowDownload !== false && metaCount > 0;

                return (
                  <article
                    key={book.id}
                    className="bg-surface border border-hairline rounded-2xl overflow-hidden flex flex-col justify-between"
                  >
                    <div className="p-5 space-y-4">
                      <div className="max-w-[200px] w-full mx-auto">
                        <BookCoverPreview
                          bookId={book.id}
                          title={book.title}
                          authorName={book.authorName}
                          publisher={book.publisher}
                          cover={book.cover}
                          variant="digital"
                          size="md"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`px-2 py-0.5 text-[10px] font-medium rounded-full border ${statusMeta.className}`}>
                            {statusMeta.label}
                          </span>
                          <span className="font-mono text-[11px] text-ink-muted">
                            {formatDatePt(book.audiobookInfo.lastProducedAt || book.createdAt)}
                          </span>
                        </div>
                        <h3 className="font-serif text-lg font-semibold text-ink line-clamp-2">
                          {book.title}
                        </h3>
                        <p className="text-xs text-ink-muted">{book.authorName}</p>
                        <p className="text-xs font-mono tabular-nums text-ink/80 pt-1">
                          {metaCount}/{book.chapterCount} cap. · {formatDuration(totalDur)}
                        </p>
                      </div>
                    </div>

                    <div className="px-5 py-3.5 bg-paper border-t border-hairline flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onPlayBook(book)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          Reproduzir
                        </button>
                        {canDownload && (
                          <button
                            type="button"
                            onClick={() => void handleDownloadBookAudios(book)}
                            className="p-1.5 text-ink bg-surface border border-hairline rounded-lg hover:bg-subtle cursor-pointer"
                            aria-label={`Baixar audiolivro ${book.title}`}
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedBookId(book.id);
                            setActiveTab('estudio');
                          }}
                          className="px-2.5 py-1.5 text-xs font-medium bg-surface border border-hairline rounded-lg hover:bg-subtle cursor-pointer"
                        >
                          Gerenciar
                        </button>
                        {metaCount > 0 && (
                          <button
                            type="button"
                            onClick={() => setConfirmDelete({ mode: 'audiobook', book })}
                            className="p-1.5 text-ink-muted hover:text-danger rounded-lg cursor-pointer"
                            aria-label={`Excluir audiolivro ${book.title}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Inline confirmation modal (no window.confirm) */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-surface border border-hairline rounded-2xl p-6 space-y-4 shadow-xl">
            <h3 className="font-serif text-xl font-semibold text-ink">
              {confirmDelete.mode === 'chapter'
                ? 'Excluir áudio do capítulo?'
                : 'Excluir todos os áudios deste livro?'}
            </h3>
            <p className="text-sm text-ink-muted leading-relaxed">
              {confirmDelete.mode === 'chapter'
                ? `O arquivo de áudio de "${confirmDelete.chapter.title}" será removido do Cloudinary e do capítulo. O texto original do livro será preservado.`
                : `Todos os áudios narrados de "${confirmDelete.book.title}" serão excluídos do Cloudinary. O manuscrito, capas e metadados do livro serão preservados.`}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 text-sm font-medium bg-paper border border-hairline text-ink rounded-lg hover:bg-subtle cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => void handleConfirmDeleteExecute()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-rose-600 text-white rounded-lg hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                {deletingBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                Confirmar exclusão
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
