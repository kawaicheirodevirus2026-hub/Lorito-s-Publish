import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode,
  FileJson,
  FileText,
  Headphones,
  Mic,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  AgeRating,
  AuthorDefaults,
  BOOK_CATEGORIES,
  Book,
  Chapter,
  CHAPTER_TYPE_LABEL,
  ChapterType,
  COVER_PRESET_IMAGES,
  BrandLogoTarget,
  BrandLogoVariant,
  CoverAspectRatioMode,
  CoverImageFit,
  CoverTemplate,
  PAPER_META,
  PaperType,
  PrepressChecklist,
  TRIM_SIZE_META,
  TrimSize,
  cleanSynopsisText,
  countWords,
  createSafeId,
  estimateAudiobookMinutes,
  estimatePages,
  estimateSpineMm,
  extractAuthorDefaultsFromBook,
  formatCurrencyBRL,
  formatDuration,
  generateIsbn13,
  resolveChapterHeadingStyle,
  validateIsbn13,
} from '../types/publishing';
import {
  exportCoverSpreadHtml,
  exportEbookHtml,
  exportEditorialDossierJson,
  exportMarkdownManuscript,
  exportPrintReadyHtmlDownload,
  exportPrintReadyPdfFile,
} from '../lib/exporters';
import {
  deleteLocalChapterAudio,
  getLocalChapterAudio,
  saveLocalChapterAudio,
} from '../lib/audioDb';
import {
  CoverSlot,
  deleteLocalCoverImage,
  getLocalCoverImage,
  saveLocalCoverImage,
} from '../lib/coverDb';
import { uploadBookFileToCloudinary } from '../lib/filesApi';
import {
  FREE_NEURAL_VOICES,
  FREE_VOICE_BANKS,
  RankedVoice,
  SUPPORTED_VOICE_LANGS,
  SupportedVoiceLang,
  downloadFreeNarrationScript,
  getDefaultNeuralVoice,
  getNeuralVoicesForLang,
  getRankedVoices,
  normalizeSupportedLang,
  pickBestVoice,
} from '../lib/voiceCatalog';
import {
  BRAND_STAMP_LOCKUP_SRC,
  BRAND_STAMP_MARK_SRC,
} from '../lib/assets';
import { BookCoverPreview } from './BookCoverPreview';
import { ManuscriptTypesetWorkspace, PendingImportHandle } from './ManuscriptTypesetWorkspace';
import { EditorialRibbonToolbar } from './EditorialRibbonToolbar';

type StudioStep = 1 | 2 | 3 | 4 | 5 | 6;

const STEPS: Array<{ id: StudioStep; title: string; subtitle: string }> = [
  { id: 1, title: '1. Identidade', subtitle: 'Metadados e ISBN' },
  { id: 2, title: '2. Formatos', subtitle: 'Físico, eBook e Áudio' },
  { id: 3, title: '3. Manuscrito e Diagramação', subtitle: 'Subir arquivo e diagramar' },
  { id: 4, title: '4. Áudio Narração', subtitle: 'Gravar ou enviar' },
  { id: 5, title: '5. Capa e Editora', subtitle: 'Gráfica e exportação' },
  { id: 6, title: '6. Publicar', subtitle: 'Preços e loja online' },
];

const PREPRESS_ITEMS: Array<{ key: keyof PrepressChecklist; label: string }> = [
  { key: 'isbnChecked', label: 'ISBN e dados da ficha catalográfica revisados' },
  { key: 'reviewChecked', label: 'Revisão ortográfica e gramatical concluída' },
  { key: 'coverBleedChecked', label: 'Capa validada com sangria e largura da lombada' },
  { key: 'catalogCardChecked', label: 'Folha de rosto e página de créditos preenchidas' },
  { key: 'copyrightChecked', label: 'Titular de direitos autorais e ano confirmados' },
  { key: 'audioTestedChecked', label: 'Amostra de leitura ou narração em áudio testada' },
  { key: 'pricingChecked', label: 'Preços definidos para os formatos habilitados' },
  { key: 'termsChecked', label: 'Pronto para publicar na loja ou enviar à editora' },
];

interface StudioViewProps {
  book: Book;
  chapters: Chapter[];
  isSaving: boolean;
  lastSavedAt: string | null;
  onChangeBook: (next: Book) => void;
  onSaveBook: (nextBook: Book, nextChapters: Chapter[]) => Promise<boolean>;
  onPersistBookOnly?: (nextBook: Book) => Promise<boolean>;
  onAddChapter: (chapter: Chapter) => Promise<void>;
  onUpdateChapter: (chapter: Chapter) => Promise<void>;
  onDeleteChapter: (chapterId: string) => Promise<void>;
  onImportChapters?: (
    nextChapters: Chapter[],
    mode: 'replace' | 'append',
    updatedBook?: Book
  ) => Promise<boolean>;
  onTogglePublish: (status: 'rascunho' | 'publicado') => Promise<void>;
  onOpenReader: () => void;
  onOpenAudioPlayer: (chapterId?: string) => void;
  onOpenAudiobookStudio?: () => void;
  savedAuthorDefaults?: AuthorDefaults;
  onSaveAuthorDefaults?: (defaults: AuthorDefaults) => void;
  onNotify: (msg: string) => void;
}

export function StudioView({
  book,
  chapters,
  isSaving,
  lastSavedAt,
  onChangeBook,
  onSaveBook,
  onPersistBookOnly,
  onAddChapter,
  onUpdateChapter,
  onDeleteChapter,
  onImportChapters,
  onTogglePublish,
  onOpenReader,
  onOpenAudioPlayer,
  onOpenAudiobookStudio,
  savedAuthorDefaults,
  onSaveAuthorDefaults,
  onNotify,
}: StudioViewProps) {
  const [step, setStep] = useState<StudioStep>(1);
  const [activeChapterId, setActiveChapterId] = useState<string>(chapters[0]?.id || '');
  const [draftChapter, setDraftChapter] = useState<Chapter | null>(chapters[0] || null);
  const [localAudioMap, setLocalAudioMap] = useState<Record<string, { fileName: string; durationSec: number }>>({});
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [coverPreviewTab, setCoverPreviewTab] = useState<'front' | 'back' | 'digital'>('front');
  const [coverRefreshKey, setCoverRefreshKey] = useState(0);
  const [localCoverFiles, setLocalCoverFiles] = useState<Partial<Record<'front' | 'back' | 'digital', string>>>({});
  const [uploadingCoverSlot, setUploadingCoverSlot] = useState<'front' | 'back' | 'digital' | null>(null);
  const [detectedCoverDims, setDetectedCoverDims] = useState<{ width: number; height: number } | null>(null);
  const [pendingDeleteChapter, setPendingDeleteChapter] = useState<Chapter | null>(null);
  const [pendingImport, setPendingImport] = useState<PendingImportHandle | null>(null);
  const bookRef = useRef<Book>(book);
  bookRef.current = book;
  const [rankedVoices, setRankedVoices] = useState<RankedVoice[]>([]);
  const [voiceBankLang, setVoiceBankLang] = useState<SupportedVoiceLang>(() =>
    normalizeSupportedLang(book.language)
  );
  const [scriptVoiceId, setScriptVoiceId] = useState('pt-BR-FranciscaNeural');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordingStartRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const editorTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const sortedChapters = useMemo(
    () => [...chapters].sort((a, b) => a.orderIndex - b.orderIndex),
    [chapters]
  );

  useEffect(() => {
    if (!activeChapterId && sortedChapters.length > 0) {
      setActiveChapterId(sortedChapters[0].id);
      setDraftChapter(sortedChapters[0]);
      return;
    }
    const found = sortedChapters.find((c) => c.id === activeChapterId);
    if (found) {
      setDraftChapter(found);
    } else if (sortedChapters.length > 0) {
      setActiveChapterId(sortedChapters[0].id);
      setDraftChapter(sortedChapters[0]);
    } else {
      setDraftChapter(null);
    }
  }, [activeChapterId, sortedChapters]);

  // Check IndexedDB for local audio per chapter
  useEffect(() => {
    let active = true;
    async function loadAudioStatus() {
      const next: Record<string, { fileName: string; durationSec: number }> = {};
      for (const ch of sortedChapters) {
        try {
          const rec = await getLocalChapterAudio(book.id, ch.id);
          if (rec) {
            next[ch.id] = { fileName: rec.fileName, durationSec: rec.durationSec };
          }
        } catch {
          // Ignore IndexedDB error
        }
      }
      if (active) setLocalAudioMap(next);
    }
    void loadAudioStatus();

    let coverActive = true;
    async function loadCoverStatus() {
      const next: Partial<Record<'front' | 'back' | 'digital', string>> = {};
      for (const slot of ['front', 'back', 'digital'] as const) {
        try {
          const rec = await getLocalCoverImage(book.id, slot);
          if (rec) next[slot] = rec.fileName;
        } catch {
          // Ignore IndexedDB error
        }
      }
      if (coverActive) setLocalCoverFiles(next);
    }
    void loadCoverStatus();

    return () => {
      active = false;
      coverActive = false;
    };
  }, [book.id, sortedChapters.length]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => setRankedVoices(getRankedVoices(voiceBankLang));
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, [voiceBankLang]);

  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewObjectUrlRef = useRef<string>('');

  const stopVoicePreview = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.src = '';
    }
    if (previewObjectUrlRef.current) {
      try {
        URL.revokeObjectURL(previewObjectUrlRef.current);
      } catch {
        // ignore
      }
      previewObjectUrlRef.current = '';
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  };

  const handleTestVoice = async (voiceHint?: string) => {
    stopVoicePreview();
    const langMeta =
      SUPPORTED_VOICE_LANGS.find((l) => l.code === voiceBankLang) || SUPPORTED_VOICE_LANGS[0];
    const rawHint = (voiceHint ?? book.audiobookInfo.voiceHint ?? '').trim();

    // If user did not explicitly select a legacy browser voice name, test real 96kbps neural voice
    const isExplicitSystemVoice =
      Boolean(rawHint) &&
      !FREE_NEURAL_VOICES.some((v) => v.id === rawHint) &&
      rankedVoices.some((rv) => rv.name.slice(0, 80) === rawHint);

    if (!isExplicitSystemVoice) {
      const hintVoice = FREE_NEURAL_VOICES.find((v) => v.id === rawHint);
      const targetVoice =
        hintVoice && hintVoice.langs.includes(langMeta.code)
          ? hintVoice
          : getDefaultNeuralVoice(langMeta.code);
      onNotify(`Carregando prévia neural (${targetVoice.label})...`);
      try {
        const resp = await fetch('/api/tts/free/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ voiceId: targetVoice.id, lang: langMeta.code }),
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const usedId = resp.headers.get('X-Neural-Voice-Used') || targetVoice.id;
        const usedVoice = FREE_NEURAL_VOICES.find((v) => v.id === usedId) || targetVoice;
        const blob = await resp.blob();
        if (blob.size < 500) throw new Error('Áudio incompleto');
        const url = URL.createObjectURL(blob);
        previewObjectUrlRef.current = url;
        if (!previewAudioRef.current) previewAudioRef.current = new Audio();
        previewAudioRef.current.src = url;
        previewAudioRef.current.load();
        await previewAudioRef.current.play();
        onNotify(`Testando voz neural (${langMeta.label}): ${usedVoice.label}.`);
        return;
      } catch {
        // Fallback to browser voice only if neural preview fails
      }
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onNotify('Não foi possível reproduzir a prévia de voz agora.');
      return;
    }
    const utter = new SpeechSynthesisUtterance(langMeta.samplePhrase);
    utter.lang = langMeta.code;
    const picked = pickBestVoice(rankedVoices, rawHint, langMeta.code);
    if (picked) utter.voice = picked;
    utter.onerror = () => onNotify('Não foi possível testar esta voz agora.');
    window.speechSynthesis.speak(utter);
    onNotify(`Testando (${langMeta.label}): ${picked?.name || 'padrão do navegador'}.`);
  };

  useEffect(() => {
    return () => {
      stopVoicePreview();
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const totalWords = useMemo(
    () =>
      sortedChapters.reduce((sum, ch) => {
        if (draftChapter && ch.id === draftChapter.id) {
          return sum + countWords(draftChapter.content);
        }
        return sum + countWords(ch.content);
      }, 0),
    [sortedChapters, draftChapter]
  );

  const estimatedPages = estimatePages(totalWords, book.printSpec.trimSize, sortedChapters.length);
  const spineMm = estimateSpineMm(estimatedPages, book.printSpec.paperType);
  const estAudioMinutes = estimateAudiobookMinutes(totalWords);
  const prepressCount = Object.values(book.prepress).filter(Boolean).length;

  const updateBookField = <K extends keyof Book>(key: K, value: Book[K]) => {
    onChangeBook({
      ...book,
      [key]: value,
      wordCount: totalWords,
      chapterCount: sortedChapters.length,
    });
  };

  const syncCoverToCloud = async (
    slot: 'front' | 'back' | 'digital',
    blob: Blob,
    fileName: string,
    label: string,
    extraCoverPatch?: Partial<Book['cover']>
  ) => {
    const rawMime = (blob.type || 'image/png').toLowerCase().split(';')[0];
    const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    const urlKey: 'imageUrl' | 'backImageUrl' | 'digitalImageUrl' =
      slot === 'back' ? 'backImageUrl' : slot === 'digital' ? 'digitalImageUrl' : 'imageUrl';

    if (!allowedMimes.has(normalizedMime)) {
      onNotify(
        `${label} salva neste navegador. Para publicar na nuvem, use PNG, JPG ou WEBP (ou cole uma URL HTTPS).`
      );
      return;
    }

    setUploadingCoverSlot(slot);
    try {
      const res = await uploadBookFileToCloudinary({
        bookId: bookRef.current.id,
        bookOwnerId: bookRef.current.ownerId,
        docId: `cover_${slot}`,
        fileName,
        mimeType: normalizedMime,
        kind: 'cover',
        blob,
      });
      if (res.unconfigured || !res.uploaded?.secureUrl) {
        onNotify(
          `${label} salva apenas neste navegador. Configure o Cloudinary no servidor ou cole uma URL HTTPS para exibir em outros dispositivos.`
        );
        return;
      }
      const latest = bookRef.current;
      const nextBook: Book = {
        ...latest,
        cover: {
          ...latest.cover,
          ...(extraCoverPatch || {}),
          [urlKey]: res.uploaded.secureUrl,
        },
        wordCount: totalWords,
        chapterCount: sortedChapters.length,
      };
      onChangeBook(nextBook);
      if (onPersistBookOnly) {
        await onPersistBookOnly(nextBook);
      }
      onNotify(`${label} enviada para a nuvem e publicada no catálogo.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao enviar imagem para a nuvem.';
      onNotify(`${label} salva localmente, mas o envio para a nuvem falhou: ${msg}`);
    } finally {
      setUploadingCoverSlot((prev) => (prev === slot ? null : prev));
    }
  };

  const handleCreateChapter = async () => {
    const nextIdx = sortedChapters.length;
    const ch: Chapter = {
      id: createSafeId('ch'),
      bookId: book.id,
      ownerId: book.ownerId,
      title: `Capítulo ${nextIdx + 1}`,
      type: 'capitulo',
      orderIndex: nextIdx,
      content: '',
      wordCount: 0,
      isSample: nextIdx === 0,
      audioUrl: '',
      audioDurationSec: 0,
      audioSourceType: 'nenhum',
    };
    await onAddChapter(ch);
    setActiveChapterId(ch.id);
    setDraftChapter(ch);
    onNotify('Novo capítulo adicionado.');
  };

  const handlePersistChapter = async (chToSave?: Chapter) => {
    const target = chToSave ?? draftChapter;
    if (!target) return;
    const wc = countWords(target.content);
    const updated: Chapter = { ...target, wordCount: wc };
    await onUpdateChapter(updated);
    onChangeBook({
      ...book,
      wordCount: sortedChapters.reduce(
        (acc, c) => acc + (c.id === updated.id ? wc : countWords(c.content)),
        0
      ),
      chapterCount: sortedChapters.length,
      audiobookInfo: {
        ...book.audiobookInfo,
        estimatedMinutes: estimateAudiobookMinutes(
          sortedChapters.reduce(
            (acc, c) => acc + (c.id === updated.id ? wc : countWords(c.content)),
            0
          )
        ),
      },
    });
  };

  const handleMoveChapter = async (chapterId: string, direction: -1 | 1) => {
    const idx = sortedChapters.findIndex((c) => c.id === chapterId);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= sortedChapters.length) return;
    const a = sortedChapters[idx];
    const b = sortedChapters[swapIdx];
    await onUpdateChapter({ ...a, orderIndex: b.orderIndex });
    await onUpdateChapter({ ...b, orderIndex: a.orderIndex });
  };

  const handleUploadAudio = async (e: ChangeEvent<HTMLInputElement>, chapter: Chapter) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    let durationSec = 0;
    try {
      const tempUrl = URL.createObjectURL(file);
      durationSec = await new Promise<number>((resolve) => {
        const audio = new Audio();
        audio.preload = 'metadata';
        audio.onloadedmetadata = () => {
          const d = Number.isFinite(audio.duration) ? audio.duration : 0;
          URL.revokeObjectURL(tempUrl);
          resolve(d);
        };
        audio.onerror = () => {
          URL.revokeObjectURL(tempUrl);
          resolve(0);
        };
        audio.src = tempUrl;
      });
    } catch {
      durationSec = 0;
    }

    await saveLocalChapterAudio(book.id, chapter.id, file, file.name, durationSec);
    setLocalAudioMap((prev) => ({
      ...prev,
      [chapter.id]: { fileName: file.name, durationSec: Math.round(durationSec) },
    }));
    const updated: Chapter = {
      ...chapter,
      audioSourceType: 'local',
      audioDurationSec: Math.round(durationSec),
    };
    setDraftChapter(updated);
    await onUpdateChapter(updated);
    onChangeBook({
      ...book,
      formats: { ...book.formats, audiobook: true },
      audiobookInfo: { ...book.audiobookInfo, hasUploadedAudio: true },
    });
    onNotify(`Áudio "${file.name}" vinculado ao capítulo.`);
  };

  const handleRemoveLocalAudio = async (chapter: Chapter) => {
    await deleteLocalChapterAudio(book.id, chapter.id);
    setLocalAudioMap((prev) => {
      const copy = { ...prev };
      delete copy[chapter.id];
      return copy;
    });
    const updated: Chapter = {
      ...chapter,
      audioSourceType: chapter.audioUrl ? 'url' : 'sintese',
      audioDurationSec: 0,
    };
    setDraftChapter(updated);
    await onUpdateChapter(updated);
    onNotify('Áudio local removido do capítulo.');
  };

  const startRecording = async (chapter: Chapter) => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      onNotify('Seu navegador não suporta gravação de microfone.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      mediaChunksRef.current = [];
      setRecordingSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) mediaChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const blob = new Blob(mediaChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const elapsedSec = recordingStartRef.current
          ? Math.round((Date.now() - recordingStartRef.current) / 1000)
          : 1;
        recordingStartRef.current = null;
        const finalSec = Math.max(1, elapsedSec);
        const fileName = `narracao-${chapter.title.slice(0, 24).replace(/\s+/g, '-')}.webm`;
        try {
          await saveLocalChapterAudio(book.id, chapter.id, blob, fileName, finalSec);
          setLocalAudioMap((prev) => ({
            ...prev,
            [chapter.id]: { fileName, durationSec: finalSec },
          }));
          const updated: Chapter = {
            ...chapter,
            audioSourceType: 'local',
            audioDurationSec: finalSec,
          };
          setDraftChapter(updated);
          await onUpdateChapter(updated);
          onChangeBook({
            ...book,
            formats: { ...book.formats, audiobook: true },
            audiobookInfo: { ...book.audiobookInfo, hasUploadedAudio: true },
          });
          onNotify('Gravação salva neste capítulo.');
        } catch {
          onNotify('Não foi possível salvar a gravação neste navegador.');
        } finally {
          if (streamRef.current) {
            streamRef.current.getTracks().forEach((t) => t.stop());
            streamRef.current = null;
          }
        }
      };

      mediaRecorderRef.current = recorder;
      recordingStartRef.current = Date.now();
      recorder.start();
      setIsRecording(true);
      recordTimerRef.current = window.setInterval(() => {
        if (recordingStartRef.current) {
          setRecordingSeconds(Math.max(0, Math.floor((Date.now() - recordingStartRef.current) / 1000)));
        }
      }, 1000);
    } catch {
      onNotify('Permissão de microfone negada. Libere o acesso para gravar.');
    }
  };

  const stopRecording = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const handleSaveAll = async (): Promise<boolean> => {
    if (pendingImport) {
      return pendingImport.commit();
    }
    const syncedBook: Book = {
      ...book,
      wordCount: totalWords,
      chapterCount: sortedChapters.length,
      audiobookInfo: {
        ...book.audiobookInfo,
        estimatedMinutes: estAudioMinutes,
      },
    };
    const mergedChapters = sortedChapters.map((c) =>
      draftChapter && c.id === draftChapter.id
        ? { ...draftChapter, wordCount: countWords(draftChapter.content) }
        : c
    );
    return onSaveBook(syncedBook, mergedChapters);
  };

  return (
    <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8 sm:py-10">
      {/* Studio Top Row */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pb-6 border-b border-hairline">
        <div className="min-w-0">
          <p className="text-xs font-medium text-ink-muted mb-1">
            Estúdio de Publicação · {book.status === 'publicado' ? 'Publicado na loja' : 'Rascunho'}
            {lastSavedAt ? ` · Salvo às ${lastSavedAt}` : ''}
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-ink truncate">
            {book.title || 'Novo Livro'}
          </h1>
          <p className="text-sm text-ink-muted mt-1 font-mono tabular-nums">
            {totalWords.toLocaleString('pt-BR')} palavras · ~{estimatedPages} pág. ({TRIM_SIZE_META[book.printSpec.trimSize].widthCm}×{TRIM_SIZE_META[book.printSpec.trimSize].heightCm} cm) · lombada {spineMm} mm
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenReader}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-surface border border-hairline text-ink rounded-lg hover:bg-subtle cursor-pointer whitespace-nowrap"
          >
            <BookOpen className="w-4 h-4" />
            Ler prévia
          </button>
          <button
            type="button"
            onClick={() => onOpenAudioPlayer(draftChapter?.id)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-surface border border-hairline text-ink rounded-lg hover:bg-subtle cursor-pointer whitespace-nowrap"
          >
            <Headphones className="w-4 h-4" />
            Ouvir áudio
          </button>
          <button
            type="button"
            disabled={isSaving || Boolean(pendingImport?.isImporting)}
            onClick={() => void handleSaveAll()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Check className="w-4 h-4" />
            {isSaving || pendingImport?.isImporting
              ? 'Salvando...'
              : pendingImport
                ? 'Salvar arquivo e livro'
                : 'Salvar alterações'}
          </button>
        </div>
      </div>

      {pendingImport && (
        <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl border border-amber-500/45 bg-amber-500/10 text-sm">
          <div className="min-w-0">
            <p className="font-semibold text-amber-300 truncate">
              Arquivo pendente: {pendingImport.fileName}
            </p>
            <p className="text-xs text-ink-muted">
              {pendingImport.chapterCount} capítulo(s) · {pendingImport.wordCount.toLocaleString('pt-BR')} palavras lidas e ainda não gravadas no livro.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={pendingImport.isImporting || isSaving}
              onClick={() => pendingImport.discard()}
              className="px-3 py-1.5 text-xs font-medium border border-hairline bg-surface text-ink-muted hover:text-ink rounded-lg cursor-pointer"
            >
              Descartar
            </button>
            <button
              type="button"
              disabled={pendingImport.isImporting || isSaving}
              onClick={() => void pendingImport.commit()}
              className="px-3.5 py-1.5 text-xs font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {pendingImport.isImporting ? 'Salvando…' : 'Salvar no livro agora'}
            </button>
          </div>
        </div>
      )}

      {/* Stepper Bar */}
      <nav
        aria-label="Etapas de criação do livro"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 py-5 border-b border-hairline"
      >
        {STEPS.map((s) => {
          const active = step === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setStep(s.id)}
              className={`text-left px-3.5 py-3 rounded-lg border transition-colors cursor-pointer ${
                active
                  ? 'bg-accent border-accent text-on-accent'
                  : 'bg-surface border-hairline text-ink hover:border-ink-muted/50'
              }`}
            >
              <span className="block text-sm font-semibold whitespace-nowrap truncate">
                {s.title}
              </span>
              <span
                className={`block text-xs mt-0.5 truncate ${
                  active ? 'text-on-accent/80' : 'text-ink-muted'
                }`}
              >
                {s.subtitle}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Step Body */}
      <div className="py-8">
        {/* STEP 1: IDENTIDADE */}
        {step === 1 && (
          <div className="grid lg:grid-cols-[1fr_320px] gap-10 items-start">
            <div className="bg-surface border border-hairline rounded-xl p-6 sm:p-8 space-y-6">
              <div>
                <h2 className="font-serif text-2xl font-semibold text-ink">
                  Identidade e ficha editorial
                </h2>
                <p className="text-sm text-ink-muted mt-1">
                  Estas informações alimentam a capa, a folha de rosto, o arquivo para editoras e a vitrine online.
                </p>
              </div>

              {onSaveAuthorDefaults && (() => {
                const hasSavedName =
                  Boolean(savedAuthorDefaults?.authorName) &&
                  savedAuthorDefaults!.authorName.trim().toLowerCase() !== 'autor independente';
                const differsFromSaved =
                  hasSavedName &&
                  (book.authorName.trim() !== savedAuthorDefaults!.authorName ||
                    (book.coAuthors || '').trim() !== (savedAuthorDefaults!.coAuthors || '') ||
                    (book.publisher || '').trim() !== (savedAuthorDefaults!.publisher || '') ||
                    (book.copyrightHolder || '').trim() !==
                      (savedAuthorDefaults!.copyrightHolder || ''));

                return (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-paper border border-hairline rounded-lg text-xs">
                    <p className="text-ink-muted leading-snug">
                      Seus dados de autor (nome, coautores, editora, direitos autorais e narrador) ficam salvos automaticamente para agilizar seus próximos livros.
                    </p>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {differsFromSaved && savedAuthorDefaults && (
                        <button
                          type="button"
                          onClick={() => {
                            onChangeBook({
                              ...book,
                              authorName: savedAuthorDefaults.authorName,
                              coAuthors: savedAuthorDefaults.coAuthors,
                              publisher: savedAuthorDefaults.publisher,
                              copyrightHolder: savedAuthorDefaults.copyrightHolder,
                              language: savedAuthorDefaults.language,
                              ageRating: savedAuthorDefaults.ageRating,
                              audiobookInfo: {
                                ...book.audiobookInfo,
                                narrator: savedAuthorDefaults.narrator,
                              },
                            });
                            onNotify('Dados de autor salvos aplicados a este livro.');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium bg-surface border border-hairline text-ink rounded-md hover:border-accent/60 cursor-pointer whitespace-nowrap"
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-accent" />
                          Aplicar dados salvos
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const extracted = extractAuthorDefaultsFromBook(book);
                          if (
                            !extracted.authorName ||
                            extracted.authorName.toLowerCase() === 'autor independente'
                          ) {
                            onNotify('Preencha o campo Autor principal antes de salvar como padrão.');
                            return;
                          }
                          onSaveAuthorDefaults(extracted);
                          onNotify('Dados de autor salvos para os próximos livros!');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold bg-accent text-on-accent rounded-md hover:bg-accent-hover cursor-pointer whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Salvar como padrão
                      </button>
                    </div>
                  </div>
                );
              })()}

              <div className="grid sm:grid-cols-2 gap-5">
                <label className="sm:col-span-2 block space-y-1.5">
                  <span className="text-sm font-medium text-ink">Título do livro *</span>
                  <input
                    type="text"
                    maxLength={160}
                    value={book.title}
                    onChange={(e) => updateBookField('title', e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                    placeholder="Ex.: Caminhos da Escrita Independente"
                  />
                </label>

                <label className="sm:col-span-2 block space-y-1.5">
                  <span className="text-sm font-medium text-ink">Subtítulo</span>
                  <input
                    type="text"
                    maxLength={240}
                    value={book.subtitle}
                    onChange={(e) => updateBookField('subtitle', e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                    placeholder="Opcional — complemento exibido na capa e folha de rosto"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-ink">Autor principal *</span>
                  <input
                    type="text"
                    maxLength={140}
                    value={book.authorName}
                    onChange={(e) => updateBookField('authorName', e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-ink">Coautores / Organizadores</span>
                  <input
                    type="text"
                    maxLength={240}
                    value={book.coAuthors}
                    onChange={(e) => updateBookField('coAuthors', e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                    placeholder="Opcional"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-ink">Categoria / Gênero</span>
                  <select
                    value={book.category}
                    onChange={(e) => updateBookField('category', e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                  >
                    {BOOK_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-ink">Editora / Selo</span>
                  <input
                    type="text"
                    maxLength={120}
                    value={book.publisher}
                    onChange={(e) => updateBookField('publisher', e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                    placeholder="Ex.: Edição do Autor"
                  />
                </label>

                <div className="block space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="studio-isbn-input" className="text-sm font-medium text-ink">
                      ISBN-13
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const generated = generateIsbn13();
                          updateBookField('isbn', generated);
                          onNotify(`ISBN-13 gerado: ${generated}`);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-accent text-on-accent rounded-md hover:bg-accent-hover transition-colors cursor-pointer whitespace-nowrap"
                        title="Gerar um novo código ISBN-13 com dígito verificador válido"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Gerar ISBN-13
                      </button>
                      {book.isbn && (
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard
                              ?.writeText(book.isbn)
                              .then(() => onNotify('ISBN-13 copiado!'))
                              .catch(() => onNotify('Não foi possível copiar automaticamente.'));
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-surface border border-hairline text-ink rounded-md hover:border-accent/50 transition-colors cursor-pointer whitespace-nowrap"
                          title="Copiar ISBN-13"
                        >
                          <Copy className="w-3 h-3" />
                          Copiar
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    id="studio-isbn-input"
                    type="text"
                    maxLength={32}
                    value={book.isbn}
                    onChange={(e) => updateBookField('isbn', e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-paper border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                    placeholder="978-65-XXXXX-XX-X"
                  />
                  {(() => {
                    const check = validateIsbn13(book.isbn);
                    if (check.empty) {
                      return (
                        <p className="text-[11px] text-ink-muted leading-snug">
                          Clique em <strong>Gerar ISBN-13</strong> para criar um código válido para diagramação/teste (o registro comercial oficial é feito na CBL).
                        </p>
                      );
                    }
                    return (
                      <p
                        className={`text-[11px] leading-snug ${
                          check.valid ? 'text-accent' : 'text-danger'
                        }`}
                      >
                        {check.message}{' '}
                        {check.valid && (
                          <span className="text-ink-muted">
                            (Registro comercial oficial: CBL / Agência Brasileira do ISBN.)
                          </span>
                        )}
                      </p>
                    );
                  })()}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1.5">
                    <span className="text-sm font-medium text-ink">Ano</span>
                    <input
                      type="number"
                      min={1900}
                      max={2100}
                      value={book.year}
                      onChange={(e) => updateBookField('year', Number(e.target.value))}
                      className="w-full px-3 py-2.5 text-sm font-mono tabular-nums bg-paper border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-sm font-medium text-ink">Faixa etária</span>
                    <select
                      value={book.ageRating}
                      onChange={(e) => updateBookField('ageRating', e.target.value as AgeRating)}
                      className="w-full px-3 py-2.5 text-sm bg-paper border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                    >
                      {(['Livre', '10+', '12+', '14+', '16+', '18+'] as AgeRating[]).map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-ink">Detentor dos direitos autorais</span>
                  <input
                    type="text"
                    maxLength={140}
                    value={book.copyrightHolder}
                    onChange={(e) => updateBookField('copyrightHolder', e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-ink">Palavras-chave</span>
                  <input
                    type="text"
                    maxLength={300}
                    value={book.keywords}
                    onChange={(e) => updateBookField('keywords', e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                    placeholder="Separadas por vírgula"
                  />
                </label>

                <label className="sm:col-span-2 block space-y-1.5">
                  <span className="text-sm font-medium text-ink">
                    Sinopse (contracapa e loja online)
                  </span>
                  <textarea
                    rows={5}
                    maxLength={4000}
                    value={cleanSynopsisText(book.synopsis)}
                    onChange={(e) => updateBookField('synopsis', cleanSynopsisText(e.target.value))}
                    className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-accent leading-relaxed"
                    placeholder="Descreva a proposta do livro, seu público e o que o leitor vai encontrar."
                  />
                </label>
              </div>
            </div>

            <aside className="space-y-4">
              <div className="max-w-[260px] mx-auto">
                <BookCoverPreview
                  bookId={book.id}
                  title={book.title}
                  subtitle={book.subtitle}
                  authorName={book.authorName}
                  publisher={book.publisher}
                  synopsis={book.synopsis}
                  isbn={book.isbn}
                  category={book.category}
                  cover={book.cover}
                  variant="front"
                  size="lg"
                  localRefreshKey={coverRefreshKey}
                />
              </div>
              <div className="text-center text-xs text-ink-muted space-y-1">
                <p>Prévia atualizada em tempo real</p>
                <p className="font-mono tabular-nums">
                  {book.isbn ? `ISBN ${book.isbn}` : 'Sem ISBN cadastrado'}
                </p>
              </div>
            </aside>
          </div>
        )}

        {/* STEP 2: FORMATOS */}
        {step === 2 && (
          <div className="max-w-4xl space-y-6">
            <div>
              <h2 className="font-serif text-2xl font-semibold text-ink">
                Escolha como deseja publicar sua obra
              </h2>
              <p className="text-sm text-ink-muted mt-1">
                Você pode habilitar apenas formatos digitais, somente o físico para gráfica ou os três simultaneamente.
              </p>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
              {(
                [
                  {
                    key: 'ebook',
                    title: 'eBook Digital',
                    desc: 'Publicação online para leitura no leitor digital integrado e exportação em HTML limpo pronto para distribuição.',
                  },
                  {
                    key: 'audiobook',
                    title: 'Audiolivro com Narração',
                    desc: 'Grave sua voz capítulo a capítulo, envie arquivos MP3/WAV ou use leitura em voz em português para venda e prévia.',
                  },
                  {
                    key: 'print',
                    title: 'Livro Físico (Editora)',
                    desc: 'Miolo paginado com margens espelhadas, folha de rosto, ficha catalográfica e capa aberta com cálculo automático de lombada.',
                  },
                ] as const
              ).map((item) => {
                const enabled = book.formats[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() =>
                      updateBookField('formats', {
                        ...book.formats,
                        [item.key]: !enabled,
                      })
                    }
                    className={`text-left p-6 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between gap-6 ${
                      enabled
                        ? 'bg-surface border-accent ring-1 ring-accent'
                        : 'bg-paper border-hairline hover:bg-surface'
                    }`}
                  >
                    <div>
                      <p className="text-xs font-medium text-ink-muted mb-2">
                        {enabled ? 'Ativado neste livro' : 'Desativado'}
                      </p>
                      <h3 className="font-serif text-xl font-semibold text-ink">
                        {item.title}
                      </h3>
                      <p className="text-sm text-ink-muted leading-relaxed mt-2">
                        {item.desc}
                      </p>
                    </div>
                    <span
                      className={`text-sm font-medium ${
                        enabled ? 'text-accent' : 'text-ink-muted'
                      }`}
                    >
                      {enabled ? 'Clique para desativar' : 'Clique para ativar'}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="bg-surface border border-hairline rounded-xl p-6">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={book.allowSampleRead}
                  onChange={(e) => updateBookField('allowSampleRead', e.target.checked)}
                  className="mt-1 accent-accent w-4 h-4"
                />
                <span>
                  <span className="block text-sm font-semibold text-ink">
                    Liberar prévia grátis (1º capítulo para ler e ouvir)
                  </span>
                  <span className="block text-xs text-ink-muted mt-0.5">
                    Quando ativado, leitores acessam gratuitamente os capítulos marcados como amostra (por padrão, o 1º capítulo) tanto no leitor quanto no player de áudio. Desmarque se quiser bloquear totalmente a prévia.
                  </span>
                </span>
              </label>
            </div>
          </div>
        )}

        {/* STEP 3: MANUSCRITO, IMPORTAÇÃO E DIAGRAMAÇÃO (kept mounted so staged uploads survive step switches) */}
        <div className={step === 3 ? 'space-y-8' : 'hidden'}>
            <ManuscriptTypesetWorkspace
              book={book}
              chapters={sortedChapters}
              isSaving={isSaving}
              onChangeBook={onChangeBook}
              onSaveAll={onSaveBook}
              onPersistBookOnly={onPersistBookOnly}
              onPendingImportChange={setPendingImport}
              onImportChapters={async (nextChs, mode, updatedBook) => {
                if (onImportChapters) {
                  const ok = await onImportChapters(nextChs, mode, updatedBook);
                  if (ok && nextChs[0]) {
                    setActiveChapterId(nextChs[0].id);
                    setDraftChapter(nextChs[0]);
                  }
                  return ok;
                }
                return false;
              }}
              onNotify={onNotify}
              onGoToStep={(target) => setStep(target as StudioStep)}
            />

            <div className="space-y-3 pt-2 border-t border-hairline">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-serif text-xl font-semibold text-ink">
                    Editor manual de capítulos
                  </h3>
                  <p className="text-xs text-ink-muted">
                    Ajuste, reordene ou libere qualquer capítulo grátis para leitura e áudio aqui mesmo.
                  </p>
                </div>
                <div className="text-xs px-3 py-1.5 rounded-lg border border-hairline bg-surface text-ink-muted">
                  {(() => {
                    const released = sortedChapters.filter((c) => c.isSample);
                    if (released.length === 0) {
                      return (
                        <span>
                          Nenhum capítulo liberado grátis na prévia
                        </span>
                      );
                    }
                    const previewTitles = released.slice(0, 2).map((c) => c.title).join(', ');
                    const more = released.length > 2 ? ` +${released.length - 2}` : '';
                    return (
                      <span>
                        <strong className="text-emerald-700 dark:text-emerald-300 font-semibold">
                          Liberado ({released.length}):
                        </strong>{' '}
                        {previewTitles}
                        {more}
                      </span>
                    );
                  })()}
                </div>
              </div>
              <div className="grid lg:grid-cols-[290px_1fr] gap-6 items-start">
            <aside className="bg-surface border border-hairline rounded-xl p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-ink">
                  Capítulos ({sortedChapters.length})
                </h2>
                <button
                  type="button"
                  onClick={() => void handleCreateChapter()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-accent text-on-accent rounded-md hover:bg-accent-hover cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar
                </button>
              </div>

              <ul className="space-y-1.5 max-h-[520px] overflow-y-auto pr-1">
                {sortedChapters.map((ch, idx) => {
                  const selected = draftChapter?.id === ch.id;
                  return (
                    <li
                      key={ch.id}
                      className={`rounded-lg border p-2.5 transition-colors ${
                        selected
                          ? 'border-accent bg-accent-soft'
                          : 'border-hairline bg-surface hover:bg-paper'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveChapterId(ch.id);
                          setDraftChapter(ch);
                        }}
                        className="w-full text-left cursor-pointer"
                      >
                        <p className="text-[11px] text-ink-muted">
                          {CHAPTER_TYPE_LABEL[ch.type]}
                          {ch.isSample ? ' · Amostra' : ''}
                        </p>
                        <p className="text-sm font-medium text-ink truncate">
                          {ch.title}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-ink-muted mt-0.5">
                          {countWords(ch.content)} palavras
                        </p>
                      </button>

                      <div className="flex items-center justify-between gap-1 mt-2 pt-2 border-t border-hairline/70">
                        <button
                          type="button"
                          onClick={() => {
                            const updated: Chapter = { ...ch, isSample: !ch.isSample };
                            void onUpdateChapter(updated).then(() => {
                              if (draftChapter?.id === ch.id) {
                                setDraftChapter(updated);
                              }
                              onNotify(
                                updated.isSample
                                  ? `"${ch.title}" liberado na prévia (leitura e áudio).`
                                  : `"${ch.title}" removido da prévia gratuita.`
                              );
                            });
                          }}
                          className={`px-2 py-0.5 text-[11px] font-medium rounded border cursor-pointer whitespace-nowrap transition-colors ${
                            ch.isSample
                              ? 'bg-emerald-600/15 border-emerald-600/40 text-emerald-700 dark:text-emerald-300'
                              : 'bg-paper border-hairline text-ink-muted hover:text-ink'
                          }`}
                          title="Alternar liberação gratuita na prévia (leitura e áudio)"
                        >
                          {ch.isSample ? 'Liberado' : 'Liberar'}
                        </button>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => void handleMoveChapter(ch.id, -1)}
                            className="p-1 text-ink-muted hover:text-ink disabled:opacity-30 cursor-pointer"
                            aria-label="Mover capítulo para cima"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === sortedChapters.length - 1}
                            onClick={() => void handleMoveChapter(ch.id, 1)}
                            className="p-1 text-ink-muted hover:text-ink disabled:opacity-30 cursor-pointer"
                            aria-label="Mover capítulo para baixo"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteChapter(ch)}
                            className="p-1 text-ink-muted hover:text-danger cursor-pointer"
                            aria-label={`Excluir ${ch.title}`}
                            title="Excluir capítulo"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </aside>

            {draftChapter ? (
              <div className="bg-surface border border-hairline rounded-xl p-6 sm:p-8 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-hairline">
                  <label className="inline-flex items-center gap-2 text-sm font-medium text-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftChapter.isSample}
                      onChange={(e) => {
                        const updated: Chapter = {
                          ...draftChapter,
                          isSample: e.target.checked,
                        };
                        setDraftChapter(updated);
                        void onUpdateChapter(updated).then(() => {
                          onNotify(
                            updated.isSample
                              ? `"${updated.title}" liberado grátis na prévia (leitura e áudio).`
                              : `"${updated.title}" bloqueado (somente para quem comprar ou assinar).`
                          );
                        });
                      }}
                      className="accent-accent w-4 h-4 cursor-pointer"
                    />
                    Liberar este capítulo grátis na prévia (leitura e áudio)
                  </label>
                  <span
                    className={`text-[11px] font-semibold px-2.5 py-1 rounded-md border ${
                      draftChapter.isSample
                        ? 'bg-emerald-600/15 border-emerald-600/40 text-emerald-700 dark:text-emerald-300'
                        : 'bg-paper border-hairline text-ink-muted'
                    }`}
                  >
                    {draftChapter.isSample ? 'Capítulo liberado' : 'Bloqueado (pago)'}
                  </span>
                </div>
                <div className="grid sm:grid-cols-[1fr_180px] gap-4">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-ink-muted">Título da seção</span>
                    <input
                      type="text"
                      maxLength={180}
                      value={draftChapter.title}
                      onChange={(e) =>
                        setDraftChapter({ ...draftChapter, title: e.target.value })
                      }
                      style={{
                        color: resolveChapterHeadingStyle(book.printSpec, draftChapter.titleColor).color,
                      }}
                      className="w-full px-3.5 py-2 text-lg font-serif font-semibold bg-paper border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-ink-muted">Tipo editorial</span>
                    <select
                      value={draftChapter.type}
                      onChange={(e) =>
                        setDraftChapter({
                          ...draftChapter,
                          type: e.target.value as ChapterType,
                        })
                      }
                      className="w-full px-3 py-2.5 text-sm bg-paper border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                    >
                      {(Object.keys(CHAPTER_TYPE_LABEL) as ChapterType[]).map((t) => (
                        <option key={t} value={t}>
                          {CHAPTER_TYPE_LABEL[t]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {/* Word-style dark editorial ribbon toolbar */}
                <EditorialRibbonToolbar
                  book={book}
                  chapter={draftChapter}
                  textareaRef={editorTextareaRef}
                  onChangeBook={onChangeBook}
                  onChangeChapter={setDraftChapter}
                  onNotify={onNotify}
                />

                <label className="block space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                    <span>
                      Texto do manuscrito (linha em branco = parágrafo ·{' '}
                      <code className="font-mono">## </code> subtítulo ·{' '}
                      <code className="font-mono">&gt; </code> citação ·{' '}
                      <code className="font-mono">**negrito**</code> ·{' '}
                      <code className="font-mono">*itálico*</code>)
                    </span>
                    <span className="font-mono tabular-nums">
                      {countWords(draftChapter.content)} palavras
                    </span>
                  </div>
                  <textarea
                    ref={editorTextareaRef}
                    rows={18}
                    maxLength={200000}
                    value={draftChapter.content}
                    onChange={(e) =>
                      setDraftChapter({ ...draftChapter, content: e.target.value })
                    }
                    placeholder="Escreva ou cole aqui o texto deste capítulo..."
                    style={{
                      fontFamily:
                        book.printSpec.fontFamily === 'sans'
                          ? 'system-ui, -apple-system, "Segoe UI", sans-serif'
                          : book.printSpec.fontFamily === 'garamond'
                            ? '"EB Garamond", Palatino, Georgia, serif'
                            : book.printSpec.fontFamily === 'mono'
                              ? '"Courier New", Courier, monospace'
                              : 'Georgia, "Times New Roman", serif',
                      fontSize: `${Math.max(13, Math.min(20, (book.printSpec.fontSizePt || 11) + 4))}px`,
                      lineHeight: book.printSpec.lineHeight || 1.5,
                      textAlign: book.printSpec.textAlign === 'left' ? 'left' : 'justify',
                    }}
                    className="w-full px-5 py-4 bg-manuscript border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-end gap-4 pt-3 border-t border-hairline">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingDeleteChapter(draftChapter)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-danger border border-danger/35 bg-danger-soft rounded-lg hover:bg-danger-soft/80 cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-4 h-4" />
                      Excluir capítulo
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePersistChapter()}
                      className="px-4 py-2 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap"
                    >
                      Salvar capítulo
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-surface border border-hairline rounded-xl p-12 text-center">
                <p className="text-sm text-ink-muted mb-4">
                  Adicione o primeiro capítulo para começar a escrever.
                </p>
                <button
                  type="button"
                  onClick={() => void handleCreateChapter()}
                  className="px-4 py-2 text-sm font-medium bg-accent text-on-accent rounded-lg cursor-pointer"
                >
                  Criar primeiro capítulo
                </button>
              </div>
            )}
              </div>
            </div>
          </div>

        {/* STEP 4: ÁUDIO NARRAÇÃO */}
        {step === 4 && (
          <div className="space-y-6">
            {onOpenAudiobookStudio && (
              <div className="bg-surface border border-accent/40 rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">
                    Estúdio Profissional · ElevenLabs + Cloudinary
                  </p>
                  <h3 className="font-serif text-lg sm:text-xl font-semibold text-ink">
                    Produza seu audiolivro completo com narração de IA
                  </h3>
                  <p className="text-xs sm:text-sm text-ink-muted max-w-2xl">
                    Gere capítulos em sequência com continuidade de voz (7 idiomas), pausas naturais, controle de custos e salvamento direto em MP3 na sua biblioteca <strong>MEUS AUDIOLIVROS</strong>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenAudiobookStudio}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Headphones className="w-4 h-4" />
                  Abrir Estúdio ElevenLabs / Meus Audiolivros
                </button>
              </div>
            )}

            <div className="bg-surface border border-hairline rounded-xl p-6 grid sm:grid-cols-2 lg:grid-cols-4 gap-5 items-end">
              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-ink">Nome do narrador(a)</span>
                <input
                  type="text"
                  maxLength={120}
                  value={book.audiobookInfo.narrator}
                  onChange={(e) =>
                    updateBookField('audiobookInfo', {
                      ...book.audiobookInfo,
                      narrator: e.target.value,
                    })
                  }
                  className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                  placeholder="Ex.: Voz do próprio autor"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-ink">Voz gratuita padrão</span>
                <div className="flex gap-1.5">
                  <select
                    value={book.audiobookInfo.voiceHint || ''}
                    onChange={(e) =>
                      updateBookField('audiobookInfo', {
                        ...book.audiobookInfo,
                        voiceHint: e.target.value.slice(0, 80),
                      })
                    }
                    className="flex-1 min-w-0 px-3 py-2.5 text-xs bg-paper border border-hairline rounded-lg"
                  >
                    <option value="">Automática neural ({SUPPORTED_VOICE_LANGS.find((l) => l.code === voiceBankLang)?.label || 'PT'})</option>
                    <optgroup label="Vozes neurais gratuitas (Recomendadas)">
                      {getNeuralVoicesForLang(voiceBankLang).map((nv) => (
                        <option key={nv.id} value={nv.id}>
                          {nv.label} ({nv.gender}) — {nv.style}
                        </option>
                      ))}
                    </optgroup>
                    {rankedVoices.filter((rv) => rv.langPrefix === voiceBankLang.split('-')[0]).length > 0 && (
                      <optgroup label="Vozes do navegador/sistema (Offline)">
                        {rankedVoices
                          .filter((rv) => rv.langPrefix === voiceBankLang.split('-')[0])
                          .map((rv) => (
                            <option key={rv.uri} value={rv.name.slice(0, 80)}>
                              {rv.name} — {rv.tierLabel}
                            </option>
                          ))}
                      </optgroup>
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleTestVoice()}
                    title="Ouvir teste desta voz"
                    className="p-2.5 bg-paper border border-hairline rounded-lg hover:bg-subtle cursor-pointer shrink-0"
                    aria-label="Testar voz"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                </div>
              </label>

              <div className="space-y-1">
                <p className="text-xs text-ink-muted">Duração estimada total</p>
                <p className="font-mono text-lg tabular-nums font-semibold text-ink">
                  ~{estAudioMinutes} min de narração
                </p>
              </div>

              <div className="flex sm:justify-end">
                <button
                  type="button"
                  onClick={() => {
                    updateBookField('formats', { ...book.formats, audiobook: true });
                    onOpenAudioPlayer(sortedChapters[0]?.id);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap"
                >
                  <Headphones className="w-4 h-4" />
                  Ouvir livro completo
                </button>
              </div>
            </div>

            <div className="bg-surface border border-hairline rounded-xl divide-y divide-hairline">
              {sortedChapters.map((ch) => {
                const localInfo = localAudioMap[ch.id];
                const chapterIsRec = isRecording && draftChapter?.id === ch.id;
                return (
                  <div
                    key={ch.id}
                    className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-xs text-ink-muted">
                        {CHAPTER_TYPE_LABEL[ch.type]} · {countWords(ch.content)} palavras
                        {localInfo
                          ? ` · Arquivo local: ${localInfo.fileName} (${formatDuration(localInfo.durationSec)})`
                          : ch.audioUrl
                            ? ` · Áudio via URL externa`
                            : ` · Leitura por voz automática (${SUPPORTED_VOICE_LANGS.find((l) => l.code === voiceBankLang)?.label || voiceBankLang}) disponível`}
                      </p>
                      <h3 className="font-serif text-lg font-semibold text-ink truncate">
                        {ch.title}
                      </h3>

                      <div className="pt-2 flex flex-col sm:flex-row gap-2 max-w-xl">
                        <input
                          type="url"
                          maxLength={2000}
                          placeholder="Ou cole a URL HTTPS pública de um MP3/WAV hospedado"
                          defaultValue={ch.audioUrl}
                          onBlur={(e) => {
                            const val = e.target.value.trim();
                            if (val !== ch.audioUrl) {
                              void onUpdateChapter({
                                ...ch,
                                audioUrl: val,
                                audioSourceType: val ? 'url' : localInfo ? 'local' : 'sintese',
                              });
                            }
                          }}
                          className="flex-1 px-3 py-1.5 text-xs font-mono bg-paper border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-surface border border-hairline rounded-lg hover:bg-paper cursor-pointer whitespace-nowrap">
                        <Upload className="w-3.5 h-3.5" />
                        Enviar áudio
                        <input
                          type="file"
                          accept="audio/*"
                          className="hidden"
                          onChange={(e) => void handleUploadAudio(e, ch)}
                        />
                      </label>

                      {chapterIsRec ? (
                        <button
                          type="button"
                          onClick={stopRecording}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-red-700 text-white rounded-lg hover:bg-red-800 cursor-pointer whitespace-nowrap"
                        >
                          <Square className="w-3.5 h-3.5" />
                          Parar ({formatDuration(recordingSeconds)})
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isRecording}
                          onClick={() => {
                            setDraftChapter(ch);
                            void startRecording(ch);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-surface border border-hairline rounded-lg hover:bg-paper disabled:opacity-40 cursor-pointer whitespace-nowrap"
                        >
                          <Mic className="w-3.5 h-3.5" />
                          Gravar voz
                        </button>
                      )}

                      {localInfo && (
                        <button
                          type="button"
                          onClick={() => void handleRemoveLocalAudio(ch)}
                          className="px-2.5 py-2 text-xs font-medium text-danger hover:bg-danger-soft rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          Remover
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onOpenAudioPlayer(ch.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap"
                      >
                        <Headphones className="w-3.5 h-3.5" />
                        Ouvir
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-ink-muted">
              Nota técnica: gravações e uploads feitos aqui ficam salvos neste navegador para pré-escuta instantânea e segura. Para venda online em outros dispositivos, você também pode colar o link HTTPS público (MP3/M4A) em cada capítulo.
            </p>

            {/* Free Neural Voice Banks & Script Generator (7 Languages) */}
            <section className="bg-surface border border-hairline rounded-xl p-6 sm:p-8 space-y-6">
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div>
                  <h3 className="font-serif text-xl sm:text-2xl font-semibold text-ink">
                    Bancos gratuitos de vozes neurais (7 idiomas)
                  </h3>
                  <p className="text-xs sm:text-sm text-ink-muted mt-1 max-w-2xl">
                    Vozes gratuitas verificadas em <strong>Português, Inglês, Francês, Espanhol, Japonês, Coreano e Russo</strong>. Filtre o idioma abaixo para ouvir prévia ou baixar o roteiro MP3 sem custo de API.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    value={scriptVoiceId}
                    onChange={(e) => setScriptVoiceId(e.target.value)}
                    className="px-3 py-2 text-xs bg-paper border border-hairline rounded-lg"
                    aria-label="Voz para roteiro edge-tts"
                  >
                    {FREE_VOICE_BANKS[0].voices
                      .filter((v) => v.lang === voiceBankLang)
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label} ({v.gender})
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      downloadFreeNarrationScript(book, sortedChapters, scriptVoiceId);
                      onNotify('Roteiro gratuito edge-tts (.py) baixado! Execute com Python para gerar os MP3s.');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Baixar roteiro p/ MP3 grátis
                  </button>
                </div>
              </div>

              {/* Language selector tabs strictly for the 8 supported languages */}
              <div className="flex flex-wrap items-center gap-1.5">
                {SUPPORTED_VOICE_LANGS.map((lang) => (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => {
                      setVoiceBankLang(lang.code);
                      const firstEdge = FREE_VOICE_BANKS[0].voices.find((v) => v.lang === lang.code);
                      if (firstEdge) setScriptVoiceId(firstEdge.id);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer transition-colors ${
                      voiceBankLang === lang.code
                        ? 'bg-accent text-on-accent border-accent'
                        : 'bg-paper text-ink-muted border-hairline hover:text-ink'
                    }`}
                  >
                    {lang.label}
                  </button>
                ))}
              </div>

              <div className="grid md:grid-cols-3 gap-5">
                {FREE_VOICE_BANKS.map((bank) => {
                  const langVoices = bank.voices.filter((v) => v.lang === voiceBankLang);
                  const langLabel =
                    SUPPORTED_VOICE_LANGS.find((l) => l.code === voiceBankLang)?.label || voiceBankLang;
                  return (
                    <div
                      key={bank.id}
                      className="p-5 rounded-xl bg-paper border border-hairline flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <p className="text-[11px] font-medium text-accent">{bank.quality} · {bank.license}</p>
                        <h4 className="font-serif text-lg font-semibold text-ink">{bank.name}</h4>
                        <p className="text-xs text-ink-muted leading-relaxed">{bank.description}</p>
                        <div className="pt-2 space-y-1">
                          <p className="text-[11px] font-semibold text-ink">
                            Vozes em {langLabel}:
                          </p>
                          {langVoices.length === 0 ? (
                            <p className="text-[11px] text-ink-muted italic">
                              Sem pacote nativo para {langLabel} neste banco — use edge-tts ou vozes do navegador.
                            </p>
                          ) : (
                            <ul className="space-y-1">
                              {langVoices.map((v) => (
                                <li key={v.id} className="text-[11px] font-mono text-ink/80 flex justify-between gap-2">
                                  <span className="truncate">{v.label}</span>
                                  <span className="text-ink-muted shrink-0">{v.gender}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                      <div className="pt-3 border-t border-hairline flex items-center justify-between gap-2 text-xs">
                        <span className="text-ink-muted truncate">{bank.whereToRun}</span>
                        <a
                          href={bank.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-accent hover:underline shrink-0"
                        >
                          Abrir
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {/* STEP 5: CAPA E EXPORTAÇÃO PARA EDITORA */}
        {step === 5 && (
          <div className="space-y-8">
            <div className="grid lg:grid-cols-[1fr_320px] gap-8 items-start">
              {/* Left: Cover Designer + Print Specs */}
              <div className="space-y-6">
                <section className="bg-surface border border-hairline rounded-xl p-6 sm:p-8 space-y-5">
                  <div>
                    <h2 className="font-serif text-2xl font-semibold text-ink">
                      Design da capa
                    </h2>
                    <p className="text-sm text-ink-muted mt-1">
                      Personalize o estilo da capa exibida na loja, no eBook, no audiolivro e na exportação para gráfica.
                    </p>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-5">
                    <label className="block space-y-1.5">
                      <span className="text-sm font-medium text-ink">Estilo visual</span>
                      <select
                        value={book.cover.template}
                        onChange={(e) =>
                          updateBookField('cover', {
                            ...book.cover,
                            template: e.target.value as CoverTemplate,
                          })
                        }
                        className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg"
                      >
                        <option value="fotografico">Fotográfico com sobreposição</option>
                        <option value="editorial">Editorial com faixa superior</option>
                        <option value="classico">Clássico centralizado</option>
                        <option value="moldura">Moldura literária</option>
                      </select>
                    </label>

                    <label className="block space-y-1.5">
                      <span className="text-sm font-medium text-ink">Frase curta da capa</span>
                      <input
                        type="text"
                        maxLength={120}
                        value={book.cover.tagline}
                        onChange={(e) =>
                          updateBookField('cover', { ...book.cover, tagline: e.target.value })
                        }
                        placeholder="Ex.: Edição revista e ampliada"
                        className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg"
                      />
                    </label>

                    <div className="sm:col-span-2 grid grid-cols-3 gap-4">
                      <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-ink-muted">Cor de fundo</span>
                        <input
                          type="color"
                          value={book.cover.backgroundColor}
                          onChange={(e) =>
                            updateBookField('cover', {
                              ...book.cover,
                              backgroundColor: e.target.value,
                            })
                          }
                          className="w-full h-10 rounded border border-hairline bg-surface cursor-pointer"
                        />
                      </label>
                      <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-ink-muted">Cor de destaque</span>
                        <input
                          type="color"
                          value={book.cover.accentColor}
                          onChange={(e) =>
                            updateBookField('cover', {
                              ...book.cover,
                              accentColor: e.target.value,
                            })
                          }
                          className="w-full h-10 rounded border border-hairline bg-surface cursor-pointer"
                        />
                      </label>
                      <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-ink-muted">Cor do texto</span>
                        <input
                          type="color"
                          value={book.cover.textColor}
                          onChange={(e) =>
                            updateBookField('cover', {
                              ...book.cover,
                              textColor: e.target.value,
                            })
                          }
                          className="w-full h-10 rounded border border-hairline bg-surface cursor-pointer"
                        />
                      </label>
                    </div>

                    <div className="sm:col-span-2 pt-3 border-t border-hairline space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold text-ink">
                            Capas personalizadas (estilo Kindle KDP)
                          </h3>
                          <p className="text-xs text-ink-muted mt-0.5">
                            Envie imagens do seu dispositivo (salvas localmente neste navegador) ou informe URLs HTTPS para compartilhar em qualquer aparelho.
                          </p>
                        </div>
                      </div>

                      <div className="grid sm:grid-cols-2 gap-3 text-xs">
                        <label className="flex items-start gap-2.5 p-3 rounded-lg bg-paper border border-hairline cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(book.cover.customArtworkMode)}
                            onChange={(e) =>
                              updateBookField('cover', {
                                ...book.cover,
                                customArtworkMode: e.target.checked,
                              })
                            }
                            className="mt-0.5 accent-accent"
                          />
                          <span>
                            <strong className="text-ink block">Usar arte pronta (capa personalizada cheia)</strong>
                            <span className="text-ink-muted">Oculta título e autor automáticos sobre a imagem enviada.</span>
                          </span>
                        </label>
                        <label className="flex items-start gap-2.5 p-3 rounded-lg bg-paper border border-hairline cursor-pointer">
                          <input
                            type="checkbox"
                            checked={book.cover.backSynopsisEnabled !== false}
                            onChange={(e) =>
                              updateBookField('cover', {
                                ...book.cover,
                                backSynopsisEnabled: e.target.checked,
                              })
                            }
                            className="mt-0.5 accent-accent"
                          />
                          <span>
                            <strong className="text-ink block">Sinopse e ISBN na contracapa</strong>
                            <span className="text-ink-muted">Exibe texto da sinopse e código ISBN na capa do fundo.</span>
                          </span>
                        </label>
                      </div>

                      {/* Tamanho e enquadramento da capa */}
                      <div className="p-4 rounded-xl bg-paper border border-hairline space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h4 className="text-sm font-semibold text-ink">
                              Tamanho e enquadramento da capa
                            </h4>
                            <p className="text-xs text-ink-muted mt-0.5 tabular-nums">
                              {(() => {
                                const w = detectedCoverDims?.width || book.cover.naturalWidth || 0;
                                const h = detectedCoverDims?.height || book.cover.naturalHeight || 0;
                                if (w > 0 && h > 0) {
                                  return `Dimensão real detectada: ${w} × ${h} px (proporção ${(w / h).toFixed(2)}:1)`;
                                }
                                return 'A proporção real será capturada automaticamente ao subir ou carregar a imagem.';
                              })()}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              updateBookField('cover', {
                                ...book.cover,
                                aspectRatioMode: 'auto',
                                imageFit: 'contain',
                                imageScale: 100,
                                imageOffsetX: 50,
                                imageOffsetY: 50,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-surface border border-hairline text-ink rounded-lg hover:bg-subtle cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Restaurar automático
                          </button>
                        </div>

                        <div className="space-y-1.5">
                          <span className="text-xs font-medium text-ink-muted">Proporção do quadro</span>
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                            {([
                              { id: 'auto', label: 'Automática' },
                              { id: '2:3', label: '2:3 (14×21)' },
                              { id: '3:4', label: '3:4 (Editorial)' },
                              { id: '16:23', label: '16:23 cm' },
                              { id: '1:1', label: '1:1 (Quadrada)' },
                            ] as Array<{ id: CoverAspectRatioMode; label: string }>).map((opt) => {
                              const active = (book.cover.aspectRatioMode || 'auto') === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() =>
                                    updateBookField('cover', {
                                      ...book.cover,
                                      aspectRatioMode: opt.id,
                                    })
                                  }
                                  className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer truncate ${
                                    active
                                      ? 'border-accent bg-accent-soft text-accent'
                                      : 'border-hairline bg-surface text-ink/80 hover:text-ink'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <span className="text-xs font-medium text-ink-muted">Ajuste da imagem</span>
                          <div className="grid grid-cols-2 gap-2">
                            {([
                              { id: 'contain', label: 'Inteira sem cortes' },
                              { id: 'cover', label: 'Preencher quadro' },
                            ] as Array<{ id: CoverImageFit; label: string }>).map((opt) => {
                              const active = (book.cover.imageFit || 'contain') === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() =>
                                    updateBookField('cover', {
                                      ...book.cover,
                                      imageFit: opt.id,
                                    })
                                  }
                                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                                    active
                                      ? 'border-accent bg-accent-soft text-accent'
                                      : 'border-hairline bg-surface text-ink/80 hover:text-ink'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid sm:grid-cols-3 gap-3 pt-1">
                          <label className="block space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-ink-muted">Zoom</span>
                              <span className="font-mono tabular-nums text-ink">
                                {book.cover.imageScale ?? 100}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={50}
                              max={180}
                              step={1}
                              value={book.cover.imageScale ?? 100}
                              onChange={(e) =>
                                updateBookField('cover', {
                                  ...book.cover,
                                  imageScale: Number(e.target.value),
                                })
                              }
                              className="w-full accent-accent cursor-pointer"
                            />
                          </label>
                          <label className="block space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-ink-muted">Posição horizontal</span>
                              <span className="font-mono tabular-nums text-ink">
                                {book.cover.imageOffsetX ?? 50}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              step={1}
                              value={book.cover.imageOffsetX ?? 50}
                              onChange={(e) =>
                                updateBookField('cover', {
                                  ...book.cover,
                                  imageOffsetX: Number(e.target.value),
                                })
                              }
                              className="w-full accent-accent cursor-pointer"
                            />
                          </label>
                          <label className="block space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-ink-muted">Posição vertical</span>
                              <span className="font-mono tabular-nums text-ink">
                                {book.cover.imageOffsetY ?? 50}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              step={1}
                              value={book.cover.imageOffsetY ?? 50}
                              onChange={(e) =>
                                updateBookField('cover', {
                                  ...book.cover,
                                  imageOffsetY: Number(e.target.value),
                                })
                              }
                              className="w-full accent-accent cursor-pointer"
                            />
                          </label>
                        </div>
                      </div>

                      {/* Logotipo / selo oficial Lorito's Publish na capa */}
                      <div className="p-4 rounded-xl bg-paper border border-hairline space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h4 className="text-sm font-semibold text-ink">
                              Logotipo / selo Lorito&apos;s Publish na capa
                            </h4>
                            <p className="text-xs text-ink-muted mt-0.5">
                              Escolha um dos 4 modelos oficiais da sua marca, ajuste tamanho e opacidade ou arraste diretamente na prévia ao lado.
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <label className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-surface border border-hairline rounded-lg cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={Boolean(book.cover.brandLogoEnabled)}
                                onChange={(e) =>
                                  updateBookField('cover', {
                                    ...book.cover,
                                    brandLogoEnabled: e.target.checked,
                                    brandLogoVariant: book.cover.brandLogoVariant || 'lockup',
                                    brandLogoTarget: book.cover.brandLogoTarget || 'front',
                                    brandLogoSize: book.cover.brandLogoSize ?? 30,
                                    brandLogoX: book.cover.brandLogoX ?? 50,
                                    brandLogoY: book.cover.brandLogoY ?? 88,
                                    brandLogoOpacity: book.cover.brandLogoOpacity ?? 100,
                                  })
                                }
                                className="accent-accent"
                              />
                              <span className="text-ink">Exibir na capa</span>
                            </label>
                            {book.cover.brandLogoEnabled && (
                              <button
                                type="button"
                                onClick={() => {
                                  updateBookField('cover', {
                                    ...book.cover,
                                    brandLogoEnabled: false,
                                    brandLogoX: 50,
                                    brandLogoY: 88,
                                    brandLogoSize: 30,
                                    brandLogoOpacity: 100,
                                  });
                                  onNotify('Logotipo / selo removido da capa.');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-danger bg-surface border border-hairline rounded-lg hover:bg-subtle cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Excluir logotipo
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                          {([
                            { id: 'lockup', label: 'Logo completo', desc: 'Sem fundo' },
                            { id: 'symbol', label: 'Símbolo dourado', desc: 'Livro aberto' },
                            { id: 'medal', label: 'Selo circular', desc: 'Emblema oficial' },
                            { id: 'badge', label: 'Etiqueta editorial', desc: 'Faixa dourada' },
                          ] as Array<{ id: BrandLogoVariant; label: string; desc: string }>).map((item) => {
                            const active =
                              Boolean(book.cover.brandLogoEnabled) &&
                              (book.cover.brandLogoVariant || 'lockup') === item.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() =>
                                  updateBookField('cover', {
                                    ...book.cover,
                                    brandLogoEnabled: true,
                                    brandLogoVariant: item.id,
                                    brandLogoSize:
                                      book.cover.brandLogoSize ??
                                      (item.id === 'medal' ? 22 : item.id === 'symbol' ? 20 : 32),
                                    brandLogoX: book.cover.brandLogoX ?? 50,
                                    brandLogoY: book.cover.brandLogoY ?? 88,
                                    brandLogoOpacity: book.cover.brandLogoOpacity ?? 100,
                                  })
                                }
                                className={`p-2.5 rounded-xl border text-left space-y-2 transition-colors cursor-pointer ${
                                  active
                                    ? 'border-[#D6AD45] bg-[#101625] text-white'
                                    : 'border-hairline bg-surface text-ink hover:border-accent/50'
                                }`}
                              >
                                <div className="h-14 rounded-lg bg-[#101625] border border-white/10 flex items-center justify-center p-2 overflow-hidden">
                                  {item.id === 'lockup' && (
                                    <img
                                      src={BRAND_STAMP_LOCKUP_SRC}
                                      alt="Logo completo Lorito's Publish"
                                      className="max-h-full w-auto object-contain"
                                    />
                                  )}
                                  {item.id === 'symbol' && (
                                    <img
                                      src={BRAND_STAMP_MARK_SRC}
                                      alt="Símbolo Lorito's Publish"
                                      className="max-h-full w-auto object-contain"
                                    />
                                  )}
                                  {item.id === 'medal' && (
                                    <div className="w-11 h-11 rounded-full bg-[#101625] border border-[#D6AD45] p-1 flex flex-col items-center justify-center gap-0.5">
                                      <img
                                        src={BRAND_STAMP_MARK_SRC}
                                        alt="Selo circular Lorito's Publish"
                                        className="w-6 h-auto object-contain"
                                      />
                                      <span className="font-serif text-[5.5px] uppercase tracking-wider text-[#F1D98A] leading-none">
                                        Lorito&apos;s
                                      </span>
                                    </div>
                                  )}
                                  {item.id === 'badge' && (
                                    <div className="px-2 py-1 rounded bg-[#101625] border border-[#D6AD45] flex items-center gap-1.5">
                                      <img
                                        src={BRAND_STAMP_MARK_SRC}
                                        alt="Etiqueta Lorito's Publish"
                                        className="w-5 h-auto shrink-0 object-contain"
                                      />
                                      <div className="leading-none">
                                        <span className="block font-serif text-[6.5px] uppercase tracking-wider text-[#F1D98A]">
                                          Lorito&apos;s
                                        </span>
                                        <span className="block font-sans text-[5px] uppercase tracking-[0.14em] text-white/85">
                                          Publish
                                        </span>
                                      </div>
                                    </div>
                                  )}
                                </div>
                                <div>
                                  <span className="block text-xs font-medium leading-tight">
                                    {item.label}
                                  </span>
                                  <span
                                    className={`block text-[10px] ${
                                      active ? 'text-[#F1D98A]/80' : 'text-ink-muted'
                                    }`}
                                  >
                                    {item.desc}
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>

                        {book.cover.brandLogoEnabled && (
                          <div className="space-y-4 pt-2 border-t border-hairline">
                            <div className="grid sm:grid-cols-2 gap-3">
                              <div className="space-y-1.5">
                                <span className="text-xs font-medium text-ink-muted">
                                  Onde exibir
                                </span>
                                <div className="grid grid-cols-3 gap-1.5">
                                  {([
                                    { id: 'front', label: 'Frente' },
                                    { id: 'back', label: 'Contracapa' },
                                    { id: 'both', label: 'Ambas' },
                                  ] as Array<{ id: BrandLogoTarget; label: string }>).map((t) => {
                                    const active = (book.cover.brandLogoTarget || 'front') === t.id;
                                    return (
                                      <button
                                        key={t.id}
                                        type="button"
                                        onClick={() => {
                                          updateBookField('cover', {
                                            ...book.cover,
                                            brandLogoTarget: t.id,
                                          });
                                          if (t.id === 'back') setCoverPreviewTab('back');
                                          if (t.id === 'front' && coverPreviewTab === 'back') {
                                            setCoverPreviewTab('front');
                                          }
                                        }}
                                        className={`px-2 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                                          active
                                            ? 'border-accent bg-accent-soft text-accent'
                                            : 'border-hairline bg-surface text-ink/80 hover:text-ink'
                                        }`}
                                      >
                                        {t.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              <div className="space-y-1.5">
                                <span className="text-xs font-medium text-ink-muted">
                                  Posição rápida
                                </span>
                                <div className="grid grid-cols-3 gap-1.5">
                                  {[
                                    { label: 'Topo esq.', x: 20, y: 12 },
                                    { label: 'Topo centro', x: 50, y: 12 },
                                    { label: 'Topo dir.', x: 80, y: 12 },
                                    { label: 'Base esq.', x: 20, y: 88 },
                                    { label: 'Base centro', x: 50, y: 88 },
                                    { label: 'Base dir.', x: 80, y: 88 },
                                  ].map((pos) => (
                                    <button
                                      key={pos.label}
                                      type="button"
                                      onClick={() =>
                                        updateBookField('cover', {
                                          ...book.cover,
                                          brandLogoX: pos.x,
                                          brandLogoY: pos.y,
                                        })
                                      }
                                      className="px-1.5 py-1 text-[11px] font-medium rounded-md border border-hairline bg-surface text-ink/80 hover:border-accent hover:text-accent cursor-pointer whitespace-nowrap"
                                    >
                                      {pos.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>

                            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                              <label className="block space-y-1">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="text-ink-muted">Tamanho</span>
                                  <span className="font-mono tabular-nums text-ink">
                                    {book.cover.brandLogoSize ?? 30}%
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={8}
                                  max={70}
                                  step={1}
                                  value={book.cover.brandLogoSize ?? 30}
                                  onChange={(e) =>
                                    updateBookField('cover', {
                                      ...book.cover,
                                      brandLogoSize: Number(e.target.value),
                                    })
                                  }
                                  className="w-full accent-accent cursor-pointer"
                                />
                              </label>
                              <label className="block space-y-1">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="text-ink-muted">Horizontal (X)</span>
                                  <span className="font-mono tabular-nums text-ink">
                                    {book.cover.brandLogoX ?? 50}%
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={0}
                                  max={100}
                                  step={1}
                                  value={book.cover.brandLogoX ?? 50}
                                  onChange={(e) =>
                                    updateBookField('cover', {
                                      ...book.cover,
                                      brandLogoX: Number(e.target.value),
                                    })
                                  }
                                  className="w-full accent-accent cursor-pointer"
                                />
                              </label>
                              <label className="block space-y-1">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="text-ink-muted">Vertical (Y)</span>
                                  <span className="font-mono tabular-nums text-ink">
                                    {book.cover.brandLogoY ?? 88}%
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={0}
                                  max={100}
                                  step={1}
                                  value={book.cover.brandLogoY ?? 88}
                                  onChange={(e) =>
                                    updateBookField('cover', {
                                      ...book.cover,
                                      brandLogoY: Number(e.target.value),
                                    })
                                  }
                                  className="w-full accent-accent cursor-pointer"
                                />
                              </label>
                              <label className="block space-y-1">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="text-ink-muted">Opacidade</span>
                                  <span className="font-mono tabular-nums text-ink">
                                    {book.cover.brandLogoOpacity ?? 100}%
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={20}
                                  max={100}
                                  step={1}
                                  value={book.cover.brandLogoOpacity ?? 100}
                                  onChange={(e) =>
                                    updateBookField('cover', {
                                      ...book.cover,
                                      brandLogoOpacity: Number(e.target.value),
                                    })
                                  }
                                  className="w-full accent-accent cursor-pointer"
                                />
                              </label>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Código de barras ISBN-13 / EAN-13 na contracapa */}
                      <div className="p-4 rounded-xl bg-paper border border-hairline space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h4 className="text-sm font-semibold text-ink">
                              Código de barras ISBN-13 (contracapa)
                            </h4>
                            <p className="text-xs text-ink-muted mt-0.5 tabular-nums">
                              {book.isbn
                                ? `Gerado com o ISBN-13 atual: ${book.isbn}`
                                : 'Gere ou informe o ISBN-13 na Etapa 1 para gerar as barras reais.'}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <label className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-surface border border-hairline rounded-lg cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={Boolean(book.cover.barcodeEnabled)}
                                onChange={(e) => {
                                  updateBookField('cover', {
                                    ...book.cover,
                                    barcodeEnabled: e.target.checked,
                                    barcodeSize: book.cover.barcodeSize ?? 38,
                                    barcodeX: book.cover.barcodeX ?? 72,
                                    barcodeY: book.cover.barcodeY ?? 86,
                                  });
                                  if (e.target.checked) setCoverPreviewTab('back');
                                }}
                                className="accent-accent"
                              />
                              <span className="text-ink">Exibir na contracapa</span>
                            </label>
                            {book.cover.barcodeEnabled && (
                              <button
                                type="button"
                                onClick={() => {
                                  updateBookField('cover', {
                                    ...book.cover,
                                    barcodeEnabled: false,
                                  });
                                  onNotify('Código de barras removido da contracapa.');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-danger bg-surface border border-hairline rounded-lg hover:bg-subtle cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Remover
                              </button>
                            )}
                          </div>
                        </div>

                        {book.cover.barcodeEnabled && (
                          <div className="space-y-4 pt-2 border-t border-hairline">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(book.cover.barcodeShowPrice)}
                                  onChange={(e) =>
                                    updateBookField('cover', {
                                      ...book.cover,
                                      barcodeShowPrice: e.target.checked,
                                    })
                                  }
                                  className="accent-accent"
                                />
                                Exibir preço sugerido do livro físico ({formatCurrencyBRL(book.pricing.print)})
                              </label>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextIsbn = generateIsbn13();
                                  updateBookField('isbn', nextIsbn);
                                  setCoverPreviewTab('back');
                                  onNotify(`Novo ISBN-13 e código de barras gerados: ${nextIsbn}`);
                                }}
                                className="px-2.5 py-1 text-xs font-medium bg-surface border border-hairline text-accent rounded-lg hover:bg-subtle cursor-pointer"
                              >
                                {book.isbn ? 'Regerar ISBN-13' : 'Gerar ISBN-13 agora'}
                              </button>
                            </div>

                            <div className="grid grid-cols-3 gap-1.5">
                              {[
                                { label: 'Canto inf. esq.', x: 26, y: 86 },
                                { label: 'Base central', x: 50, y: 86 },
                                { label: 'Canto inf. dir.', x: 74, y: 86 },
                              ].map((pos) => (
                                <button
                                  key={pos.label}
                                  type="button"
                                  onClick={() => {
                                    updateBookField('cover', {
                                      ...book.cover,
                                      barcodeX: pos.x,
                                      barcodeY: pos.y,
                                    });
                                    setCoverPreviewTab('back');
                                  }}
                                  className="px-2 py-1.5 text-[11px] font-medium rounded-md border border-hairline bg-surface text-ink/80 hover:border-accent hover:text-accent cursor-pointer"
                                >
                                  {pos.label}
                                </button>
                              ))}
                            </div>

                            <div className="grid sm:grid-cols-3 gap-3">
                              <label className="block space-y-1">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="text-ink-muted">Tamanho</span>
                                  <span className="font-mono tabular-nums text-ink">
                                    {book.cover.barcodeSize ?? 38}%
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={15}
                                  max={68}
                                  step={1}
                                  value={book.cover.barcodeSize ?? 38}
                                  onChange={(e) =>
                                    updateBookField('cover', {
                                      ...book.cover,
                                      barcodeSize: Number(e.target.value),
                                    })
                                  }
                                  className="w-full accent-accent cursor-pointer"
                                />
                              </label>
                              <label className="block space-y-1">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="text-ink-muted">Horizontal (X)</span>
                                  <span className="font-mono tabular-nums text-ink">
                                    {book.cover.barcodeX ?? 72}%
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={0}
                                  max={100}
                                  step={1}
                                  value={book.cover.barcodeX ?? 72}
                                  onChange={(e) =>
                                    updateBookField('cover', {
                                      ...book.cover,
                                      barcodeX: Number(e.target.value),
                                    })
                                  }
                                  className="w-full accent-accent cursor-pointer"
                                />
                              </label>
                              <label className="block space-y-1">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="text-ink-muted">Vertical (Y)</span>
                                  <span className="font-mono tabular-nums text-ink">
                                    {book.cover.barcodeY ?? 86}%
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={0}
                                  max={100}
                                  step={1}
                                  value={book.cover.barcodeY ?? 86}
                                  onChange={(e) =>
                                    updateBookField('cover', {
                                      ...book.cover,
                                      barcodeY: Number(e.target.value),
                                    })
                                  }
                                  className="w-full accent-accent cursor-pointer"
                                />
                              </label>
                            </div>
                          </div>
                        )}
                      </div>

                      {([
                        {
                          slot: 'front' as const,
                          label: 'Primeira capa (frente)',
                          desc: 'Exibida na capa principal do livro físico e como padrão.',
                          urlValue: book.cover.imageUrl,
                          setUrl: (v: string) =>
                            updateBookField('cover', { ...book.cover, imageUrl: v }),
                        },
                        {
                          slot: 'back' as const,
                          label: 'Capa do fundo (contracapa)',
                          desc: 'Verso do livro físico com área para sinopse e código de barras/ISBN.',
                          urlValue: book.cover.backImageUrl || '',
                          setUrl: (v: string) =>
                            updateBookField('cover', { ...book.cover, backImageUrl: v }),
                        },
                        {
                          slot: 'digital' as const,
                          label: 'Capa digital (loja / eBook / audiolivro)',
                          desc: 'Se vazia, a vitrine digital usa automaticamente a primeira capa.',
                          urlValue: book.cover.digitalImageUrl || '',
                          setUrl: (v: string) =>
                            updateBookField('cover', { ...book.cover, digitalImageUrl: v }),
                        },
                      ]).map((cfg) => (
                        <div
                          key={cfg.slot}
                          className="p-4 rounded-xl bg-paper border border-hairline space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-sm font-medium text-ink">{cfg.label}</p>
                              <p className="text-xs text-ink-muted">{cfg.desc}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-surface border border-hairline rounded-lg hover:bg-subtle cursor-pointer">
                                <Upload className="w-3.5 h-3.5" />
                                Subir imagem
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = '';
                                    if (!file) return;
                                    if (file.size > 8 * 1024 * 1024) {
                                      onNotify('Envie uma imagem com até 8 MB.');
                                      return;
                                    }
                                    const measureDimensions = () =>
                                      new Promise<{ width: number; height: number } | null>((resolve) => {
                                        const url = URL.createObjectURL(file);
                                        const img = new Image();
                                        img.onload = () => {
                                          URL.revokeObjectURL(url);
                                          resolve(
                                            img.naturalWidth > 0 && img.naturalHeight > 0
                                              ? { width: img.naturalWidth, height: img.naturalHeight }
                                              : null
                                          );
                                        };
                                        img.onerror = () => {
                                          URL.revokeObjectURL(url);
                                          resolve(null);
                                        };
                                        img.src = url;
                                      });

                                    void Promise.all([
                                      saveLocalCoverImage(book.id, cfg.slot as CoverSlot, file, file.name),
                                      measureDimensions(),
                                    ])
                                      .then(([, dims]) => {
                                        setLocalCoverFiles((prev) => ({
                                          ...prev,
                                          [cfg.slot]: file.name,
                                        }));
                                        if (dims) {
                                          setDetectedCoverDims(dims);
                                        }
                                        const ratio = dims
                                          ? Math.max(0.35, Math.min(3.0, Number((dims.width / dims.height).toFixed(4))))
                                          : undefined;
                                        const shouldUpdateRatio =
                                          cfg.slot === 'front' || cfg.slot === 'digital' || !book.cover.naturalRatio;
                                        const coverPatch: Partial<Book['cover']> = {
                                          customArtworkMode: true,
                                          aspectRatioMode: 'auto',
                                          imageFit: 'contain',
                                          imageScale: 100,
                                          imageOffsetX: 50,
                                          imageOffsetY: 50,
                                          ...(shouldUpdateRatio && dims && ratio
                                            ? {
                                                naturalRatio: ratio,
                                                naturalWidth: dims.width,
                                                naturalHeight: dims.height,
                                              }
                                            : {}),
                                        };
                                        updateBookField('cover', {
                                          ...book.cover,
                                          ...coverPatch,
                                        });
                                        setCoverPreviewTab(cfg.slot);
                                        setCoverRefreshKey((k) => k + 1);
                                        void syncCoverToCloud(
                                          cfg.slot,
                                          file,
                                          file.name,
                                          cfg.label,
                                          coverPatch
                                        );
                                      })
                                      .catch(() => onNotify('Não foi possível salvar a imagem localmente.'));
                                  }}
                                />
                              </label>
                              {localCoverFiles[cfg.slot] && !cfg.urlValue.trim() && (
                                <button
                                  type="button"
                                  disabled={uploadingCoverSlot === cfg.slot}
                                  onClick={() => {
                                    void getLocalCoverImage(book.id, cfg.slot as CoverSlot)
                                      .then((rec) => {
                                        if (!rec?.blob) {
                                          onNotify('Arquivo local não encontrado. Selecione a imagem novamente.');
                                          return;
                                        }
                                        return syncCoverToCloud(
                                          cfg.slot,
                                          rec.blob,
                                          rec.fileName || `${cfg.slot}.png`,
                                          cfg.label
                                        );
                                      })
                                      .catch(() => onNotify('Não foi possível ler a imagem local.'));
                                  }}
                                  className="px-2.5 py-1.5 text-xs font-medium text-white bg-accent rounded-lg hover:opacity-90 disabled:opacity-60 cursor-pointer"
                                >
                                  {uploadingCoverSlot === cfg.slot ? 'Enviando...' : 'Enviar para a nuvem'}
                                </button>
                              )}
                              {localCoverFiles[cfg.slot] && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    void deleteLocalCoverImage(book.id, cfg.slot as CoverSlot)
                                      .then(() => {
                                        setLocalCoverFiles((prev) => {
                                          const next = { ...prev };
                                          delete next[cfg.slot];
                                          return next;
                                        });
                                        setCoverRefreshKey((k) => k + 1);
                                        onNotify(`Imagem local da ${cfg.label.toLowerCase()} removida.`);
                                      })
                                      .catch(() => onNotify('Não foi possível remover a imagem local.'));
                                  }}
                                  className="px-2.5 py-1.5 text-xs text-danger border border-hairline rounded-lg bg-surface hover:bg-subtle cursor-pointer"
                                >
                                  Remover arquivo
                                </button>
                              )}
                            </div>
                          </div>
                          {localCoverFiles[cfg.slot] && !cfg.urlValue.trim() && (
                            <p className="text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                              Salva apenas neste navegador ({localCoverFiles[cfg.slot]}). Clique em &ldquo;Enviar para a nuvem&rdquo; ou cole uma URL HTTPS para a capa aparecer em outros dispositivos e no seu domínio.
                            </p>
                          )}
                          {localCoverFiles[cfg.slot] && cfg.urlValue.trim() && (
                            <p className="text-[11px] font-mono text-accent">
                              Arquivo sincronizado: {localCoverFiles[cfg.slot]}
                            </p>
                          )}
                          <input
                            type="url"
                            maxLength={1000}
                            placeholder="Ou cole uma URL HTTPS (ex.: https://exemplo.com/capa.jpg)"
                            value={cfg.urlValue}
                            onChange={(e) => cfg.setUrl(e.target.value)}
                            className="w-full px-3 py-2 text-xs font-mono bg-surface border border-hairline rounded-lg"
                          />
                        </div>
                      ))}

                      <div className="space-y-2 pt-1">
                        <span className="text-xs font-medium text-ink-muted">
                          Modelos prontos de capa (não personalizados)
                        </span>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {COVER_PRESET_IMAGES.map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() =>
                                updateBookField('cover', {
                                  ...book.cover,
                                  imageUrl: preset.url,
                                  customArtworkMode: false,
                                  template: preset.url ? 'fotografico' : 'classico',
                                })
                              }
                              className={`px-3 py-2 text-xs font-medium rounded-lg border cursor-pointer truncate ${
                                book.cover.imageUrl === preset.url
                                  ? 'border-accent bg-accent-soft text-accent'
                                  : 'border-hairline bg-paper text-ink/80'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </section>

                <section className="bg-surface border border-hairline rounded-xl p-6 sm:p-8 space-y-5">
                  <div>
                    <h2 className="font-serif text-2xl font-semibold text-ink">
                      Especificações para editora e gráfica (livro físico)
                    </h2>
                    <p className="text-sm text-ink-muted mt-1">
                      Parâmetros compatíveis com gráficas locais, KDP, Clube de Autores e UICLAP.
                    </p>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-5">
                    <label className="block space-y-1.5">
                      <span className="text-sm font-medium text-ink">Formato do miolo</span>
                      <select
                        value={book.printSpec.trimSize}
                        onChange={(e) =>
                          updateBookField('printSpec', {
                            ...book.printSpec,
                            trimSize: e.target.value as TrimSize,
                          })
                        }
                        className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg"
                      >
                        {(Object.keys(TRIM_SIZE_META) as TrimSize[]).map((ts) => (
                          <option key={ts} value={ts}>
                            {TRIM_SIZE_META[ts].label}
                          </option>
                        ))}
                      </select>
                      <span className="block text-xs text-ink-muted">
                        {TRIM_SIZE_META[book.printSpec.trimSize].note}
                      </span>
                    </label>

                    <label className="block space-y-1.5">
                      <span className="text-sm font-medium text-ink">Tipo de papel</span>
                      <select
                        value={book.printSpec.paperType}
                        onChange={(e) =>
                          updateBookField('printSpec', {
                            ...book.printSpec,
                            paperType: e.target.value as PaperType,
                          })
                        }
                        className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg"
                      >
                        {(Object.keys(PAPER_META) as PaperType[]).map((pt) => (
                          <option key={pt} value={pt}>
                            {PAPER_META[pt].label}
                          </option>
                        ))}
                      </select>
                      <span className="block text-xs text-ink-muted">
                        {PAPER_META[book.printSpec.paperType].description}
                      </span>
                    </label>

                    <div className="sm:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-4">
                      <label className="block space-y-1">
                        <span className="text-xs text-ink-muted">Sangria (mm)</span>
                        <input
                          type="number"
                          min={0}
                          max={15}
                          value={book.printSpec.bleedMm}
                          onChange={(e) =>
                            updateBookField('printSpec', {
                              ...book.printSpec,
                              bleedMm: Number(e.target.value),
                            })
                          }
                          className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-paper border border-hairline rounded-lg"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs text-ink-muted">Margem interna (mm)</span>
                        <input
                          type="number"
                          min={10}
                          max={45}
                          value={book.printSpec.marginInsideMm}
                          onChange={(e) =>
                            updateBookField('printSpec', {
                              ...book.printSpec,
                              marginInsideMm: Number(e.target.value),
                            })
                          }
                          className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-paper border border-hairline rounded-lg"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs text-ink-muted">Margem externa (mm)</span>
                        <input
                          type="number"
                          min={10}
                          max={45}
                          value={book.printSpec.marginOutsideMm}
                          onChange={(e) =>
                            updateBookField('printSpec', {
                              ...book.printSpec,
                              marginOutsideMm: Number(e.target.value),
                            })
                          }
                          className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-paper border border-hairline rounded-lg"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs text-ink-muted">Corpo da fonte (pt)</span>
                        <input
                          type="number"
                          min={8}
                          max={16}
                          step={0.5}
                          value={book.printSpec.fontSizePt}
                          onChange={(e) =>
                            updateBookField('printSpec', {
                              ...book.printSpec,
                              fontSizePt: Number(e.target.value),
                            })
                          }
                          className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-paper border border-hairline rounded-lg"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Calculated spine summary */}
                  <div className="grid grid-cols-3 gap-4 pt-4 border-t border-hairline font-mono tabular-nums">
                    <div>
                      <span className="block font-sans text-xs text-ink-muted">Páginas est.</span>
                      <span className="text-lg font-semibold text-ink">{estimatedPages}</span>
                    </div>
                    <div>
                      <span className="block font-sans text-xs text-ink-muted">Lombada est.</span>
                      <span className="text-lg font-semibold text-ink">{spineMm} mm</span>
                    </div>
                    <div>
                      <span className="block font-sans text-xs text-ink-muted">Capa aberta</span>
                      <span className="text-lg font-semibold text-ink">
                        {(
                          TRIM_SIZE_META[book.printSpec.trimSize].widthCm * 20 +
                          spineMm +
                          book.printSpec.bleedMm * 2
                        ).toFixed(0)}{' '}
                        ×{' '}
                        {(
                          TRIM_SIZE_META[book.printSpec.trimSize].heightCm * 10 +
                          book.printSpec.bleedMm * 2
                        ).toFixed(0)}{' '}
                        mm
                      </span>
                    </div>
                  </div>
                </section>
              </div>

              {/* Right: Live Cover + Checklist */}
              <aside className="space-y-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-center gap-1 p-1 rounded-lg bg-surface border border-hairline">
                    {([
                      { id: 'front' as const, label: 'Frente' },
                      { id: 'back' as const, label: 'Contracapa' },
                      { id: 'digital' as const, label: 'Digital' },
                    ]).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setCoverPreviewTab(t.id)}
                        className={`flex-1 px-2 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                          coverPreviewTab === t.id
                            ? 'bg-accent text-on-accent'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <div className="max-w-[300px] w-full mx-auto">
                    <BookCoverPreview
                      bookId={book.id}
                      title={book.title}
                      subtitle={book.subtitle}
                      authorName={book.authorName}
                      publisher={book.publisher}
                      synopsis={book.synopsis}
                      isbn={book.isbn}
                      category={book.category}
                      cover={book.cover}
                      variant={coverPreviewTab}
                      size="lg"
                      localRefreshKey={coverRefreshKey}
                      onImageDimensions={(width, height) => {
                        setDetectedCoverDims((prev) =>
                          prev && prev.width === width && prev.height === height
                            ? prev
                            : { width, height }
                        );
                      }}
                      interactiveBrandLogo={Boolean(book.cover.brandLogoEnabled)}
                      onBrandLogoPositionChange={(x, y) => {
                        updateBookField('cover', {
                          ...book.cover,
                          brandLogoX: x,
                          brandLogoY: y,
                        });
                      }}
                      interactiveBarcode={Boolean(book.cover.barcodeEnabled)}
                      onBarcodePositionChange={(x, y) => {
                        updateBookField('cover', {
                          ...book.cover,
                          barcodeX: x,
                          barcodeY: y,
                        });
                      }}
                      printPriceBrl={book.pricing.print}
                    />
                  </div>
                  <p className="text-[11px] text-center text-ink-muted tabular-nums">
                    {coverPreviewTab === 'front'
                      ? 'Primeira capa (frente)'
                      : coverPreviewTab === 'back'
                        ? 'Capa do fundo (contracapa)'
                        : 'Capa exibida na loja digital'}
                    {detectedCoverDims
                      ? ` · ${detectedCoverDims.width}×${detectedCoverDims.height} px`
                      : ''}
                    {book.cover.brandLogoEnabled || (coverPreviewTab === 'back' && book.cover.barcodeEnabled)
                      ? ' · arraste para posicionar'
                      : ''}
                  </p>
                </div>

                <div className="bg-surface border border-hairline rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-ink">
                      Checklist de pré-impressão
                    </h3>
                    <span className="font-mono text-xs tabular-nums text-ink-muted">
                      {prepressCount}/8
                    </span>
                  </div>
                  <div className="space-y-2">
                    {PREPRESS_ITEMS.map((item) => (
                      <label
                        key={item.key}
                        className="flex items-start gap-2.5 text-xs text-ink/80 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={book.prepress[item.key]}
                          onChange={(e) =>
                            updateBookField('prepress', {
                              ...book.prepress,
                              [item.key]: e.target.checked,
                            })
                          }
                          className="mt-0.5 accent-accent"
                        />
                        <span>{item.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </aside>
            </div>

            {/* Export Hub */}
            <section className="bg-surface border border-hairline rounded-xl p-6 sm:p-8 space-y-5">
              <div>
                <h2 className="font-serif text-2xl font-semibold text-ink">
                  Central de exportação para editora, gráfica e digital
                </h2>
                <p className="text-sm text-ink-muted mt-1">
                  Baixe os arquivos finais formatados diretamente no seu computador.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <button
                  type="button"
                  onClick={() => {
                    exportPrintReadyPdfFile(book, sortedChapters);
                    onNotify('Miolo para impressão aberto em nova aba.');
                  }}
                  className="text-left p-5 rounded-xl border border-accent bg-accent-soft hover:bg-accent-soft/80 transition-colors cursor-pointer space-y-2"
                >
                  <Printer className="w-5 h-5 text-accent" />
                  <p className="text-sm font-semibold text-ink">
                    Miolo PDF para gráfica
                  </p>
                  <p className="text-xs text-ink-muted">
                    Abre a versão diagramada com margens espelhadas, folha de rosto, CIP e sumário prontos para salvar como PDF.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    exportCoverSpreadHtml(book, sortedChapters);
                    onNotify('Arquivo de capa aberta baixado.');
                  }}
                  className="text-left p-5 rounded-xl border border-hairline bg-surface hover:bg-paper transition-colors cursor-pointer space-y-2"
                >
                  <Download className="w-5 h-5 text-ink" />
                  <p className="text-sm font-semibold text-ink">
                    Capa aberta com lombada
                  </p>
                  <p className="text-xs text-ink-muted">
                    Frente, lombada ({spineMm} mm), contracapa com sinopse, sangria e caixa ISBN.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    exportEbookHtml(book, sortedChapters);
                    onNotify('eBook HTML exportado.');
                  }}
                  className="text-left p-5 rounded-xl border border-hairline bg-surface hover:bg-paper transition-colors cursor-pointer space-y-2"
                >
                  <FileCode className="w-5 h-5 text-ink" />
                  <p className="text-sm font-semibold text-ink">
                    eBook digital (EPUB-ready)
                  </p>
                  <p className="text-xs text-ink-muted">
                    HTML semântico autônomo com sumário clicável, pronto para leitura ou importação no Calibre/KDP.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    exportPrintReadyHtmlDownload(book, sortedChapters);
                    onNotify('Arquivo fonte do miolo baixado.');
                  }}
                  className="text-left p-5 rounded-xl border border-hairline bg-surface hover:bg-paper transition-colors cursor-pointer space-y-2"
                >
                  <FileText className="w-5 h-5 text-ink" />
                  <p className="text-sm font-semibold text-ink">
                    Baixar miolo HTML
                  </p>
                  <p className="text-xs text-ink-muted">
                    Cópia direta do arquivo diagramado caso o navegador bloqueie pop-ups de impressão.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    exportMarkdownManuscript(book, sortedChapters);
                    onNotify('Manuscrito Markdown baixado.');
                  }}
                  className="text-left p-5 rounded-xl border border-hairline bg-surface hover:bg-paper transition-colors cursor-pointer space-y-2"
                >
                  <FileText className="w-5 h-5 text-ink" />
                  <p className="text-sm font-semibold text-ink">
                    Manuscrito em Markdown
                  </p>
                  <p className="text-xs text-ink-muted">
                    Texto limpo e estruturado para envio a revisores, copidesque ou editores.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    exportEditorialDossierJson(book, sortedChapters);
                    onNotify('Dossiê JSON da obra exportado.');
                  }}
                  className="text-left p-5 rounded-xl border border-hairline bg-surface hover:bg-paper transition-colors cursor-pointer space-y-2"
                >
                  <FileJson className="w-5 h-5 text-ink" />
                  <p className="text-sm font-semibold text-ink">
                    Dossiê completo (JSON)
                  </p>
                  <p className="text-xs text-ink-muted">
                    Backup integral com metadados, capítulos e especificações técnicas da edição.
                  </p>
                </button>
              </div>
            </section>
          </div>
        )}

        {/* STEP 6: PREÇO E PUBLICAÇÃO ONLINE */}
        {step === 6 && (
          <div className="grid lg:grid-cols-[1fr_340px] gap-8 items-start">
            <div className="bg-surface border border-hairline rounded-xl p-6 sm:p-8 space-y-6">
              <div>
                <h2 className="font-serif text-2xl font-semibold text-ink">
                  Preços e publicação na loja online
                </h2>
                <p className="text-sm text-ink-muted mt-1">
                  Defina o valor de cada formato e publique para que leitores encontrem sua obra na aba Loja.
                </p>
              </div>

              <div className="grid sm:grid-cols-3 gap-5">
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-ink">eBook Digital (R$)</span>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    disabled={!book.formats.ebook}
                    value={book.pricing.ebook}
                    onChange={(e) =>
                      updateBookField('pricing', {
                        ...book.pricing,
                        ebook: Number(e.target.value),
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-paper border border-hairline rounded-lg disabled:opacity-45"
                  />
                  <span className="block text-xs text-ink-muted">
                    {book.formats.ebook ? formatCurrencyBRL(book.pricing.ebook) : 'Formato desativado'}
                  </span>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-ink">Audiolivro (R$)</span>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    disabled={!book.formats.audiobook}
                    value={book.pricing.audiobook}
                    onChange={(e) =>
                      updateBookField('pricing', {
                        ...book.pricing,
                        audiobook: Number(e.target.value),
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-paper border border-hairline rounded-lg disabled:opacity-45"
                  />
                  <span className="block text-xs text-ink-muted">
                    {book.formats.audiobook
                      ? formatCurrencyBRL(book.pricing.audiobook)
                      : 'Formato desativado'}
                  </span>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-ink">Livro Físico (R$)</span>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    disabled={!book.formats.print}
                    value={book.pricing.print}
                    onChange={(e) =>
                      updateBookField('pricing', {
                        ...book.pricing,
                        print: Number(e.target.value),
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-paper border border-hairline rounded-lg disabled:opacity-45"
                  />
                  <span className="block text-xs text-ink-muted">
                    {book.formats.print ? formatCurrencyBRL(book.pricing.print) : 'Formato desativado'}
                  </span>
                </label>
              </div>

              <div className="pt-5 border-t border-hairline flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-ink">
                    Status atual: {book.status === 'publicado' ? 'Publicado na loja' : 'Rascunho privado'}
                  </p>
                  <p className="text-xs text-ink-muted mt-0.5">
                    Lembre-se de configurar seus dados de pagamento na aba Pagamentos para receber suas vendas.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void handleSaveAll()}
                    className="px-4 py-2.5 text-sm font-medium bg-surface border border-hairline text-ink rounded-lg hover:bg-paper cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    {isSaving ? 'Salvando...' : 'Salvar rascunho'}
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={async () => {
                      const saved = await handleSaveAll();
                      if (!saved) return;
                      await onTogglePublish(
                        book.status === 'publicado' ? 'rascunho' : 'publicado'
                      );
                    }}
                    className="px-5 py-2.5 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    {isSaving
                      ? 'Publicando...'
                      : book.status === 'publicado'
                        ? 'Voltar para rascunho'
                        : 'Publicar online na loja'}
                  </button>
                </div>
              </div>
            </div>

            <aside className="bg-surface border border-hairline rounded-xl p-6 space-y-4">
              <div className="max-w-[200px] mx-auto">
                <BookCoverPreview
                  bookId={book.id}
                  title={book.title}
                  subtitle={book.subtitle}
                  authorName={book.authorName}
                  publisher={book.publisher}
                  cover={book.cover}
                  variant="digital"
                  size="md"
                  localRefreshKey={coverRefreshKey}
                />
              </div>
              <div className="space-y-1.5 text-xs text-ink-muted pt-2 border-t border-hairline">
                <p className="text-sm font-semibold text-ink">{book.title}</p>
                <p>{book.authorName} · {book.category}</p>
                <p className="font-mono tabular-nums">
                  {sortedChapters.length} capítulos · {totalWords} palavras · ~{estimatedPages} pág.
                </p>
                <p>
                  Checklist de pré-impressão: <span className="font-mono tabular-nums">{prepressCount}/8</span>
                </p>
              </div>
            </aside>
          </div>
        )}
      </div>

      {/* Bottom Step Navigation */}
      <div className="pt-6 border-t border-hairline flex items-center justify-between gap-4">
        <button
          type="button"
          disabled={step === 1}
          onClick={() => setStep((s) => Math.max(1, s - 1) as StudioStep)}
          className="px-4 py-2 text-sm font-medium bg-surface border border-hairline rounded-lg hover:bg-paper disabled:opacity-40 cursor-pointer whitespace-nowrap"
        >
          Etapa anterior
        </button>
        <span className="text-xs font-mono tabular-nums text-ink-muted">
          Etapa {step} de 6
        </span>
        <button
          type="button"
          disabled={step === 6}
          onClick={() => setStep((s) => Math.min(6, s + 1) as StudioStep)}
          className="px-5 py-2 text-sm font-medium bg-ink text-paper rounded-lg hover:bg-ink/90 disabled:opacity-40 cursor-pointer whitespace-nowrap"
        >
          Próxima etapa
        </button>
      </div>

      {pendingDeleteChapter && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-chapter-modal-title"
        >
          <div className="w-full max-w-md bg-surface border border-hairline rounded-xl p-6 space-y-4 shadow-2xl">
            <h3 id="delete-chapter-modal-title" className="font-serif text-xl font-semibold text-ink">
              Excluir capítulo?
            </h3>
            <p className="text-sm text-ink-muted">
              Deseja excluir o capítulo <strong className="text-ink">{pendingDeleteChapter.title}</strong>?{' '}
              {sortedChapters.length <= 1
                ? 'Este é o último capítulo restante. O livro continuará salvo e você poderá criar novos capítulos ou importar outro arquivo quando quiser.'
                : 'O restante do livro e os arquivos da biblioteca serão preservados.'}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteChapter(null)}
                className="px-4 py-2 text-xs font-medium border border-hairline bg-paper hover:bg-subtle rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  const chId = pendingDeleteChapter.id;
                  const wasLast = sortedChapters.length <= 1;
                  setPendingDeleteChapter(null);
                  if (wasLast) {
                    setActiveChapterId('');
                    setDraftChapter(null);
                  }
                  void onDeleteChapter(chId);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-danger text-white rounded-lg hover:opacity-90 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Excluir capítulo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
