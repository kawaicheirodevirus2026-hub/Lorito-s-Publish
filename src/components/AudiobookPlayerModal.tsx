import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Download,
  Lock,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Star,
  Volume2,
  X,
} from 'lucide-react';
import {
  Book,
  Chapter,
  CHAPTER_TYPE_LABEL,
  formatDuration,
} from '../types/publishing';
import { getLocalChapterAudio } from '../lib/audioDb';
import {
  FREE_NEURAL_VOICES,
  RankedVoice,
  SUPPORTED_VOICE_LANGS,
  SupportedVoiceLang,
  getDefaultNeuralVoice,
  getNeuralVoicesForLang,
  getRankedVoices,
  getSpeechChunkMaxLen,
  normalizeSupportedLang,
  pickBestVoice,
  splitTextIntoSpeechChunks,
} from '../lib/voiceCatalog';
import { BookCoverPreview } from './BookCoverPreview';

interface AudiobookPlayerModalProps {
  book: Book;
  chapters: Chapter[];
  initialChapterId?: string;
  onClose: () => void;
  onSwitchToReader?: (chapterId: string) => void;
  onLogAudioMinutes?: (minutesListened: number, isSample: boolean) => void;
  isPreviewOnly?: boolean;
  canDownload?: boolean;
  onBuyFullBook?: () => void;
  onOpenReviews?: () => void;
  canListenFullAudio?: boolean;
  canDownloadAudio?: boolean;
  getIdToken?: () => Promise<string | null>;
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

function getProgressStorageKey(bookId: string): string {
  return `loritos_ab_pos_${bookId}`;
}

export function AudiobookPlayerModal({
  book,
  chapters,
  initialChapterId,
  onClose,
  onSwitchToReader,
  onBuyFullBook,
  onOpenReviews,
  onLogAudioMinutes,
  isPreviewOnly = false,
  canDownload = false,
  canListenFullAudio,
  canDownloadAudio,
  getIdToken,
}: AudiobookPlayerModalProps) {
  const ordered = useMemo(
    () => [...chapters].sort((a, b) => a.orderIndex - b.orderIndex),
    [chapters]
  );

  const savedProgress = useMemo(() => {
    try {
      const raw = localStorage.getItem(getProgressStorageKey(book.id));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { chapterId?: string; timeSec?: number };
      return parsed;
    } catch {
      return null;
    }
  }, [book.id]);

  const startIdx = useMemo(() => {
    if (initialChapterId) {
      const found = ordered.findIndex((c) => c.id === initialChapterId);
      return found >= 0 ? found : 0;
    }
    if (savedProgress?.chapterId) {
      const found = ordered.findIndex((c) => c.id === savedProgress.chapterId);
      return found >= 0 ? found : 0;
    }
    return 0;
  }, [ordered, initialChapterId, savedProgress]);

  const [chapterIdx, setChapterIdx] = useState(startIdx);
  const pendingResumeTimeRef = useRef<number>(
    !initialChapterId && savedProgress?.timeSec && savedProgress.timeSec > 3
      ? savedProgress.timeSec
      : 0
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(() => Boolean(canListenFullAudio ?? !isPreviewOnly));
  const [speed, setSpeed] = useState(1);
  const [volume, setVolume] = useState(0.95);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [audioSrc, setAudioSrc] = useState<string>('');
  const [sourceLabel, setSourceLabel] = useState<'url' | 'local' | 'sintese'>('sintese');

  const savedVoicePref = useMemo(() => {
    try {
      const raw = localStorage.getItem(`loritos_ab_voice_${book.id}`);
      if (!raw) return null;
      return JSON.parse(raw) as { lang?: string; voiceUri?: string };
    } catch {
      return null;
    }
  }, [book.id]);

  const [selectedLang, setSelectedLang] = useState<SupportedVoiceLang>(() =>
    normalizeSupportedLang(savedVoicePref?.lang || book.language)
  );
  const [availableVoices, setAvailableVoices] = useState<RankedVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState<string>(() => {
    if (typeof savedVoicePref?.voiceUri === 'string') {
      const saved = savedVoicePref.voiceUri;
      if (saved === '' || saved.startsWith('sys:')) return saved;
      if (saved.startsWith('neural:') && FREE_NEURAL_VOICES.some((v) => v.id === saved.slice(7))) {
        return saved;
      }
    }
    const hint = (book.audiobookInfo.voiceHint || '').trim();
    if (!hint || SUPPORTED_VOICE_LANGS.some((l) => l.code === hint)) return '';
    if (FREE_NEURAL_VOICES.some((v) => v.id === hint)) return `neural:${hint}`;
    return '';
  });
  const [chunkIndex, setChunkIndex] = useState(0);
  const [speechError, setSpeechError] = useState('');
  const [isNeuralLoading, setIsNeuralLoading] = useState(false);
  const [activeNeuralVoiceUsed, setActiveNeuralVoiceUsed] = useState('');
  const [isTranslatedNarration, setIsTranslatedNarration] = useState(false);
  const [downloadStreamUrl, setDownloadStreamUrl] = useState('');
  const [audioAccessError, setAudioAccessError] = useState('');
  const [canDownloadStream, setCanDownloadStream] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const neuralAudioRef = useRef<HTMLAudioElement | null>(null);
  const standbyAudioRef = useRef<HTMLAudioElement | null>(null);
  const standbyUrlRef = useRef<string>('');
  const lockedVoiceIdRef = useRef<string>('');
  const neuralBlobCacheRef = useRef<Map<string, { url: string; usedVoiceId: string; translated: boolean }>>(new Map());
  const neuralAbortRef = useRef<AbortController | null>(null);
  const neuralInflightRef = useRef<Map<string, { promise: Promise<{ url: string; usedVoiceId: string; translated: boolean }>; signal?: AbortSignal }>>(new Map());
  const getIdTokenRef = useRef(getIdToken);
  getIdTokenRef.current = getIdToken;
  const objectUrlRef = useRef<string>('');
  const listenedStartedAtRef = useRef<number | null>(null);
  const totalListenedSecRef = useRef<number>(0);
  const audioLoggedRef = useRef<boolean>(false);

  // Refs to keep sequential speech callbacks free of stale React state
  const playingSessionRef = useRef(0);
  const shouldAutoPlayNextChapterRef = useRef(false);
  const speedRef = useRef(speed);
  const volumeRef = useRef(volume);
  const autoAdvanceRef = useRef(autoAdvance);
  const selectedVoiceUriRef = useRef(selectedVoiceUri);
  const availableVoicesRef = useRef(availableVoices);
  const keepAliveRef = useRef<number | null>(null);

  const selectedLangRef = useRef(selectedLang);
  selectedLangRef.current = selectedLang;
  speedRef.current = speed;
  volumeRef.current = volume;
  autoAdvanceRef.current = autoAdvance;
  selectedVoiceUriRef.current = selectedVoiceUri;
  availableVoicesRef.current = availableVoices;

  const current = ordered[chapterIdx];
  const hasFullAudioAccess = canListenFullAudio ?? !isPreviewOnly;
  const isCurrentLocked = Boolean(current && !hasFullAudioAccess && !current.isSample);
  autoAdvanceRef.current = Boolean(hasFullAudioAccess && autoAdvance);

  useEffect(() => {
    if (!hasFullAudioAccess && autoAdvance) {
      setAutoAdvance(false);
    }
  }, [hasFullAudioAccess, autoAdvance]);

  const buildChapterSpeechText = (ch?: Chapter | null): string => {
    if (!ch) return '';
    const title = (ch.title || '').trim();
    const content = (ch.content || '').trim();
    if (!content) return title;
    if (!title) return content;
    const normTitle = title.toLowerCase().replace(/[^a-z0-9\u00C0-\u024F]+/g, ' ').trim();
    const normStart = content
      .slice(0, Math.max(title.length + 20, 80))
      .toLowerCase()
      .replace(/[^a-z0-9\u00C0-\u024F]+/g, ' ')
      .trim();
    if (normTitle && normStart.startsWith(normTitle)) {
      return content;
    }
    return `${title}. ${content}`;
  };

  const speechChunks = useMemo(() => {
    if (!current) return [];
    const maxLen = getSpeechChunkMaxLen(selectedLang, book.language);
    return splitTextIntoSpeechChunks(buildChapterSpeechText(current), maxLen);
  }, [current?.id, current?.title, current?.content, selectedLang, book.language]);

  // Discover and rank browser voices across the 8 allowed languages
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const refreshVoices = () => {
      const ranked = getRankedVoices(selectedLang);
      setAvailableVoices(ranked);
    };
    refreshVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', refreshVoices);
    };
  }, [selectedLang]);

  const flushAudioLog = () => {
    if (listenedStartedAtRef.current !== null) {
      totalListenedSecRef.current += (Date.now() - listenedStartedAtRef.current) / 1000;
      listenedStartedAtRef.current = null;
    }
    if (audioLoggedRef.current || !onLogAudioMinutes) return;
    if (totalListenedSecRef.current >= 10) {
      audioLoggedRef.current = true;
      onLogAudioMinutes(Math.max(1, Math.round(totalListenedSecRef.current / 60)), isPreviewOnly);
    }
  };

  const clearKeepAlive = () => {
    if (keepAliveRef.current !== null) {
      window.clearInterval(keepAliveRef.current);
      keepAliveRef.current = null;
    }
  };

  const revokeNeuralBlobCache = () => {
    if (standbyAudioRef.current) {
      standbyAudioRef.current.pause();
      standbyAudioRef.current.src = '';
    }
    standbyUrlRef.current = '';
    for (const entry of neuralBlobCacheRef.current.values()) {
      try {
        URL.revokeObjectURL(entry.url);
      } catch {
        // ignore
      }
    }
    neuralBlobCacheRef.current.clear();
    neuralInflightRef.current.clear();
  };

  const resolveActiveNeuralVoiceId = (voiceChoice: string, lang: SupportedVoiceLang): string | null => {
    if (voiceChoice.startsWith('sys:')) return null;
    if (voiceChoice.startsWith('neural:')) {
      const id = voiceChoice.slice('neural:'.length);
      if (FREE_NEURAL_VOICES.some((v) => v.id === id)) return id;
    }
    return getDefaultNeuralVoice(lang).id;
  };

  const fetchNeuralChunkUrl = async (
    chId: string,
    targetLang: SupportedVoiceLang,
    voiceId: string,
    text: string,
    signal?: AbortSignal
  ): Promise<{ url: string; usedVoiceId: string; translated: boolean }> => {
    const cacheKey = `${chId}|${targetLang}|${voiceId}|${text}`;
    const existing = neuralBlobCacheRef.current.get(cacheKey);
    if (existing) return existing;

    const inflight = neuralInflightRef.current.get(cacheKey);
    if (inflight && !inflight.signal?.aborted) return inflight.promise;
    if (inflight) neuralInflightRef.current.delete(cacheKey);

    const task = (async () => {
      const idToken = getIdTokenRef.current ? await getIdTokenRef.current().catch(() => null) : null;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;

      let lastErr: Error | null = null;
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
          const resp = await fetch('/api/tts/free/synthesize', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              bookId: book.id,
              chapterId: chId,
              voiceId,
              targetLang,
              text,
            }),
            signal,
          });

          if (resp.status === 401 || resp.status === 403) {
            const data = (await resp.json().catch(() => ({}))) as { error?: string };
            const err = new Error(
              data.error || 'Acesso bloqueado. Adquira o livro para ouvir este capítulo.'
            ) as Error & { accessStatus?: number };
            err.accessStatus = resp.status;
            throw err;
          }
          if (!resp.ok) {
            const err = new Error(`Falha na síntese neural (${resp.status}).`) as Error & {
              retryable?: boolean;
            };
            err.retryable = resp.status >= 500;
            throw err;
          }

          const usedVoiceId = resp.headers.get('X-Neural-Voice-Used') || voiceId;
          const translated = resp.headers.get('X-Neural-Translated') === '1';
          const blob = await resp.blob();
          if (blob.size < 500) {
            const err = new Error('Áudio neural incompleto.') as Error & { retryable?: boolean };
            err.retryable = true;
            throw err;
          }
          const url = URL.createObjectURL(blob);
          const entry = { url, usedVoiceId, translated };
          neuralBlobCacheRef.current.set(cacheKey, entry);
          while (neuralBlobCacheRef.current.size > 40) {
            const oldestKey = neuralBlobCacheRef.current.keys().next().value;
            if (oldestKey === undefined) break;
            const oldestEntry = neuralBlobCacheRef.current.get(oldestKey);
            neuralBlobCacheRef.current.delete(oldestKey);
            if (oldestEntry) {
              try {
                URL.revokeObjectURL(oldestEntry.url);
              } catch {
                // ignore
              }
            }
          }
          return entry;
        } catch (err: any) {
          if (signal?.aborted || err?.name === 'AbortError' || err?.accessStatus === 401 || err?.accessStatus === 403) {
            throw err;
          }
          lastErr = err instanceof Error ? err : new Error('Erro de rede na síntese neural.');
          const canRetry = err?.retryable === true || err instanceof TypeError;
          if (!canRetry || attempt >= 2) break;
          await new Promise((r) => setTimeout(r, 250));
        }
      }
      throw lastErr || new Error('Falha na síntese neural.');
    })().finally(() => {
      const currentEntry = neuralInflightRef.current.get(cacheKey);
      if (currentEntry?.signal === signal) {
        neuralInflightRef.current.delete(cacheKey);
      }
    });

    neuralInflightRef.current.set(cacheKey, { promise: task, signal });
    return task;
  };

  const stopAllPlayback = () => {
    playingSessionRef.current += 1;
    clearKeepAlive();
    if (neuralAbortRef.current) {
      neuralAbortRef.current.abort();
      neuralAbortRef.current = null;
    }
    if (neuralAudioRef.current) {
      neuralAudioRef.current.onended = null;
      neuralAudioRef.current.onerror = null;
      neuralAudioRef.current.pause();
    }
    if (standbyAudioRef.current) {
      standbyAudioRef.current.onended = null;
      standbyAudioRef.current.onerror = null;
      standbyAudioRef.current.pause();
    }
    if (listenedStartedAtRef.current !== null) {
      totalListenedSecRef.current += (Date.now() - listenedStartedAtRef.current) / 1000;
      listenedStartedAtRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsNeuralLoading(false);
    setIsPlaying(false);
  };

  const speakChunkSequence = (chunks: string[], startAt: number, preserveNotice = false) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setSpeechError('Este navegador não oferece leitura de voz nativa. Tente Chrome, Edge ou Safari.');
      return;
    }
    if (chunks.length === 0) return;

    if (neuralAbortRef.current) {
      neuralAbortRef.current.abort();
      neuralAbortRef.current = null;
    }
    if (neuralAudioRef.current) {
      neuralAudioRef.current.onended = null;
      neuralAudioRef.current.onerror = null;
      neuralAudioRef.current.pause();
    }
    if (standbyAudioRef.current) {
      standbyAudioRef.current.onended = null;
      standbyAudioRef.current.onerror = null;
      standbyAudioRef.current.pause();
    }
    window.speechSynthesis.cancel();
    clearKeepAlive();
    if (!preserveNotice) setSpeechError('');
    setIsNeuralLoading(false);

    const sessionId = ++playingSessionRef.current;
    const clampedStart = Math.max(0, Math.min(startAt, chunks.length - 1));
    setIsPlaying(true);
    listenedStartedAtRef.current = Date.now();

    // Chromium/Edge keep-alive workaround so long narrations do not freeze silently
    keepAliveRef.current = window.setInterval(() => {
      if (playingSessionRef.current !== sessionId) {
        clearKeepAlive();
        return;
      }
      if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
        window.speechSynthesis.pause();
        window.speechSynthesis.resume();
      }
    }, 10000);

    const speakOne = (idx: number, usedFallback = false) => {
      if (playingSessionRef.current !== sessionId) return;

      if (idx >= chunks.length) {
        clearKeepAlive();
        if (
          autoAdvanceRef.current &&
          chapterIdx < ordered.length - 1 &&
          (hasFullAudioAccess || ordered[chapterIdx + 1]?.isSample)
        ) {
          shouldAutoPlayNextChapterRef.current = true;
          setChapterIdx((c) => c + 1);
        } else {
          setIsPlaying(false);
          setChunkIndex(chunks.length - 1);
        }
        return;
      }

      setChunkIndex(idx);
      const utter = new SpeechSynthesisUtterance(chunks[idx]);
      utter.lang = selectedLangRef.current;
      utter.rate = speedRef.current;
      utter.volume = volumeRef.current;

      const rawHint = selectedVoiceUriRef.current.startsWith('sys:')
        ? selectedVoiceUriRef.current.slice('sys:'.length)
        : '';
      const chosen = pickBestVoice(
        availableVoicesRef.current,
        rawHint,
        selectedLangRef.current
      );
      if (chosen) utter.voice = chosen;

      utter.onend = () => {
        if (playingSessionRef.current !== sessionId) return;
        speakOne(idx + 1, false);
      };

      utter.onerror = (ev) => {
        if (playingSessionRef.current !== sessionId) return;
        if (ev.error === 'canceled' || ev.error === 'interrupted') return;
        // Strict voice guarantee: retry ONCE with the exact same voice, never swap voices
        if (!usedFallback) {
          speakOne(idx, true);
        } else {
          clearKeepAlive();
          setIsPlaying(false);
          setSpeechError('Não foi possível reproduzir este trecho com a voz escolhida. Toque em Play para tentar novamente.');
        }
      };

      window.speechSynthesis.speak(utter);
    };

    speakOne(clampedStart, false);
  };

  const playNeuralChunkSequence = (chunks: string[], startAt: number, targetChapter?: Chapter) => {
    const ch = targetChapter || current;
    if (!ch || chunks.length === 0) return;

    const voiceId = resolveActiveNeuralVoiceId(selectedVoiceUriRef.current, selectedLangRef.current);
    if (!voiceId) {
      speakChunkSequence(chunks, startAt);
      return;
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    clearKeepAlive();
    if (neuralAbortRef.current) {
      neuralAbortRef.current.abort();
      neuralInflightRef.current.clear();
    }
    const controller = new AbortController();
    neuralAbortRef.current = controller;

    if (!neuralAudioRef.current) {
      neuralAudioRef.current = new Audio();
    }
    const player = neuralAudioRef.current;
    player.onended = null;
    player.onerror = null;
    player.pause();

    setSpeechError('');
    setIsPlaying(true);
    setIsNeuralLoading(true);
    listenedStartedAtRef.current = Date.now();

    const sessionId = ++playingSessionRef.current;
    const clampedStart = Math.max(0, Math.min(startAt, chunks.length - 1));

    const playOne = async (idx: number) => {
      if (playingSessionRef.current !== sessionId || controller.signal.aborted) return;

      if (idx >= chunks.length) {
        setIsNeuralLoading(false);
        if (
          autoAdvanceRef.current &&
          chapterIdx < ordered.length - 1 &&
          (hasFullAudioAccess || ordered[chapterIdx + 1]?.isSample)
        ) {
          shouldAutoPlayNextChapterRef.current = true;
          setChapterIdx((c) => c + 1);
        } else {
          setIsPlaying(false);
          setChunkIndex(chunks.length - 1);
        }
        return;
      }

      setChunkIndex(idx);
      const targetLang = selectedLangRef.current;
      const activeVoiceId = voiceId;
      const cacheKey = `${ch.id}|${targetLang}|${activeVoiceId}|${chunks[idx]}`;
      if (!neuralBlobCacheRef.current.has(cacheKey)) {
        setIsNeuralLoading(true);
      }

      try {
        const entry = await fetchNeuralChunkUrl(
          ch.id,
          targetLang,
          activeVoiceId,
          chunks[idx],
          controller.signal
        );
        if (playingSessionRef.current !== sessionId || controller.signal.aborted) return;

        // Strict voice guarantee: keep exact chosen voice active across all chunks/chapters
        lockedVoiceIdRef.current = activeVoiceId;
        setActiveNeuralVoiceUsed('');
        setIsTranslatedNarration(entry.translated);

        // Reuse prebuffered standby Audio element when ready for near-zero transition gap
        const prevActive = neuralAudioRef.current || player;
        let activePlayer = prevActive;
        if (standbyAudioRef.current && standbyUrlRef.current === entry.url) {
          prevActive.onended = null;
          prevActive.onerror = null;
          prevActive.pause();
          activePlayer = standbyAudioRef.current;
          standbyAudioRef.current = prevActive;
          neuralAudioRef.current = activePlayer;
          standbyUrlRef.current = '';
        } else if (activePlayer.src !== entry.url) {
          activePlayer.src = entry.url;
        }
        activePlayer.playbackRate = speedRef.current;
        activePlayer.volume = volumeRef.current;

        activePlayer.onended = () => {
          if (playingSessionRef.current !== sessionId) return;
          void playOne(idx + 1);
        };
        activePlayer.onerror = () => {
          if (playingSessionRef.current !== sessionId) return;
          setIsNeuralLoading(false);
          setIsPlaying(false);
          setSpeechError('Erro ao reproduzir este trecho com a voz escolhida. Toque em Play para tentar novamente.');
        };

        await activePlayer.play();
        if (playingSessionRef.current === sessionId) {
          setIsNeuralLoading(false);
        }

        // Prefetch 2 chunks ahead and prebuffer the immediate next clip into standby Audio
        const nextVoice = activeVoiceId;
        if (idx + 1 < chunks.length) {
          void fetchNeuralChunkUrl(
            ch.id,
            targetLang,
            nextVoice,
            chunks[idx + 1],
            controller.signal
          )
            .then((nextEntry) => {
              if (playingSessionRef.current !== sessionId || controller.signal.aborted) return;
              if (!standbyAudioRef.current) standbyAudioRef.current = new Audio();
              if (
                standbyAudioRef.current !== neuralAudioRef.current &&
                standbyUrlRef.current !== nextEntry.url
              ) {
                standbyAudioRef.current.onended = null;
                standbyAudioRef.current.onerror = null;
                standbyAudioRef.current.preload = 'auto';
                standbyAudioRef.current.src = nextEntry.url;
                standbyAudioRef.current.playbackRate = speedRef.current;
                standbyAudioRef.current.volume = volumeRef.current;
                standbyAudioRef.current.load();
                standbyUrlRef.current = nextEntry.url;
              }
            })
            .catch(() => {});
        }
        if (idx + 2 < chunks.length) {
          void fetchNeuralChunkUrl(
            ch.id,
            targetLang,
            nextVoice,
            chunks[idx + 2],
            controller.signal
          ).catch(() => {});
        }
      } catch (err: any) {
        if (
          controller.signal.aborted ||
          playingSessionRef.current !== sessionId ||
          err?.name === 'AbortError' ||
          /aborted/i.test(String(err?.message || ''))
        ) {
          return;
        }
        setIsNeuralLoading(false);

        // Enforce server-side access control strictly: NO fallback on 401/403
        if (err?.accessStatus === 401 || err?.accessStatus === 403) {
          stopAllPlayback();
          setAudioAccessError(
            err.message || 'Acesso bloqueado. Adquira o livro para ouvir este capítulo.'
          );
          return;
        }

        // If audio loaded cleanly but browser blocked autoplay, pause without switching to robotic voice
        if (err?.name === 'NotAllowedError') {
          setIsPlaying(false);
          setSpeechError('Toque em Play novamente para iniciar a narração neural.');
          return;
        }

        // Strict voice guarantee: NEVER switch to a browser/robotic voice on failure.
        setIsPlaying(false);
        const detail = err?.message ? ` (${err.message})` : '';
        setSpeechError(
          `Não foi possível carregar este trecho com a voz escolhida${detail}. Toque em Play para tentar novamente.`
        );
      }
    };

    void playOne(clampedStart);
  };

  const startFreeNarration = (chunks: string[], startAt: number, targetChapter?: Chapter) => {
    if (selectedVoiceUriRef.current.startsWith('sys:')) {
      speakChunkSequence(chunks, startAt);
    } else {
      playNeuralChunkSequence(chunks, startAt, targetChapter);
    }
  };

  useEffect(() => {
    let active = true;
    const autoStart = shouldAutoPlayNextChapterRef.current;
    shouldAutoPlayNextChapterRef.current = false;

    stopAllPlayback();
    revokeNeuralBlobCache();
    setCurrentTime(0);
    setChunkIndex(0);
    setSpeechError('');
    setDownloadStreamUrl('');
    setAudioAccessError('');
    setCanDownloadStream(false);

    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = '';
    }

    async function loadAudioSource() {
      if (!current) return;
      if (isCurrentLocked) {
        if (active) {
          setAudioSrc('');
          setDuration(0);
        }
        return;
      }

      // 1. Check local IndexedDB recording/upload first
      try {
        const localRec = await getLocalChapterAudio(book.id, current.id);
        if (localRec && active) {
          const url = URL.createObjectURL(localRec.blob);
          objectUrlRef.current = url;
          setAudioSrc(url);
          setDuration(localRec.durationSec || current.audioDurationSec || 0);
          setSourceLabel('local');
          return;
        }
      } catch {
        // Ignore IndexedDB unavailability
      }

      // 2. Validate remote audio access on the server (signed short-lived stream URL)
      if (current.audioUrl && /^https?:\/\//i.test(current.audioUrl)) {
        try {
          const idToken = getIdTokenRef.current ? await getIdTokenRef.current().catch(() => null) : null;
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (idToken) headers.Authorization = `Bearer ${idToken}`;
          const resp = await fetch(
            `/api/books/${encodeURIComponent(book.id)}/audio-token`,
            {
              method: 'POST',
              headers,
              body: JSON.stringify({ chapterId: current.id }),
            }
          );
          const data = (await resp.json().catch(() => ({}))) as {
            streamUrl?: string;
            downloadUrl?: string;
            canDownload?: boolean;
            error?: string;
          };
          if (!resp.ok || !data.streamUrl) {
            if (active) {
              setAudioSrc('');
              setDownloadStreamUrl('');
              setCanDownloadStream(false);
              setDuration(0);
              setAudioAccessError(
                data.error || 'Acesso bloqueado. Adquira o livro para ouvir este capítulo.'
              );
            }
            return;
          }
          if (active) {
            setAudioSrc(data.streamUrl);
            setDownloadStreamUrl(data.downloadUrl || '');
            setCanDownloadStream(Boolean(data.canDownload && data.downloadUrl));
            setDuration(current.audioDurationSec || 0);
            setSourceLabel('url');
          }
          return;
        } catch {
          if (active) {
            setAudioSrc('');
            setDownloadStreamUrl('');
            setCanDownloadStream(false);
            setDuration(0);
            setAudioAccessError('Não foi possível validar o acesso a este áudio no servidor.');
          }
          return;
        }
      }

      // 3. Free continuous browser pt-BR neural/system voice narration
      if (active) {
        setAudioSrc('');
        const estSec = Math.max(10, Math.round(((current.wordCount || 40) / 140) * 60));
        setDuration(estSec);
        setSourceLabel('sintese');
        if (autoStart) {
          const maxLen = getSpeechChunkMaxLen(selectedLangRef.current, book.language);
          const nextChunks = splitTextIntoSpeechChunks(buildChapterSpeechText(current), maxLen);
          startFreeNarration(nextChunks, 0, current);
        }
      }
    }

    void loadAudioSource();

    return () => {
      active = false;
      stopAllPlayback();
      revokeNeuralBlobCache();
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = '';
      }
    };
  }, [book.id, current?.id, hasFullAudioAccess, isCurrentLocked]);

  // Trigger audio autoplay after chapter auto-advance for MP3/local sources
  useEffect(() => {
    if (audioSrc && audioRef.current && shouldAutoPlayNextChapterRef.current) {
      shouldAutoPlayNextChapterRef.current = false;
      audioRef.current.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    }
  }, [audioSrc]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
      audioRef.current.volume = volume;
    }
    if (neuralAudioRef.current) {
      neuralAudioRef.current.playbackRate = speed;
      neuralAudioRef.current.volume = volume;
    }
    if (standbyAudioRef.current) {
      standbyAudioRef.current.playbackRate = speed;
      standbyAudioRef.current.volume = volume;
    }
  }, [speed, volume]);

  const togglePlay = () => {
    if (!current || isCurrentLocked || audioAccessError) return;
    if (current.audioUrl && !audioSrc) return;
    if (audioSrc && audioRef.current) {
      if (isPlaying) {
        audioRef.current.pause();
        if (listenedStartedAtRef.current !== null) {
          totalListenedSecRef.current += (Date.now() - listenedStartedAtRef.current) / 1000;
          listenedStartedAtRef.current = null;
        }
        setIsPlaying(false);
      } else {
        audioRef.current
          .play()
          .then(() => {
            listenedStartedAtRef.current = Date.now();
            setIsPlaying(true);
          })
          .catch(() => setIsPlaying(false));
      }
      return;
    }

    if (isPlaying) {
      stopAllPlayback();
    } else {
      startFreeNarration(speechChunks, chunkIndex);
    }
  };

  const handleSeek = (val: number) => {
    if (!current || isCurrentLocked || audioAccessError) return;
    if (audioRef.current && audioSrc) {
      setCurrentTime(val);
      audioRef.current.currentTime = val;
      return;
    }
    const safeIdx = Math.max(0, Math.min(speechChunks.length - 1, val));
    setChunkIndex(safeIdx);
    if (isPlaying) {
      startFreeNarration(speechChunks, safeIdx);
    }
  };

  const handleSkipSeconds = (deltaSec: number) => {
    if (!current || isCurrentLocked || audioAccessError) return;
    if (audioRef.current && audioSrc) {
      const maxDur = Number.isFinite(audioRef.current.duration)
        ? audioRef.current.duration
        : duration;
      const next = Math.max(0, Math.min(maxDur || 0, audioRef.current.currentTime + deltaSec));
      audioRef.current.currentTime = next;
      setCurrentTime(next);
      return;
    }
    const deltaChunks = deltaSec > 0 ? 1 : -1;
    const safeIdx = Math.max(0, Math.min(speechChunks.length - 1, chunkIndex + deltaChunks));
    setChunkIndex(safeIdx);
    if (isPlaying) {
      startFreeNarration(speechChunks, safeIdx);
    }
  };

  const persistPlaybackPos = (chId: string | undefined, timeSec: number) => {
    if (!chId) return;
    try {
      localStorage.setItem(
        getProgressStorageKey(book.id),
        JSON.stringify({ chapterId: chId, timeSec: Math.round(timeSec) })
      );
    } catch {
      // ignore storage quota errors
    }
  };

  const persistVoicePref = (lang: SupportedVoiceLang, voiceUri: string) => {
    try {
      localStorage.setItem(
        `loritos_ab_voice_${book.id}`,
        JSON.stringify({ lang, voiceUri })
      );
    } catch {
      // ignore storage quota errors
    }
  };

  const handleChangeVoice = (uri: string) => {
    setSelectedVoiceUri(uri);
    selectedVoiceUriRef.current = uri;
    lockedVoiceIdRef.current = '';
    setActiveNeuralVoiceUsed('');
    setSpeechError('');
    persistVoicePref(selectedLangRef.current, uri);
    if (!audioSrc && isPlaying) {
      startFreeNarration(speechChunks, chunkIndex);
    }
  };

  const handleChangeSpeed = (sp: number) => {
    setSpeed(sp);
    speedRef.current = sp;
    if (neuralAudioRef.current) {
      neuralAudioRef.current.playbackRate = sp;
    }
    // Browser speechSynthesis needs restart to apply rate change; neural Audio adjusts live
    if (!audioSrc && isPlaying && selectedVoiceUriRef.current.startsWith('sys:')) {
      speakChunkSequence(speechChunks, chunkIndex);
    }
  };

  const progressPct = audioSrc
    ? duration > 0
      ? Math.min(100, (currentTime / duration) * 100)
      : 0
    : speechChunks.length > 0
      ? Math.min(100, ((chunkIndex + 1) / speechChunks.length) * 100)
      : 0;

  const neuralLangVoices = useMemo(
    () => getNeuralVoicesForLang(selectedLang),
    [selectedLang]
  );

  const filteredLangVoices = useMemo(() => {
    const prefix = selectedLang.split('-')[0];
    const matching = availableVoices.filter((v) => v.langPrefix === prefix);
    return matching.length > 0 ? matching : availableVoices;
  }, [availableVoices, selectedLang]);

  const isUsingNeuralVoice = !selectedVoiceUri.startsWith('sys:');

  const activeVoiceLabel = useMemo(() => {
    if (selectedVoiceUri.startsWith('sys:')) {
      if (availableVoices.length === 0) return 'Padrão do dispositivo';
      const picked = pickBestVoice(
        availableVoices,
        selectedVoiceUri.slice('sys:'.length),
        selectedLang
      );
      return picked?.name || availableVoices[0].name;
    }
    if (activeNeuralVoiceUsed) {
      const backup = FREE_NEURAL_VOICES.find((v) => v.id === activeNeuralVoiceUsed);
      if (backup) return `${backup.label} (reserva automática)`;
    }
    if (selectedVoiceUri.startsWith('neural:')) {
      const id = selectedVoiceUri.slice('neural:'.length);
      const found = FREE_NEURAL_VOICES.find((v) => v.id === id);
      if (found) return found.label;
    }
    return getDefaultNeuralVoice(selectedLang).label;
  }, [availableVoices, selectedVoiceUri, selectedLang, activeNeuralVoiceUsed]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Player de audiolivro: ${book.title}`}
    >
      <div className="w-full max-w-4xl max-h-[94vh] overflow-y-auto bg-surface rounded-2xl border border-hairline shadow-xl grid md:grid-cols-[300px_1fr]">
        {/* Left: Cover & List */}
        <div className="bg-paper border-b md:border-b-0 md:border-r border-hairline p-6 flex flex-col gap-5">
          <div className="max-w-[180px] mx-auto w-full">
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
          <div className="space-y-1 max-h-56 overflow-y-auto pr-1">
            {ordered.map((ch, idx) => {
              const locked = !hasFullAudioAccess && !ch.isSample;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => {
                    shouldAutoPlayNextChapterRef.current = !locked && isPlaying;
                    setChapterIdx(idx);
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    idx === chapterIdx
                      ? 'bg-accent text-on-accent font-medium'
                      : locked
                        ? 'text-ink-muted hover:bg-subtle'
                        : 'text-ink/80 hover:bg-subtle'
                  }`}
                >
                  <span className="block opacity-75">{CHAPTER_TYPE_LABEL[ch.type]}</span>
                  <span className="flex items-center gap-1.5 min-w-0">
                    {locked && <Lock className="w-3 h-3 shrink-0" />}
                    <span className="block truncate">{ch.title}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <label
            className={`flex items-center gap-2 text-xs pt-2 border-t border-hairline ${
              hasFullAudioAccess
                ? 'text-ink-muted cursor-pointer'
                : 'text-ink-muted/70 cursor-not-allowed opacity-75 select-none'
            }`}
            title={
              hasFullAudioAccess
                ? 'Avançar automaticamente para o próximo capítulo'
                : 'Bloqueado: disponível apenas após a compra do livro completo'
            }
          >
            <input
              type="checkbox"
              checked={hasFullAudioAccess && autoAdvance}
              disabled={!hasFullAudioAccess}
              onChange={(e) => {
                if (!hasFullAudioAccess) return;
                setAutoAdvance(e.target.checked);
              }}
              className="accent-accent disabled:opacity-50 disabled:cursor-not-allowed"
            />
            {!hasFullAudioAccess && <Lock className="w-3.5 h-3.5 shrink-0" />}
            <span>Ler livro inteiro em sequência</span>
          </label>
        </div>

        {/* Right: Controls */}
        <div className="p-6 sm:p-8 flex flex-col justify-between gap-5">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-ink-muted mb-1">
                {sourceLabel === 'local'
                  ? 'Áudio gravado/enviado'
                  : sourceLabel === 'url'
                    ? 'Áudio publicado (MP3/WAV)'
                    : isUsingNeuralVoice
                      ? `${isTranslatedNarration ? `Narração traduzida (${SUPPORTED_VOICE_LANGS.find((l) => l.code === selectedLang)?.label || selectedLang})` : 'Narração neural gratuita'} · ${activeVoiceLabel}${isNeuralLoading ? ' · Carregando...' : ''}`
                      : `Leitura contínua gratuita · ${activeVoiceLabel}`}
                {book.audiobookInfo.narrator ? ` · ${book.audiobookInfo.narrator}` : ''}
              </p>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-ink leading-tight">
                {current?.title || book.title}
              </h2>
              <p className="text-sm text-ink-muted mt-1">
                {book.title} · {book.authorName}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                stopAllPlayback();
                flushAudioLog();
                onClose();
              }}
              className="p-2 rounded-lg border border-hairline hover:bg-paper cursor-pointer shrink-0"
              aria-label="Fechar player"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Voice Selector (only when reading via free browser voices) */}
          {sourceLabel === 'sintese' && !isCurrentLocked && !audioAccessError && (
            <div className="space-y-2.5 p-3.5 rounded-xl bg-paper border border-hairline">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="audiobook-voice-select" className="text-xs font-medium text-ink">
                  Idioma e voz gratuita de narração
                </label>
                <span className="text-[11px] text-ink-muted">
                  PT · EN · FR · ES · JA · KO · RU
                </span>
              </div>
              <div className="grid sm:grid-cols-[150px_1fr] gap-2">
                <select
                  aria-label="Idioma da narração"
                  value={selectedLang}
                  onChange={(e) => {
                    const nextLang = e.target.value as SupportedVoiceLang;
                    setSelectedLang(nextLang);
                    selectedLangRef.current = nextLang;
                    setSelectedVoiceUri('');
                    selectedVoiceUriRef.current = '';
                    lockedVoiceIdRef.current = '';
                    setActiveNeuralVoiceUsed('');
                    setIsTranslatedNarration(false);
                    setSpeechError('');
                    persistVoicePref(nextLang, '');
                    if (current) {
                      const nextChunks = splitTextIntoSpeechChunks(
                        buildChapterSpeechText(current),
                        getSpeechChunkMaxLen(nextLang, book.language)
                      );
                      const safeIdx = Math.min(chunkIndex, Math.max(0, nextChunks.length - 1));
                      setChunkIndex(safeIdx);
                      if (isPlaying) {
                        startFreeNarration(nextChunks, safeIdx);
                      }
                    }
                  }}
                  className="px-3 py-2 text-xs bg-surface border border-hairline rounded-lg"
                >
                  {SUPPORTED_VOICE_LANGS.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
                <select
                  id="audiobook-voice-select"
                  value={selectedVoiceUri}
                  onChange={(e) => handleChangeVoice(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-surface border border-hairline rounded-lg"
                >
                  <option value="">Automática (melhor voz neural no idioma)</option>
                  <optgroup label="Vozes neurais gratuitas (Recomendadas)">
                    {neuralLangVoices.map((nv) => (
                      <option key={nv.id} value={`neural:${nv.id}`}>
                        {nv.label} ({nv.gender}) — {nv.style}
                      </option>
                    ))}
                  </optgroup>
                  {filteredLangVoices.length > 0 && (
                    <optgroup label="Vozes do navegador/sistema (Offline)">
                      {filteredLangVoices.map((rv) => (
                        <option key={rv.uri} value={`sys:${rv.uri}`}>
                          {rv.name} ({rv.lang}) — {rv.tierLabel}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
              {speechChunks[chunkIndex] && (
                <p className="font-serif text-sm text-ink/85 leading-relaxed pt-1.5 border-t border-hairline/70 line-clamp-3">
                  “{speechChunks[chunkIndex]}”
                </p>
              )}
              {speechError && (
                <p className="text-[11px] text-danger">{speechError}</p>
              )}
            </div>
          )}

          {audioSrc && (
            <audio
              ref={audioRef}
              src={audioSrc}
              onLoadedMetadata={(e) => {
                const dur = e.currentTarget.duration;
                if (Number.isFinite(dur) && dur > 0) setDuration(dur);
                if (pendingResumeTimeRef.current > 0 && current?.id === savedProgress?.chapterId) {
                  const resumeAt = Math.min(pendingResumeTimeRef.current, Math.max(0, dur - 2));
                  e.currentTarget.currentTime = resumeAt;
                  setCurrentTime(resumeAt);
                  pendingResumeTimeRef.current = 0;
                }
              }}
              onTimeUpdate={(e) => {
                const t = e.currentTarget.currentTime;
                setCurrentTime(t);
                if (Math.floor(t) % 3 === 0) {
                  persistPlaybackPos(current?.id, t);
                }
              }}
              onEnded={() => {
                if (
                  autoAdvanceRef.current &&
                  chapterIdx < ordered.length - 1 &&
                  (hasFullAudioAccess || ordered[chapterIdx + 1]?.isSample)
                ) {
                  shouldAutoPlayNextChapterRef.current = true;
                  setChapterIdx((i) => i + 1);
                } else {
                  setIsPlaying(false);
                  persistPlaybackPos(current?.id, 0);
                }
              }}
            />
          )}

          {/* Scrubber */}
          {!isCurrentLocked && !audioAccessError && ordered.length > 0 && (
            <div className="space-y-2">
              <input
                type="range"
                min={0}
                max={audioSrc ? Math.max(1, Math.round(duration)) : Math.max(0, speechChunks.length - 1)}
                value={
                  audioSrc
                    ? Math.min(Math.round(currentTime), Math.max(1, Math.round(duration)))
                    : chunkIndex
                }
                onChange={(e) => handleSeek(Number(e.target.value))}
                className="w-full accent-accent cursor-pointer"
                aria-label="Progresso da narração"
              />
              <div className="flex justify-between font-mono text-xs tabular-nums text-ink-muted">
                <span>
                  {audioSrc
                    ? formatDuration(currentTime)
                    : `Trecho ${Math.min(chunkIndex + 1, speechChunks.length)}/${Math.max(1, speechChunks.length)}`}
                </span>
                <span>{Math.round(progressPct)}%</span>
                <span>{formatDuration(duration)}</span>
              </div>
            </div>
          )}

          {/* Playback controls */}
          {ordered.length === 0 ? (
            <div className="p-6 rounded-xl bg-paper border border-hairline text-center space-y-3">
              <p className="font-serif text-lg font-semibold text-ink">
                Nenhuma prévia em áudio disponível
              </p>
              <p className="text-xs text-ink-muted leading-relaxed">
                O autor ainda não marcou um capítulo de amostra gratuita para este livro. Adquira a obra completa para ouvir todos os capítulos.
              </p>
              {onBuyFullBook && (
                <button
                  type="button"
                  onClick={() => {
                    stopAllPlayback();
                    flushAudioLog();
                    onBuyFullBook();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  Ouvir todo o livro
                </button>
              )}
            </div>
          ) : isCurrentLocked || audioAccessError ? (
            <div className="p-6 rounded-xl bg-paper border border-hairline text-center space-y-3">
              <Lock className="w-5 h-5 mx-auto text-ink-muted" />
              <p className="font-serif text-lg font-semibold text-ink">
                Capítulo bloqueado
              </p>
              <p className="text-xs text-ink-muted leading-relaxed max-w-md mx-auto">
                {audioAccessError ||
                  'Este capítulo em áudio faz parte da edição completa. Adquira o livro para ouvir todos os capítulos.'}
              </p>
              <div className="flex flex-wrap justify-center gap-2.5">
                {onBuyFullBook && (
                  <button
                    type="button"
                    onClick={() => {
                      stopAllPlayback();
                      flushAudioLog();
                      onBuyFullBook();
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Ouvir todo o livro
                  </button>
                )}
                {onOpenReviews && (
                  <button
                    type="button"
                    onClick={() => {
                      stopAllPlayback();
                      flushAudioLog();
                      onOpenReviews();
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-surface border border-hairline text-ink rounded-lg hover:border-accent/60 cursor-pointer"
                  >
                    <Star className="w-3.5 h-3.5 text-amber-500" />
                    Gostou? Avaliar
                  </button>
                )}
              </div>
            </div>
          ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2 sm:gap-2.5">
              <button
                type="button"
                disabled={chapterIdx <= 0}
                onClick={() => {
                  shouldAutoPlayNextChapterRef.current = isPlaying;
                  setChapterIdx((i) => Math.max(0, i - 1));
                }}
                className="p-2 rounded-lg border border-hairline hover:bg-paper disabled:opacity-35 cursor-pointer"
                aria-label="Capítulo anterior"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleSkipSeconds(-15)}
                className="inline-flex items-center gap-0.5 px-2 py-2 rounded-lg border border-hairline text-[11px] font-mono hover:bg-paper cursor-pointer"
                aria-label="Retroceder 15 segundos"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                15s
              </button>
              <button
                type="button"
                onClick={togglePlay}
                className="w-12 h-12 rounded-full bg-accent text-on-accent hover:bg-accent-hover flex items-center justify-center transition-colors cursor-pointer shrink-0"
                aria-label={isPlaying ? 'Pausar narração' : 'Reproduzir narração'}
              >
                {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
              </button>
              <button
                type="button"
                onClick={() => handleSkipSeconds(15)}
                className="inline-flex items-center gap-0.5 px-2 py-2 rounded-lg border border-hairline text-[11px] font-mono hover:bg-paper cursor-pointer"
                aria-label="Avançar 15 segundos"
              >
                15s
                <RotateCw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={chapterIdx >= ordered.length - 1}
                onClick={() => {
                  shouldAutoPlayNextChapterRef.current = isPlaying;
                  setChapterIdx((i) => Math.min(ordered.length - 1, i + 1));
                }}
                className="p-2 rounded-lg border border-hairline hover:bg-paper disabled:opacity-35 cursor-pointer"
                aria-label="Próximo capítulo"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1 p-1 bg-paper rounded-lg border border-hairline">
                {SPEEDS.map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => handleChangeSpeed(sp)}
                    className={`px-2 py-1 text-xs font-mono tabular-nums rounded cursor-pointer ${
                      speed === sp ? 'bg-surface text-ink font-semibold shadow-sm' : 'text-ink-muted'
                    }`}
                  >
                    {sp}x
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <Volume2 className="w-4 h-4 text-ink-muted" />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                  className="w-16 accent-accent cursor-pointer"
                  aria-label="Volume"
                />
              </div>
            </div>
          </div>
          )}

          <div className="pt-4 border-t border-hairline flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-ink-muted">
              {sourceLabel === 'sintese'
                ? 'Leitura contínua dividida em frases para evitar cortes em livros longos.'
                : 'Progresso salvo automaticamente para retomar de onde parou.'}
            </p>
            <div className="flex items-center gap-4">
              {hasFullAudioAccess &&
                (canDownloadAudio ?? canDownload) &&
                book.audiobookInfo.allowDownload !== false &&
                canDownloadStream &&
                downloadStreamUrl && (
                  <a
                    href={downloadStreamUrl}
                    download={`${(current?.title || book.title).replace(/[^\w\-]+/g, '_')}.mp3`}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-ink hover:text-accent cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" />
                    Baixar MP3
                  </a>
                )}
              {onSwitchToReader && current && (
                <button
                  type="button"
                  onClick={() => {
                    stopAllPlayback();
                    flushAudioLog();
                    onSwitchToReader(current.id);
                  }}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline cursor-pointer whitespace-nowrap"
                >
                  <BookOpen className="w-4 h-4" />
                  Acompanhar texto
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
