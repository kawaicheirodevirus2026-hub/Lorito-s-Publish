import { ChangeEvent, DragEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignJustify,
  AlignLeft,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Download,
  FileCode,
  FileText,
  HardDrive,
  History,
  Layers,
  Loader2,
  Printer,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  AlertTriangle,
  X,
} from 'lucide-react';
import {
  Book,
  BookDocumentKind,
  BookDocumentRecord,
  BookPrintSpec,
  BookPrintSpecSnapshot,
  CHAPTER_TYPE_LABEL,
  Chapter,
  ChapterHeadingStyle,
  ChapterType,
  DEFAULT_CHAPTER_HEADING_STYLE,
  HeadingAlign,
  InteriorFontFamily,
  InteriorPageTone,
  PAPER_META,
  PaperType,
  TRIM_SIZE_META,
  TrimSize,
  cleanSynopsisText,
  countWords,
  createSafeId,
  estimatePages,
  estimateSpineMm,
  generateIsbn13,
  normalizeHexColor,
  resolveChapterHeadingStyle,
  validateIsbn13,
} from '../types/publishing';
import {
  FILE_INPUT_ACCEPT,
  ParseProgressInfo,
  ParsedChapterDraft,
  ParsedManuscriptResult,
  TypesetNormalizeOptions,
  normalizeManuscriptForTypesetting,
  parseBookFile,
} from '../lib/manuscriptImporter';
import {
  exportEbookHtml,
  exportPrintReadyHtmlDownload,
  exportPrintReadyPdfFile,
} from '../lib/exporters';
import {
  deleteLocalDocumentBlob,
  getLocalDocumentBlob,
  saveLocalDocumentBlob,
} from '../lib/documentDb';
import {
  deleteBookFileFromCloudinary,
  uploadBookFileToCloudinary,
} from '../lib/filesApi';
import { generateBookPdfBlob } from '../lib/pdfGenerator';
import { IntegrityReport, evaluateIntegrityReport } from '../lib/integrityReport';

export interface PendingImportHandle {
  fileName: string;
  chapterCount: number;
  wordCount: number;
  isImporting: boolean;
  commit: () => Promise<boolean>;
  discard: () => void;
}

interface ManuscriptTypesetWorkspaceProps {
  book: Book;
  chapters: Chapter[];
  isSaving: boolean;
  onChangeBook: (next: Book) => void;
  onSaveAll: (nextBook: Book, nextChapters: Chapter[]) => Promise<boolean>;
  onPersistBookOnly?: (nextBook: Book) => Promise<boolean>;
  onImportChapters: (
    nextChapters: Chapter[],
    mode: 'replace' | 'append',
    updatedBook?: Book
  ) => Promise<boolean>;
  onPendingImportChange?: (handle: PendingImportHandle | null) => void;
  onNotify: (msg: string) => void;
  onGoToStep?: (step: number) => void;
}

interface TypesetPreset {
  id: string;
  label: string;
  description: string;
  spec: Partial<BookPrintSpec>;
}

const TYPESET_PRESETS: TypesetPreset[] = [
  {
    id: 'romance',
    label: 'Romance Clássico',
    description: '14×21 cm · Garamond 11pt · Justificado · Capitular',
    spec: {
      trimSize: '14x21',
      paperType: 'polen_soft_80',
      marginTopMm: 20,
      marginBottomMm: 20,
      marginInsideMm: 22,
      marginOutsideMm: 16,
      fontSizePt: 11,
      lineHeight: 1.5,
      fontFamily: 'garamond',
      textAlign: 'justify',
      firstLineIndentEm: 1.25,
      paragraphSpacingPt: 2,
      dropCap: true,
      showRunningHeader: true,
      showPageNumbers: true,
      chapterStartOdd: true,
      pageBgTone: 'cream',
    },
  },
  {
    id: 'naoficcao',
    label: 'Não Ficção Moderna',
    description: '16×23 cm · Sans 10,5pt · Espaçado · Sem recuo',
    spec: {
      trimSize: '16x23',
      paperType: 'offset_75',
      marginTopMm: 20,
      marginBottomMm: 20,
      marginInsideMm: 22,
      marginOutsideMm: 18,
      fontSizePt: 10.5,
      lineHeight: 1.48,
      fontFamily: 'sans',
      textAlign: 'left',
      firstLineIndentEm: 0,
      paragraphSpacingPt: 9,
      dropCap: false,
      showRunningHeader: true,
      showPageNumbers: true,
      chapterStartOdd: false,
      pageBgTone: 'white',
    },
  },
  {
    id: 'kdp',
    label: 'Internacional 6×9"',
    description: '15,24×22,86 cm · Georgia 11pt · Padrão KDP',
    spec: {
      trimSize: '15.24x22.86',
      paperType: 'polen_soft_80',
      marginTopMm: 19,
      marginBottomMm: 19,
      marginInsideMm: 21,
      marginOutsideMm: 15,
      fontSizePt: 11,
      lineHeight: 1.45,
      fontFamily: 'serif',
      textAlign: 'justify',
      firstLineIndentEm: 1.15,
      paragraphSpacingPt: 4,
      dropCap: true,
      showRunningHeader: true,
      showPageNumbers: true,
      chapterStartOdd: true,
      pageBgTone: 'cream',
    },
  },
  {
    id: 'a4',
    label: 'Apostila / A4',
    description: '21×29,7 cm · Sans 11pt · Leitura ampla',
    spec: {
      trimSize: '21x29.7',
      paperType: 'offset_75',
      marginTopMm: 22,
      marginBottomMm: 22,
      marginInsideMm: 22,
      marginOutsideMm: 20,
      fontSizePt: 11,
      lineHeight: 1.55,
      fontFamily: 'sans',
      textAlign: 'justify',
      firstLineIndentEm: 0,
      paragraphSpacingPt: 10,
      dropCap: false,
      showRunningHeader: true,
      showPageNumbers: true,
      chapterStartOdd: false,
      pageBgTone: 'white',
    },
  },
  {
    id: 'gibi',
    label: 'Gibi / HQ / Quadrinhos',
    description: '16×23 cm · Couché 115g · Margem curta · Sans',
    spec: {
      trimSize: '16x23',
      paperType: 'couche_115',
      bleedMm: 3,
      marginTopMm: 10,
      marginBottomMm: 10,
      marginInsideMm: 12,
      marginOutsideMm: 10,
      fontSizePt: 10,
      lineHeight: 1.28,
      fontFamily: 'sans',
      textAlign: 'left',
      firstLineIndentEm: 0,
      paragraphSpacingPt: 5,
      dropCap: false,
      showRunningHeader: false,
      showPageNumbers: true,
      chapterStartOdd: false,
      pageBgTone: 'white',
    },
  },
  {
    id: 'manga',
    label: 'Mangá / Comic Bolso',
    description: '14×21 cm · Offset 75g · Compacto · Sem cabeçalho',
    spec: {
      trimSize: '14x21',
      paperType: 'offset_75',
      bleedMm: 3,
      marginTopMm: 9,
      marginBottomMm: 9,
      marginInsideMm: 13,
      marginOutsideMm: 9,
      fontSizePt: 9.5,
      lineHeight: 1.25,
      fontFamily: 'sans',
      textAlign: 'left',
      firstLineIndentEm: 0,
      paragraphSpacingPt: 4,
      dropCap: false,
      showRunningHeader: false,
      showPageNumbers: true,
      chapterStartOdd: false,
      pageBgTone: 'white',
    },
  },
  {
    id: 'scifi',
    label: 'Ficção Científica',
    description: '16×23 cm · Mono/Sans · Moderno · Pólen Soft',
    spec: {
      trimSize: '16x23',
      paperType: 'polen_soft_80',
      marginTopMm: 18,
      marginBottomMm: 19,
      marginInsideMm: 22,
      marginOutsideMm: 16,
      fontSizePt: 10.5,
      lineHeight: 1.46,
      fontFamily: 'sans',
      textAlign: 'justify',
      firstLineIndentEm: 1.1,
      paragraphSpacingPt: 3,
      dropCap: true,
      showRunningHeader: true,
      showPageNumbers: true,
      chapterStartOdd: true,
      pageBgTone: 'white',
    },
  },
  {
    id: 'fantasia',
    label: 'Fantasia Épica',
    description: '16×23 cm · Garamond 10,5pt · Capitular · Sépia',
    spec: {
      trimSize: '16x23',
      paperType: 'polen_bold_90',
      marginTopMm: 21,
      marginBottomMm: 21,
      marginInsideMm: 24,
      marginOutsideMm: 17,
      fontSizePt: 10.5,
      lineHeight: 1.48,
      fontFamily: 'garamond',
      textAlign: 'justify',
      firstLineIndentEm: 1.3,
      paragraphSpacingPt: 2,
      dropCap: true,
      showRunningHeader: true,
      showPageNumbers: true,
      chapterStartOdd: true,
      pageBgTone: 'sepia',
    },
  },
  {
    id: 'infantil',
    label: 'Infantil / Ilustrado',
    description: '21×29,7 cm · Couché 115g · Fonte 14pt · Arejado',
    spec: {
      trimSize: '21x29.7',
      paperType: 'couche_115',
      bleedMm: 3,
      marginTopMm: 18,
      marginBottomMm: 18,
      marginInsideMm: 20,
      marginOutsideMm: 18,
      fontSizePt: 14,
      lineHeight: 1.65,
      fontFamily: 'sans',
      textAlign: 'left',
      firstLineIndentEm: 0,
      paragraphSpacingPt: 12,
      dropCap: false,
      showRunningHeader: false,
      showPageNumbers: true,
      chapterStartOdd: false,
      pageBgTone: 'white',
    },
  },
  {
    id: 'suspense',
    label: 'Suspense e Terror',
    description: '14×21 cm · Georgia 10,5pt · Ritmo rápido · Creme',
    spec: {
      trimSize: '14x21',
      paperType: 'polen_soft_80',
      marginTopMm: 19,
      marginBottomMm: 19,
      marginInsideMm: 22,
      marginOutsideMm: 15,
      fontSizePt: 10.5,
      lineHeight: 1.42,
      fontFamily: 'serif',
      textAlign: 'justify',
      firstLineIndentEm: 1.15,
      paragraphSpacingPt: 2,
      dropCap: true,
      showRunningHeader: true,
      showPageNumbers: true,
      chapterStartOdd: true,
      pageBgTone: 'cream',
    },
  },
  {
    id: 'poesia',
    label: 'Poesia e Crônicas',
    description: '14×21 cm · Garamond 11,5pt · À esquerda · Margens amplas',
    spec: {
      trimSize: '14x21',
      paperType: 'polen_bold_90',
      marginTopMm: 26,
      marginBottomMm: 26,
      marginInsideMm: 24,
      marginOutsideMm: 22,
      fontSizePt: 11.5,
      lineHeight: 1.7,
      fontFamily: 'garamond',
      textAlign: 'left',
      firstLineIndentEm: 0,
      paragraphSpacingPt: 11,
      dropCap: false,
      showRunningHeader: false,
      showPageNumbers: true,
      chapterStartOdd: true,
      pageBgTone: 'sepia',
    },
  },
  {
    id: 'biografia',
    label: 'Biografia e História',
    description: '16×23 cm · Georgia 11pt · Pólen Bold 90g',
    spec: {
      trimSize: '16x23',
      paperType: 'polen_bold_90',
      marginTopMm: 22,
      marginBottomMm: 22,
      marginInsideMm: 23,
      marginOutsideMm: 18,
      fontSizePt: 11,
      lineHeight: 1.52,
      fontFamily: 'serif',
      textAlign: 'justify',
      firstLineIndentEm: 1.2,
      paragraphSpacingPt: 4,
      dropCap: true,
      showRunningHeader: true,
      showPageNumbers: true,
      chapterStartOdd: true,
      pageBgTone: 'cream',
    },
  },
  {
    id: 'tecnico',
    label: 'Técnico / Programação',
    description: '16×23 cm · Mono 9,5pt · Sem recuo · Branco',
    spec: {
      trimSize: '16x23',
      paperType: 'offset_75',
      marginTopMm: 20,
      marginBottomMm: 20,
      marginInsideMm: 22,
      marginOutsideMm: 18,
      fontSizePt: 9.5,
      lineHeight: 1.5,
      fontFamily: 'mono',
      textAlign: 'left',
      firstLineIndentEm: 0,
      paragraphSpacingPt: 8,
      dropCap: false,
      showRunningHeader: true,
      showPageNumbers: true,
      chapterStartOdd: false,
      pageBgTone: 'white',
    },
  },
];

interface PreviewBlock {
  kind: 'chapter_start' | 'subheading' | 'quote' | 'paragraph';
  text: string;
  kicker?: string;
  titleColor?: string;
  isFirstParagraph?: boolean;
}

interface VirtualPage {
  pageNumber: number;
  chapterId: string;
  chapterTitle: string;
  isBlankEven?: boolean;
  isChapterFirst?: boolean;
  blocks: PreviewBlock[];
}

function getFontCss(family: InteriorFontFamily): string {
  if (family === 'sans') return 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  if (family === 'garamond') return '"EB Garamond", "Palatino Linotype", Palatino, Georgia, serif';
  if (family === 'mono') return '"Courier New", Courier, monospace';
  return 'Georgia, "Times New Roman", serif';
}

const INLINE_FMT_RE = /(\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*)/g;

function renderInlineFormatted(text: string) {
  if (!text || !/[*_~]/.test(text)) return text;
  const parts = text.split(INLINE_FMT_RE);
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

function buildPreviewPages(
  chapters: Chapter[],
  spec: BookPrintSpec
): VirtualPage[] {
  const trim = TRIM_SIZE_META[spec.trimSize] ?? TRIM_SIZE_META['14x21'];
  const fontSizePt = spec.fontSizePt || 11;
  const lineHeight = spec.lineHeight || 1.5;
  const paraSpacingPt = spec.paragraphSpacingPt ?? 6;
  const chapterStartOdd = spec.chapterStartOdd !== false;

  // Compute printable area in real print pt (1 cm = 28.3464567 pt, 1 mm = 2.83464567 pt)
  const PT_PER_CM = 28.3464567;
  const PT_PER_MM = 2.83464567;
  const trimWidthPt = trim.widthCm * PT_PER_CM;
  const trimHeightPt = trim.heightCm * PT_PER_CM;
  const marginTopPt = (spec.marginTopMm || 20) * PT_PER_MM;
  const marginBottomPt = (spec.marginBottomMm || 20) * PT_PER_MM;
  const marginInsidePt = (spec.marginInsideMm || 20) * PT_PER_MM;
  const marginOutsidePt = (spec.marginOutsideMm || 16) * PT_PER_MM;

  const contentWidthPt = Math.max(180, trimWidthPt - (marginInsidePt + marginOutsidePt));
  // Reserve 36pt for running header (18pt) + page number footer (18pt) and apply 0.92 safety factor
  // so font metric differences across browsers never clip the bottom line.
  const contentHeightPt = Math.max(200, (trimHeightPt - (marginTopPt + marginBottomPt) - 36) * 0.92);
  const charWidthFactor = spec.fontFamily === 'mono' ? 0.62 : spec.fontFamily === 'sans' ? 0.54 : 0.5;
  const charsPerLine = Math.max(22, Math.floor(contentWidthPt / (fontSizePt * charWidthFactor)));
  const lineHeightPt = fontSizePt * lineHeight;

  const estimateLines = (txt: string, maxChars: number): number => {
    const safeMax = Math.max(1, maxChars);
    return txt.split('\n').reduce((sum, ln) => sum + Math.max(1, Math.ceil(Math.max(1, ln.length) / safeMax)), 0);
  };

  const sorted = [...chapters].sort((a, b) => a.orderIndex - b.orderIndex);
  const pages: VirtualPage[] = [];

  for (const ch of sorted) {
    if (chapterStartOdd && pages.length % 2 === 1) {
      pages.push({
        pageNumber: pages.length + 1,
        chapterId: ch.id,
        chapterTitle: ch.title,
        isBlankEven: true,
        blocks: [],
      });
    }

    const rawBlocks = (ch.content || '')
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean);

    const chHeading = resolveChapterHeadingStyle(spec, ch.titleColor);
    const titleCharsPerLine = Math.max(10, Math.floor(contentWidthPt / (chHeading.fontSizePt * 0.56)));
    const titleLines = estimateLines(ch.title || 'Sem título', titleCharsPerLine);

    let currentBlocks: PreviewBlock[] = [
      {
        kind: 'chapter_start',
        text: ch.title || 'Sem título',
        kicker: CHAPTER_TYPE_LABEL[ch.type] || 'Capítulo',
        titleColor: ch.titleColor,
      },
    ];
    let usedHeightPt =
      chHeading.spaceBeforePt +
      (chHeading.showKicker ? 14 : 0) +
      titleLines * chHeading.fontSizePt * 1.25 +
      (chHeading.showDivider ? 12 : 0) +
      chHeading.spaceAfterPt;
    let isFirstPageOfChapter = true;
    let firstParaUsed = false;

    const flushPage = () => {
      pages.push({
        pageNumber: pages.length + 1,
        chapterId: ch.id,
        chapterTitle: ch.title,
        isChapterFirst: isFirstPageOfChapter,
        blocks: currentBlocks,
      });
      currentBlocks = [];
      usedHeightPt = 0;
      isFirstPageOfChapter = false;
    };

    if (rawBlocks.length === 0) {
      currentBlocks.push({
        kind: 'paragraph',
        text: '[Capítulo sem texto ainda. Edite ou envie um arquivo para visualizar a diagramação.]',
        isFirstParagraph: false,
      });
      flushPage();
      continue;
    }

    for (const block of rawBlocks) {
      let kind: PreviewBlock['kind'] = 'paragraph';
      let text = block;
      if (block.startsWith('## ')) {
        kind = 'subheading';
        text = block.replace(/^##\s*/, '').trim();
      } else if (block.startsWith('> ')) {
        kind = 'quote';
        text = block.replace(/^>\s*/, '').trim();
      }

      const effectiveChars = kind === 'subheading' ? charsPerLine * 0.8 : charsPerLine;
      const estLines = estimateLines(text, effectiveChars);
      const blockHeightPt =
        kind === 'subheading'
          ? estLines * Math.max(fontSizePt, 10.5) * 1.25 + 14
          : estLines * lineHeightPt + paraSpacingPt + (kind === 'quote' ? 14 : 0);

      // Multi-page split loop: NEVER leave an oversized block trapped inside a single overflow-hidden page
      if (kind !== 'subheading' && usedHeightPt + blockHeightPt > contentHeightPt && (text.includes('\n') || text.length > charsPerLine * 2)) {
        const extraPt = kind === 'quote' ? 14 : 0;
        let remainingLines = text.split('\n');
        let isContinuation = false;

        while (remainingLines.length > 0) {
          const remainingPt = contentHeightPt - usedHeightPt;
          const fitLines = Math.floor((remainingPt - extraPt - paraSpacingPt) / lineHeightPt);
          const remText = remainingLines.join('\n');
          const remEstLines = estimateLines(remText, charsPerLine);
          const remHeightPt = remEstLines * lineHeightPt + paraSpacingPt + extraPt;

          if (remHeightPt <= remainingPt) {
            currentBlocks.push({
              kind,
              text: remText,
              isFirstParagraph: kind === 'paragraph' && !firstParaUsed && !isContinuation,
            });
            if (kind === 'paragraph') firstParaUsed = true;
            usedHeightPt += remHeightPt;
            remainingLines = [];
            break;
          }

          if (fitLines < 1 && usedHeightPt > 0) {
            flushPage();
            continue;
          }

          const effectiveFitLines = Math.max(1, fitLines);
          let takenLines: string[] = [];
          let linesConsumed = 0;

          while (remainingLines.length > 0 && linesConsumed < effectiveFitLines) {
            const head = remainingLines[0];
            const headLines = Math.max(1, Math.ceil(Math.max(1, head.length) / charsPerLine));
            if (linesConsumed + headLines <= effectiveFitLines) {
              takenLines.push(head);
              linesConsumed += headLines;
              remainingLines.shift();
            } else if (takenLines.length === 0) {
              // Single very long line exceeds remaining space: split cleanly at a word boundary
              const roomLines = Math.max(1, effectiveFitLines - linesConsumed);
              const splitTarget = Math.max(charsPerLine, roomLines * charsPerLine);
              let cut = head.lastIndexOf(' ', Math.min(head.length - 1, splitTarget));
              if (cut < charsPerLine * 0.5) cut = head.indexOf(' ', splitTarget);
              if (cut <= 0 || cut >= head.length) cut = Math.min(head.length, splitTarget);

              const chunk = head.slice(0, cut).trim();
              const rest = head.slice(cut).trim();
              if (chunk) takenLines.push(chunk);
              if (rest) {
                remainingLines[0] = rest;
              } else {
                remainingLines.shift();
              }
              linesConsumed += Math.max(1, Math.ceil(Math.max(1, chunk.length) / charsPerLine));
              break;
            } else {
              break;
            }
          }

          const chunkText = takenLines.join('\n').trim();
          if (chunkText) {
            currentBlocks.push({
              kind,
              text: chunkText,
              isFirstParagraph: kind === 'paragraph' && !firstParaUsed && !isContinuation,
            });
            if (kind === 'paragraph') firstParaUsed = true;
            usedHeightPt += linesConsumed * lineHeightPt + (remainingLines.length === 0 ? paraSpacingPt + extraPt : 0);
          }
          isContinuation = true;
          if (remainingLines.length > 0) {
            flushPage();
          }
        }
        continue;
      }

      if (usedHeightPt > 0 && usedHeightPt + blockHeightPt > contentHeightPt) {
        flushPage();
      }

      currentBlocks.push({
        kind,
        text,
        isFirstParagraph: kind === 'paragraph' && !firstParaUsed,
      });
      if (kind === 'paragraph') firstParaUsed = true;
      usedHeightPt += blockHeightPt;
    }

    if (currentBlocks.length > 0) {
      flushPage();
    }
  }

  return pages.length > 0
    ? pages
    : [
        {
          pageNumber: 1,
          chapterId: 'empty',
          chapterTitle: 'Prévia',
          isChapterFirst: true,
          blocks: [
            {
              kind: 'chapter_start',
              text: 'Seu livro',
              kicker: 'Prévia',
            },
            {
              kind: 'paragraph',
              text: 'Envie um arquivo acima ou escreva um capítulo para ver a diagramação paginada em tempo real.',
              isFirstParagraph: true,
            },
          ],
        },
      ];
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ManuscriptTypesetWorkspace({
  book,
  chapters,
  isSaving,
  onChangeBook,
  onSaveAll,
  onPersistBookOnly,
  onImportChapters,
  onPendingImportChange,
  onNotify,
  onGoToStep,
}: ManuscriptTypesetWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastUploadedFileRef = useRef<File | null>(null);
  const [coverImgError, setCoverImgError] = useState(false);

  // Upload & parse states
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [parseProgress, setParseProgress] = useState<ParseProgressInfo | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [autoSplitChapters, setAutoSplitChapters] = useState(true);
  // Preserve uploaded file text verbatim by default — only alter punctuation/spacing if user opts in
  const [autoFormatOnImport, setAutoFormatOnImport] = useState(false);
  const [applyDetectedMeta, setApplyDetectedMeta] = useState(true);
  const [importMode, setImportMode] = useState<'replace' | 'append'>('append');
  const [parsedResult, setParsedResult] = useState<ParsedManuscriptResult | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [lastPdfReport, setLastPdfReport] = useState<IntegrityReport | null>(null);
  const commitImportRef = useRef<() => Promise<boolean>>(async () => false);

  // Document library, PDF generation & deletion states
  const [docFilter, setDocFilter] = useState<'todos' | BookDocumentKind>('todos');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [isSavingVersion, setIsSavingVersion] = useState(false);
  const [pendingDeleteDoc, setPendingDeleteDoc] = useState<BookDocumentRecord | null>(null);
  const [isDeletingDoc, setIsDeletingDoc] = useState(false);

  // Typography normalization options
  const [normOptions, setNormOptions] = useState<TypesetNormalizeOptions>({
    cleanSpaces: true,
    collapseBlankLines: true,
    smartQuotes: true,
    smartDashes: true,
    smartEllipsis: true,
  });

  // Live preview states
  const [spreadMode, setSpreadMode] = useState<'single' | 'spread'>('spread');
  const [pageIdx, setPageIdx] = useState(0);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);

  const spec = book.printSpec;
  const documents: BookDocumentRecord[] = Array.isArray(spec.documents) ? spec.documents : [];
  const filteredDocuments = useMemo(
    () => (docFilter === 'todos' ? documents : documents.filter((d) => d.kind === docFilter)),
    [documents, docFilter]
  );
  const trim = TRIM_SIZE_META[spec.trimSize] ?? TRIM_SIZE_META['14x21'];
  const fontFamily: InteriorFontFamily = spec.fontFamily || 'serif';
  const pageTone: InteriorPageTone = spec.pageBgTone || 'cream';
  const textAlign = spec.textAlign || 'justify';
  const firstLineIndentEm = spec.firstLineIndentEm ?? 1.2;
  const paragraphSpacingPt = spec.paragraphSpacingPt ?? 6;
  const dropCap = spec.dropCap !== false;
  const showRunningHeader = spec.showRunningHeader !== false;
  const showPageNumbers = spec.showPageNumbers !== false;
  const chapterStartOdd = spec.chapterStartOdd !== false;
  const headingStyle = resolveChapterHeadingStyle(spec);

  const sortedChapters = useMemo(
    () => [...chapters].sort((a, b) => a.orderIndex - b.orderIndex),
    [chapters]
  );

  const totalChars = useMemo(
    () => sortedChapters.reduce((sum, ch) => sum + (ch.content || '').length, 0),
    [sortedChapters]
  );
  const totalWords = useMemo(
    () => sortedChapters.reduce((sum, ch) => sum + countWords(ch.content), 0),
    [sortedChapters]
  );
  const latestImportedDoc = useMemo(
    () => documents.find((d) => d.kind === 'importado') || null,
    [documents]
  );
  const estPages = estimatePages(totalWords, spec.trimSize, sortedChapters.length);
  const spineMm = estimateSpineMm(estPages, spec.paperType);

  const previewPages = useMemo(
    () => buildPreviewPages(sortedChapters, spec),
    [sortedChapters, spec]
  );

  const renderedPreviewStats = useMemo(() => {
    let chars = 0;
    let words = 0;
    let blank = 0;
    for (const pg of previewPages) {
      if (pg.isBlankEven) {
        blank += 1;
        continue;
      }
      for (const blk of pg.blocks) {
        if (blk.kind === 'chapter_start') continue;
        if (blk.text.startsWith('[Capítulo sem texto ainda.')) continue;
        chars += blk.text.length;
        words += countWords(blk.text);
      }
    }
    return { chars, words, blank, total: previewPages.length };
  }, [previewPages]);

  const liveIntegrityReport = useMemo<IntegrityReport>(() => {
    return evaluateIntegrityReport({
      audit: latestImportedDoc?.extractionAudit || null,
      originalPageCount: latestImportedDoc?.pageCount,
      importedChaptersCount: sortedChapters.length,
      importedChars: totalChars,
      importedWords: totalWords,
      engineInputChars: totalChars,
      engineInputWords: totalWords,
      renderedPagesCount: renderedPreviewStats.total,
      renderedChars: renderedPreviewStats.chars,
      renderedWords: renderedPreviewStats.words,
      trimLabel: `${trim.widthCm}×${trim.heightCm} cm`,
    });
  }, [latestImportedDoc, sortedChapters.length, totalChars, totalWords, renderedPreviewStats, trim]);

  const stagingIntegrityReport = useMemo<IntegrityReport | null>(() => {
    if (!parsedResult) return null;
    const selected = parsedResult.chapters.filter((c) => c.selected && c.content.trim().length > 0);
    const selChars = selected.reduce((s, c) => s + c.content.length, 0);
    const selWords = selected.reduce((s, c) => s + c.wordCount, 0);
    const estPreview = Math.max(
      1,
      Math.ceil(selWords / Math.max(120, trim.wordsPerPage)) + selected.length
    );
    return evaluateIntegrityReport({
      audit: parsedResult.extractionAudit || null,
      originalPageCount: parsedResult.pageCountHint,
      importedChaptersCount: selected.length,
      importedChars: selChars,
      importedWords: selWords,
      engineInputChars: selChars,
      engineInputWords: selWords,
      renderedPagesCount: estPreview,
      trimLabel: `${trim.widthCm}×${trim.heightCm} cm`,
    });
  }, [parsedResult, trim]);

  const safePageIdx = Math.min(pageIdx, Math.max(0, previewPages.length - 1));
  const stepJump = spreadMode === 'spread' ? 2 : 1;
  // Editorial book spreads: page 1 (odd) sits alone on the RIGHT ([null, page1]);
  // subsequent spreads pair EVEN page on the LEFT and ODD page on the RIGHT ([2,3], [4,5], [8,9]...).
  const alignedStart =
    spreadMode === 'spread'
      ? safePageIdx === 0
        ? -1
        : safePageIdx % 2 === 1
          ? safePageIdx
          : safePageIdx - 1
      : safePageIdx;
  const visiblePages: Array<VirtualPage | null> =
    spreadMode === 'spread'
      ? [
          alignedStart >= 0 ? previewPages[alignedStart] ?? null : null,
          alignedStart + 1 < previewPages.length ? previewPages[alignedStart + 1] ?? null : null,
        ]
      : [previewPages[alignedStart] ?? null];
  const nonNullVisiblePages = visiblePages.filter((p): p is VirtualPage => Boolean(p));

  const updatePrintSpec = (patch: Partial<BookPrintSpec>) => {
    onChangeBook({
      ...book,
      printSpec: {
        ...book.printSpec,
        ...patch,
      },
    });
  };

  const updateHeadingStyle = (patch: Partial<ChapterHeadingStyle>) => {
    onChangeBook({
      ...book,
      printSpec: {
        ...book.printSpec,
        chapterHeadingStyle: {
          ...resolveChapterHeadingStyle(book.printSpec),
          ...patch,
        },
      },
    });
  };

  const handleApplyHeadingStyleToAllChapters = async () => {
    const resolved = resolveChapterHeadingStyle(book.printSpec);
    const nextBook: Book = {
      ...book,
      printSpec: {
        ...book.printSpec,
        chapterHeadingStyle: {
          ...resolved,
          applyToAll: true,
        },
      },
    };
    const updatedChapters = sortedChapters.map((ch) => ({
      ...ch,
      titleColor: resolved.color,
      headingKind: ch.headingKind || 'capitulo',
    }));
    onChangeBook(nextBook);
    const ok = await onSaveAll(nextBook, updatedChapters);
    if (ok) {
      onNotify(
        `Padrão de títulos (${resolved.color}) aplicado e salvo em todos os ${updatedChapters.length} capítulo(s)!`
      );
    }
  };

  const handleFilePicked = async (file: File | null | undefined) => {
    if (!file) return;
    setParseError(null);
    setParseProgress(null);
    setLastPdfReport(null);
    setIsParsing(true);
    try {
      const result = await parseBookFile(file, {
        autoSplitChapters,
        onProgress: (info) => setParseProgress(info),
      });
      lastUploadedFileRef.current = file;
      setParsedResult(result);
      if (result.chapters.length === 0) {
        setParseError(
          result.warnings[0] || 'Nenhum texto legível foi encontrado neste arquivo.'
        );
      } else {
        const pageHint = result.pageCountHint ? ` (${result.pageCountHint} pág. originais lidas)` : '';
        onNotify(
          `Arquivo "${file.name}" lido${pageHint}: ${result.chapters.length} capítulo(s) e ${result.totalWords.toLocaleString('pt-BR')} palavras.`
        );
      }
    } catch (err) {
      lastUploadedFileRef.current = null;
      setParsedResult(null);
      setParseError(err instanceof Error ? err.message : 'Falha ao ler o arquivo.');
    } finally {
      setIsParsing(false);
      setParseProgress(null);
    }
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    void handleFilePicked(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    void handleFilePicked(file);
  };

  const updateParsedChapter = (id: string, patch: Partial<ParsedChapterDraft>) => {
    setParsedResult((prev) => {
      if (!prev) return prev;
      const nextChapters = prev.chapters.map((c) => (c.id === id ? { ...c, ...patch } : c));
      return {
        ...prev,
        chapters: nextChapters,
        totalWords: nextChapters.reduce((s, c) => s + (c.selected ? c.wordCount : 0), 0),
      };
    });
  };

  const handleConfirmImportAndTypeset = async (): Promise<boolean> => {
    if (!parsedResult) return false;
    const selectedDrafts = parsedResult.chapters.filter((c) => c.selected && c.content.trim().length > 0);
    if (selectedDrafts.length === 0) {
      onNotify('Selecione ao menos um capítulo com conteúdo para importar.');
      return false;
    }

    setIsImporting(true);
    try {
      const startIndex = importMode === 'append' ? sortedChapters.length : 0;
      const formattedChapters: Chapter[] = selectedDrafts.map((draft, i) => {
        const finalContent = autoFormatOnImport
          ? normalizeManuscriptForTypesetting(draft.content, normOptions)
          : draft.content.trim();
        return {
          id: createSafeId('ch'),
          bookId: book.id,
          ownerId: book.ownerId,
          title: draft.title.trim().slice(0, 180) || `Capítulo ${startIndex + i + 1}`,
          type: draft.type,
          orderIndex: startIndex + i,
          content: finalContent,
          wordCount: countWords(finalContent),
          isSample:
            typeof draft.isSample === 'boolean'
              ? draft.isSample
              : importMode === 'replace' && i === 0,
          audioUrl: '',
          audioDurationSec: 0,
          audioSourceType: 'nenhum',
          ...(draft.titleColor
            ? { titleColor: normalizeHexColor(draft.titleColor, '#14181F') }
            : {}),
          ...(draft.headingKind ? { headingKind: draft.headingKind } : { headingKind: 'capitulo' }),
        };
      });

      const mergedWordCount =
        importMode === 'replace'
          ? formattedChapters.reduce((s, c) => s + c.wordCount, 0)
          : totalWords + formattedChapters.reduce((s, c) => s + c.wordCount, 0);
      const mergedChapterCount =
        importMode === 'replace'
          ? formattedChapters.length
          : sortedChapters.length + formattedChapters.length;

      // Register the original uploaded file in the book's document library
      let newDocRecord: BookDocumentRecord | null = null;
      const sourceFile = lastUploadedFileRef.current;
      if (sourceFile) {
        const docId = createSafeId('doc');
        const mime = sourceFile.type || 'application/octet-stream';
        let storage: BookDocumentRecord['storage'] = 'local';
        let cloudUrl: string | undefined;
        let cloudPublicId: string | undefined;
        let cloudResourceType: 'raw' | 'image' | 'video' | undefined;

        try {
          const uploadRes = await uploadBookFileToCloudinary({
            bookId: book.id,
            bookOwnerId: book.ownerId,
            docId,
            fileName: sourceFile.name,
            mimeType: mime,
            kind: 'importado',
            blob: sourceFile,
          });
          if (uploadRes.uploaded) {
            storage = 'cloudinary';
            cloudUrl = uploadRes.uploaded.secureUrl;
            cloudPublicId = uploadRes.uploaded.publicId;
            cloudResourceType = uploadRes.uploaded.resourceType;
          }
        } catch {
          // Fallback cleanly to local IndexedDB copy if Cloudinary fails/exceeds limit
        }

        await saveLocalDocumentBlob(book.id, docId, sourceFile.name, mime, sourceFile).catch(() => {});

        newDocRecord = {
          id: docId,
          kind: 'importado',
          name: sourceFile.name.slice(0, 160),
          format: parsedResult.extension.toUpperCase(),
          mimeType: mime,
          sizeBytes: sourceFile.size,
          storage,
          ...(cloudUrl ? { url: cloudUrl } : {}),
          ...(cloudPublicId ? { cloudinaryPublicId: cloudPublicId } : {}),
          ...(cloudResourceType ? { cloudinaryResourceType: cloudResourceType } : {}),
          wordCount: parsedResult.totalWords,
          chapterCount: formattedChapters.length,
          ...(parsedResult.pageCountHint ? { pageCount: parsedResult.pageCountHint } : {}),
          ...(parsedResult.extractionAudit ? { extractionAudit: parsedResult.extractionAudit } : {}),
          createdAt: new Date().toISOString(),
        };
      }

      const nextDocs = newDocRecord ? [newDocRecord, ...documents].slice(0, 40) : documents;

      const updatedBook: Book = {
        ...book,
        ...(applyDetectedMeta && parsedResult.detectedTitle && (book.title === 'Novo Livro' || !book.title.trim())
          ? { title: parsedResult.detectedTitle.slice(0, 160) }
          : {}),
        ...(applyDetectedMeta &&
        parsedResult.detectedAuthor &&
        (book.authorName === 'Autor Independente' || !book.authorName.trim())
          ? { authorName: parsedResult.detectedAuthor.slice(0, 140) }
          : {}),
        ...(applyDetectedMeta && parsedResult.detectedSynopsis && !book.synopsis.trim()
          ? { synopsis: cleanSynopsisText(parsedResult.detectedSynopsis).slice(0, 4000) }
          : {}),
        printSpec: (() => {
          const prevHeading = resolveChapterHeadingStyle(book.printSpec);
          const hasAnyDetectedStyle = Boolean(
            parsedResult.detectedHeadingColor ||
              parsedResult.detectedHeadingHasMixedColors ||
              parsedResult.detectedHeadingAlign ||
              parsedResult.detectedHeadingFontFamily ||
              parsedResult.detectedHeadingFontSizePt !== undefined ||
              parsedResult.detectedHeadingUppercase !== undefined ||
              parsedResult.detectedHeadingBold !== undefined ||
              parsedResult.detectedBodyTextColor ||
              parsedResult.detectedBodyFontFamily ||
              parsedResult.detectedBodyFontSizePt ||
              parsedResult.detectedBodyTextAlign
          );
          const hasConflictingSelectedColor =
            Boolean(parsedResult.detectedHeadingColor) &&
            formattedChapters.some(
              (c) =>
                Boolean(c.titleColor) &&
                normalizeHexColor(c.titleColor, '') !==
                  normalizeHexColor(parsedResult.detectedHeadingColor, '')
            );
          const allMatchDominant =
            Boolean(parsedResult.detectedHeadingColor) &&
            !parsedResult.detectedHeadingHasMixedColors &&
            !hasConflictingSelectedColor;
          const nextHeadingColor = parsedResult.detectedHeadingColor
            ? normalizeHexColor(parsedResult.detectedHeadingColor, prevHeading.color)
            : prevHeading.color;
          const nextBodyColor = parsedResult.detectedBodyTextColor
            ? normalizeHexColor(parsedResult.detectedBodyTextColor, prevHeading.bodyTextColor)
            : prevHeading.bodyTextColor;
          const nextFontSizePt = parsedResult.detectedHeadingFontSizePt
            ? Math.max(10, Math.min(36, parsedResult.detectedHeadingFontSizePt))
            : prevHeading.fontSizePt;
          const nextBodySizePt = parsedResult.detectedBodyFontSizePt
            ? Math.max(8, Math.min(18, parsedResult.detectedBodyFontSizePt))
            : book.printSpec.fontSizePt;
          return {
            ...book.printSpec,
            ...(parsedResult.detectedBodyFontFamily
              ? { fontFamily: parsedResult.detectedBodyFontFamily }
              : {}),
            ...(parsedResult.detectedBodyFontSizePt ? { fontSizePt: nextBodySizePt } : {}),
            ...(parsedResult.detectedBodyTextAlign
              ? { textAlign: parsedResult.detectedBodyTextAlign }
              : {}),
            ...(hasAnyDetectedStyle
              ? {
                  chapterHeadingStyle: {
                    ...prevHeading,
                    color: nextHeadingColor,
                    detectedFromPdf: parsedResult.extension === 'pdf' && Boolean(parsedResult.detectedHeadingColor),
                    align: parsedResult.detectedHeadingAlign || prevHeading.align,
                    bold:
                      parsedResult.detectedHeadingBold !== undefined
                        ? parsedResult.detectedHeadingBold
                        : prevHeading.bold,
                    uppercase:
                      parsedResult.detectedHeadingUppercase !== undefined
                        ? parsedResult.detectedHeadingUppercase
                        : prevHeading.uppercase,
                    fontFamily: parsedResult.detectedHeadingFontFamily || prevHeading.fontFamily,
                    fontSizePt: nextFontSizePt,
                    bodyTextColor: nextBodyColor,
                    applyToAll: allMatchDominant,
                  },
                }
              : {}),
            documents: nextDocs,
          };
        })(),
        wordCount: mergedWordCount,
        chapterCount: mergedChapterCount,
      };

      const ok = await onImportChapters(formattedChapters, importMode, updatedBook);
      if (ok) {
        lastUploadedFileRef.current = null;
        setParsedResult(null);
        setPageIdx(0);
        onNotify(
          `${formattedChapters.length} capítulo(s) salvo(s) no livro, arquivo registrado na biblioteca e diagramação pronta!`
        );
      }
      return ok;
    } catch (err) {
      onNotify(
        err instanceof Error
          ? `Falha ao importar o arquivo: ${err.message}`
          : 'Falha ao importar o arquivo.'
      );
      return false;
    } finally {
      setIsImporting(false);
    }
  };

  commitImportRef.current = handleConfirmImportAndTypeset;

  useEffect(() => {
    if (!onPendingImportChange) return;
    if (!parsedResult) {
      onPendingImportChange(null);
      return;
    }
    const selected = parsedResult.chapters.filter((c) => c.selected && c.content.trim().length > 0);
    onPendingImportChange({
      fileName: parsedResult.fileName,
      chapterCount: selected.length,
      wordCount: selected.reduce((sum, c) => sum + c.wordCount, 0),
      isImporting,
      commit: () => commitImportRef.current(),
      discard: () => {
        lastUploadedFileRef.current = null;
        setParsedResult(null);
      },
    });
  }, [parsedResult, isImporting, onPendingImportChange]);

  useEffect(() => {
    return () => {
      onPendingImportChange?.(null);
    };
  }, [onPendingImportChange]);

  const persistBookRecord = async (nextBook: Book): Promise<boolean> => {
    if (onPersistBookOnly) {
      return onPersistBookOnly(nextBook);
    }
    return onSaveAll(nextBook, sortedChapters);
  };

  const buildLayoutSnapshot = (): BookPrintSpecSnapshot => ({
    trimSize: spec.trimSize || '14x21',
    paperType: spec.paperType || 'polen_soft_80',
    bleedMm: spec.bleedMm ?? 3,
    marginInsideMm: spec.marginInsideMm ?? 22,
    marginOutsideMm: spec.marginOutsideMm ?? 16,
    marginTopMm: spec.marginTopMm ?? 20,
    marginBottomMm: spec.marginBottomMm ?? 20,
    fontSizePt: spec.fontSizePt ?? 11,
    lineHeight: spec.lineHeight ?? 1.5,
    fontFamily,
    textAlign,
    firstLineIndentEm,
    paragraphSpacingPt,
    dropCap,
    showRunningHeader,
    showPageNumbers,
    chapterStartOdd,
    pageBgTone: pageTone,
    chapterHeadingStyle: resolveChapterHeadingStyle(spec),
  });

  const handleGenerateAndSavePdf = async () => {
    if (parsedResult) {
      onNotify(
        'Há um arquivo pendente de importação. Clique em "Salvar arquivo e livro" ou "Importar e diagramar tudo de uma vez" antes de gerar o PDF final.'
      );
      return;
    }
    if (sortedChapters.length === 0) {
      onNotify('Adicione ou importe ao menos um capítulo antes de gerar o PDF.');
      return;
    }
    setIsGeneratingPdf(true);
    try {
      const pdf = generateBookPdfBlob(book, sortedChapters);
      const report = evaluateIntegrityReport({
        audit: latestImportedDoc?.extractionAudit || null,
        originalPageCount: latestImportedDoc?.pageCount,
        importedChaptersCount: sortedChapters.length,
        importedChars: totalChars,
        importedWords: totalWords,
        engineInputChars: pdf.metrics.inputChars,
        engineInputWords: pdf.metrics.inputWords,
        renderedPagesCount: pdf.pageCount,
        renderedChars: pdf.metrics.renderedChars,
        renderedWords: pdf.metrics.renderedWords,
        trimLabel: `${trim.widthCm}×${trim.heightCm} cm`,
      });
      setLastPdfReport(report);

      if (report.status === 'blocked') {
        onNotify(
          `Aprovação bloqueada pelo controle de integridade: ${report.blockingReasons[0] || 'divergência crítica de conteúdo ou páginas.'}`
        );
        return;
      }

      const docId = createSafeId('pdf');
      let storage: BookDocumentRecord['storage'] = 'local';
      let cloudUrl: string | undefined;
      let cloudPublicId: string | undefined;
      let cloudResourceType: 'raw' | 'image' | 'video' | undefined;

      try {
        const uploadRes = await uploadBookFileToCloudinary({
          bookId: book.id,
          bookOwnerId: book.ownerId,
          docId,
          fileName: pdf.fileName,
          mimeType: 'application/pdf',
          kind: 'pdf_gerado',
          blob: pdf.blob,
        });
        if (uploadRes.uploaded) {
          storage = 'cloudinary';
          cloudUrl = uploadRes.uploaded.secureUrl;
          cloudPublicId = uploadRes.uploaded.publicId;
          cloudResourceType = uploadRes.uploaded.resourceType;
        }
      } catch (err) {
        onNotify(
          `PDF salvo localmente (nuvem indisponível: ${err instanceof Error ? err.message : 'erro de envio'}).`
        );
      }

      await saveLocalDocumentBlob(book.id, docId, pdf.fileName, 'application/pdf', pdf.blob);

      const newRecord: BookDocumentRecord = {
        id: docId,
        kind: 'pdf_gerado',
        name: pdf.fileName,
        format: 'PDF',
        mimeType: 'application/pdf',
        sizeBytes: pdf.sizeBytes,
        storage,
        ...(cloudUrl ? { url: cloudUrl } : {}),
        ...(cloudPublicId ? { cloudinaryPublicId: cloudPublicId } : {}),
        ...(cloudResourceType ? { cloudinaryResourceType: cloudResourceType } : {}),
        pageCount: pdf.pageCount,
        wordCount: totalWords,
        chapterCount: sortedChapters.length,
        createdAt: new Date().toISOString(),
        layoutSnapshot: buildLayoutSnapshot(),
      };

      const nextBook: Book = {
        ...book,
        printSpec: {
          ...book.printSpec,
          documents: [newRecord, ...documents].slice(0, 40),
        },
      };

      const saved = await persistBookRecord(nextBook);
      if (saved) {
        onChangeBook(nextBook);
        onNotify(
          `PDF "${pdf.fileName}" (${pdf.pageCount} pág.) gerado e salvo na biblioteca${
            storage === 'cloudinary' ? ' (Cloudinary + Firestore)' : ' (Local + Firestore)'
          }!`
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao gerar o PDF do livro.');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleSaveLayoutVersion = async () => {
    setIsSavingVersion(true);
    try {
      const docId = createSafeId('ver');
      const fontLabel =
        fontFamily === 'garamond'
          ? 'Garamond'
          : fontFamily === 'sans'
            ? 'Sans'
            : fontFamily === 'mono'
              ? 'Mono'
              : 'Georgia';
      const versionNumber = documents.filter((d) => d.kind === 'diagramacao').length + 1;
      const versionName = `Diagramação v${versionNumber} (${trim.widthCm}×${trim.heightCm} cm · ${fontLabel} ${spec.fontSizePt}pt)`;

      const newRecord: BookDocumentRecord = {
        id: docId,
        kind: 'diagramacao',
        name: versionName,
        format: 'LAYOUT',
        mimeType: 'application/json',
        sizeBytes: 0,
        storage: 'firestore',
        pageCount: estPages,
        wordCount: totalWords,
        chapterCount: sortedChapters.length,
        createdAt: new Date().toISOString(),
        layoutSnapshot: buildLayoutSnapshot(),
      };

      const nextBook: Book = {
        ...book,
        printSpec: {
          ...book.printSpec,
          documents: [newRecord, ...documents].slice(0, 40),
        },
      };
      const saved = await persistBookRecord(nextBook);
      if (saved) {
        onChangeBook(nextBook);
        onNotify(`Versão "${versionName}" salva na biblioteca!`);
      }
    } finally {
      setIsSavingVersion(false);
    }
  };

  const handleRestoreLayoutVersion = async (docItem: BookDocumentRecord) => {
    if (!docItem.layoutSnapshot) {
      onNotify('Esta versão não contém dados de diagramação restauráveis.');
      return;
    }
    const nextBook: Book = {
      ...book,
      printSpec: {
        ...book.printSpec,
        ...docItem.layoutSnapshot,
        documents,
      },
    };
    const saved = await persistBookRecord(nextBook);
    if (saved) {
      onChangeBook(nextBook);
      setPageIdx(0);
      onNotify(`Diagramação restaurada a partir de "${docItem.name}" (manuscrito preservado).`);
    }
  };

  const handleDownloadDocument = async (docItem: BookDocumentRecord) => {
    try {
      if (docItem.url && /^https:\/\//i.test(docItem.url)) {
        const anchor = document.createElement('a');
        anchor.href = docItem.url;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.download = docItem.name;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        onNotify(`Abrindo download de "${docItem.name}".`);
        return;
      }

      const localEntry = await getLocalDocumentBlob(book.id, docItem.id);
      if (!localEntry) {
        onNotify('Cópia local não encontrada neste navegador (pode ter sido salva em outro dispositivo).');
        return;
      }
      const url = URL.createObjectURL(localEntry.blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = docItem.name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      onNotify(`Download iniciado: "${docItem.name}".`);
    } catch {
      onNotify('Não foi possível baixar o arquivo.');
    }
  };

  const handleConfirmDeleteDocument = async () => {
    if (!pendingDeleteDoc) return;
    const target = pendingDeleteDoc;
    setIsDeletingDoc(true);
    try {
      // 1. Delete real asset in Cloudinary when stored there
      if (target.storage === 'cloudinary' && target.cloudinaryPublicId) {
        const cloudRes = await deleteBookFileFromCloudinary({
          publicId: target.cloudinaryPublicId,
          resourceType: target.cloudinaryResourceType || 'raw',
          bookOwnerId: book.ownerId,
        });
        if (!cloudRes.deleted && !cloudRes.unconfigured) {
          throw new Error('O Cloudinary não confirmou a exclusão do arquivo.');
        }
      }

      // 2. Delete local IndexedDB blob copy if present
      await deleteLocalDocumentBlob(book.id, target.id).catch(() => {});

      // 3. Remove reference from Firestore (original book & chapters stay 100% intact)
      const remainingDocs = documents.filter((d) => d.id !== target.id);
      const nextBook: Book = {
        ...book,
        printSpec: {
          ...book.printSpec,
          documents: remainingDocs,
        },
      };
      const saved = await persistBookRecord(nextBook);
      if (!saved) {
        throw new Error('Não foi possível atualizar a biblioteca no Firestore.');
      }
      onChangeBook(nextBook);
      setPendingDeleteDoc(null);
      onNotify(
        target.kind === 'pdf_gerado'
          ? `PDF "${target.name}" excluído com sucesso! O livro e o arquivo original permanecem intactos.`
          : target.kind === 'diagramacao'
            ? `Versão "${target.name}" excluída! O livro original permanece intacto.`
            : `Arquivo "${target.name}" removido da biblioteca (os capítulos já importados foram preservados).`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao excluir arquivo.');
    } finally {
      setIsDeletingDoc(false);
    }
  };

  const handleNormalizeAllExistingChapters = async () => {
    if (parsedResult) {
      await handleConfirmImportAndTypeset();
      return;
    }
    if (sortedChapters.length === 0) {
      onNotify('Não há capítulos para diagramar ainda.');
      return;
    }
    const nextChapters = sortedChapters.map((ch) => {
      const cleaned = normalizeManuscriptForTypesetting(ch.content, normOptions);
      return {
        ...ch,
        content: cleaned,
        wordCount: countWords(cleaned),
      };
    });
    const nextBook: Book = {
      ...book,
      wordCount: nextChapters.reduce((s, c) => s + c.wordCount, 0),
      chapterCount: nextChapters.length,
    };
    const ok = await onSaveAll(nextBook, nextChapters);
    if (ok) {
      onNotify('Formatação tipográfica aplicada em todos os capítulos (nenhum texto foi apagado).');
    }
  };

  const paperToneClass =
    pageTone === 'white'
      ? 'bg-white text-[#14181F]'
      : pageTone === 'sepia'
        ? 'bg-[#F6EFE2] text-[#2A2118]'
        : 'bg-[#FCFBF7] text-[#171A21]';

  const paperAspectRatio = `${trim.widthCm} / ${trim.heightCm}`;

  const renderPageSheet = (page: VirtualPage, side: 'left' | 'right' | 'single') => {
    const trimWidthPt = trim.widthCm * 28.3464567;
    const ptToCqi = (pt: number) => `${((pt / trimWidthPt) * 100).toFixed(3)}cqi`;
    const padTopCqi = ptToCqi((spec.marginTopMm || 20) * 2.83464567);
    const padBottomCqi = ptToCqi((spec.marginBottomMm || 20) * 2.83464567);
    const padInsideCqi = ptToCqi((spec.marginInsideMm || 20) * 2.83464567);
    const padOutsideCqi = ptToCqi((spec.marginOutsideMm || 16) * 2.83464567);
    const isEven = page.pageNumber % 2 === 0;
    const padLeft = side === 'right' ? padInsideCqi : side === 'left' ? padOutsideCqi : padInsideCqi;
    const padRight = side === 'left' ? padInsideCqi : side === 'right' ? padOutsideCqi : padOutsideCqi;

    return (
      <div
        key={`pv-${page.pageNumber}-${side}`}
        className={`relative w-full overflow-hidden border border-black/15 shadow-lg ${paperToneClass} ${
          side === 'left' ? 'rounded-l-sm border-r-black/25' : side === 'right' ? 'rounded-r-sm' : 'rounded-sm'
        }`}
        style={{
          aspectRatio: paperAspectRatio,
          fontFamily: getFontCss(fontFamily),
          containerType: 'inline-size',
        }}
      >
        {/* Subtle spine crease shadow in spread mode */}
        {side === 'left' && (
          <div className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-black/10 to-transparent" />
        )}
        {side === 'right' && (
          <div className="pointer-events-none absolute inset-y-0 left-0 w-7 bg-gradient-to-r from-black/10 to-transparent" />
        )}

        <div
          className="h-full w-full flex flex-col justify-between"
          style={{
            paddingTop: padTopCqi,
            paddingBottom: padBottomCqi,
            paddingLeft: padLeft,
            paddingRight: padRight,
          }}
        >
          {/* Running Header */}
          <div
            className="uppercase tracking-[0.14em] opacity-55 truncate shrink-0"
            style={{
              textAlign: isEven ? 'left' : 'right',
              fontSize: ptToCqi(7.5),
              height: ptToCqi(12),
              lineHeight: ptToCqi(12),
              marginBottom: ptToCqi(6),
            }}
          >
            {!page.isBlankEven && !page.isChapterFirst && showRunningHeader
              ? isEven
                ? book.authorName
                : book.title
              : ''}
          </div>

          {/* Printable Content */}
          <div className="flex-1 overflow-hidden">
            {page.isBlankEven ? (
              <div
                className="h-full flex items-center justify-center italic opacity-35 font-sans text-center"
                style={{ fontSize: ptToCqi(9) }}
              >
                (página em branco para abrir capítulo em página ímpar)
              </div>
            ) : (
              <div
                className="space-y-0"
                style={{
                  fontSize: ptToCqi(spec.fontSizePt || 11),
                  lineHeight: spec.lineHeight || 1.5,
                  textAlign,
                }}
              >
                {page.blocks.map((blk, i) => {
                  if (blk.kind === 'chapter_start') {
                    const chHeading = resolveChapterHeadingStyle(spec, blk.titleColor);
                    return (
                      <div
                        key={i}
                        style={{
                          paddingTop: ptToCqi(chHeading.spaceBeforePt),
                          paddingBottom: ptToCqi(chHeading.spaceAfterPt),
                          textAlign: chHeading.align,
                        }}
                      >
                        {chHeading.showKicker && (
                          <p
                            className="uppercase tracking-[0.18em] opacity-55 font-sans"
                            style={{
                              fontSize: ptToCqi(7.5),
                              lineHeight: 1.3,
                              marginBottom: ptToCqi(4),
                            }}
                          >
                            {blk.kicker}
                          </p>
                        )}
                        <h4
                          className="leading-tight"
                          style={{
                            color: chHeading.color,
                            fontFamily: getFontCss(chHeading.fontFamily),
                            fontWeight: chHeading.bold ? 700 : 400,
                            textTransform: chHeading.uppercase ? 'uppercase' : 'none',
                            fontSize: ptToCqi(chHeading.fontSizePt),
                            textWrap: 'balance',
                          }}
                        >
                          {blk.text}
                        </h4>
                        {chHeading.showDivider && (
                          <div
                            className="opacity-60"
                            style={{
                              width: ptToCqi(32),
                              height: ptToCqi(0.75),
                              marginTop: ptToCqi(8),
                              backgroundColor: chHeading.color,
                              marginLeft: chHeading.align === 'center' || chHeading.align === 'right' ? 'auto' : '0',
                              marginRight: chHeading.align === 'center' ? 'auto' : '0',
                            }}
                          />
                        )}
                      </div>
                    );
                  }
                  if (blk.kind === 'subheading') {
                    return (
                      <h5
                        key={i}
                        className="font-semibold text-left leading-snug"
                        style={{
                          color: headingStyle.bodyTextColor,
                          fontSize: ptToCqi(Math.max(spec.fontSizePt || 11, 10.5)),
                          paddingTop: ptToCqi(8),
                          paddingBottom: ptToCqi(4),
                        }}
                      >
                        {renderInlineFormatted(blk.text)}
                      </h5>
                    );
                  }
                  if (blk.kind === 'quote') {
                    return (
                      <blockquote
                        key={i}
                        className="italic opacity-80 border-l-2 border-current/30 text-left whitespace-pre-line"
                        style={{
                          paddingLeft: ptToCqi(8),
                          marginTop: ptToCqi(6),
                          marginBottom: ptToCqi(6),
                        }}
                      >
                        {renderInlineFormatted(blk.text)}
                      </blockquote>
                    );
                  }
                  const useDropCap =
                    dropCap &&
                    blk.isFirstParagraph &&
                    blk.text.length > 20 &&
                    /^[A-Za-zÀ-ÖØ-öø-ÿ0-9]/.test(blk.text);
                  return (
                    <p
                      key={i}
                      className="whitespace-pre-line"
                      style={{
                        color: headingStyle.bodyTextColor,
                        marginBottom: ptToCqi(paragraphSpacingPt),
                        textIndent: blk.isFirstParagraph ? '0' : `${firstLineIndentEm}em`,
                      }}
                    >
                      {useDropCap ? (
                        <>
                          <span className="float-left text-[2.8em] leading-[0.82] font-bold pr-1 pt-0.5">
                            {blk.text.charAt(0)}
                          </span>
                          {renderInlineFormatted(blk.text.slice(1))}
                        </>
                      ) : (
                        renderInlineFormatted(blk.text)
                      )}
                    </p>
                  );
                })}
              </div>
            )}
          </div>

          {/* Page Footer / Number */}
          <div
            className="opacity-60 font-sans tabular-nums shrink-0"
            style={{
              textAlign: isEven ? 'left' : 'right',
              fontSize: ptToCqi(8.5),
              height: ptToCqi(12),
              lineHeight: ptToCqi(12),
              paddingTop: ptToCqi(6),
            }}
          >
            {!page.isBlankEven && showPageNumbers ? page.pageNumber : ''}
          </div>
        </div>
      </div>
    );
  };

  const coverPreviewUrl = (book.cover.digitalImageUrl || book.cover.imageUrl || '').trim();
  useEffect(() => {
    setCoverImgError(false);
  }, [coverPreviewUrl]);
  const isbnCheck = book.isbn ? validateIsbn13(book.isbn) : null;
  const hasUploadedPdf =
    parsedResult?.formatLabel?.toUpperCase().includes('PDF') ||
    documents.some((d) => d.kind === 'importado' && d.format.toUpperCase().includes('PDF'));

  const handleSaveDraftAction = async () => {
    if (parsedResult) {
      await handleConfirmImportAndTypeset();
      return;
    }
    await onSaveAll(book, sortedChapters);
  };

  const handleSaveAndContinueAction = async () => {
    let ok = true;
    if (parsedResult) {
      ok = await handleConfirmImportAndTypeset();
    } else {
      ok = await onSaveAll(book, sortedChapters);
    }
    if (ok && onGoToStep) {
      onGoToStep(4);
    }
  };

  return (
    <div className="space-y-4">
      {/* KDP-style stacked horizontal cards (2-col left label / right controls) */}

      {/* CARD 1: MANUSCRITO (Upload + Integrity + Staging + DRM) */}
      <section className="bg-surface border border-hairline rounded-xl p-5 sm:p-6">
        <div className="grid md:grid-cols-[200px_1fr] lg:grid-cols-[220px_1fr] gap-5 md:gap-8 items-start">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-ink">Manuscrito</h2>
            <p className="text-xs text-ink-muted leading-relaxed">
              Conteúdo interno do livro, capítulos detectados e proteção DRM.
            </p>
          </div>

          <div className="min-w-0 space-y-5">
            <div className="space-y-2 text-sm text-ink/90 leading-relaxed">
              <p>
                Faça o upload do seu manuscrito (o conteúdo interno do seu livro). Recomendamos{' '}
                <strong className="text-ink">DOCX, EPUB ou PDF otimizado</strong> — aceitamos também ODT, RTF, FB2, HTML, Markdown e TXT (até 40 MB).
              </p>
              <p className="text-xs text-ink-muted">
                As cores originais dos títulos dos capítulos, alinhamento e texto completo são preservados automaticamente na importação e na exportação.
              </p>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-ink/90 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoSplitChapters}
                onChange={(e) => setAutoSplitChapters(e.target.checked)}
                className="accent-accent w-4 h-4 cursor-pointer"
              />
              Detectar capítulos automaticamente ao importar
            </label>

            {/* Upload action + drag & drop zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`rounded-lg border border-dashed p-5 transition-colors ${
                isDragging
                  ? 'border-accent bg-accent-soft'
                  : 'border-hairline bg-paper hover:border-accent/60'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept={FILE_INPUT_ACCEPT}
                onChange={handleInputChange}
                className="hidden"
              />
              {isParsing ? (
                <div className="space-y-2.5 max-w-md">
                  <div className="flex items-center gap-2 text-sm font-medium text-ink">
                    <Loader2 className="w-4 h-4 animate-spin text-accent shrink-0" />
                    <span>
                      {parseProgress
                        ? `${parseProgress.phase}: página ${parseProgress.current} de ${parseProgress.total} (${Math.round((parseProgress.current / Math.max(1, parseProgress.total)) * 100)}%)`
                        : 'Fazendo upload e lendo capítulos…'}
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-valuenow={
                      parseProgress && parseProgress.total > 0
                        ? Math.min(100, Math.round((parseProgress.current / parseProgress.total) * 100))
                        : 0
                    }
                    className="w-full h-2 rounded-full bg-subtle overflow-hidden"
                  >
                    <div
                      className="h-full bg-accent transition-all duration-150"
                      style={{
                        width: `${
                          parseProgress && parseProgress.total > 0
                            ? Math.min(100, Math.round((parseProgress.current / parseProgress.total) * 100))
                            : 25
                        }%`,
                      }}
                    />
                  </div>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-4 h-4" />
                    Fazer upload do manuscrito
                  </button>
                  <p className="text-xs text-ink-muted leading-relaxed">
                    Ou arraste o arquivo aqui · DOCX · PDF · EPUB · ODT · RTF · FB2 · HTML · MD · TXT
                  </p>
                </div>
              )}
            </div>

            {hasUploadedPdf && !parsedResult && !isParsing && (
              <div className="rounded-lg border border-hairline bg-paper px-3.5 py-2.5 text-xs text-ink-muted flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-accent shrink-0 mt-0.5" />
                <span>
                  Arquivo PDF processado com leitura integral de páginas e preservação de cores dos capítulos. Confira o resultado no{' '}
                  <strong className="text-ink">Pré-visualizador online</strong> abaixo antes de exportar.
                </span>
              </div>
            )}

            {parseError && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-lg border border-danger/40 bg-danger-soft text-sm text-danger">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{parseError}</span>
              </div>
            )}

            {/* Parsed manuscript staging & 1-click import */}
            {parsedResult && (
              <div className="rounded-lg border border-accent/40 bg-paper p-4 sm:p-5 space-y-4">
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-3 pb-3 border-b border-hairline">
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      Ainda não salvo no livro — clique em &ldquo;Importar e diagramar tudo de uma vez&rdquo; para gravar
                    </p>
                    <p className="text-sm font-semibold text-ink break-words">
                      {parsedResult.fileName}{' '}
                      <span className="font-normal text-ink-muted">
                        · {parsedResult.formatLabel} · {formatBytes(parsedResult.fileSizeBytes)}
                        {parsedResult.pageCountHint ? ` · ${parsedResult.pageCountHint} pág. originais` : ''}
                      </span>
                    </p>
                    <p className="text-xs text-ink-muted tabular-nums">
                      {parsedResult.chapters.filter((c) => c.selected).length} de {parsedResult.chapters.length} capítulo(s) selecionado(s) ·{' '}
                      <strong className="text-ink">{parsedResult.totalWords.toLocaleString('pt-BR')}</strong> palavras
                      {parsedResult.detectedTitle ? ` · Título: "${parsedResult.detectedTitle}"` : ''}
                      {parsedResult.detectedAuthor ? ` · Autor: "${parsedResult.detectedAuthor}"` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setParsedResult(null)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-danger hover:bg-danger-soft rounded-lg cursor-pointer self-start shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Descartar
                  </button>
                </div>

                {stagingIntegrityReport && (
                  <div
                    className={`rounded-lg border p-3.5 space-y-2 text-xs ${
                      stagingIntegrityReport.status === 'blocked'
                        ? 'border-danger/50 bg-danger-soft/40 text-danger'
                        : stagingIntegrityReport.status === 'warning'
                          ? 'border-amber-500/45 bg-amber-500/10 text-amber-300'
                          : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                    }`}
                  >
                    <p className="font-semibold flex items-center gap-1.5">
                      {stagingIntegrityReport.status === 'ok' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      Relatório de integridade da extração:{' '}
                      {stagingIntegrityReport.status === 'blocked'
                        ? 'Bloqueado (perda de conteúdo/páginas detectada)'
                        : stagingIntegrityReport.status === 'warning'
                          ? 'Atenção (verifique os detalhes abaixo)'
                          : 'Íntegro (100% do texto extraído)'}
                    </p>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1.5 text-ink/90 pt-1 border-t border-hairline/60">
                      {stagingIntegrityReport.checks.map((ck) => (
                        <div key={ck.label} className="min-w-0">
                          <p className="text-[11px] text-ink-muted">{ck.label}</p>
                          <p className="font-mono text-xs font-semibold text-ink tabular-nums">{ck.value}</p>
                          {ck.detail && <p className="text-[10px] text-ink-muted">{ck.detail}</p>}
                        </div>
                      ))}
                    </div>
                    {stagingIntegrityReport.blockingReasons.map((r, i) => (
                      <p key={`b-${i}`} className="text-[11px] font-medium">
                        • {r}
                      </p>
                    ))}
                  </div>
                )}

                {parsedResult.warnings.length > 0 && (
                  <div className="space-y-1">
                    {parsedResult.warnings.map((w, idx) => (
                      <p key={idx} className="text-xs text-amber-400 flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        {w}
                      </p>
                    ))}
                  </div>
                )}

                {(parsedResult.detectedHeadingColor ||
                  parsedResult.detectedHeadingHasMixedColors ||
                  parsedResult.detectedHeadingAlign ||
                  parsedResult.detectedBodyTextColor) && (
                  <div className="flex flex-wrap items-center gap-2.5 text-xs text-ink py-1">
                    {parsedResult.detectedHeadingColor && !parsedResult.detectedHeadingHasMixedColors && (
                      <span
                        className="w-3.5 h-3.5 rounded-sm border border-hairline shrink-0"
                        style={{ backgroundColor: parsedResult.detectedHeadingColor }}
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      <strong>Formatação original preservada ({parsedResult.formatLabel}):</strong>{' '}
                      {parsedResult.detectedHeadingHasMixedColors ? (
                        'cores individuais mantidas por capítulo'
                      ) : parsedResult.detectedHeadingColor ? (
                        <>
                          títulos em <strong className="font-mono">{parsedResult.detectedHeadingColor}</strong>
                          {parsedResult.detectedHeadingColorCount
                            ? ` (${parsedResult.detectedHeadingColorCount})`
                            : ''}
                        </>
                      ) : (
                        'títulos na cor original do arquivo'
                      )}
                      {' · '}
                      {parsedResult.detectedHeadingUppercase ? 'MAIÚSCULAS originais' : 'caixa original'}
                      {parsedResult.detectedHeadingAlign
                        ? ` · ${
                            parsedResult.detectedHeadingAlign === 'center'
                              ? 'centralizados'
                              : parsedResult.detectedHeadingAlign === 'right'
                                ? 'à direita'
                                : 'à esquerda'
                          }`
                        : ''}
                      {parsedResult.detectedBodyTextColor ? (
                        <>
                          {' · '}corpo em <strong className="font-mono">{parsedResult.detectedBodyTextColor}</strong>
                        </>
                      ) : null}
                    </span>
                  </div>
                )}

                {/* Detected chapters list */}
                <div className="max-h-[260px] overflow-y-auto divide-y divide-hairline border-y border-hairline">
                  {parsedResult.chapters.map((ch, idx) => {
                    const isSampleChecked =
                      typeof ch.isSample === 'boolean'
                        ? ch.isSample
                        : importMode === 'replace' && idx === 0;
                    return (
                    <div key={ch.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={ch.selected}
                        onChange={(e) => updateParsedChapter(ch.id, { selected: e.target.checked })}
                        className="accent-accent w-4 h-4 shrink-0 cursor-pointer"
                        aria-label={`Incluir ${ch.title}`}
                      />
                      {ch.titleColor && (
                        <span
                          title={`Cor original preservada: ${ch.titleColor}`}
                          className="w-3 h-3 rounded-full border border-hairline shrink-0"
                          style={{ backgroundColor: ch.titleColor }}
                        />
                      )}
                      <input
                        type="text"
                        value={ch.title}
                        maxLength={180}
                        onChange={(e) => updateParsedChapter(ch.id, { title: e.target.value })}
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-sm bg-surface border border-hairline rounded-md text-ink font-medium"
                        style={ch.titleColor ? { color: ch.titleColor } : undefined}
                      />
                      <select
                        value={ch.type}
                        onChange={(e) =>
                          updateParsedChapter(ch.id, { type: e.target.value as ChapterType })
                        }
                        className="px-2 py-1.5 text-xs bg-surface border border-hairline rounded-md text-ink"
                      >
                        {(Object.keys(CHAPTER_TYPE_LABEL) as ChapterType[]).map((t) => (
                          <option key={t} value={t}>
                            {CHAPTER_TYPE_LABEL[t]}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => updateParsedChapter(ch.id, { isSample: !isSampleChecked })}
                        className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md border shrink-0 cursor-pointer whitespace-nowrap transition-colors ${
                          isSampleChecked
                            ? 'bg-emerald-600/15 border-emerald-600/40 text-emerald-700 dark:text-emerald-300'
                            : 'bg-surface border-hairline text-ink-muted hover:text-ink'
                        }`}
                        title="Liberar este capítulo grátis na prévia (leitura e áudio)"
                      >
                        {isSampleChecked ? 'Liberado' : 'Liberar'}
                      </button>
                      <span className="text-[11px] font-mono tabular-nums text-ink-muted shrink-0 w-20 text-right">
                        {ch.wordCount.toLocaleString('pt-BR')} pal.
                      </span>
                    </div>
                    );
                  })}
                </div>

                {/* Import options + confirm */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-1">
                  <div className="flex flex-wrap gap-4 text-xs text-ink/85">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={importMode === 'replace'}
                        onChange={(e) => setImportMode(e.target.checked ? 'replace' : 'append')}
                        className="accent-accent w-4 h-4 cursor-pointer"
                      />
                      <span>
                        Substituir capítulos atuais{' '}
                        <span className="text-ink-muted">(desmarcado = adiciona ao final)</span>
                      </span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoFormatOnImport}
                        onChange={(e) => setAutoFormatOnImport(e.target.checked)}
                        className="accent-accent cursor-pointer"
                      />
                      Alterar aspas e espaçamento ao importar (opcional)
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={applyDetectedMeta}
                        onChange={(e) => setApplyDetectedMeta(e.target.checked)}
                        className="accent-accent cursor-pointer"
                      />
                      Usar título/autor se vazios
                    </label>
                  </div>

                  <button
                    type="button"
                    disabled={isImporting}
                    onClick={() => void handleConfirmImportAndTypeset()}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    {isImporting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Importando e diagramando…
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        Importar e diagramar tudo de uma vez
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* KDP-style DRM block */}
            <div className="pt-4 border-t border-hairline space-y-2.5">
              <p className="text-sm text-ink">
                O Gerenciamento de Direitos Digitais (DRM) protege os direitos autorais e limita o acesso ou compartilhamento não autorizado do conteúdo.
              </p>
              <p className="text-xs font-semibold text-ink">
                Você gostaria de aplicar o Gerenciamento de direitos digitais (DRM) aos seus arquivos?
              </p>
              <fieldset className="space-y-2 text-sm text-ink/90">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="radio"
                    name={`drm-${book.id}`}
                    checked={spec.drmEnabled === true}
                    onChange={() => updatePrintSpec({ drmEnabled: true })}
                    className="mt-1 accent-accent cursor-pointer"
                  />
                  <span>Sim, aplique o Gerenciamento de Direitos Digitais</span>
                </label>
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="radio"
                    name={`drm-${book.id}`}
                    checked={spec.drmEnabled !== true}
                    onChange={() => updatePrintSpec({ drmEnabled: false })}
                    className="mt-1 accent-accent cursor-pointer"
                  />
                  <span>
                    Não, não aplique o Gerenciamento de direitos digitais e permita que os clientes que comprarem este livro o baixem como PDF ou arquivo EPUB
                  </span>
                </label>
              </fieldset>
            </div>
          </div>
        </div>
      </section>

      {/* CARD 2: CAPA DO LIVRO (KDP thumbnail + shortcut to Cover Creator step 5) */}
      <section className="bg-surface border border-hairline rounded-xl p-5 sm:p-6">
        <div className="grid md:grid-cols-[200px_1fr] lg:grid-cols-[220px_1fr] gap-5 md:gap-8 items-start">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-ink">Capa do livro</h3>
            <p className="text-xs text-ink-muted leading-relaxed">
              Miniatura e acesso rápido ao Criador de capas.
            </p>
          </div>

          <div className="min-w-0 space-y-4">
            <p className="text-sm text-ink/90">
              Faça o upload de uma capa para seu livro ou abra o Criador de capas da plataforma para configurar frente, lombada, contracapa e código de barras.
            </p>
            <div className="flex items-center gap-5">
              <div className="w-20 h-[120px] shrink-0 rounded-md border border-hairline bg-paper overflow-hidden flex items-center justify-center">
                {coverPreviewUrl && !coverImgError ? (
                  <img
                    src={coverPreviewUrl}
                    alt={`Capa de ${book.title || 'livro'}`}
                    referrerPolicy="no-referrer"
                    onError={() => setCoverImgError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-[11px] text-ink-muted text-center px-2 leading-tight">
                    Nenhuma capa enviada
                  </span>
                )}
              </div>
              <div className="space-y-2 min-w-0">
                <p className="text-sm font-medium text-ink">
                  {coverPreviewUrl && !coverImgError
                    ? 'Capa configurada para este livro'
                    : 'Nenhuma capa personalizada enviada ainda'}
                </p>
                <p className="text-xs text-ink-muted">
                  Recomendado: 1.600 × 2.560 px (mínimo 1.000 px de altura · proporção editorial).
                </p>
                <div className="flex flex-wrap gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (onGoToStep) {
                        onGoToStep(5);
                      } else {
                        onNotify('Abra a etapa 5 (Capa e Editora) no topo para editar a capa.');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap"
                  >
                    {coverPreviewUrl && !coverImgError
                      ? 'Editar capa e lombada'
                      : 'Iniciar o Criador de capas'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* CARD 3: CONTEÚDO GERADO POR IA */}
      <section className="bg-surface border border-hairline rounded-xl p-5 sm:p-6">
        <div className="grid md:grid-cols-[200px_1fr] lg:grid-cols-[220px_1fr] gap-5 md:gap-8 items-start">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-ink">Conteúdo gerado por IA</h3>
            <p className="text-xs text-ink-muted leading-relaxed">
              Declaração opcional de transparência editorial.
            </p>
          </div>

          <div className="min-w-0 space-y-3">
            <p className="text-sm font-medium text-ink">
              Você usou ferramentas de IA para criar textos, imagens e/ou traduções em seu livro?
            </p>
            <fieldset className="flex flex-wrap gap-6 text-sm text-ink/90">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name={`ai-gen-${book.id}`}
                  checked={spec.aiGeneratedContent !== 'sim'}
                  onChange={() => updatePrintSpec({ aiGeneratedContent: 'nao' })}
                  className="accent-accent cursor-pointer"
                />
                Não
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name={`ai-gen-${book.id}`}
                  checked={spec.aiGeneratedContent === 'sim'}
                  onChange={() => updatePrintSpec({ aiGeneratedContent: 'sim' })}
                  className="accent-accent cursor-pointer"
                />
                Sim
              </label>
            </fieldset>
            {spec.aiGeneratedContent === 'sim' && (
              <label className="block space-y-1 pt-1 max-w-xl">
                <span className="text-xs font-medium text-ink-muted">
                  Quais seções ou ferramentas foram usadas? (opcional)
                </span>
                <input
                  type="text"
                  maxLength={300}
                  value={spec.aiContentNotes || ''}
                  onChange={(e) => updatePrintSpec({ aiContentNotes: e.target.value })}
                  placeholder="Ex.: revisão ortográfica, ilustração de capa..."
                  className="w-full px-3 py-2 text-sm bg-paper border border-hairline rounded-lg text-ink"
                />
              </label>
            )}
          </div>
        </div>
      </section>

      {/* CARD 4: PRÉ-VISUALIZAÇÃO DO EBOOK E DIAGRAMAÇÃO (All-in-one typeset engine) */}
      <section className="bg-surface border border-hairline rounded-xl p-5 sm:p-6">
        <div className="grid md:grid-cols-[200px_1fr] lg:grid-cols-[220px_1fr] gap-5 md:gap-8 items-start">
          <div className="space-y-1.5">
            <h3 className="text-base font-bold text-ink">Pré-visualização do eBook</h3>
            <p className="text-xs text-ink-muted font-mono tabular-nums leading-relaxed">
              {totalWords.toLocaleString('pt-BR')} palavras
              <br />~{estPages} pág. estimadas
              <br />
              {trim.widthCm}×{trim.heightCm} cm · lombada {spineMm} mm
            </p>
          </div>

          <div className="min-w-0 space-y-6">
            {/* KDP "Pré-visualizador online" top row */}
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-4 border-b border-hairline">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-ink">Pré-visualizador online</p>
                <p className="text-xs text-ink-muted">
                  Visualize e ajuste margens, fonte, cores dos capítulos e espaçamento em tempo real antes de gerar o PDF final.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isSavingVersion || isSaving}
                  onClick={() => void handleSaveLayoutVersion()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-hairline bg-paper hover:bg-subtle disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <History className="w-3.5 h-3.5" />
                  {isSavingVersion ? 'Salvando…' : 'Salvar versão'}
                </button>
                <button
                  type="button"
                  disabled={isSaving || isImporting}
                  onClick={() => void handleSaveDraftAction()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-hairline bg-paper hover:bg-subtle disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  {parsedResult ? 'Salvar arquivo e diagramação' : 'Salvar diagramação'}
                </button>
                <button
                  type="button"
                  disabled={isGeneratingPdf || sortedChapters.length === 0}
                  onClick={() => void handleGenerateAndSavePdf()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  {isGeneratingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileText className="w-3.5 h-3.5" />
                  )}
                  {isGeneratingPdf ? 'Gerando PDF…' : 'Gerar e salvar PDF'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (parsedResult) {
                      onNotify('Importe e salve o arquivo carregado antes de imprimir.');
                      return;
                    }
                    if (liveIntegrityReport.status === 'blocked') {
                      onNotify(
                        `Impressão bloqueada pelo relatório de integridade: ${liveIntegrityReport.blockingReasons[0]}`
                      );
                      return;
                    }
                    exportPrintReadyPdfFile(book, sortedChapters);
                    onNotify('Miolo diagramado aberto para imprimir ou salvar como PDF.');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-accent/40 text-accent bg-accent-soft hover:bg-accent-soft/80 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimir gráfica
                </button>
              </div>
            </div>

            {/* Integrity Validation Panel (flat hairline style) */}
            {(() => {
              const activeReport = lastPdfReport || liveIntegrityReport;
              return (
                <div
                  className={`rounded-lg border p-3.5 space-y-2.5 ${
                    activeReport.status === 'blocked'
                      ? 'border-danger/50 bg-danger-soft/30'
                      : activeReport.status === 'warning'
                        ? 'border-amber-500/45 bg-amber-500/10'
                        : 'border-emerald-500/30 bg-emerald-500/5'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p
                      className={`text-xs font-semibold flex items-center gap-1.5 ${
                        activeReport.status === 'blocked'
                          ? 'text-danger'
                          : activeReport.status === 'warning'
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                      }`}
                    >
                      {activeReport.status === 'ok' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                      )}
                      Validação de integridade ({trim.widthCm}×{trim.heightCm} cm):{' '}
                      {activeReport.status === 'blocked'
                        ? 'Aprovação bloqueada — conteúdo ou páginas ausentes'
                        : activeReport.status === 'warning'
                          ? 'Conferência recomendada'
                          : 'Integral — sem perda de texto'}
                    </p>
                    <span className="text-[11px] font-mono tabular-nums text-ink-muted">
                      Prévia real: {previewPages.length} pág. · {totalWords.toLocaleString('pt-BR')} palavras
                    </span>
                  </div>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-hairline/60">
                    {activeReport.checks.map((ck) => (
                      <div key={ck.label} className="min-w-0">
                        <p className="text-[10px] text-ink-muted truncate">{ck.label}</p>
                        <p
                          className={`text-xs font-mono font-semibold tabular-nums ${
                            ck.status === 'blocked'
                              ? 'text-danger'
                              : ck.status === 'warning'
                                ? 'text-amber-300'
                                : 'text-ink'
                          }`}
                        >
                          {ck.value}
                        </p>
                        {ck.detail && (
                          <p className="text-[10px] text-ink-muted leading-snug mt-0.5">{ck.detail}</p>
                        )}
                      </div>
                    ))}
                  </div>
                  {activeReport.blockingReasons.length > 0 && (
                    <div className="space-y-1 text-xs text-danger">
                      {activeReport.blockingReasons.map((r, i) => (
                        <p key={`br-${i}`}>• {r}</p>
                      ))}
                    </div>
                  )}
                  {activeReport.warnings.length > 0 && (
                    <div className="space-y-1 text-xs text-amber-300">
                      {activeReport.warnings.map((w, i) => (
                        <p key={`wr-${i}`}>• {w}</p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Quick 1-click presets by genre */}
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-ink">
                Modelos prontos por gênero ({TYPESET_PRESETS.length} opções)
              </p>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {TYPESET_PRESETS.map((preset) => {
                  const isSelected = activePresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        updatePrintSpec(preset.spec);
                        setActivePresetId(preset.id);
                        setPageIdx(0);
                        onNotify(`Modelo "${preset.label}" aplicado na prévia!`);
                      }}
                      className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer space-y-0.5 ${
                        isSelected
                          ? 'border-accent bg-accent-soft'
                          : 'border-hairline bg-paper hover:border-accent'
                      }`}
                    >
                      <p className="text-xs font-semibold text-ink truncate">{preset.label}</p>
                      <p className="text-[11px] text-ink-muted leading-snug">{preset.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Controls + Live Paginated Book Spread */}
            <div className="grid xl:grid-cols-[310px_1fr] gap-6 items-start pt-4 border-t border-hairline">
              {/* Controls Column (flat, clean hairline separators) */}
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1 col-span-2">
                    <span className="text-xs font-medium text-ink-muted">Tamanho da página</span>
                    <select
                      value={spec.trimSize}
                      onChange={(e) => {
                        updatePrintSpec({ trimSize: e.target.value as TrimSize });
                        setPageIdx(0);
                      }}
                      className="w-full px-3 py-2 text-xs bg-paper border border-hairline rounded-lg text-ink"
                    >
                      {(Object.keys(TRIM_SIZE_META) as TrimSize[]).map((key) => (
                        <option key={key} value={key}>
                          {TRIM_SIZE_META[key].label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1 col-span-2">
                    <span className="text-xs font-medium text-ink-muted">Papel (cálculo de lombada)</span>
                    <select
                      value={spec.paperType}
                      onChange={(e) => updatePrintSpec({ paperType: e.target.value as PaperType })}
                      className="w-full px-3 py-2 text-xs bg-paper border border-hairline rounded-lg text-ink"
                    >
                      {(Object.keys(PAPER_META) as PaperType[]).map((key) => (
                        <option key={key} value={key}>
                          {PAPER_META[key].label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-ink-muted">Fonte do miolo</span>
                    <select
                      value={fontFamily}
                      onChange={(e) =>
                        updatePrintSpec({ fontFamily: e.target.value as InteriorFontFamily })
                      }
                      className="w-full px-2.5 py-2 text-xs bg-paper border border-hairline rounded-lg text-ink"
                    >
                      <option value="serif">Georgia Clássica</option>
                      <option value="garamond">Garamond Editorial</option>
                      <option value="sans">Sans Moderna</option>
                      <option value="mono">Monoespaçada</option>
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-ink-muted">Tom da página</span>
                    <select
                      value={pageTone}
                      onChange={(e) =>
                        updatePrintSpec({ pageBgTone: e.target.value as InteriorPageTone })
                      }
                      className="w-full px-2.5 py-2 text-xs bg-paper border border-hairline rounded-lg text-ink"
                    >
                      <option value="cream">Creme (Pólen)</option>
                      <option value="white">Branco (Offset)</option>
                      <option value="sepia">Sépia Editorial</option>
                    </select>
                  </label>
                </div>

                {/* Sliders */}
                <div className="space-y-3 pt-3 border-t border-hairline">
                  <label className="block space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-ink-muted">Tamanho da fonte</span>
                      <span className="font-mono tabular-nums text-ink">{spec.fontSizePt} pt</span>
                    </div>
                    <input
                      type="range"
                      min={8.5}
                      max={14}
                      step={0.5}
                      value={spec.fontSizePt}
                      onChange={(e) => updatePrintSpec({ fontSizePt: Number(e.target.value) })}
                      className="w-full accent-accent"
                    />
                  </label>

                  <label className="block space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-ink-muted">Entrelinha</span>
                      <span className="font-mono tabular-nums text-ink">{spec.lineHeight.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={1.15}
                      max={2.0}
                      step={0.05}
                      value={spec.lineHeight}
                      onChange={(e) => updatePrintSpec({ lineHeight: Number(e.target.value) })}
                      className="w-full accent-accent"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-ink-muted">Recuo 1ª linha</span>
                        <span className="font-mono tabular-nums text-ink">{firstLineIndentEm.toFixed(1)}em</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={2.5}
                        step={0.1}
                        value={firstLineIndentEm}
                        onChange={(e) => updatePrintSpec({ firstLineIndentEm: Number(e.target.value) })}
                        className="w-full accent-accent"
                      />
                    </label>

                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-ink-muted">Espaço parág.</span>
                        <span className="font-mono tabular-nums text-ink">{paragraphSpacingPt}pt</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={18}
                        step={1}
                        value={paragraphSpacingPt}
                        onChange={(e) => updatePrintSpec({ paragraphSpacingPt: Number(e.target.value) })}
                        className="w-full accent-accent"
                      />
                    </label>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => updatePrintSpec({ textAlign: 'justify' })}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                        textAlign === 'justify'
                          ? 'border-accent bg-accent-soft text-accent'
                          : 'border-hairline bg-paper text-ink-muted'
                      }`}
                    >
                      <AlignJustify className="w-3.5 h-3.5" />
                      Justificado
                    </button>
                    <button
                      type="button"
                      onClick={() => updatePrintSpec({ textAlign: 'left' })}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                        textAlign === 'left'
                          ? 'border-accent bg-accent-soft text-accent'
                          : 'border-hairline bg-paper text-ink-muted'
                      }`}
                    >
                      <AlignLeft className="w-3.5 h-3.5" />
                      À esquerda
                    </button>
                  </div>
                </div>

                {/* Mirrored Margins */}
                <div className="space-y-2 pt-3 border-t border-hairline">
                  <p className="text-xs font-semibold text-ink">Margens espelhadas (mm)</p>
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    {(
                      [
                        ['marginTopMm', 'Superior'],
                        ['marginBottomMm', 'Inferior'],
                        ['marginInsideMm', 'Interna (medianiz)'],
                        ['marginOutsideMm', 'Externa'],
                      ] as const
                    ).map(([field, label]) => (
                      <label key={field} className="block space-y-1">
                        <span className="text-[11px] text-ink-muted">{label}</span>
                        <input
                          type="number"
                          min={6}
                          max={40}
                          value={spec[field]}
                          onChange={(e) =>
                            updatePrintSpec({
                              [field]: Math.max(6, Math.min(40, Number(e.target.value) || 16)),
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-paper border border-hairline rounded-md text-ink"
                        />
                      </label>
                    ))}
                  </div>
                </div>

                {/* Editorial switches */}
                <div className="space-y-2 pt-3 border-t border-hairline text-xs text-ink/85">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dropCap}
                      onChange={(e) => updatePrintSpec({ dropCap: e.target.checked })}
                      className="accent-accent"
                    />
                    Capitular (letra inicial grande no capítulo)
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showRunningHeader}
                      onChange={(e) => updatePrintSpec({ showRunningHeader: e.target.checked })}
                      className="accent-accent"
                    />
                    Cabeçalho corrido (Autor / Título)
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showPageNumbers}
                      onChange={(e) => updatePrintSpec({ showPageNumbers: e.target.checked })}
                      className="accent-accent"
                    />
                    Numeração automática das páginas
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={chapterStartOdd}
                      onChange={(e) => updatePrintSpec({ chapterStartOdd: e.target.checked })}
                      className="accent-accent"
                    />
                    Iniciar cada capítulo em página ímpar
                  </label>
                </div>

                {/* Persistent PADRÃO DE TÍTULOS DOS CAPÍTULOS panel */}
                <div className="space-y-3 pt-3 border-t border-hairline">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-ink flex items-center gap-1.5">
                      <span
                        className="w-3 h-3 rounded-sm border border-hairline shrink-0"
                        style={{ backgroundColor: headingStyle.color }}
                      />
                      Padrão de títulos dos capítulos
                    </p>
                    {headingStyle.detectedFromPdf && (
                      <span className="text-[11px] text-accent font-medium">
                        Cor original
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-[auto_1fr] gap-2 items-center">
                    <input
                      type="color"
                      value={headingStyle.color}
                      aria-label="Cor dos títulos dos capítulos"
                      onChange={(e) =>
                        updateHeadingStyle({ color: normalizeHexColor(e.target.value, '#1E3A8A') })
                      }
                      className="w-9 h-8 rounded border border-hairline bg-paper cursor-pointer p-0.5"
                    />
                    <input
                      type="text"
                      value={headingStyle.color}
                      maxLength={7}
                      aria-label="Código hexadecimal da cor dos títulos"
                      onChange={(e) => {
                        const val = e.target.value.trim();
                        if (/^#[0-9a-fA-F]{6}$/.test(val)) {
                          updateHeadingStyle({ color: val.toUpperCase() });
                        }
                      }}
                      onBlur={(e) =>
                        updateHeadingStyle({
                          color: normalizeHexColor(e.target.value, DEFAULT_CHAPTER_HEADING_STYLE.color),
                        })
                      }
                      className="px-2.5 py-1.5 text-xs font-mono bg-paper border border-hairline rounded-md text-ink"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                    {(
                      [
                        ['center', 'Centralizado'],
                        ['left', 'Esquerda'],
                        ['right', 'Direita'],
                      ] as Array<[HeadingAlign, string]>
                    ).map(([alignVal, alignLabel]) => (
                      <button
                        key={alignVal}
                        type="button"
                        onClick={() => updateHeadingStyle({ align: alignVal })}
                        className={`py-1.5 rounded-md border font-medium cursor-pointer ${
                          headingStyle.align === alignVal
                            ? 'border-accent bg-accent-soft text-accent'
                            : 'border-hairline bg-paper text-ink-muted'
                        }`}
                      >
                        {alignLabel}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-ink-muted">Fonte do título</span>
                      <select
                        value={headingStyle.fontFamily}
                        onChange={(e) =>
                          updateHeadingStyle({ fontFamily: e.target.value as InteriorFontFamily })
                        }
                        className="w-full px-2 py-1.5 text-xs bg-paper border border-hairline rounded-md text-ink"
                      >
                        <option value="serif">Georgia Serifada</option>
                        <option value="garamond">Garamond Editorial</option>
                        <option value="sans">Sans Moderna</option>
                        <option value="mono">Monoespaçada</option>
                      </select>
                    </label>

                    <div className="flex flex-col justify-end gap-1.5 text-[11px]">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer text-ink/85">
                        <input
                          type="checkbox"
                          checked={headingStyle.bold}
                          onChange={(e) => updateHeadingStyle({ bold: e.target.checked })}
                          className="accent-accent"
                        />
                        Negrito
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer text-ink/85">
                        <input
                          type="checkbox"
                          checked={headingStyle.uppercase}
                          onChange={(e) => updateHeadingStyle({ uppercase: e.target.checked })}
                          className="accent-accent"
                        />
                        MAIÚSCULAS
                      </label>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-ink-muted">Tamanho do título</span>
                        <span className="font-mono tabular-nums text-ink">{headingStyle.fontSizePt} pt</span>
                      </div>
                      <input
                        type="range"
                        min={11}
                        max={28}
                        step={0.5}
                        value={headingStyle.fontSizePt}
                        onChange={(e) => updateHeadingStyle({ fontSizePt: Number(e.target.value) })}
                        className="w-full accent-accent"
                      />
                    </label>

                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="block space-y-1">
                        <div className="flex justify-between text-[10px]">
                          <span className="text-ink-muted">Espaço antes</span>
                          <span className="font-mono tabular-nums text-ink">{headingStyle.spaceBeforePt}pt</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={72}
                          step={2}
                          value={headingStyle.spaceBeforePt}
                          onChange={(e) => updateHeadingStyle({ spaceBeforePt: Number(e.target.value) })}
                          className="w-full accent-accent"
                        />
                      </label>
                      <label className="block space-y-1">
                        <div className="flex justify-between text-[10px]">
                          <span className="text-ink-muted">Espaço depois</span>
                          <span className="font-mono tabular-nums text-ink">{headingStyle.spaceAfterPt}pt</span>
                        </div>
                        <input
                          type="range"
                          min={4}
                          max={54}
                          step={2}
                          value={headingStyle.spaceAfterPt}
                          onChange={(e) => updateHeadingStyle({ spaceAfterPt: Number(e.target.value) })}
                          className="w-full accent-accent"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-[11px] text-ink-muted">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={headingStyle.showKicker}
                        onChange={(e) => updateHeadingStyle({ showKicker: e.target.checked })}
                        className="accent-accent"
                      />
                      Mostrar rótulo superior (CAPÍTULO)
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={headingStyle.showDivider}
                        onChange={(e) => updateHeadingStyle({ showDivider: e.target.checked })}
                        className="accent-accent"
                      />
                      Linha divisória na cor do título
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={headingStyle.applyToAll}
                        onChange={(e) => updateHeadingStyle({ applyToAll: e.target.checked })}
                        className="accent-accent"
                      />
                      Manter o mesmo padrão em todos os capítulos
                    </label>
                  </div>

                  <button
                    type="button"
                    disabled={isSaving || sortedChapters.length === 0}
                    onClick={() => void handleApplyHeadingStyleToAllChapters()}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold border border-accent/40 bg-accent-soft text-accent hover:bg-accent-soft/80 rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    Aplicar padrão a todos os capítulos
                  </button>
                  <p className="text-[10px] text-ink-muted">
                    O corpo do texto permanece na cor configurada ({headingStyle.bodyTextColor}). A cor dos títulos é salva no livro e exportada no PDF final.
                  </p>
                </div>

                {/* One-click cleanup & batch typeset */}
                <div className="space-y-2.5 pt-3 border-t border-hairline">
                  <p className="text-xs font-semibold text-ink flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-accent" />
                    Padronização automática de texto
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 text-[11px] text-ink-muted">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={normOptions.cleanSpaces}
                        onChange={(e) => setNormOptions((p) => ({ ...p, cleanSpaces: e.target.checked }))}
                        className="accent-accent"
                      />
                      Remover espaços duplos e sobras
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={normOptions.collapseBlankLines}
                        onChange={(e) =>
                          setNormOptions((p) => ({ ...p, collapseBlankLines: e.target.checked }))
                        }
                        className="accent-accent"
                      />
                      Unificar linhas em branco excessivas
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={normOptions.smartQuotes}
                        onChange={(e) => setNormOptions((p) => ({ ...p, smartQuotes: e.target.checked }))}
                        className="accent-accent"
                      />
                      Aspas tipográficas (“ ”)
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={normOptions.smartDashes}
                        onChange={(e) => setNormOptions((p) => ({ ...p, smartDashes: e.target.checked }))}
                        className="accent-accent"
                      />
                      Travessão em diálogos (— )
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={normOptions.smartEllipsis}
                        onChange={(e) => setNormOptions((p) => ({ ...p, smartEllipsis: e.target.checked }))}
                        className="accent-accent"
                      />
                      Reticências tipográficas (…)
                    </label>
                  </div>
                  <button
                    type="button"
                    disabled={isSaving || isImporting || (sortedChapters.length === 0 && !parsedResult)}
                    onClick={() => void handleNormalizeAllExistingChapters()}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold border border-hairline bg-paper hover:bg-subtle text-ink rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-accent" />
                    {parsedResult
                      ? 'Importar e aplicar tipografia'
                      : 'Aplicar formatação tipográfica'}
                  </button>
                </div>
              </div>

              {/* Live Paginated Preview Column */}
              <div className="space-y-3 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2 border-b border-hairline">
                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-paper border border-hairline">
                    <button
                      type="button"
                      onClick={() => setSpreadMode('spread')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                        spreadMode === 'spread'
                          ? 'bg-accent text-on-accent'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      Livro aberto
                    </button>
                    <button
                      type="button"
                      onClick={() => setSpreadMode('single')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                        spreadMode === 'single'
                          ? 'bg-accent text-on-accent'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5" />
                      Página única
                    </button>
                  </div>

                  <select
                    value={previewPages[Math.max(0, alignedStart)]?.chapterId || ''}
                    onChange={(e) => {
                      const targetIdx = previewPages.findIndex((p) => p.chapterId === e.target.value);
                      if (targetIdx >= 0) setPageIdx(targetIdx);
                    }}
                    aria-label="Ir para capítulo na prévia"
                    className="px-2.5 py-1.5 text-xs bg-paper border border-hairline rounded-md text-ink max-w-[200px]"
                  >
                    {sortedChapters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.title}
                      </option>
                    ))}
                  </select>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={spreadMode === 'spread' ? alignedStart < 0 : alignedStart <= 0}
                      onClick={() =>
                        setPageIdx(
                          spreadMode === 'spread'
                            ? alignedStart <= 1
                              ? 0
                              : alignedStart - 2
                            : Math.max(0, alignedStart - stepJump)
                        )
                      }
                      className="p-1.5 rounded-md border border-hairline bg-paper hover:bg-subtle disabled:opacity-35 cursor-pointer"
                      aria-label="Página anterior"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-xs font-mono tabular-nums text-ink-muted px-1">
                      {nonNullVisiblePages.length === 2
                        ? `${nonNullVisiblePages[0].pageNumber}–${nonNullVisiblePages[1].pageNumber}`
                        : `${nonNullVisiblePages[0]?.pageNumber ?? 1}`}{' '}
                      / {previewPages.length}
                    </span>
                    <button
                      type="button"
                      disabled={
                        spreadMode === 'spread'
                          ? alignedStart + 2 >= previewPages.length
                          : alignedStart + stepJump >= previewPages.length
                      }
                      onClick={() =>
                        setPageIdx(
                          Math.min(
                            previewPages.length - 1,
                            spreadMode === 'spread'
                              ? alignedStart < 0
                                ? 1
                                : alignedStart + 2
                              : alignedStart + stepJump
                          )
                        )
                      }
                      className="p-1.5 rounded-md border border-hairline bg-paper hover:bg-subtle disabled:opacity-35 cursor-pointer"
                      aria-label="Próxima página"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Book Spread Stage */}
                <div className="bg-paper border border-hairline rounded-lg p-3 sm:p-5 flex items-center justify-center min-h-[380px]">
                  {spreadMode === 'spread' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 w-full max-w-[780px] mx-auto">
                      {visiblePages.map((pg, idx) =>
                        pg ? (
                          renderPageSheet(pg, idx === 0 ? 'left' : 'right')
                        ) : (
                          <div
                            key={`pv-empty-${idx}`}
                            className="hidden sm:block w-full"
                            style={{ aspectRatio: paperAspectRatio }}
                            aria-hidden="true"
                          />
                        )
                      )}
                    </div>
                  ) : (
                    <div className="w-full max-w-[400px] mx-auto">
                      {nonNullVisiblePages[0] && renderPageSheet(nonNullVisiblePages[0], 'single')}
                    </div>
                  )}
                </div>

                {/* KDP "Opções de pré-visualização disponíveis para download" */}
                <div className="pt-3 border-t border-hairline space-y-2">
                  <p className="text-xs font-semibold text-ink">
                    Opções de pré-visualização disponíveis para download
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        exportPrintReadyHtmlDownload(book, sortedChapters);
                        onNotify('Miolo HTML diagramado baixado.');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-hairline bg-paper hover:bg-subtle rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Baixar miolo HTML
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        exportEbookHtml(book, sortedChapters);
                        onNotify('eBook HTML exportado.');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-hairline bg-paper hover:bg-subtle rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <FileCode className="w-3.5 h-3.5" />
                      Exportar eBook HTML
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* CARD 5: ISBN E EDITORA */}
      <section className="bg-surface border border-hairline rounded-xl p-5 sm:p-6">
        <div className="grid md:grid-cols-[200px_1fr] lg:grid-cols-[220px_1fr] gap-5 md:gap-8 items-start">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-ink">ISBN e editora</h3>
            <p className="text-xs text-ink-muted leading-relaxed">
              Sincronizado com a ficha editorial do livro.
            </p>
          </div>

          <div className="min-w-0 grid sm:grid-cols-2 gap-4 max-w-2xl">
            <label className="block space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-ink">
                  ISBN <span className="text-xs font-normal text-ink-muted">(Opcional)</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const generated = generateIsbn13(`${book.id}-${book.title}`);
                    onChangeBook({ ...book, isbn: generated });
                    onNotify(`ISBN-13 gerado: ${generated}`);
                  }}
                  className="text-xs font-medium text-accent hover:underline cursor-pointer whitespace-nowrap"
                >
                  Gerar ISBN-13
                </button>
              </div>
              <input
                type="text"
                maxLength={32}
                value={book.isbn}
                onChange={(e) => onChangeBook({ ...book, isbn: e.target.value })}
                placeholder="Ex.: 978-65-00000-00-0"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-paper border border-hairline rounded-lg text-ink"
              />
              {isbnCheck && (
                <p className={`text-[11px] ${isbnCheck.valid ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {isbnCheck.message}
                </p>
              )}
            </label>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">
                Autor / editora <span className="text-xs font-normal text-ink-muted">(Opcional)</span>
              </span>
              <input
                type="text"
                maxLength={120}
                value={book.publisher}
                onChange={(e) => onChangeBook({ ...book, publisher: e.target.value })}
                placeholder="Ex.: Edição do Autor"
                className="w-full px-3 py-2 text-sm bg-paper border border-hairline rounded-lg text-ink"
              />
            </label>
          </div>
        </div>
      </section>

      {/* CARD 6: RECURSOS DE ACESSIBILIDADE */}
      <section className="bg-surface border border-hairline rounded-xl p-5 sm:p-6">
        <div className="grid md:grid-cols-[200px_1fr] lg:grid-cols-[220px_1fr] gap-5 md:gap-8 items-start">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-ink">Recursos de acessibilidade</h3>
            <p className="text-xs text-ink-muted leading-relaxed">
              Descrição opcional das imagens para leitores digitais.
            </p>
          </div>

          <div className="min-w-0 space-y-2.5">
            <p className="text-sm font-medium text-ink">Suas imagens são acessíveis?</p>
            <fieldset className="space-y-2 text-sm text-ink/90">
              {(
                [
                  ['unknown', 'Não sei se minhas imagens informativas incluem texto alternativo e/ou descrição estendida.'],
                  ['not_readable', 'Nenhuma das imagens informativas inclui texto alternativo e/ou descrição estendida.'],
                  ['partially_readable', 'Algumas imagens informativas incluem texto alternativo e/ou descrição estendida.'],
                  ['readable', 'Todas as imagens informativas incluem texto alternativo e/ou descrição estendida.'],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="radio"
                    name={`acc-img-${book.id}`}
                    checked={(spec.accessibilityImages || 'unknown') === value}
                    onChange={() => updatePrintSpec({ accessibilityImages: value })}
                    className="mt-1 accent-accent cursor-pointer"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
          </div>
        </div>
      </section>

      {/* CARD 7: ARQUIVOS E VERSÕES (Cloudinary + Firestore Library) */}
      <section className="bg-surface border border-hairline rounded-xl p-5 sm:p-6">
        <div className="grid md:grid-cols-[200px_1fr] lg:grid-cols-[220px_1fr] gap-5 md:gap-8 items-start">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-ink">
              Arquivos e versões
            </h3>
            <p className="text-xs text-ink-muted tabular-nums">
              {documents.length} {documents.length === 1 ? 'registro salvo' : 'registros salvos'}
            </p>
          </div>

          <div className="min-w-0 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-ink-muted">
                Exclua individualmente qualquer PDF de teste, arquivo importado ou versão antiga. O livro original e seus capítulos permanecem intactos.
              </p>
              <div className="flex flex-wrap gap-1 p-0.5 rounded-lg bg-paper border border-hairline shrink-0">
                {(
                  [
                    ['todos', 'Todos'],
                    ['importado', 'Importados'],
                    ['pdf_gerado', 'PDFs'],
                    ['diagramacao', 'Versões'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setDocFilter(key)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                      docFilter === key
                        ? 'bg-accent text-on-accent'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {filteredDocuments.length === 0 ? (
              <div className="rounded-lg border border-dashed border-hairline bg-paper p-6 text-center space-y-1">
                <p className="text-sm font-medium text-ink">
                  Nenhum item nesta categoria ainda.
                </p>
                <p className="text-xs text-ink-muted">
                  Envie um manuscrito acima, clique em <strong>Gerar e salvar PDF</strong> ou em <strong>Salvar versão</strong> para gerenciá-los aqui.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-hairline border-y border-hairline">
                {filteredDocuments.map((docItem) => {
                  const kindLabel =
                    docItem.kind === 'pdf_gerado'
                      ? 'PDF gerado'
                      : docItem.kind === 'diagramacao'
                        ? 'Versão de diagramação'
                        : 'Arquivo importado';
                  const createdLabel = new Date(docItem.createdAt).toLocaleString('pt-BR', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  return (
                    <div
                      key={docItem.id}
                      className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-xs text-ink-muted flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-accent">{kindLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono inline-flex items-center gap-1">
                            {docItem.storage === 'cloudinary' ? (
                              <>
                                <Cloud className="w-3 h-3" /> Cloudinary + Firestore
                              </>
                            ) : docItem.storage === 'firestore' ? (
                              'Firestore'
                            ) : (
                              <>
                                <HardDrive className="w-3 h-3" /> Local + Firestore
                              </>
                            )}
                          </span>
                        </p>
                        <p className="text-sm font-semibold text-ink truncate">{docItem.name}</p>
                        <p className="text-xs text-ink-muted tabular-nums">
                          {docItem.format}
                          {docItem.sizeBytes > 0 ? ` · ${formatBytes(docItem.sizeBytes)}` : ''}
                          {docItem.pageCount ? ` · ${docItem.pageCount} pág.` : ''}
                          {docItem.chapterCount ? ` · ${docItem.chapterCount} cap.` : ''}
                          {docItem.wordCount ? ` · ${docItem.wordCount.toLocaleString('pt-BR')} pal.` : ''}
                          {` · ${createdLabel}`}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {docItem.kind === 'diagramacao' && docItem.layoutSnapshot && (
                          <button
                            type="button"
                            onClick={() => void handleRestoreLayoutVersion(docItem)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-hairline bg-paper hover:bg-subtle rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Restaurar
                          </button>
                        )}
                        {docItem.kind !== 'diagramacao' && (
                          <button
                            type="button"
                            onClick={() => void handleDownloadDocument(docItem)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-hairline bg-paper hover:bg-subtle rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Baixar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPendingDeleteDoc(docItem)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-danger border border-danger/35 bg-danger-soft hover:bg-danger-soft/80 rounded-lg cursor-pointer whitespace-nowrap"
                          aria-label={`Excluir ${docItem.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Excluir
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* KDP-style Bottom Action Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
        <button
          type="button"
          onClick={() => onGoToStep?.(2)}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium border border-hairline bg-surface hover:bg-subtle text-ink rounded-lg cursor-pointer whitespace-nowrap"
        >
          <ChevronLeft className="w-4 h-4" />
          Voltar para Formatos
        </button>

        <div className="flex flex-col sm:items-end gap-1.5">
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={isSaving || isImporting}
              onClick={() => void handleSaveDraftAction()}
              className="px-4 py-2.5 text-sm font-medium border border-hairline bg-surface hover:bg-subtle text-ink rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {isSaving || isImporting ? 'Salvando…' : 'Salvar como rascunho'}
            </button>
            <button
              type="button"
              disabled={isSaving || isImporting}
              onClick={() => void handleSaveAndContinueAction()}
              className="px-5 py-2.5 text-sm font-semibold bg-accent text-on-accent hover:bg-accent-hover rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              Salvar e continuar
            </button>
          </div>
          <p className="text-xs text-ink-muted">Próxima etapa: Áudio Narração</p>
        </div>
      </div>

      {/* Inline Delete Confirmation Modal (no window.confirm) */}
      {pendingDeleteDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-doc-title"
        >
          <div className="w-full max-w-md bg-surface border border-hairline rounded-xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h4 id="delete-doc-title" className="font-serif text-xl font-semibold text-ink">
                  Confirmar exclusão
                </h4>
                <p className="text-sm text-ink-muted break-words">
                  Deseja excluir permanentemente <strong className="text-ink">{pendingDeleteDoc.name}</strong>?
                </p>
              </div>
              <button
                type="button"
                disabled={isDeletingDoc}
                onClick={() => setPendingDeleteDoc(null)}
                className="p-1 text-ink-muted hover:text-ink cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-lg bg-paper border border-hairline text-xs text-ink-muted space-y-1">
              <p>
                {pendingDeleteDoc.storage === 'cloudinary'
                  ? 'O arquivo será removido do Cloudinary, do armazenamento local e do Firebase Firestore.'
                  : pendingDeleteDoc.storage === 'firestore'
                    ? 'A versão antiga será removida do Firebase Firestore.'
                    : 'O arquivo será removido do armazenamento local e do Firebase Firestore.'}
              </p>
              <p className="text-ink font-medium">
                {pendingDeleteDoc.kind === 'importado'
                  ? 'O texto já importado nos capítulos do livro continuará preservado.'
                  : 'O livro original, os capítulos e os arquivos importados permanecerão intactos.'}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isDeletingDoc}
                onClick={() => setPendingDeleteDoc(null)}
                className="px-4 py-2 text-xs font-medium border border-hairline bg-paper hover:bg-subtle rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isDeletingDoc}
                onClick={() => void handleConfirmDeleteDocument()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-danger text-white rounded-lg hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {isDeletingDoc ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Excluindo…
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    Excluir agora
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
