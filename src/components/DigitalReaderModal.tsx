import { useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Headphones,
  List,
  Lock,
  Minus,
  Plus,
  ShoppingBag,
  Star,
  X,
} from 'lucide-react';
import {
  Book,
  Chapter,
  CHAPTER_TYPE_LABEL,
  formatCurrencyBRL,
  resolveChapterHeadingStyle,
} from '../types/publishing';

const READER_INLINE_FMT_RE = /(\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*)/g;

function renderReaderInlineFormatted(text: string) {
  if (!text || !/[*_~]/.test(text)) return text;
  const parts = text.split(READER_INLINE_FMT_RE);
  if (parts.length <= 1) return text;
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('__') && part.endsWith('__') && part.length > 4) {
      return (
        <span key={idx} className="underline">
          {part.slice(2, -2)}
        </span>
      );
    }
    if (part.startsWith('~~') && part.endsWith('~~') && part.length > 4) {
      return (
        <span key={idx} className="line-through opacity-75">
          {part.slice(2, -2)}
        </span>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={idx}>{part.slice(1, -1)}</em>;
    }
    return part;
  });
}

type ReaderTheme = 'papel' | 'sepia' | 'noturno';

interface DigitalReaderModalProps {
  book: Book;
  chapters: Chapter[];
  initialChapterId?: string;
  onClose: () => void;
  onSwitchToAudio?: (chapterId: string) => void;
  onBuyFullBook?: () => void;
  onLogPagesRead?: (pagesRead: number, isSample: boolean) => void;
  isPreviewOnly?: boolean;
  canDownload?: boolean;
  canDownloadEbook?: boolean;
  canListenFullAudio?: boolean;
  onDownloadEbook?: () => void;
  onOpenReviews?: () => void;
  downloadBusy?: boolean;
}

const THEME_STYLES: Record<
  ReaderTheme,
  { bg: string; panel: string; text: string; muted: string; border: string; label: string }
> = {
  papel: {
    bg: 'bg-[#FFFFFF]',
    panel: 'bg-[#F7F7F5]',
    text: 'text-[#14181F]',
    muted: 'text-[#5B6472]',
    border: 'border-[#E4E4E0]',
    label: 'Papel',
  },
  sepia: {
    bg: 'bg-[#F5EFE2]',
    panel: 'bg-[#ECE3D1]',
    text: 'text-[#2E251A]',
    muted: 'text-[#6A5A45]',
    border: 'border-[#D9CEB8]',
    label: 'Sépia',
  },
  noturno: {
    bg: 'bg-[#12161E]',
    panel: 'bg-[#1A202B]',
    text: 'text-[#E8ECF2]',
    muted: 'text-[#9BA6B8]',
    border: 'border-[#2A3342]',
    label: 'Noturno',
  },
};

function calcNormalizedPages(wordCount: number): number {
  return Math.max(1, Math.ceil((wordCount || 0) / 250));
}

export function DigitalReaderModal({
  book,
  chapters,
  initialChapterId,
  onClose,
  onSwitchToAudio,
  onBuyFullBook,
  onLogPagesRead,
  isPreviewOnly = false,
  canDownload = false,
  canDownloadEbook,
  canListenFullAudio,
  onDownloadEbook,
  onOpenReviews,
  downloadBusy = false,
}: DigitalReaderModalProps) {
  const ordered = useMemo(
    () => [...chapters].sort((a, b) => a.orderIndex - b.orderIndex),
    [chapters]
  );

  const startIdx = useMemo(() => {
    if (!initialChapterId) return 0;
    const found = ordered.findIndex((c) => c.id === initialChapterId);
    return found >= 0 ? found : 0;
  }, [ordered, initialChapterId]);

  const [chapterIdx, setChapterIdx] = useState(startIdx);
  const [theme, setTheme] = useState<ReaderTheme>('papel');
  const [fontSize, setFontSize] = useState(19);
  const [useSerif, setUseSerif] = useState(true);
  const [showToc, setShowToc] = useState(false);

  const readChaptersRef = useRef<Set<string>>(
    new Set(ordered[startIdx] ? [ordered[startIdx].id] : [])
  );
  const loggedRef = useRef(false);

  const current = ordered[chapterIdx];
  const st = THEME_STYLES[theme];
  const progress = ordered.length > 0 ? Math.round(((chapterIdx + 1) / ordered.length) * 100) : 0;
  const isLastSampleChapter = isPreviewOnly && chapterIdx === ordered.length - 1;
  const hasEbookDownloadAccess = canDownloadEbook ?? (canDownload && !isPreviewOnly);
  const hasFullAudioAccess = canListenFullAudio ?? !isPreviewOnly;

  const sessionPagesRead = useMemo(() => {
    let total = 0;
    for (const ch of ordered) {
      if (readChaptersRef.current.has(ch.id)) {
        total += calcNormalizedPages(ch.wordCount);
      }
    }
    return Math.max(1, total);
  }, [ordered, chapterIdx]);

  const flushReadingLog = () => {
    if (loggedRef.current || !onLogPagesRead || ordered.length === 0) return;
    loggedRef.current = true;
    onLogPagesRead(sessionPagesRead, isPreviewOnly);
  };

  const handleClose = () => {
    flushReadingLog();
    onClose();
  };

  const goToChapter = (nextIdx: number) => {
    const safeIdx = Math.max(0, Math.min(ordered.length - 1, nextIdx));
    const ch = ordered[safeIdx];
    if (ch) readChaptersRef.current.add(ch.id);
    setChapterIdx(safeIdx);
  };

  const paragraphs = useMemo(() => {
    if (!current?.content) return [];
    return current.content
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
  }, [current]);

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col ${st.bg} ${st.text} transition-colors duration-200`}
      role="dialog"
      aria-modal="true"
      aria-label={`Leitor digital de ${book.title}`}
    >
      {/* Reader Toolbar */}
      <div
        className={`h-14 px-4 sm:px-6 border-b ${st.border} ${st.panel} flex items-center justify-between gap-4 shrink-0`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setShowToc((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border ${st.border} hover:opacity-80 cursor-pointer whitespace-nowrap shrink-0`}
            aria-label="Abrir sumário"
          >
            <List className="w-4 h-4" />
            <span className="hidden sm:inline">Sumário</span>
          </button>
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">{book.title}</p>
            <p className={`text-xs ${st.muted} truncate`}>
              {book.authorName}
              {isPreviewOnly
                ? ` · Amostra gratuita (${sessionPagesRead} pág. lidas)`
                : ` · Acesso completo (${sessionPagesRead} pág. lidas)`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className={`hidden md:flex items-center border ${st.border} rounded-lg overflow-hidden`}>
            {(['papel', 'sepia', 'noturno'] as ReaderTheme[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTheme(t)}
                className={`px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  theme === t ? 'bg-accent text-on-accent' : st.muted
                }`}
              >
                {THEME_STYLES[t].label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setFontSize((s) => Math.max(14, s - 1))}
            className={`p-1.5 rounded-md border ${st.border} hover:opacity-80 cursor-pointer`}
            aria-label="Diminuir fonte"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-xs tabular-nums w-7 text-center">{fontSize}</span>
          <button
            type="button"
            onClick={() => setFontSize((s) => Math.min(28, s + 1))}
            className={`p-1.5 rounded-md border ${st.border} hover:opacity-80 cursor-pointer`}
            aria-label="Aumentar fonte"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setUseSerif((v) => !v)}
            className={`hidden sm:inline-flex px-2.5 py-1.5 text-xs font-medium rounded-md border ${st.border} hover:opacity-80 cursor-pointer whitespace-nowrap`}
          >
            {useSerif ? 'Serif' : 'Sans'}
          </button>

          <button
            type="button"
            disabled={hasEbookDownloadAccess ? downloadBusy : false}
            onClick={() => {
              if (hasEbookDownloadAccess) {
                onDownloadEbook?.();
              } else {
                onBuyFullBook?.();
              }
            }}
            title={
              hasEbookDownloadAccess
                ? 'Baixar eBook completo'
                : 'Adquira o eBook para liberar o download'
            }
            className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border ${st.border} hover:opacity-80 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50`}
          >
            {hasEbookDownloadAccess ? (
              <Download className="w-3.5 h-3.5" />
            ) : (
              <Lock className="w-3.5 h-3.5" />
            )}
            Baixar eBook
          </button>

          {onSwitchToAudio && current && (
            hasFullAudioAccess || current.isSample ? (
              <button
                type="button"
                onClick={() => {
                  flushReadingLog();
                  onSwitchToAudio(current.id);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent text-on-accent hover:bg-accent-hover cursor-pointer whitespace-nowrap shrink-0"
              >
                <Headphones className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Ouvir</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onBuyFullBook?.()}
                title="Adquira o audiolivro para ouvir todos os capítulos"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent text-on-accent hover:bg-accent-hover cursor-pointer whitespace-nowrap shrink-0"
              >
                <Lock className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Ouvir todo o livro</span>
              </button>
            )
          )}

          <button
            type="button"
            onClick={handleClose}
            className={`p-1.5 rounded-md border ${st.border} hover:opacity-80 cursor-pointer`}
            aria-label="Fechar leitor"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className={`h-0.5 w-full ${st.panel}`}>
        <div
          className="h-full bg-accent transition-all duration-200"
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* Mobile Theme Selector (Papel / Sépia / Noturno) */}
      <div
        className={`flex md:hidden items-center justify-between gap-2 px-4 py-2 border-b ${st.border} ${st.panel}`}
      >
        <span className={`text-[11px] font-medium ${st.muted}`}>Tema de leitura</span>
        <div className={`flex items-center border ${st.border} rounded-lg overflow-hidden`}>
          {(['papel', 'sepia', 'noturno'] as ReaderTheme[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTheme(t)}
              className={`px-3 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                theme === t ? 'bg-accent text-on-accent' : st.muted
              }`}
            >
              {THEME_STYLES[t].label}
            </button>
          ))}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 flex overflow-hidden relative">
        {showToc && (
          <aside
            className={`w-72 border-r ${st.border} ${st.panel} overflow-y-auto p-5 shrink-0`}
          >
            <h3 className="text-xs font-semibold tracking-wider uppercase opacity-70 mb-4">
              Capítulos liberados ({ordered.length})
            </h3>
            <ul className="space-y-1">
              {ordered.map((ch, idx) => (
                <li key={ch.id}>
                  <button
                    type="button"
                    onClick={() => {
                      goToChapter(idx);
                      setShowToc(false);
                    }}
                    className={`w-full text-left px-3 py-2.5 rounded-lg text-sm transition-colors cursor-pointer ${
                      idx === chapterIdx
                        ? 'bg-accent text-on-accent font-medium'
                        : `hover:opacity-80 ${st.text}`
                    }`}
                  >
                    <span className="block text-xs opacity-70">
                      {CHAPTER_TYPE_LABEL[ch.type]}
                    </span>
                    <span className="block truncate">{ch.title}</span>
                  </button>
                </li>
              ))}
            </ul>
            {isPreviewOnly && (
              <div className={`mt-5 pt-4 border-t ${st.border} space-y-2 text-xs ${st.muted}`}>
                <p className="inline-flex items-center gap-1.5 font-medium">
                  <Lock className="w-3.5 h-3.5" />
                  Restante do livro bloqueado
                </p>
                <p>Adquira a edição completa para ler todos os capítulos e baixar o eBook.</p>
              </div>
            )}
          </aside>
        )}

        <main className="flex-1 overflow-y-auto">
          <div className="max-w-[66ch] mx-auto px-6 sm:px-10 py-12 sm:py-16">
            {current ? (
              <>
                <p className={`text-xs font-medium tracking-[0.12em] uppercase ${st.muted} mb-2`}>
                  {CHAPTER_TYPE_LABEL[current.type]} · {chapterIdx + 1} de {ordered.length}
                </p>
                {(() => {
                  const chHeading = resolveChapterHeadingStyle(book.printSpec, current.titleColor);
                  const applyCustomColor = Boolean(current.titleColor) && theme !== 'noturno';
                  return (
                    <h2
                      className={`${
                        useSerif ? 'font-serif' : 'font-sans'
                      } text-2xl sm:text-4xl leading-tight mb-10`}
                      style={{
                        ...(applyCustomColor ? { color: chHeading.color } : {}),
                        fontWeight: chHeading.bold ? 700 : 400,
                        textTransform: chHeading.uppercase ? 'uppercase' : 'none',
                        textAlign: chHeading.align,
                      }}
                    >
                      {current.title}
                    </h2>
                  );
                })()}

                <div
                  className={`${useSerif ? 'font-serif' : 'font-sans'} space-y-6 leading-[1.8]`}
                  style={{ fontSize: `${fontSize}px` }}
                >
                  {paragraphs.length > 0 ? (
                    paragraphs.map((p, idx) => {
                      if (p.startsWith('> ')) {
                        return (
                          <blockquote
                            key={idx}
                            className={`italic px-6 py-4 rounded-lg ${st.panel} ${st.muted}`}
                          >
                            {renderReaderInlineFormatted(p.replace(/^>\s*/, ''))}
                          </blockquote>
                        );
                      }
                      if (p.startsWith('## ')) {
                        return (
                          <h3 key={idx} className="font-semibold text-[1.2em] pt-4">
                            {renderReaderInlineFormatted(p.replace(/^##\s*/, ''))}
                          </h3>
                        );
                      }
                      return (
                        <p key={idx} className="whitespace-pre-line">
                          {renderReaderInlineFormatted(p)}
                        </p>
                      );
                    })
                  ) : (
                    <p className={`italic ${st.muted}`}>
                      Este capítulo ainda não possui texto preenchido.
                    </p>
                  )}
                </div>

                {/* Paywall at end of free sample */}
                {isLastSampleChapter && onBuyFullBook && (
                  <div
                    className={`mt-14 p-8 rounded-2xl border ${st.border} ${st.panel} text-center space-y-4`}
                  >
                    <Lock className="w-6 h-6 mx-auto opacity-80" aria-hidden="true" />
                    <h3 className="font-serif text-2xl font-semibold">
                      Fim da amostra gratuita
                    </h3>
                    <p className={`text-sm max-w-md mx-auto leading-relaxed ${st.muted}`}>
                      Você leu {sessionPagesRead} página(s) normalizada(s) deste trecho. Compre o livro completo para desbloquear todos os capítulos online e liberar o download do eBook.
                    </p>
                    <div className="pt-2 flex flex-wrap justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          flushReadingLog();
                          onBuyFullBook();
                        }}
                        className="inline-flex items-center gap-2 px-6 py-3 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap"
                      >
                        <ShoppingBag className="w-4 h-4" />
                        Comprar para ler e baixar ({formatCurrencyBRL(book.pricing.ebook)})
                      </button>
                      {onOpenReviews && (
                        <button
                          type="button"
                          onClick={() => {
                            flushReadingLog();
                            onOpenReviews();
                          }}
                          className={`inline-flex items-center gap-1.5 px-5 py-3 text-sm font-medium border ${st.border} rounded-lg hover:opacity-85 cursor-pointer whitespace-nowrap`}
                        >
                          <Star className="w-4 h-4 text-amber-500" />
                          Gostou? Avaliar plataforma
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="text-center py-20 space-y-4">
                <p className={`text-base ${st.muted}`}>
                  Nenhum capítulo de amostra disponível para este livro.
                </p>
                {isPreviewOnly && onBuyFullBook && (
                  <button
                    type="button"
                    onClick={() => {
                      flushReadingLog();
                      onBuyFullBook();
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    Comprar livro completo
                  </button>
                )}
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Bottom Chapter Nav */}
      <footer
        className={`h-14 px-4 sm:px-8 border-t ${st.border} ${st.panel} flex items-center justify-between gap-4 shrink-0`}
      >
        <button
          type="button"
          disabled={chapterIdx <= 0}
          onClick={() => goToChapter(chapterIdx - 1)}
          className="inline-flex items-center gap-1.5 text-sm font-medium disabled:opacity-35 cursor-pointer whitespace-nowrap"
        >
          <ChevronLeft className="w-4 h-4" />
          Capítulo anterior
        </button>
        <span className={`font-mono text-xs tabular-nums ${st.muted}`}>
          {progress}% · {sessionPagesRead} pág. lida(s) nesta sessão
        </span>
        <button
          type="button"
          disabled={chapterIdx >= ordered.length - 1}
          onClick={() => goToChapter(chapterIdx + 1)}
          className="inline-flex items-center gap-1.5 text-sm font-medium disabled:opacity-35 cursor-pointer whitespace-nowrap"
        >
          Próximo capítulo
          <ChevronRight className="w-4 h-4" />
        </button>
      </footer>
    </div>
  );
}
