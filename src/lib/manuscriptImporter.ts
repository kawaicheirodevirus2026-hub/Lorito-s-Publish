import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ChapterType,
  FIELD_LIMITS,
  HeadingKind,
  InteriorFontFamily,
  PdfExtractionAudit,
  countWords,
  normalizeHexColor,
} from '../types/publishing';
import {
  BARE_CHAPTER_WORD_RE,
  CHAPTER_NUMBER_ONLY_RE,
  EXPLICIT_CHAPTER_RE,
  EXPLICIT_PART_RE,
  EXPLICIT_SPECIAL_SECTION_RE,
  NUMBERED_CHAPTER_TITLE_RE,
  PROSE_VERB_AFTER_CHAPTER_RE,
  PdfLineInfo,
  classifyPdfLine,
  collapseLetterSpacedHeading,
  extractTextColorRunsFromOps,
  isDistinctChromaticHex,
  isEditorialBlueHex,
  isExplicitHeadingText,
  isNeutralDarkHex,
  normalizeHeadingCandidate,
  pickDominantHeadingColor,
} from './pdfColorExtractor';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type { PdfExtractionAudit };

export interface ParseProgressInfo {
  phase: string;
  current: number;
  total: number;
}

export interface ParsedChapterDraft {
  id: string;
  title: string;
  type: ChapterType;
  content: string;
  wordCount: number;
  selected: boolean;
  isSample?: boolean;
  titleColor?: string;
  headingKind?: HeadingKind;
}

export interface ParsedManuscriptResult {
  fileName: string;
  fileSizeBytes: number;
  formatLabel: string;
  extension: string;
  detectedTitle?: string;
  detectedAuthor?: string;
  detectedSynopsis?: string;
  detectedHeadingColor?: string;
  detectedHeadingColorCount?: number;
  detectedHeadingHasMixedColors?: boolean;
  detectedHeadingAlign?: 'center' | 'left' | 'right';
  detectedHeadingBold?: boolean;
  detectedHeadingUppercase?: boolean;
  detectedHeadingFontFamily?: InteriorFontFamily;
  detectedHeadingFontSizePt?: number;
  detectedBodyTextColor?: string;
  detectedBodyFontFamily?: InteriorFontFamily;
  detectedBodyFontSizePt?: number;
  detectedBodyTextAlign?: 'left' | 'justify';
  pageCountHint?: number;
  extractedChars?: number;
  extractedWords?: number;
  extractionAudit?: PdfExtractionAudit;
  chapters: ParsedChapterDraft[];
  totalWords: number;
  warnings: string[];
}

export interface TypesetNormalizeOptions {
  cleanSpaces: boolean;
  collapseBlankLines: boolean;
  smartQuotes: boolean;
  smartDashes: boolean;
  smartEllipsis: boolean;
}

export const SUPPORTED_BOOK_EXTENSIONS = [
  'docx',
  'pdf',
  'epub',
  'odt',
  'rtf',
  'txt',
  'md',
  'markdown',
  'html',
  'htm',
  'fb2',
] as const;

export const FILE_INPUT_ACCEPT =
  '.docx,.pdf,.epub,.odt,.rtf,.txt,.md,.markdown,.html,.htm,.fb2,application/pdf,application/epub+zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.oasis.opendocument.text,application/rtf,text/plain,text/markdown,text/html';

let uidSeq = 0;
function makeDraftId(): string {
  uidSeq += 1;
  return `imp_${Date.now().toString(36)}_${uidSeq}`;
}

export function normalizeTextBasic(raw: string): string {
  return (raw || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function rejoinLineBreakHyphens(text: string): string {
  return (text || '').replace(
    /([a-zà-öø-ÿ]+)-\n([a-zà-öø-ÿ]+)/gi,
    (_full, before: string, after: string) => {
      const a = after.toLowerCase();
      const b = before.toLowerCase();

      // Always keep enclitic "-lhe" / "-lhes" on real words (length >= 3 avoids "fa-lhe", "co-lhe", "o-lhe").
      if ((a === 'lhe' || a === 'lhes') && b.length >= 3) {
        return `${before}-${after}`;
      }
      // Keep "-se" on verbs (avoiding broken double-s words like "dis-se", "fos-se", "es-se", "pas-se").
      if (a === 'se' && b.length >= 3 && !b.endsWith('s') && /(?:[aeiouáéíóúâêôãõ]|r|m)$/i.test(b)) {
        return `${before}-${after}`;
      }
      // Keep "-vos" on words length >= 3 (avoiding "no-vos", "po-vos", "o-vos").
      if (a === 'vos' && b.length >= 3 && /(?:[aeiouáéíóúâêôãõ]|r|m)$/i.test(b)) {
        return `${before}-${after}`;
      }
      // Keep "-nos" on verbs (avoiding "me-nos", "a-nos", "fi-nos", "do-nos", "si-nos", "par-te").
      if (a === 'nos' && b.length >= 3 && (/(?:ou|eu|iu|ei|ava|ia|sse|am|em|ão|õe)$/i.test(b) || (b.length >= 4 && /(?:ar|er|ir)$/i.test(b)))) {
        return `${before}-${after}`;
      }
      // Keep "-me" / "-te" on verb endings (avoiding "no-me", "co-me", "for-te", "par-te", "men-te").
      if ((a === 'me' || a === 'te') && b.length >= 3 && (/(?:ou|eu|iu|ei|ava|ia|sse|am|em|ão|õe)$/i.test(b) || (b.length >= 4 && /(?:ar|er|ir)$/i.test(b)))) {
        return `${before}-${after}`;
      }
      // Keep nasal enclitics "-no/-na/-nas" only after nasal verb endings ("encontraram-no", "viram-na").
      if ((a === 'no' || a === 'na' || a === 'nas') && /(?:m|ão|õe)$/i.test(b)) {
        return `${before}-${after}`;
      }
      // Keep "-lo/-la/-los/-las" after accented vowels ("vê-lo", "comprá-la", "pô-lo") or -i verbs ("parti-lo").
      if (/^(?:lo|la|los|las)$/.test(a) && (/[áéíóúâêô]$/.test(b) || (b.length >= 4 && /i$/.test(b)))) {
        return `${before}-${after}`;
      }
      // Keep "-o/-a/-os/-as" only after clear verb endings ("viu-o", "chamou-a", "deixou-os").
      if (/^(?:o|a|os|as)$/.test(a) && /(?:ou|eu|iu|ei|am|em|ão|õe)$/.test(b)) {
        return `${before}-${after}`;
      }
      return `${before}${after}`;
    }
  );
}

export function normalizeManuscriptForTypesetting(
  raw: string,
  options: TypesetNormalizeOptions
): string {
  let text = (raw || '')
    .replace(/\uFEFF/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00A0/g, ' ');

  if (options.cleanSpaces) {
    text = text
      .split('\n')
      .map((line) => line.replace(/[ \t]{2,}/g, ' ').trimEnd())
      .join('\n');
  }

  if (options.collapseBlankLines) {
    text = text.replace(/\n{3,}/g, '\n\n');
  }

  if (options.smartEllipsis) {
    text = text.replace(/\.{3}/g, '…');
  }

  if (options.smartDashes) {
    // Convert " -- " or " - " used as parenthetical dashes to em-dash,
    // and dialogue lines starting with "- " to "— ".
    text = text
      .replace(/ -- /g, ' — ')
      .split('\n')
      .map((line) => {
        if (/^-\s+\S/.test(line) && !/^---\s*$/.test(line)) {
          return line.replace(/^-\s+/, '— ');
        }
        return line;
      })
      .join('\n');
  }

  if (options.smartQuotes) {
    text = text
      .replace(/(^|[\s(\[—–])"(\S)/gm, '$1“$2')
      .replace(/"/g, '”')
      .replace(/(^|[\s(\[—–])'(\S)/gm, '$1‘$2');
  }

  return text.trim();
}

function inferChapterType(title: string): ChapterType {
  const norm = (title || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (/dedicat/.test(norm)) return 'dedicatoria';
  if (/^(prefacio|prologo|introducao|apresentacao|nota do autor|preface|prologue|introduction)/.test(norm)) {
    return 'prefacio';
  }
  if (/^(epilogo|posfacio|conclusao|epilogue|afterword)/.test(norm)) return 'epilogo';
  if (/^(agradeciment|acknowledg)/.test(norm)) return 'agradecimentos';
  return 'capitulo';
}

const CHAPTER_HEADING_RE =
  /^(?:#\s+(.+)|((?:cap[ií]tulo|cap\.?|chapter|chapitre|parte|part|livro|book|se[cç][aã]o|volume|ato)\s*(?:\d{1,4}|[ivxlcdm]+|um|uma|dois|duas|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|catorze|quatorze|quinze|dez[eê]sseis|dezessete|dezoito|dezenove|(?:vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa)(?:\s+e\s+(?:um|uma|dois|duas|tr[eê]s|quatro|cinco|seis|sete|oito|nove))?)(?:\s*[:.\-–—]\s*.*|\s+[A-ZÀ-ÖØ-Þ0-9"'“‘].{0,95}|\s*)$)|(?:dedicat[oó]ria|pref[aá]cio|pr[oó]logo|introdu[cç][aã]o|ep[ií]logo|posf[aá]cio|agradecimentos|conclus[aã]o|apresenta[cç][aã]o|nota do autor|epilogue|prologue|preface|afterword|dedication|acknowledgements?|introduction)(?:\s*[:.\-–—]\s*.*)?)$/i;

function splitOversizedSegment(text: string, limit: number): string[] {
  if (text.length <= limit) return [text];
  const out: string[] = [];
  let remaining = text;
  while (remaining.length > limit) {
    // Prefer splitting at single newline, then sentence end, then whitespace
    let cut = remaining.lastIndexOf('\n', limit);
    if (cut < limit * 0.4) {
      cut = Math.max(
        remaining.lastIndexOf('. ', limit),
        remaining.lastIndexOf('! ', limit),
        remaining.lastIndexOf('? ', limit)
      );
      if (cut >= limit * 0.4) cut += 1;
    }
    if (cut < limit * 0.4) {
      cut = remaining.lastIndexOf(' ', limit);
    }
    if (cut <= 0) cut = limit;
    const chunk = remaining.slice(0, cut).trim();
    if (chunk) out.push(chunk);
    remaining = remaining.slice(cut).trim();
  }
  if (remaining) out.push(remaining);
  return out;
}

function splitOversizedContent(
  title: string,
  type: ChapterType,
  content: string,
  extra?: { titleColor?: string; headingKind?: HeadingKind }
): ParsedChapterDraft[] {
  const limit = FIELD_LIMITS.chapterContent - 500;
  const cleaned = normalizeTextBasic(content);
  if (cleaned.length <= limit) {
    return [
      {
        id: makeDraftId(),
        title: (title || 'Capítulo').slice(0, FIELD_LIMITS.chapterTitle),
        type,
        content: cleaned,
        wordCount: countWords(cleaned),
        selected: true,
        ...(extra?.titleColor ? { titleColor: extra.titleColor } : {}),
        ...(extra?.headingKind ? { headingKind: extra.headingKind } : {}),
      },
    ];
  }

  // First break any single giant paragraph so no chapter ever exceeds Firestore's 200,000 char cap
  const paragraphs = cleaned
    .split(/\n{2,}/)
    .flatMap((p) => splitOversizedSegment(p, limit));

  const parts: ParsedChapterDraft[] = [];
  let buf = '';
  let partIdx = 1;
  for (const p of paragraphs) {
    if (buf && buf.length + 2 + p.length > limit) {
      parts.push({
        id: makeDraftId(),
        title: `${title} (Parte ${partIdx})`.slice(0, FIELD_LIMITS.chapterTitle),
        type,
        content: buf.trim(),
        wordCount: countWords(buf),
        selected: true,
        ...(extra?.titleColor ? { titleColor: extra.titleColor } : {}),
        ...(extra?.headingKind ? { headingKind: extra.headingKind } : {}),
      });
      partIdx += 1;
      buf = p;
    } else {
      buf = buf ? `${buf}\n\n${p}` : p;
    }
  }
  if (buf.trim()) {
    parts.push({
      id: makeDraftId(),
      title: `${title} (Parte ${partIdx})`.slice(0, FIELD_LIMITS.chapterTitle),
      type,
      content: buf.trim(),
      wordCount: countWords(buf),
      selected: true,
      ...(extra?.titleColor ? { titleColor: extra.titleColor } : {}),
      ...(extra?.headingKind ? { headingKind: extra.headingKind } : {}),
    });
  }
  return parts;
}

export function splitTextIntoChapters(
  rawText: string,
  fallbackTitle: string,
  autoSplit = true
): ParsedChapterDraft[] {
  const normalized = normalizeTextBasic(rawText);
  if (!normalized) return [];

  if (!autoSplit) {
    return splitOversizedContent(fallbackTitle || 'Manuscrito completo', 'capitulo', normalized);
  }

  const lines = normalized.split('\n');
  const rawSections: Array<{ title: string; type: ChapterType; lines: string[] }> = [];
  let current: { title: string; type: ChapterType; lines: string[] } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const rawTrimmed = normalizeHeadingCandidate(lines[i]);
    const collapsedTrimmed = collapseLetterSpacedHeading(rawTrimmed);
    const trimmed =
      collapsedTrimmed !== rawTrimmed && isExplicitHeadingText(collapsedTrimmed)
        ? collapsedTrimmed
        : rawTrimmed;
    const prevBlank = i === 0 || lines[i - 1].trim() === '';
    const nextBlank = i === lines.length - 1 || lines[i + 1].trim() === '';

    // Recognize Markdown H1 anywhere, bare "CAPÍTULO" + next-line number, or standalone chapter headings
    const isH1 = rawTrimmed.startsWith('# ');
    const isBareChapterSplit =
      BARE_CHAPTER_WORD_RE.test(trimmed) &&
      i + 1 < lines.length &&
      CHAPTER_NUMBER_ONLY_RE.test(normalizeHeadingCandidate(lines[i + 1]));
    const isExplicitChapter =
      trimmed.length > 0 &&
      trimmed.length <= 130 &&
      !PROSE_VERB_AFTER_CHAPTER_RE.test(trimmed) &&
      EXPLICIT_CHAPTER_RE.test(trimmed) &&
      !(/[.!?…;]$/.test(trimmed) && trimmed.split(/\s+/).length >= 7 && !/[:\-–—]/.test(trimmed));
    const isSpecialSection =
      trimmed.length > 0 &&
      trimmed.length <= 100 &&
      EXPLICIT_SPECIAL_SECTION_RE.test(trimmed);
    const isPartHeading =
      trimmed.length > 0 &&
      trimmed.length <= 120 &&
      EXPLICIT_PART_RE.test(trimmed);

    const isHeadingLine =
      isH1 ||
      isBareChapterSplit ||
      isExplicitChapter ||
      (isSpecialSection && (prevBlank || nextBlank)) ||
      (isPartHeading && (prevBlank || nextBlank));

    if (isHeadingLine) {
      let headingText = rawTrimmed.replace(/^#+\s*/, '').trim();
      if (isBareChapterSplit) {
        headingText = `${trimmed} ${normalizeHeadingCandidate(lines[i + 1])}`.replace(/\s+/g, ' ').trim();
        i += 1;
      } else if (collapsedTrimmed !== rawTrimmed && isExplicitHeadingText(collapsedTrimmed)) {
        headingText = collapsedTrimmed;
      }
      if (current && current.lines.join('\n').trim().length > 0) {
        rawSections.push(current);
      }
      current = {
        title: headingText || `Capítulo ${rawSections.length + 1}`,
        type: inferChapterType(headingText),
        lines: [],
      };
    } else {
      if (!current) {
        current = {
          title: fallbackTitle || 'Capítulo 1',
          type: 'capitulo',
          lines: [],
        };
      }
      current.lines.push(lines[i]);
    }
  }

  if (current && current.lines.join('\n').trim().length > 0) {
    rawSections.push(current);
  }

  // Fallback for books whose chapters use standalone "1. Título" / "01 — Título" / "I — Título" surrounded by blank lines
  if (rawSections.length <= 1) {
    const numberedSections: Array<{ title: string; type: ChapterType; lines: string[] }> = [];
    let numCur: { title: string; type: ChapterType; lines: string[] } | null = null;
    for (let i = 0; i < lines.length; i++) {
      const candidate = normalizeHeadingCandidate(lines[i]);
      const prevBlank = i === 0 || lines[i - 1].trim() === '';
      const nextBlank = i === lines.length - 1 || lines[i + 1].trim() === '';
      const isNumTitle =
        prevBlank &&
        nextBlank &&
        candidate.length > 0 &&
        candidate.length <= 95 &&
        NUMBERED_CHAPTER_TITLE_RE.test(candidate) &&
        !(/[.!?…;]$/.test(candidate) && candidate.split(/\s+/).length >= 6);
      if (isNumTitle) {
        if (numCur && numCur.lines.join('\n').trim().length > 0) {
          numberedSections.push(numCur);
        }
        numCur = {
          title: candidate,
          type: inferChapterType(candidate),
          lines: [],
        };
      } else {
        if (!numCur) {
          numCur = {
            title: fallbackTitle || 'Capítulo 1',
            type: 'capitulo',
            lines: [],
          };
        }
        numCur.lines.push(lines[i]);
      }
    }
    if (numCur && numCur.lines.join('\n').trim().length > 0) {
      numberedSections.push(numCur);
    }
    if (numberedSections.length >= 3) {
      return numberedSections.flatMap((sec) =>
        splitOversizedContent(sec.title, sec.type, sec.lines.join('\n'))
      );
    }
  }

  // If no meaningful split happened, return whole text cleanly
  if (rawSections.length === 0) {
    return splitOversizedContent(fallbackTitle || 'Capítulo 1', 'capitulo', normalized);
  }

  return rawSections.flatMap((sec) =>
    splitOversizedContent(sec.title, sec.type, sec.lines.join('\n'))
  );
}

const CSS_NAMED_COLORS: Record<string, string> = {
  black: '#000000',
  white: '#FFFFFF',
  red: '#DC2626',
  darkred: '#8B0000',
  crimson: '#DC143C',
  maroon: '#800000',
  blue: '#0000FF',
  darkblue: '#00008B',
  navy: '#000080',
  royalblue: '#4169E1',
  steelblue: '#4682B4',
  dodgerblue: '#1E90FF',
  teal: '#008080',
  green: '#008000',
  darkgreen: '#006400',
  forestgreen: '#228B22',
  purple: '#800080',
  indigo: '#4B0082',
  violet: '#7C3AED',
  brown: '#78350F',
  saddlebrown: '#8B4513',
  gold: '#B45309',
  orange: '#EA580C',
  gray: '#4B5563',
  grey: '#4B5563',
  dimgray: '#4B5563',
  dimgrey: '#4B5563',
};

function parseCssColorToHex(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === 'auto' || trimmed === 'inherit' || trimmed === 'initial' || trimmed === 'currentcolor' || trimmed === 'transparent') {
    return null;
  }
  if (/^#[0-9a-f]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  if (/^#[0-9a-f]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (/^[0-9a-f]{6}$/.test(trimmed)) {
    return `#${trimmed.toUpperCase()}`;
  }
  const rgbMatch = trimmed.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/);
  if (rgbMatch) {
    const c = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return `#${c(Number(rgbMatch[1]))}${c(Number(rgbMatch[2]))}${c(Number(rgbMatch[3]))}`.toUpperCase();
  }
  return CSS_NAMED_COLORS[trimmed] || null;
}

function detectFontFamilyBucket(fontName: string | null | undefined): InteriorFontFamily | undefined {
  if (!fontName) return undefined;
  const f = fontName.toLowerCase();
  if (/courier|consolas|monaco|menlo|mono|typewriter|inconsolata/.test(f)) return 'mono';
  if (/garamond|palatino|caslon|baskerville|minion|sabon/.test(f)) return 'garamond';
  if (/times|georgia|serif|cambria|merriweather|lora|libre\s*baskerville/.test(f)) return 'serif';
  if (/arial|helvetica|calibri|aptos|inter|roboto|open\s*sans|segoe|verdana|tahoma|sans/.test(f)) return 'sans';
  return undefined;
}

function isAllCapsTitle(text: string): boolean {
  const letters = (text || '').replace(/[^a-zA-ZÀ-ÖØ-öø-ÿ]/g, '');
  if (letters.length < 3) return false;
  return letters === letters.toUpperCase() && letters !== letters.toLowerCase();
}

function extractInlineCssProp(styleAttr: string | null | undefined, prop: string): string | null {
  if (!styleAttr) return null;
  const re = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i');
  const m = styleAttr.match(re);
  return m ? m[1].trim() : null;
}

function wrapInlineMarkdown(
  raw: string,
  opts: { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean }
): string {
  if (!raw) return '';
  const lead = raw.match(/^\s*/)?.[0] || '';
  const trail = raw.match(/\s*$/)?.[0] || '';
  let core = raw.trim();
  if (!core) return raw;
  if (opts.strike && !(core.startsWith('~~') && core.endsWith('~~'))) core = `~~${core}~~`;
  if (opts.underline && !(core.startsWith('__') && core.endsWith('__'))) core = `__${core}__`;
  if (opts.bold && !(core.startsWith('**') && core.endsWith('**'))) core = `**${core}**`;
  if (opts.italic && !(core.startsWith('*') && core.endsWith('*') && !core.startsWith('**'))) {
    core = `*${core}*`;
  }
  return `${lead}${core}${trail}`;
}

function pickMode<T>(items: T[]): T | undefined {
  if (items.length === 0) return undefined;
  const counts = new Map<T, number>();
  let best: T | undefined;
  let bestN = 0;
  for (const it of items) {
    const n = (counts.get(it) || 0) + 1;
    counts.set(it, n);
    if (n > bestN) {
      bestN = n;
      best = it;
    }
  }
  return best;
}

function pickWeightedMode<T>(counts: Map<T, number>): T | undefined {
  let best: T | undefined;
  let bestN = 0;
  for (const [val, n] of counts.entries()) {
    if (n > bestN) {
      bestN = n;
      best = val;
    }
  }
  return best;
}

/**
 * Reconciles detected chapter heading colors across a book:
 * - If 2+ DISTINCT non-neutral chromatic colors exist (e.g. burgundy + green), marks hasMixedColors=true and keeps each chapter's exact color untouched.
 * - If ALL detected colored chapters share ONE exact chromatic color (no competing chromatic color) and at least 2 headings (or >=50%) carry it,
 *   fills that exact detected shade onto any chapter whose color was missed during extraction (never inventing a new color).
 */
function reconcileHeadingColors<T extends { titleColor?: string }>(
  chapters: T[],
  dominantHeadingColor: string | null | undefined
): { chapters: T[]; hasMixedColors: boolean } {
  const chromaticSet = new Set<string>();
  let coloredCount = 0;
  for (const ch of chapters) {
    if (!ch.titleColor) continue;
    const hex = normalizeHexColor(ch.titleColor, '');
    if (hex && isDistinctChromaticHex(hex)) {
      chromaticSet.add(hex);
      coloredCount += 1;
    }
  }
  if (chromaticSet.size > 1) {
    return { chapters, hasMixedColors: true };
  }
  const singleColor = dominantHeadingColor
    ? normalizeHexColor(dominantHeadingColor, '')
    : chromaticSet.size === 1
      ? Array.from(chromaticSet)[0]
      : '';
  const shouldHealMissing =
    Boolean(singleColor) &&
    isDistinctChromaticHex(singleColor) &&
    chromaticSet.size === 1 &&
    (coloredCount >= 2 || coloredCount >= Math.ceil(chapters.length * 0.5));
  if (!shouldHealMissing) {
    return { chapters, hasMixedColors: false };
  }
  const healed = chapters.map((ch) =>
    ch.titleColor ? ch : { ...ch, titleColor: singleColor }
  );
  return { chapters: healed, hasMixedColors: false };
}

function normalizeHeadingDedupKey(title: string): string {
  return (title || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function serializeHtmlInline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent || '').replace(/\u00A0/g, ' ');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (tag === 'BR') return '\n';
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return '';
  let inner = '';
  el.childNodes.forEach((child) => {
    inner += serializeHtmlInline(child);
  });
  if (!inner) return '';

  const styleAttr = el.getAttribute('style');
  const fw = (extractInlineCssProp(styleAttr, 'font-weight') || '').toLowerCase();
  const fs = (extractInlineCssProp(styleAttr, 'font-style') || '').toLowerCase();
  const td = (extractInlineCssProp(styleAttr, 'text-decoration') || extractInlineCssProp(styleAttr, 'text-decoration-line') || '').toLowerCase();

  const bold = tag === 'STRONG' || tag === 'B' || fw === 'bold' || fw === 'bolder' || Number(fw) >= 600;
  const italic = tag === 'EM' || tag === 'I' || fs === 'italic' || fs === 'oblique';
  const underline = tag === 'U' || /\bunderline\b/.test(td);
  const strike = tag === 'S' || tag === 'DEL' || tag === 'STRIKE' || /\bline-through\b/.test(td);

  if (bold || italic || underline || strike) {
    return wrapInlineMarkdown(inner, { bold, italic, underline, strike });
  }
  return inner;
}

function getElementColorHex(el: Element): string | null {
  const inlineColor = parseCssColorToHex(extractInlineCssProp(el.getAttribute('style'), 'color'));
  if (inlineColor) return inlineColor;
  const attrColor = parseCssColorToHex(el.getAttribute('color'));
  if (attrColor) return attrColor;
  // Check single styled child span/font inside heading
  const coloredChild = el.querySelector('[style*="color"], font[color]');
  if (coloredChild) {
    const childStyle = parseCssColorToHex(extractInlineCssProp(coloredChild.getAttribute('style'), 'color'));
    if (childStyle) return childStyle;
    const childAttr = parseCssColorToHex(coloredChild.getAttribute('color'));
    if (childAttr) return childAttr;
  }
  return null;
}

function htmlToStructuredText(html: string): {
  text: string;
  title?: string;
  author?: string;
  sections: Array<{ title: string; content: string; titleColor?: string }>;
  detectedHeadingColors: string[];
  detectedHeadingAligns: Array<'center' | 'left' | 'right'>;
  detectedHeadingFonts: InteriorFontFamily[];
  detectedHeadingBolds: boolean[];
  detectedBodyColors: string[];
  detectedBodyFonts: InteriorFontFamily[];
  detectedBodyAligns: Array<'left' | 'justify'>;
} {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  // Remove script/style/nav clutter
  doc.querySelectorAll('script, style, noscript, nav').forEach((el) => el.remove());

  const titleMeta =
    doc.querySelector('meta[name="title"]')?.getAttribute('content') ||
    doc.querySelector('title')?.textContent ||
    '';
  const authorMeta = doc.querySelector('meta[name="author"]')?.getAttribute('content') || '';

  const blockTags = new Set([
    'P',
    'DIV',
    'H1',
    'H2',
    'H3',
    'H4',
    'BLOCKQUOTE',
    'LI',
    'PRE',
    'SECTION',
    'ARTICLE',
  ]);

  const sections: Array<{ title: string; lines: string[]; titleColor?: string }> = [];
  let current: { title: string; lines: string[]; titleColor?: string } = { title: '', lines: [] };
  const allLines: string[] = [];

  const detectedHeadingColors: string[] = [];
  const detectedHeadingAligns: Array<'center' | 'left' | 'right'> = [];
  const detectedHeadingFonts: InteriorFontFamily[] = [];
  const detectedHeadingBolds: boolean[] = [];
  const detectedBodyColors: string[] = [];
  const detectedBodyFonts: InteriorFontFamily[] = [];
  const detectedBodyAligns: Array<'left' | 'justify'> = [];

  const cleanInlineSpaces = (txt: string) =>
    txt
      .split('\n')
      .map((l) => l.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .trim();

  const pushText = (txt: string, prefix = '') => {
    const clean = cleanInlineSpaces(txt);
    if (!clean) return;
    const formatted = prefix ? `${prefix}${clean}` : clean;
    allLines.push(formatted);
    current.lines.push(formatted);
  };

  const inspectHeadingStyle = (el: Element): string | undefined => {
    const color = getElementColorHex(el);
    if (color && isDistinctChromaticHex(color)) {
      detectedHeadingColors.push(color);
    }
    const style = el.getAttribute('style');
    const align = (extractInlineCssProp(style, 'text-align') || el.getAttribute('align') || '').toLowerCase();
    if (align === 'center' || align === 'left' || align === 'right') {
      detectedHeadingAligns.push(align);
    }
    const fam = detectFontFamilyBucket(extractInlineCssProp(style, 'font-family'));
    if (fam) detectedHeadingFonts.push(fam);
    const fw = (extractInlineCssProp(style, 'font-weight') || '').toLowerCase();
    if (fw) {
      detectedHeadingBolds.push(fw === 'bold' || fw === 'bolder' || Number(fw) >= 600);
    } else {
      detectedHeadingBolds.push(true);
    }
    return color && isDistinctChromaticHex(color) ? color : undefined;
  };

  const inspectBodyStyle = (el: Element) => {
    const color = getElementColorHex(el);
    if (color && isNeutralDarkHex(color)) detectedBodyColors.push(color);
    const style = el.getAttribute('style');
    const fam = detectFontFamilyBucket(extractInlineCssProp(style, 'font-family'));
    if (fam) detectedBodyFonts.push(fam);
    const align = (extractInlineCssProp(style, 'text-align') || el.getAttribute('align') || '').toLowerCase();
    if (align === 'left' || align === 'justify') detectedBodyAligns.push(align);
  };

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName.toUpperCase();

    if (tag === 'H1') {
      const heading = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (heading) {
        if (current.lines.length > 0 || current.title) {
          sections.push(current);
        }
        const hColor = inspectHeadingStyle(el);
        current = { title: heading, lines: [], ...(hColor ? { titleColor: hColor } : {}) };
        allLines.push(`# ${heading}`);
      }
      return;
    }

    if (tag === 'H2' || tag === 'H3' || tag === 'H4') {
      const heading = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (heading) {
        if (tag === 'H2' && sections.length === 0 && !current.title && current.lines.length === 0) {
          const hColor = inspectHeadingStyle(el);
          current = { title: heading, lines: [], ...(hColor ? { titleColor: hColor } : {}) };
          allLines.push(`# ${heading}`);
        } else {
          pushText(heading, '## ');
        }
      }
      return;
    }

    if (tag === 'BLOCKQUOTE') {
      const quote = serializeHtmlInline(el);
      if (cleanInlineSpaces(quote)) pushText(quote, '> ');
      return;
    }

    if (tag === 'P' || tag === 'LI' || tag === 'PRE') {
      if (tag === 'P') inspectBodyStyle(el);
      const pText = serializeHtmlInline(el);
      if (cleanInlineSpaces(pText)) pushText(tag === 'LI' ? `• ${pText}` : pText);
      return;
    }

    if (blockTags.has(tag) || tag === 'BODY') {
      const hasBlockChildren = Array.from(el.children).some((c) => blockTags.has(c.tagName.toUpperCase()));
      if (!hasBlockChildren) {
        const txt = serializeHtmlInline(el);
        if (cleanInlineSpaces(txt)) pushText(txt);
        return;
      }
    }

    el.childNodes.forEach(walk);
  };

  if (doc.body) walk(doc.body);
  if (current.lines.length > 0) sections.push(current);

  const builtSections = sections
    .map((s) => ({
      title: s.title,
      content: normalizeTextBasic(s.lines.join('\n\n')),
      ...(s.titleColor ? { titleColor: s.titleColor } : {}),
    }))
    .filter((s) => s.content.length > 0);

  return {
    text: normalizeTextBasic(allLines.join('\n\n')),
    title: titleMeta.trim() || undefined,
    author: authorMeta.trim() || undefined,
    sections: builtSections,
    detectedHeadingColors,
    detectedHeadingAligns,
    detectedHeadingFonts,
    detectedHeadingBolds,
    detectedBodyColors,
    detectedBodyFonts,
    detectedBodyAligns,
  };
}

function decodeTextBytes(bytes: ArrayBuffer): string {
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  // If replacement chars appear frequently, fallback to Windows-1252 (common in Brazilian TXT files)
  const badCount = (utf8.match(/\uFFFD/g) || []).length;
  if (badCount > 2 && badCount / Math.max(1, utf8.length) > 0.002) {
    try {
      return new TextDecoder('windows-1252').decode(bytes);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

function parseRtfToText(rtf: string): string {
  let out = rtf
    .replace(/\r\n/g, '\n')
    .replace(/\\(?:fonttbl|colortbl|stylesheet|info|pict|header|footer|object)\b[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi, '');

  // Decode unicode escapes like \u231?
  out = out.replace(/\\u(-?\d+)\??/g, (_, numStr: string) => {
    const code = Number(numStr);
    const unsigned = code < 0 ? code + 65536 : code;
    return String.fromCharCode(unsigned);
  });

  // Decode Windows-1252 hex escapes like \'e9
  const win1252Decoder = new TextDecoder('windows-1252');
  out = out.replace(/\\'([0-9a-fA-F]{2})/g, (_, hex: string) => {
    const byte = parseInt(hex, 16);
    return win1252Decoder.decode(new Uint8Array([byte]));
  });

  out = out
    .replace(/\\(?:par|line)\b\s?/g, '\n\n')
    .replace(/\\tab\b\s?/g, '\t')
    .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\\([\\{}])/g, '$1');

  return normalizeTextBasic(out);
}

interface DocxStyleInfo {
  basedOn?: string;
  name?: string;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  fontSizePt?: number;
  fontFamily?: string;
  align?: 'left' | 'center' | 'right' | 'justify';
}

function getXmlAttr(el: Element | undefined, name: string): string | null {
  if (!el) return null;
  return el.getAttribute(`w:${name}`) ?? el.getAttribute(name);
}

function parseDocxBoolProp(el: Element | undefined): boolean | undefined {
  if (!el) return undefined;
  const val = (getXmlAttr(el, 'val') || '').toLowerCase();
  if (val === '0' || val === 'false' || val === 'none' || val === 'off') return false;
  return true;
}

function applyDocxTintOrShade(hex: string, tintRaw?: string | null, shadeRaw?: string | null): string {
  const safe = normalizeHexColor(hex, '').slice(1);
  if (safe.length !== 6) return hex;
  let r = parseInt(safe.slice(0, 2), 16);
  let g = parseInt(safe.slice(2, 4), 16);
  let b = parseInt(safe.slice(4, 6), 16);
  if (tintRaw) {
    const f = parseInt(tintRaw, 16) / 255;
    if (Number.isFinite(f) && f >= 0 && f <= 1) {
      r = Math.round(r * f + 255 * (1 - f));
      g = Math.round(g * f + 255 * (1 - f));
      b = Math.round(b * f + 255 * (1 - f));
    }
  } else if (shadeRaw) {
    const f = parseInt(shadeRaw, 16) / 255;
    if (Number.isFinite(f) && f >= 0 && f <= 1) {
      r = Math.round(r * f);
      g = Math.round(g * f);
      b = Math.round(b * f);
    }
  }
  const toH = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${toH(r)}${toH(g)}${toH(b)}`.toUpperCase();
}

function parseDocxThemeColors(themeXml: Document): Map<string, string> {
  const map = new Map<string, string>();
  const clrScheme = themeXml.getElementsByTagNameNS('*', 'clrScheme')[0];
  if (!clrScheme) return map;
  const aliases: Record<string, string> = {
    dk1: 'dark1',
    lt1: 'light1',
    dk2: 'dark2',
    lt2: 'light2',
    hlink: 'hyperlink',
    folHlink: 'followedHyperlink',
  };
  for (const child of Array.from(clrScheme.children)) {
    const key = child.localName;
    const srgb = child.getElementsByTagNameNS('*', 'srgbClr')[0];
    const sys = child.getElementsByTagNameNS('*', 'sysClr')[0];
    const hex = parseCssColorToHex(srgb?.getAttribute('val') || sys?.getAttribute('lastClr'));
    if (hex) {
      map.set(key, hex);
      map.set(key.toLowerCase(), hex);
      if (aliases[key]) map.set(aliases[key], hex);
    }
  }
  return map;
}

function parseDocxRPr(
  rPr: Element | undefined,
  themeColors?: Map<string, string>
): Partial<DocxStyleInfo> {
  if (!rPr) return {};
  const colorEl = rPr.getElementsByTagNameNS('*', 'color')[0];
  const rawColor = getXmlAttr(colorEl, 'val');
  let color = parseCssColorToHex(rawColor);
  if (!color && colorEl && themeColors && themeColors.size > 0) {
    const themeKey = getXmlAttr(colorEl, 'themeColor');
    if (themeKey) {
      const base = themeColors.get(themeKey) || themeColors.get(themeKey.toLowerCase());
      if (base) {
        color = applyDocxTintOrShade(
          base,
          getXmlAttr(colorEl, 'themeTint'),
          getXmlAttr(colorEl, 'themeShade')
        );
      }
    }
  }
  const szEl = rPr.getElementsByTagNameNS('*', 'sz')[0];
  const szHalf = Number(getXmlAttr(szEl, 'val'));
  const rFontsEl = rPr.getElementsByTagNameNS('*', 'rFonts')[0];
  const fontFamily =
    getXmlAttr(rFontsEl, 'ascii') ||
    getXmlAttr(rFontsEl, 'hAnsi') ||
    getXmlAttr(rFontsEl, 'cs') ||
    undefined;
  const bVal = parseDocxBoolProp(rPr.getElementsByTagNameNS('*', 'b')[0]);
  const iVal = parseDocxBoolProp(rPr.getElementsByTagNameNS('*', 'i')[0]);
  const uEl = rPr.getElementsByTagNameNS('*', 'u')[0];
  const uRaw = uEl ? (getXmlAttr(uEl, 'val') || 'single').toLowerCase() : undefined;
  const uVal = uEl ? uRaw !== 'none' && uRaw !== 'false' && uRaw !== '0' : undefined;
  const sVal = parseDocxBoolProp(rPr.getElementsByTagNameNS('*', 'strike')[0]);

  return {
    ...(color ? { color } : {}),
    ...(bVal !== undefined ? { bold: bVal } : {}),
    ...(iVal !== undefined ? { italic: iVal } : {}),
    ...(uVal !== undefined ? { underline: uVal } : {}),
    ...(sVal !== undefined ? { strike: sVal } : {}),
    ...(Number.isFinite(szHalf) && szHalf > 0 ? { fontSizePt: szHalf / 2 } : {}),
    ...(fontFamily ? { fontFamily } : {}),
  };
}

function parseDocxAlign(pPr: Element | undefined): 'left' | 'center' | 'right' | 'justify' | undefined {
  if (!pPr) return undefined;
  const jcEl = pPr.getElementsByTagNameNS('*', 'jc')[0];
  const v = (getXmlAttr(jcEl, 'val') || '').toLowerCase();
  if (v === 'center') return 'center';
  if (v === 'right' || v === 'end') return 'right';
  if (v === 'both' || v === 'distribute') return 'justify';
  if (v === 'left' || v === 'start') return 'left';
  return undefined;
}

function resolveDocxStyle(styleId: string, map: Map<string, DocxStyleInfo>, depth = 0): DocxStyleInfo {
  const base = map.get(styleId);
  if (!base || depth > 8) return base || {};
  if (!base.basedOn) return base;
  const parent = resolveDocxStyle(base.basedOn, map, depth + 1);
  return { ...parent, ...base };
}

function isInsideTag(el: Element, stopAt: Element, tagNames: Set<string>): boolean {
  let cur: Element | null = el.parentElement;
  while (cur && cur !== stopAt) {
    if (tagNames.has(cur.localName)) return true;
    cur = cur.parentElement;
  }
  return false;
}

async function parseDocx(file: File, autoSplit: boolean): Promise<ParsedManuscriptResult> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    throw new Error('Arquivo DOCX inválido ou corrompido (word/document.xml ausente).');
  }
  const parser = new DOMParser();

  // Read word/theme/theme1.xml so Word theme colors (e.g. accent1 heading blue) resolve accurately
  let themeColors = new Map<string, string>();
  const themeFile = zip.file('word/theme/theme1.xml');
  if (themeFile) {
    try {
      const themeXml = parser.parseFromString(await themeFile.async('text'), 'application/xml');
      themeColors = parseDocxThemeColors(themeXml);
    } catch {
      // Optional theme fallback
    }
  }

  // Read word/styles.xml so inherited colors, fonts, alignment, bold/italic/underline are preserved
  const styleMap = new Map<string, DocxStyleInfo>();
  let docDefaultStyle: DocxStyleInfo = {};
  const stylesFile = zip.file('word/styles.xml');
  if (stylesFile) {
    try {
      const stylesXml = parser.parseFromString(await stylesFile.async('text'), 'application/xml');
      const rPrDefault = stylesXml.getElementsByTagNameNS('*', 'rPrDefault')[0];
      if (rPrDefault) {
        docDefaultStyle = parseDocxRPr(rPrDefault.getElementsByTagNameNS('*', 'rPr')[0], themeColors);
      }
      const pPrDefault = stylesXml.getElementsByTagNameNS('*', 'pPrDefault')[0];
      if (pPrDefault) {
        const defAlign = parseDocxAlign(pPrDefault.getElementsByTagNameNS('*', 'pPr')[0]);
        if (defAlign) docDefaultStyle.align = defAlign;
      }
      const styleEls = Array.from(stylesXml.getElementsByTagNameNS('*', 'style'));
      for (const sEl of styleEls) {
        const id = getXmlAttr(sEl, 'styleId');
        if (!id) continue;
        const nameEl = sEl.getElementsByTagNameNS('*', 'name')[0];
        const basedOnEl = sEl.getElementsByTagNameNS('*', 'basedOn')[0];
        const pPr = sEl.getElementsByTagNameNS('*', 'pPr')[0];
        const rPr = sEl.getElementsByTagNameNS('*', 'rPr')[0];
        styleMap.set(id, {
          name: getXmlAttr(nameEl, 'val') || undefined,
          basedOn: getXmlAttr(basedOnEl, 'val') || undefined,
          align: parseDocxAlign(pPr),
          ...parseDocxRPr(rPr, themeColors),
        });
      }
    } catch {
      // Optional styles fallback
    }
  }

  const xmlText = await docXmlFile.async('text');
  const xml = parser.parseFromString(xmlText, 'application/xml');

  const bodySizeWeights = new Map<number, number>();
  const bodyFontWeights = new Map<InteriorFontFamily, number>();
  const bodyColorWeights = new Map<string, number>();
  const bodyAlignWeights = new Map<'left' | 'justify', number>();

  interface DocxPara {
    plainText: string;
    formattedText: string;
    styleVal: string;
    styleName: string;
    align?: 'left' | 'center' | 'right' | 'justify';
    dominantColor?: string;
    isBold: boolean;
    fontSizePt?: number;
    fontFamily?: InteriorFontFamily;
    isEmptyBreak: boolean;
  }

  const parsedParas: DocxPara[] = [];
  const skipRunAncestors = new Set(['del', 'txbxContent', 'moveFrom']);
  const bodyRoot = xml.getElementsByTagNameNS('*', 'body')[0] || xml.documentElement;
  const paragraphs = Array.from(bodyRoot.getElementsByTagNameNS('*', 'p')).filter(
    (p) => !isInsideTag(p, bodyRoot, new Set(['txbxContent', 'del']))
  );

  for (const p of paragraphs) {
    const pPr = Array.from(p.children).find((c) => c.localName === 'pPr');
    const pStyleEl = pPr?.getElementsByTagNameNS('*', 'pStyle')[0];
    const styleId = getXmlAttr(pStyleEl, 'val') || '';
    const resolvedStyle = styleId ? resolveDocxStyle(styleId, styleMap) : {};
    const styleVal = styleId.toLowerCase();
    const styleName = (resolvedStyle.name || '').toLowerCase();

    // Skip Table of Contents entries (avoids fake duplicate chapters like 4/5/5)
    if (/(?:^|\b)(toc\s*\d*|sum[aá]rio\s*\d*|table\s*of\s*contents)(?:\b|$)/i.test(`${styleVal} ${styleName}`)) {
      continue;
    }

    const pMarkRPr = pPr ? Array.from(pPr.children).find((c) => c.localName === 'rPr') : undefined;
    const pLevelProps = parseDocxRPr(pMarkRPr, themeColors);
    const pAlign = parseDocxAlign(pPr) || resolvedStyle.align || docDefaultStyle.align;

    const runs = Array.from(p.getElementsByTagNameNS('*', 'r')).filter(
      (r) => !isInsideTag(r, p, skipRunAncestors)
    );
    const brs = p.getElementsByTagNameNS('*', 'br');

    let plainText = '';
    let formattedText = '';
    const runColorWeights = new Map<string, number>();
    let boldChars = 0;
    let totalChars = 0;
    let dominantSize = pLevelProps.fontSizePt ?? resolvedStyle.fontSizePt ?? docDefaultStyle.fontSizePt;
    const sizeWeights = new Map<number, number>();
    const fontWeights = new Map<InteriorFontFamily, number>();

    for (const r of runs) {
      const rPr = Array.from(r.children).find((c) => c.localName === 'rPr');
      const rProps = parseDocxRPr(rPr, themeColors);

      let runText = '';
      for (const child of Array.from(r.childNodes)) {
        if (child.nodeType !== Node.ELEMENT_NODE) continue;
        const local = (child as Element).localName;
        if (local === 't') runText += child.textContent || '';
        else if (local === 'tab') runText += ' ';
        else if (local === 'br' || local === 'cr') runText += '\n';
      }
      if (!runText) continue;

      const rColor = rProps.color || pLevelProps.color || resolvedStyle.color || docDefaultStyle.color;
      const rBold = rProps.bold ?? pLevelProps.bold ?? resolvedStyle.bold ?? docDefaultStyle.bold ?? false;
      const rItalic = rProps.italic ?? pLevelProps.italic ?? resolvedStyle.italic ?? docDefaultStyle.italic ?? false;
      const rUnderline = rProps.underline ?? pLevelProps.underline ?? resolvedStyle.underline ?? docDefaultStyle.underline ?? false;
      const rStrike = rProps.strike ?? pLevelProps.strike ?? resolvedStyle.strike ?? docDefaultStyle.strike ?? false;
      const rSize = rProps.fontSizePt ?? pLevelProps.fontSizePt ?? resolvedStyle.fontSizePt ?? docDefaultStyle.fontSizePt;
      const rFam = detectFontFamilyBucket(
        rProps.fontFamily || pLevelProps.fontFamily || resolvedStyle.fontFamily || docDefaultStyle.fontFamily
      );

      plainText += runText;
      const weight = runText.trim().length;
      if (weight > 0) {
        totalChars += weight;
        if (rBold) boldChars += weight;
        if (rColor) runColorWeights.set(rColor, (runColorWeights.get(rColor) || 0) + weight);
        if (rSize) sizeWeights.set(rSize, (sizeWeights.get(rSize) || 0) + weight);
        if (rFam) fontWeights.set(rFam, (fontWeights.get(rFam) || 0) + weight);
      }

      formattedText +=
        rBold || rItalic || rUnderline || rStrike
          ? wrapInlineMarkdown(runText, {
              bold: rBold,
              italic: rItalic,
              underline: rUnderline,
              strike: rStrike,
            })
          : runText;
    }

    const cleanPlain = plainText.replace(/\u00A0/g, ' ').trim();
    if (!cleanPlain) {
      if (brs.length > 0) {
        parsedParas.push({
          plainText: '',
          formattedText: '',
          styleVal,
          styleName,
          isBold: false,
          isEmptyBreak: true,
        });
      }
      continue;
    }

    const domColor = pickWeightedMode(runColorWeights) || resolvedStyle.color || docDefaultStyle.color;
    const domSize = pickWeightedMode(sizeWeights) || dominantSize;
    const domFont =
      pickWeightedMode(fontWeights) ||
      detectFontFamilyBucket(resolvedStyle.fontFamily || docDefaultStyle.fontFamily);
    const isBold = totalChars > 0 ? boldChars >= totalChars * 0.6 : Boolean(resolvedStyle.bold);

    if (cleanPlain.length >= 40) {
      if (domSize) bodySizeWeights.set(domSize, (bodySizeWeights.get(domSize) || 0) + cleanPlain.length);
      if (domFont) bodyFontWeights.set(domFont, (bodyFontWeights.get(domFont) || 0) + cleanPlain.length);
      if (domColor && isNeutralDarkHex(domColor)) {
        bodyColorWeights.set(domColor, (bodyColorWeights.get(domColor) || 0) + cleanPlain.length);
      }
      if (pAlign === 'left' || pAlign === 'justify') {
        bodyAlignWeights.set(pAlign, (bodyAlignWeights.get(pAlign) || 0) + cleanPlain.length);
      }
    }

    parsedParas.push({
      plainText: cleanPlain,
      formattedText: formattedText.replace(/\u00A0/g, ' ').trim(),
      styleVal,
      styleName,
      align: pAlign,
      dominantColor: domColor,
      isBold,
      fontSizePt: domSize,
      fontFamily: domFont,
      isEmptyBreak: false,
    });
  }

  const bodyMedianSize = pickWeightedMode(bodySizeWeights) || 11;
  const detectedBodyFontFamily = pickWeightedMode(bodyFontWeights);
  const detectedBodyFontSizePt = bodySizeWeights.size > 0 ? bodyMedianSize : undefined;
  const detectedBodyTextColor = pickWeightedMode(bodyColorWeights) || '#14181F';
  const detectedBodyTextAlign = pickWeightedMode(bodyAlignWeights);

  // Extract metadata if available
  let detectedTitle: string | undefined;
  let detectedAuthor: string | undefined;
  const coreFile = zip.file('docProps/core.xml');
  if (coreFile) {
    const coreXml = parser.parseFromString(await coreFile.async('text'), 'application/xml');
    detectedTitle = coreXml.getElementsByTagNameNS('*', 'title')[0]?.textContent?.trim() || undefined;
    detectedAuthor = coreXml.getElementsByTagNameNS('*', 'creator')[0]?.textContent?.trim() || undefined;
  }

  const baseName = file.name.replace(/\.[^.]+$/, '');
  const sections: Array<{
    title: string;
    type: ChapterType;
    titleColor?: string;
    bodyLines: string[];
  }> = [];
  let current: (typeof sections)[number] | null = null;

  const headingColors: string[] = [];
  const headingAligns: Array<'center' | 'left' | 'right'> = [];
  const headingBolds: boolean[] = [];
  const headingUppercases: boolean[] = [];
  const headingFonts: InteriorFontFamily[] = [];
  const headingSizes: number[] = [];

  for (const para of parsedParas) {
    if (para.isEmptyBreak) {
      if (current && current.bodyLines.length > 0 && current.bodyLines[current.bodyLines.length - 1] !== '') {
        current.bodyLines.push('');
      }
      continue;
    }

    const styleKey = `${para.styleVal} ${para.styleName}`;
    const isStyleH1 = /(heading\s*1|titulo\s*1|título\s*1|\btitle\b)/.test(styleKey);
    const isStyleH2 = /(heading\s*2|titulo\s*2|título\s*2|heading\s*3|subtitle|subtitulo|subtítulo)/.test(styleKey);
    const isQuote = /(quote|citacao|citação)/.test(styleKey);
    const hasChromatic = Boolean(para.dominantColor && isDistinctChromaticHex(para.dominantColor));
    const isChapterPattern = para.plainText.length <= 120 && CHAPTER_HEADING_RE.test(para.plainText);
    const isLargerHeading = Boolean(para.fontSizePt && para.fontSizePt >= bodyMedianSize * 1.15);

    const isChapterHeading =
      autoSplit &&
      (isStyleH1 ||
        (isChapterPattern && (hasChromatic || para.isBold || isLargerHeading || para.align === 'center')) ||
        (hasChromatic &&
          para.plainText.length <= 95 &&
          (isLargerHeading || (para.isBold && para.align === 'center'))));

    if (isChapterHeading) {
      if (current && current.bodyLines.join('\n').trim().length > 0) {
        sections.push(current);
      }
      const chColor = hasChromatic ? para.dominantColor : undefined;
      if (chColor) headingColors.push(chColor);
      if (para.align === 'center' || para.align === 'left' || para.align === 'right') {
        headingAligns.push(para.align);
      }
      headingBolds.push(para.isBold);
      headingUppercases.push(isAllCapsTitle(para.plainText));
      if (para.fontFamily) headingFonts.push(para.fontFamily);
      if (para.fontSizePt) headingSizes.push(para.fontSizePt);

      current = {
        title: para.plainText.trim(),
        type: inferChapterType(para.plainText),
        ...(chColor ? { titleColor: chColor } : {}),
        bodyLines: [],
      };
      continue;
    }

    if (!current) {
      current = {
        title: detectedTitle || baseName || 'Capítulo 1',
        type: 'capitulo',
        bodyLines: [],
      };
    }

    if (isStyleH2) {
      current.bodyLines.push(`## ${para.plainText}`);
    } else if (isQuote) {
      current.bodyLines.push(`> ${para.formattedText}`);
    } else {
      // Preserve bold/italic/underline/strike without wrapping whole paragraph in ** unless user did
      current.bodyLines.push(para.formattedText);
    }
  }

  if (current && current.bodyLines.join('\n').trim().length > 0) {
    sections.push(current);
  }

  let chapters: ParsedChapterDraft[] = [];
  if (sections.length > 0) {
    chapters = sections.flatMap((sec) =>
      splitOversizedContent(sec.title, sec.type, sec.bodyLines.join('\n\n'), {
        titleColor: sec.titleColor,
        headingKind: 'capitulo',
      })
    );
  } else {
    const fullText = parsedParas
      .filter((p) => !p.isEmptyBreak)
      .map((p) => p.formattedText)
      .join('\n\n');
    chapters = splitTextIntoChapters(fullText, detectedTitle || baseName, autoSplit);
  }

  const dominantHeadingColor = pickDominantHeadingColor(headingColors);
  const reconciledDocx = reconcileHeadingColors(chapters, dominantHeadingColor);
  chapters = reconciledDocx.chapters;
  const hasMixedColors = reconciledDocx.hasMixedColors;
  const detectedHeadingAlign = pickMode(headingAligns);
  const detectedHeadingBold =
    headingBolds.length > 0 ? headingBolds.filter(Boolean).length >= headingBolds.length * 0.5 : undefined;
  const detectedHeadingUppercase =
    headingUppercases.length > 0
      ? headingUppercases.filter(Boolean).length >= headingUppercases.length * 0.6
      : undefined;
  const detectedHeadingFontFamily = pickMode(headingFonts);
  const detectedHeadingFontSizePt = headingSizes.length > 0 ? Math.round(pickMode(headingSizes)!) : undefined;

  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    formatLabel: 'Word (DOCX)',
    extension: 'docx',
    detectedTitle: detectedTitle || baseName,
    detectedAuthor,
    ...(dominantHeadingColor ? { detectedHeadingColor: dominantHeadingColor } : {}),
    ...(headingColors.length > 0 ? { detectedHeadingColorCount: headingColors.length } : {}),
    ...(hasMixedColors ? { detectedHeadingHasMixedColors: true } : {}),
    ...(detectedHeadingAlign ? { detectedHeadingAlign } : {}),
    ...(detectedHeadingBold !== undefined ? { detectedHeadingBold } : {}),
    ...(detectedHeadingUppercase !== undefined ? { detectedHeadingUppercase } : {}),
    ...(detectedHeadingFontFamily ? { detectedHeadingFontFamily } : {}),
    ...(detectedHeadingFontSizePt ? { detectedHeadingFontSizePt } : {}),
    detectedBodyTextColor,
    ...(detectedBodyFontFamily ? { detectedBodyFontFamily } : {}),
    ...(detectedBodyFontSizePt ? { detectedBodyFontSizePt } : {}),
    ...(detectedBodyTextAlign ? { detectedBodyTextAlign } : {}),
    chapters,
    totalWords: chapters.reduce((s, c) => s + c.wordCount, 0),
    warnings: [],
  };
}

function resolveZipPath(baseFilePath: string, relativeHref: string): string {
  const cleanHref = relativeHref.split('#')[0];
  if (!baseFilePath.includes('/')) return cleanHref;
  const baseParts = baseFilePath.split('/').slice(0, -1);
  for (const seg of cleanHref.split('/')) {
    if (seg === '..') baseParts.pop();
    else if (seg && seg !== '.') baseParts.push(seg);
  }
  return baseParts.join('/');
}

async function parseEpub(file: File, autoSplit: boolean): Promise<ParsedManuscriptResult> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const warnings: string[] = [];
  const parser = new DOMParser();

  const containerXmlFile = zip.file('META-INF/container.xml');
  if (!containerXmlFile) {
    throw new Error('Arquivo EPUB inválido (META-INF/container.xml ausente).');
  }
  const containerDoc = parser.parseFromString(await containerXmlFile.async('text'), 'application/xml');
  const rootfile = containerDoc.getElementsByTagNameNS('*', 'rootfile')[0];
  const opfPath = rootfile?.getAttribute('full-path');
  if (!opfPath || !zip.file(opfPath)) {
    throw new Error('Arquivo OPF interno do EPUB não encontrado.');
  }

  const opfDoc = parser.parseFromString(await zip.file(opfPath)!.async('text'), 'application/xml');
  const detectedTitle =
    opfDoc.getElementsByTagNameNS('*', 'title')[0]?.textContent?.trim() || file.name.replace(/\.[^.]+$/, '');
  const detectedAuthor =
    opfDoc.getElementsByTagNameNS('*', 'creator')[0]?.textContent?.trim() || undefined;
  const detectedSynopsis =
    opfDoc.getElementsByTagNameNS('*', 'description')[0]?.textContent?.replace(/<[^>]+>/g, '').trim() ||
    undefined;

  // Build manifest id -> href map
  const manifest = new Map<string, string>();
  Array.from(opfDoc.getElementsByTagNameNS('*', 'item')).forEach((item) => {
    const id = item.getAttribute('id');
    const href = item.getAttribute('href');
    if (id && href) {
      manifest.set(id, resolveZipPath(opfPath, decodeURIComponent(href)));
    }
  });

  // Read spine order
  const spineItems = Array.from(opfDoc.getElementsByTagNameNS('*', 'itemref'))
    .map((ref) => manifest.get(ref.getAttribute('idref') || ''))
    .filter((p): p is string => Boolean(p));

  const orderedPaths =
    spineItems.length > 0
      ? spineItems
      : Object.keys(zip.files).filter((k) => /\.(x?html)$/i.test(k)).sort();

  const chapters: ParsedChapterDraft[] = [];
  const allHeadingColors: string[] = [];
  const allHeadingAligns: Array<'center' | 'left' | 'right'> = [];
  const allHeadingFonts: InteriorFontFamily[] = [];
  const allHeadingBolds: boolean[] = [];
  const allBodyColors: string[] = [];
  const allBodyFonts: InteriorFontFamily[] = [];
  const allBodyAligns: Array<'left' | 'justify'> = [];

  for (const chPath of orderedPaths) {
    const f = zip.file(chPath);
    if (!f) continue;
    const html = await f.async('text');
    const parsed = htmlToStructuredText(html);
    if (parsed.text.trim().length < 25) continue;

    allHeadingColors.push(...parsed.detectedHeadingColors);
    allHeadingAligns.push(...parsed.detectedHeadingAligns);
    allHeadingFonts.push(...parsed.detectedHeadingFonts);
    allHeadingBolds.push(...parsed.detectedHeadingBolds);
    allBodyColors.push(...parsed.detectedBodyColors);
    allBodyFonts.push(...parsed.detectedBodyFonts);
    allBodyAligns.push(...parsed.detectedBodyAligns);

    if (autoSplit && parsed.sections.length > 1) {
      for (const sec of parsed.sections) {
        const title = sec.title || `Capítulo ${chapters.length + 1}`;
        chapters.push(
          ...splitOversizedContent(title, inferChapterType(title), sec.content, {
            titleColor: sec.titleColor,
            headingKind: 'capitulo',
          })
        );
      }
    } else {
      const title =
        parsed.sections[0]?.title ||
        parsed.title ||
        `Capítulo ${chapters.length + 1}`;
      chapters.push(
        ...splitOversizedContent(title, inferChapterType(title), parsed.text, {
          titleColor: parsed.sections[0]?.titleColor,
          headingKind: 'capitulo',
        })
      );
    }
  }

  if (chapters.length === 0) {
    warnings.push('Nenhum texto legível foi encontrado neste EPUB (pode conter apenas imagens ou DRM).');
  }

  const dominantHeadingColor = pickDominantHeadingColor(allHeadingColors);
  const reconciledEpub = reconcileHeadingColors(chapters, dominantHeadingColor);
  const finalEpubChapters = reconciledEpub.chapters;
  const hasMixedColors = reconciledEpub.hasMixedColors;
  const headingUppercases = finalEpubChapters.map((c) => isAllCapsTitle(c.title));
  const detectedHeadingAlign = pickMode(allHeadingAligns);
  const detectedHeadingFontFamily = pickMode(allHeadingFonts);
  const detectedHeadingBold =
    allHeadingBolds.length > 0
      ? allHeadingBolds.filter(Boolean).length >= allHeadingBolds.length * 0.5
      : undefined;
  const detectedHeadingUppercase =
    headingUppercases.length > 0
      ? headingUppercases.filter(Boolean).length >= headingUppercases.length * 0.6
      : undefined;
  const detectedBodyTextColor = pickMode(allBodyColors);
  const detectedBodyFontFamily = pickMode(allBodyFonts);
  const detectedBodyTextAlign = pickMode(allBodyAligns);

  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    formatLabel: 'eBook (EPUB)',
    extension: 'epub',
    detectedTitle,
    detectedAuthor,
    detectedSynopsis,
    ...(dominantHeadingColor ? { detectedHeadingColor: dominantHeadingColor } : {}),
    ...(allHeadingColors.length > 0 ? { detectedHeadingColorCount: allHeadingColors.length } : {}),
    ...(hasMixedColors ? { detectedHeadingHasMixedColors: true } : {}),
    ...(detectedHeadingAlign ? { detectedHeadingAlign } : {}),
    ...(detectedHeadingBold !== undefined ? { detectedHeadingBold } : {}),
    ...(detectedHeadingUppercase !== undefined ? { detectedHeadingUppercase } : {}),
    ...(detectedHeadingFontFamily ? { detectedHeadingFontFamily } : {}),
    ...(detectedBodyTextColor ? { detectedBodyTextColor } : {}),
    ...(detectedBodyFontFamily ? { detectedBodyFontFamily } : {}),
    ...(detectedBodyTextAlign ? { detectedBodyTextAlign } : {}),
    chapters: finalEpubChapters,
    totalWords: finalEpubChapters.reduce((s, c) => s + c.wordCount, 0),
    warnings,
  };
}

async function parseOdt(file: File, autoSplit: boolean): Promise<ParsedManuscriptResult> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const contentFile = zip.file('content.xml');
  if (!contentFile) {
    throw new Error('Arquivo ODT inválido (content.xml ausente).');
  }
  const parser = new DOMParser();
  const xml = parser.parseFromString(await contentFile.async('text'), 'application/xml');

  const lines: string[] = [];
  const walker = xml.createTreeWalker(xml.documentElement, NodeFilter.SHOW_ELEMENT);
  let node: Node | null = walker.currentNode;
  while (node) {
    const el = node as Element;
    const local = el.localName;
    if (local === 'h') {
      const level = Number(el.getAttribute('text:outline-level') || 1);
      const t = (el.textContent || '').trim();
      if (t) lines.push(level <= 1 ? `# ${t}` : `## ${t}`);
    } else if (local === 'p') {
      const t = (el.textContent || '').trim();
      if (t) lines.push(t);
    }
    node = walker.nextNode();
  }

  let detectedTitle: string | undefined;
  let detectedAuthor: string | undefined;
  const metaFile = zip.file('meta.xml');
  if (metaFile) {
    const meta = parser.parseFromString(await metaFile.async('text'), 'application/xml');
    detectedTitle = meta.getElementsByTagNameNS('*', 'title')[0]?.textContent?.trim() || undefined;
    detectedAuthor =
      meta.getElementsByTagNameNS('*', 'creator')[0]?.textContent?.trim() ||
      meta.getElementsByTagNameNS('*', 'initial-creator')[0]?.textContent?.trim() ||
      undefined;
  }

  const baseName = file.name.replace(/\.[^.]+$/, '');
  const chapters = splitTextIntoChapters(lines.join('\n\n'), detectedTitle || baseName, autoSplit);
  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    formatLabel: 'OpenDocument (ODT)',
    extension: 'odt',
    detectedTitle: detectedTitle || baseName,
    detectedAuthor,
    chapters,
    totalWords: chapters.reduce((s, c) => s + c.wordCount, 0),
    warnings: [],
  };
}

async function parsePdf(
  file: File,
  autoSplit: boolean,
  onProgress?: (info: ParseProgressInfo) => void
): Promise<ParsedManuscriptResult> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({
    data: bytes,
    useSystemFonts: true,
    stopAtErrors: false,
  });
  const pdf = await loadingTask.promise;
  const totalPages = pdf.numPages;

  let detectedTitle: string | undefined;
  let detectedAuthor: string | undefined;
  try {
    const meta = await pdf.getMetadata();
    const info = (meta.info || {}) as Record<string, unknown>;
    if (typeof info.Title === 'string') {
      const candidateTitle = info.Title.trim();
      const isGenericExportTitle =
        /^(?:output|document|documento|untitled|sem[\s_-]*t[ií]tulo|microsoft word.*|libreoffice.*|print|page\s*1)$/i.test(
          candidateTitle
        );
      if (candidateTitle && !isGenericExportTitle) detectedTitle = candidateTitle;
    }
    if (typeof info.Author === 'string' && info.Author.trim()) detectedAuthor = info.Author.trim();
  } catch {
    // Metadata optional
  }

  const imageOps = new Set<number>([
    pdfjsLib.OPS.paintImageXObject,
    pdfjsLib.OPS.paintImageMaskXObject,
  ]);
  const inlineOp = (pdfjsLib.OPS as Record<string, number>).paintInlineImageXObject;
  if (typeof inlineOp === 'number') imageOps.add(inlineOp);

  const opsEnum = {
    save: pdfjsLib.OPS.save,
    restore: pdfjsLib.OPS.restore,
    transform: pdfjsLib.OPS.transform,
    beginText: pdfjsLib.OPS.beginText,
    endText: pdfjsLib.OPS.endText,
    setTextMatrix: pdfjsLib.OPS.setTextMatrix,
    moveText: pdfjsLib.OPS.moveText,
    setLeadingMoveText: pdfjsLib.OPS.setLeadingMoveText,
    setLeading: pdfjsLib.OPS.setLeading,
    nextLine: pdfjsLib.OPS.nextLine,
    setFont: pdfjsLib.OPS.setFont,
    setFillRGBColor: pdfjsLib.OPS.setFillRGBColor,
    setFillGray: pdfjsLib.OPS.setFillGray,
    setFillCMYKColor: pdfjsLib.OPS.setFillCMYKColor,
    setFillColor: (pdfjsLib.OPS as Record<string, number>).setFillColor,
    setFillColorN: (pdfjsLib.OPS as Record<string, number>).setFillColorN,
    setFillColorSpace: (pdfjsLib.OPS as Record<string, number>).setFillColorSpace,
    paintFormXObjectBegin: (pdfjsLib.OPS as Record<string, number>).paintFormXObjectBegin,
    paintFormXObjectEnd: (pdfjsLib.OPS as Record<string, number>).paintFormXObjectEnd,
    showText: pdfjsLib.OPS.showText,
    showSpacedText: pdfjsLib.OPS.showSpacedText,
    nextLineShowText: pdfjsLib.OPS.nextLineShowText,
    nextLineSetSpacingShowText: pdfjsLib.OPS.nextLineSetSpacingShowText,
  };

  const pagesText: string[] = [];
  const allStructuredLines: PdfLineInfo[] = [];
  const fontSizeSamples: number[] = [];
  const edgeHeaderCounts = new Map<string, number>();
  const edgeHeaderExactCounts = new Map<string, number>();
  const bodyColorCounts = new Map<string, number>();
  const emptyOrImageOnlyPages: number[] = [];
  const failedPages: number[] = [];
  let lowTextPageCount = 0;
  let imagePagesDetected = 0;
  let processedPageCount = 0;

  for (let pNum = 1; pNum <= totalPages; pNum++) {
    if (onProgress && (pNum === 1 || pNum % 5 === 0 || pNum === totalPages)) {
      onProgress({
        phase: 'Extraindo texto e cores do PDF',
        current: pNum,
        total: totalPages,
      });
    }

    try {
      const page = await pdf.getPage(pNum);
      const viewport = page.getViewport({ scale: 1 });
      const pageWidth = viewport.width || 453;
      const pageHeight = viewport.height || 652;

      // Single operator list pass: detect embedded images + extract exact text fill colors
      let colorRuns: ReturnType<typeof extractTextColorRunsFromOps> = [];
      try {
        const opList = await page.getOperatorList();
        if (Array.isArray(opList.fnArray)) {
          if (opList.fnArray.some((fn) => imageOps.has(fn))) {
            imagePagesDetected += 1;
          }
          colorRuns = extractTextColorRunsFromOps(opList.fnArray, opList.argsArray, opsEnum, (fontId) => {
            try {
              if (page.commonObjs.has(fontId)) {
                const fontObj = page.commonObjs.get(fontId) as {
                  name?: string;
                  loadedName?: string;
                  bold?: boolean;
                };
                if (fontObj?.bold) return true;
                return /bold|black|heavy|semibold|demi/i.test(fontObj?.name || fontObj?.loadedName || '');
              }
            } catch {
              // ignore font lookup error
            }
            return false;
          });
        }
      } catch {
        // Ignore operator list inspection errors
      }

      const tc = await page.getTextContent({ includeMarkedContent: false });
      const rawItems = tc.items as Array<{
        str?: string;
        hasEOL?: boolean;
        transform?: number[];
        height?: number;
        width?: number;
        fontName?: string;
      }>;

      const styles = (tc.styles || {}) as Record<string, { fontFamily?: string }>;

      // Sort items top-to-bottom Y then left-to-right X BEFORE bucketing so lines never drift/merge
      const textItems = rawItems
        .filter((it) => typeof it.str === 'string' && it.str.length > 0)
        .map((it) => {
          const tf = Array.isArray(it.transform) ? it.transform : [];
          const sx = Math.hypot(Number(tf[0]) || 0, Number(tf[1]) || 0);
          const sy = Math.hypot(Number(tf[2]) || 0, Number(tf[3]) || 0);
          const computedH =
            typeof it.height === 'number' && it.height > 0 ? it.height : sy > 0 ? sy : sx > 0 ? sx : 11;
          return {
            str: it.str as string,
            hasEOL: Boolean(it.hasEOL),
            x: Number(tf[4]) || 0,
            y: Number(tf[5]) || 0,
            w: typeof it.width === 'number' && it.width > 0 ? it.width : 0,
            h: computedH,
            fontName: it.fontName || '',
          };
        })
        .sort((a, b) => b.y - a.y || a.x - b.x);

      // Group items by baseline Y with tight tolerance to prevent merging adjacent lines
      const rowBuckets: Array<{ y: number; h: number; items: typeof textItems }> = [];
      for (const it of textItems) {
        const match = rowBuckets.find(
          (b) => Math.abs(b.y - it.y) <= Math.max(2.5, Math.min(it.h, b.h) * 0.35)
        );
        if (match) {
          match.items.push(it);
          if (it.h > match.h) match.h = it.h;
        } else {
          rowBuckets.push({ y: it.y, h: it.h, items: [it] });
        }
      }
      rowBuckets.sort((a, b) => b.y - a.y);

      const pageLines: PdfLineInfo[] = [];
      const plainLines: string[] = [];
      let prevY: number | null = null;
      let prevH = 11;

      for (let bIdx = 0; bIdx < rowBuckets.length; bIdx++) {
        const bucket = rowBuckets[bIdx];
        bucket.items.sort((a, b) => a.x - b.x);
        // Assemble text using REAL horizontal gap geometry (avoids splitting kerned words like "E lias")
        let lineText = '';
        let prevEndX: number | null = null;
        let prevItemH = bucket.h;
        for (const item of bucket.items) {
          if (!lineText) {
            lineText = item.str;
          } else {
            const gap = prevEndX !== null ? item.x - prevEndX : 0;
            const spaceThreshold = Math.max(1.2, Math.min(prevItemH, item.h) * 0.16);
            const hasBoundarySpace = lineText.endsWith(' ') || item.str.startsWith(' ');
            const afterHyphen = lineText.endsWith('-');
            if (!hasBoundarySpace && !afterHyphen && gap > spaceThreshold) {
              lineText += ` ${item.str}`;
            } else {
              lineText += item.str;
            }
          }
          const estW = item.w > 0 ? item.w : item.str.length * item.h * 0.45;
          prevEndX = item.x + estW;
          prevItemH = item.h;
        }
        lineText = lineText
          .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]/g, '')
          .replace(/\u00A0/g, ' ')
          .replace(/[ \t]{2,}/g, ' ')
          .trim();

        if (!lineText) continue;

        const minX = bucket.items[0].x;
        const lastItem = bucket.items[bucket.items.length - 1];
        const maxX = lastItem.x + (lastItem.w || lineText.length * bucket.h * 0.48);
        const lineCenter = (minX + maxX) / 2;
        const isCentered = Math.abs(lineCenter - pageWidth / 2) <= pageWidth * 0.14;

        // Match color runs accurately by baseline Y + horizontal X overlap first, then wider Y + text match fallback
        const yTol = Math.max(4.5, bucket.h * 0.7);
        const yMatchingRuns = colorRuns.filter((r) => Math.abs(r.y - bucket.y) <= yTol);
        const xyMatchingRuns = yMatchingRuns.filter(
          (r) => r.x >= minX - 24 && r.x <= maxX + 24
        );
        const normLineText = lineText.replace(/\s+/g, '').toLowerCase();
        const textMatchingRuns =
          xyMatchingRuns.length === 0
            ? colorRuns.filter((r) => {
                if (Math.abs(r.y - bucket.y) > Math.max(8, bucket.h * 1.25)) return false;
                const rt = r.text.replace(/\s+/g, '').toLowerCase();
                return rt.length >= 2 && (normLineText.includes(rt) || rt.includes(normLineText));
              })
            : [];
        const matchingRuns =
          xyMatchingRuns.length > 0
            ? xyMatchingRuns
            : textMatchingRuns.length > 0
              ? textMatchingRuns
              : yMatchingRuns;

        let lineColor = '#14181F';
        let lineBold = false;
        let lineFontSize = bucket.h;

        if (matchingRuns.length > 0) {
          // Pick dominant color weighted by character length
          const colorWeights = new Map<string, number>();
          let boldWeight = 0;
          let totalWeight = 0;
          for (const run of matchingRuns) {
            const w = Math.max(1, run.text.length);
            colorWeights.set(run.color, (colorWeights.get(run.color) || 0) + w);
            if (run.isBold) boldWeight += w;
            totalWeight += w;
            if (run.fontSize > lineFontSize) lineFontSize = run.fontSize;
          }
          let bestColor = '#14181F';
          let bestW = 0;
          for (const [col, w] of colorWeights.entries()) {
            if (w > bestW) {
              bestW = w;
              bestColor = col;
            }
          }
          // If a chromatic run represents at least 45% of matched chars (e.g. colored heading next to punctuation/number), preserve it
          const chromaticCandidates = Array.from(colorWeights.entries()).filter(([col]) =>
            isDistinctChromaticHex(col)
          );
          if (!isDistinctChromaticHex(bestColor) && chromaticCandidates.length > 0 && totalWeight > 0) {
            chromaticCandidates.sort((a, b) => b[1] - a[1]);
            if (chromaticCandidates[0][1] >= totalWeight * 0.45) {
              bestColor = chromaticCandidates[0][0];
            }
          }
          lineColor = bestColor;
          lineBold = boldWeight >= totalWeight * 0.5;
        } else {
          // Fallback: check fontName/style for boldness
          const fn = bucket.items[0].fontName;
          const fam = styles[fn]?.fontFamily || '';
          lineBold = /bold|black|heavy/i.test(fn) || /bold/i.test(fam);
        }

        const isBlue = isEditorialBlueHex(lineColor);
        const isNeutralDark = isNeutralDarkHex(lineColor);

        if (prevY !== null && Math.abs(prevY - bucket.y) > Math.max(prevH, bucket.h) * 1.65) {
          plainLines.push('');
        }
        plainLines.push(lineText);

        const gapBefore = prevY !== null ? Math.abs(prevY - bucket.y) - prevH : bucket.h * 1.5;
        const nextBucket = rowBuckets[bIdx + 1];
        const gapAfter = nextBucket ? Math.abs(bucket.y - nextBucket.y) - bucket.h : bucket.h * 1.5;

        const info: PdfLineInfo = {
          text: lineText,
          x: minX,
          xEnd: maxX,
          y: bucket.y,
          fontSize: lineFontSize,
          color: lineColor,
          isBold: lineBold,
          isCentered,
          isBlue,
          isNeutralDark,
          pageNum: pNum,
          pageWidth,
          pageHeight,
          gapBefore: Math.max(0, gapBefore),
          gapAfter: Math.max(0, gapAfter),
        };
        pageLines.push(info);

        if (lineText.length >= 35) {
          fontSizeSamples.push(lineFontSize);
          if (isNeutralDark) {
            bodyColorCounts.set(lineColor, (bodyColorCounts.get(lineColor) || 0) + lineText.length);
          }
        }
        const isEdge = info.y > pageHeight * 0.89 || info.y < pageHeight * 0.085;
        if (isEdge) {
          const exactEdge = normalizeHeadingCandidate(lineText)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim();
          const normEdge = exactEdge.replace(/\d+/g, '#');
          if (exactEdge && !/^\d+$/.test(exactEdge)) {
            edgeHeaderExactCounts.set(exactEdge, (edgeHeaderExactCounts.get(exactEdge) || 0) + 1);
          }
          // Do not treat sequential chapter headings ("CAPÍTULO 1" .. "CAPÍTULO 24") as a repeated running header
          if (normEdge && normEdge !== '#' && !isExplicitHeadingText(lineText)) {
            edgeHeaderCounts.set(normEdge, (edgeHeaderCounts.get(normEdge) || 0) + 1);
          }
        }

        prevY = bucket.y;
        prevH = bucket.h;
      }

      const joined = rejoinLineBreakHyphens(plainLines.join('\n'))
        .replace(/\n{3,}/g, '\n\n')
        .trim();

      processedPageCount += 1;
      if (!joined) {
        emptyOrImageOnlyPages.push(pNum);
      } else {
        if (joined.length < 40) lowTextPageCount += 1;
        pagesText.push(joined);
        allStructuredLines.push(...pageLines);
      }

      page.cleanup();
    } catch {
      failedPages.push(pNum);
    }
  }

  try {
    await loadingTask.destroy();
  } catch {
    // Cleanup optional
  }

  // Compute median body font size across the entire document
  const sortedSizes = [...fontSizeSamples].sort((a, b) => a - b);
  const bodyMedianFontSize =
    sortedSizes.length > 0 ? sortedSizes[Math.floor(sortedSizes.length / 2)] : 11;

  // Identify repeated running headers/footers appearing on >= 3 pages
  const repeatedHeaderNorms = new Set<string>();
  const repeatedExactHeaderNorms = new Set<string>();
  const repeatThreshold = totalPages >= 6 ? 3 : 99;
  for (const [k, cnt] of edgeHeaderCounts.entries()) {
    if (cnt >= repeatThreshold) repeatedHeaderNorms.add(k);
  }
  for (const [k, cnt] of edgeHeaderExactCounts.entries()) {
    if (cnt >= repeatThreshold) repeatedExactHeaderNorms.add(k);
  }

  // Merge split bare "CAPÍTULO" / "CHAPTER" lines with immediately following number/Roman line on the same page
  const mergedStructuredLines: PdfLineInfo[] = [];
  for (let i = 0; i < allStructuredLines.length; i++) {
    const ln = allStructuredLines[i];
    const next = allStructuredLines[i + 1];
    const cleanTxt = collapseLetterSpacedHeading(normalizeHeadingCandidate(ln.text));
    const nextTxt = next ? normalizeHeadingCandidate(next.text) : '';
    if (
      next &&
      ln.pageNum === next.pageNum &&
      Math.abs(ln.y - next.y) <= Math.max(40, Math.max(ln.fontSize, next.fontSize) * 4.2) &&
      BARE_CHAPTER_WORD_RE.test(cleanTxt) &&
      CHAPTER_NUMBER_ONLY_RE.test(nextTxt)
    ) {
      mergedStructuredLines.push({
        ...ln,
        text: `${cleanTxt} ${nextTxt}`.replace(/\s+/g, ' ').trim(),
        y: next.y,
        fontSize: Math.max(ln.fontSize, next.fontSize),
        isBold: ln.isBold || next.isBold,
        isBlue: ln.isBlue || next.isBlue,
        color: isDistinctChromaticHex(ln.color) ? ln.color : next.color,
        gapAfter: next.gapAfter,
      });
      i += 1;
    } else {
      mergedStructuredLines.push(ln);
    }
  }

  // Identify dominant dark body color
  let detectedBodyTextColor = '#14181F';
  let bestBodyW = 0;
  for (const [col, w] of bodyColorCounts.entries()) {
    if (w > bestBodyW) {
      bestBodyW = w;
      detectedBodyTextColor = col;
    }
  }

  // Classify every line across the PDF
  const classifiedLines = mergedStructuredLines.map((ln) => ({
    ...ln,
    kind: classifyPdfLine(ln, bodyMedianFontSize, repeatedHeaderNorms, repeatedExactHeaderNorms),
  }));

  // Guard: cover/title lines on page 1 (e.g. colored 20pt book title or genre tagline)
  // must not become fake chapters when explicit chapters exist on later pages.
  const hasExplicitLaterChapter = classifiedLines.some(
    (ln) =>
      ln.pageNum > 1 &&
      ln.kind === 'capitulo' &&
      EXPLICIT_CHAPTER_RE.test(normalizeHeadingCandidate(ln.text))
  );
  if (hasExplicitLaterChapter) {
    for (const ln of classifiedLines) {
      if (ln.pageNum !== 1 || ln.kind !== 'capitulo') continue;
      const norm = normalizeHeadingCandidate(ln.text);
      if (!EXPLICIT_CHAPTER_RE.test(norm) && !EXPLICIT_SPECIAL_SECTION_RE.test(norm)) {
        ln.kind = 'subtitulo';
      }
    }
  }

  // Book-level fallback promotion: if explicit chapter detection found < 3 chapters,
  // promote consistent large display subtitles (e.g. Aptos Display 20pt headings whose color space was masked)
  // or repeated Parte/Seção markers so a 24-chapter book never collapses into giant 199k-char chunks.
  let chapterHeadingLines = classifiedLines.filter((ln) => ln.kind === 'capitulo');
  if (chapterHeadingLines.length < 3) {
    const largeDisplaySubs = classifiedLines.filter((ln) => {
      if (ln.kind !== 'subtitulo') return false;
      const clean = normalizeHeadingCandidate(ln.text);
      if (!clean || clean.length > 85) return false;
      if (/[.!?…;]$/.test(clean) && clean.split(/\s+/).length >= 6) return false;
      return (
        ln.fontSize >= bodyMedianFontSize * 1.22 ||
        (ln.fontSize >= bodyMedianFontSize * 1.1 && (ln.isCentered || isAllCapsTitle(clean)))
      );
    });
    if (largeDisplaySubs.length >= 3) {
      const promoteSet = new Set(largeDisplaySubs);
      for (const ln of classifiedLines) {
        if (promoteSet.has(ln)) ln.kind = 'capitulo';
      }
      chapterHeadingLines = classifiedLines.filter((ln) => ln.kind === 'capitulo');
    } else {
      const partLines = classifiedLines.filter((ln) => ln.kind === 'parte');
      if (partLines.length >= 3) {
        for (const ln of partLines) ln.kind = 'capitulo';
        chapterHeadingLines = classifiedLines.filter((ln) => ln.kind === 'capitulo');
      }
    }
  }
  const detectedHeadingColors = chapterHeadingLines
    .filter((ln) => ln.isBlue || isDistinctChromaticHex(ln.color))
    .map((ln) => ln.color);
  const dominantHeadingColor = pickDominantHeadingColor(detectedHeadingColors);
  const centeredHeadingCount = chapterHeadingLines.filter((ln) => ln.isCentered).length;
  const boldHeadingCount = chapterHeadingLines.filter((ln) => ln.isBold).length;
  const uppercaseHeadingCount = chapterHeadingLines.filter((ln) => isAllCapsTitle(ln.text)).length;
  const headingSizeVotes = chapterHeadingLines
    .map((ln) => Math.round(ln.fontSize))
    .filter((sz) => Number.isFinite(sz) && sz >= 8 && sz <= 48);
  const detectedHeadingFontSizePt = pickMode(headingSizeVotes);

  const baseName = file.name.replace(/\.[^.]+$/, '');
  const fullText = pagesText.join('\n\n');
  const rawExtractedChars = fullText.length;
  const rawExtractedWords = countWords(fullText);

  const strippedHeaderEntries = classifiedLines.filter((ln) => ln.kind === 'cabecalho');
  const strippedHeaderText = strippedHeaderEntries.map((ln) => ln.text).join('\n');
  const strippedHeaderLines = strippedHeaderEntries.length;
  const strippedHeaderChars = strippedHeaderText.length;
  const strippedHeaderWords = countWords(strippedHeaderText);

  const bodyOnlyText = classifiedLines
    .filter((ln) => ln.kind !== 'cabecalho' && ln.kind !== 'capitulo')
    .map((ln) => ln.text)
    .join('\n');
  let extractedChars = rawExtractedChars;
  let extractedWords = rawExtractedWords;

  let chapters: ParsedChapterDraft[] = [];
  if (autoSplit && chapterHeadingLines.length > 0) {
    // Build chapters from color/structure-aware classification (preserving ANY exact chromatic color per chapter!)
    const sections: Array<{
      title: string;
      type: ChapterType;
      titleColor?: string;
      headingKind: HeadingKind;
      bodyLines: string[];
      lastHeadingPage: number;
      lastHeadingY: number;
    }> = [];
    let current: (typeof sections)[number] | null = null;

    for (let i = 0; i < classifiedLines.length; i++) {
      const ln = classifiedLines[i];
      if (ln.kind === 'cabecalho') continue;

      const lineHasHeadingColor = ln.isBlue || isDistinctChromaticHex(ln.color);

      if (ln.kind === 'capitulo') {
        const sameTitleContinuation =
          current &&
          current.bodyLines.length === 0 &&
          current.lastHeadingPage === ln.pageNum &&
          Math.abs(current.lastHeadingY - ln.y) <= Math.max(28, ln.fontSize * 3.5) &&
          (lineHasHeadingColor === Boolean(current.titleColor) || ln.isCentered || isAllCapsTitle(ln.text));

        if (sameTitleContinuation && current) {
          // Join wrapped multi-line headings with a plain space (never invent an em-dash not in the file)
          current.title = `${current.title} ${ln.text}`.replace(/\s+/g, ' ').trim();
          current.lastHeadingY = ln.y;
          if (!current.titleColor && lineHasHeadingColor) current.titleColor = ln.color;
          continue;
        }

        // Deduplicate accidental repeated heading right after same title with empty/tiny body
        if (
          current &&
          normalizeHeadingDedupKey(current.title) === normalizeHeadingDedupKey(ln.text) &&
          current.bodyLines.join(' ').trim().length < 10
        ) {
          if (!current.titleColor && lineHasHeadingColor) current.titleColor = ln.color;
          current.lastHeadingPage = ln.pageNum;
          current.lastHeadingY = ln.y;
          continue;
        }

        if (current && current.bodyLines.join('\n').trim().length > 0) {
          sections.push(current);
        }
        current = {
          title: ln.text.trim(),
          type: inferChapterType(ln.text),
          titleColor: lineHasHeadingColor ? ln.color : undefined,
          headingKind: 'capitulo',
          bodyLines: [],
          lastHeadingPage: ln.pageNum,
          lastHeadingY: ln.y,
        };
        continue;
      }

      if (!current) {
        current = {
          title: 'Abertura',
          type: 'prefacio',
          headingKind: 'subtitulo',
          bodyLines: [],
          lastHeadingPage: -1,
          lastHeadingY: -1,
        };
      }

      // Estimate typical left margin of body lines for faithful paragraph indent detection
      const prevLine = i > 0 ? classifiedLines[i - 1] : null;
      const bodyLeftX =
        allStructuredLines.length > 0
          ? Math.min(
              ...classifiedLines
                .slice(Math.max(0, i - 25), Math.min(classifiedLines.length, i + 25))
                .filter((l) => l.kind === 'texto' && l.text.length >= 25)
                .map((l) => l.x)
                .concat([ln.x])
            )
          : ln.x;
      const startsDialogue = /^[-–—]\s*\S/.test(ln.text);
      const isIndented = ln.x > bodyLeftX + Math.max(8, ln.fontSize * 0.7);
      const prevEndedSentence = Boolean(prevLine && /[.!?…:"”»)\]]$/.test(prevLine.text.trim()));
      const hasVerticalGap = Boolean(
        prevLine &&
          prevLine.pageNum === ln.pageNum &&
          prevLine.kind !== 'cabecalho' &&
          Math.abs(prevLine.y - ln.y) > Math.max(prevLine.fontSize, ln.fontSize) * 1.55
      );
      const isPageBreak = Boolean(prevLine && prevLine.pageNum !== ln.pageNum);

      // Break paragraphs faithfully: on vertical gap, dialogue turn, indented start, or sentence-end page break
      // (NEVER chop a wrapped sentence in half across a PDF page boundary!)
      const shouldBreakPara =
        current.bodyLines.length > 0 &&
        current.bodyLines[current.bodyLines.length - 1] !== '' &&
        (hasVerticalGap ||
          startsDialogue ||
          isIndented ||
          (isPageBreak && prevEndedSentence));

      if (shouldBreakPara) {
        current.bodyLines.push('');
      }

      if (ln.kind === 'parte' || ln.kind === 'subtitulo') {
        // Attach a concise display title sitting right below a bare "CAPÍTULO 1" heading as part of that chapter title
        const isImmediateTitleLine =
          ln.kind === 'subtitulo' &&
          current.bodyLines.length === 0 &&
          current.lastHeadingPage === ln.pageNum &&
          Math.abs(current.lastHeadingY - ln.y) <= Math.max(36, ln.fontSize * 3.8) &&
          !EXPLICIT_CHAPTER_RE.test(normalizeHeadingCandidate(ln.text)) &&
          current.title.length + 1 + ln.text.trim().length <= FIELD_LIMITS.chapterTitle;
        if (isImmediateTitleLine) {
          current.title = `${current.title} ${ln.text.trim()}`.replace(/\s+/g, ' ').trim();
          current.lastHeadingY = ln.y;
        } else {
          if (current.bodyLines.length > 0 && current.bodyLines[current.bodyLines.length - 1] !== '') {
            current.bodyLines.push('');
          }
          current.bodyLines.push(`## ${ln.text}`);
          current.bodyLines.push('');
        }
      } else {
        current.bodyLines.push(ln.text);
      }
    }

    if (current && current.bodyLines.join('\n').trim().length > 0) {
      sections.push(current);
    }

    if (sections.length > 0) {
      chapters = sections.flatMap((sec) => {
        const joinedBody = rejoinLineBreakHyphens(sec.bodyLines.join('\n'))
          .replace(/\n{3,}/g, '\n\n')
          .trim();
        return splitOversizedContent(sec.title, sec.type, joinedBody, {
          // NEVER overwrite a black or differently-colored chapter with another chapter's dominant color
          titleColor: sec.titleColor,
          headingKind: sec.headingKind,
        });
      });
      extractedChars = bodyOnlyText.length;
      extractedWords = countWords(bodyOnlyText);
    }
  }

  if (chapters.length === 0) {
    chapters = splitTextIntoChapters(fullText, detectedTitle || baseName, autoSplit).map((ch) => ({
      ...ch,
      headingKind: 'capitulo' as HeadingKind,
    }));
  }

  const reconciledPdf = reconcileHeadingColors(chapters, dominantHeadingColor);
  chapters = reconciledPdf.chapters;
  const detectedHeadingHasMixedColors = reconciledPdf.hasMixedColors;
  const detectedHeadingUppercase =
    chapterHeadingLines.length > 0
      ? uppercaseHeadingCount >= chapterHeadingLines.length * 0.6
      : false;

  const extractionAudit: PdfExtractionAudit = {
    originalPageCount: totalPages,
    processedPageCount,
    pagesWithText: pagesText.length,
    emptyOrImageOnlyCount: emptyOrImageOnlyPages.length,
    lowTextPageCount,
    imagePagesDetected,
    failedPageCount: failedPages.length,
    extractedChars,
    extractedWords,
    rawExtractedChars,
    rawExtractedWords,
    strippedHeaderLines,
    strippedHeaderWords,
    strippedHeaderChars,
    sampleEmptyPages: emptyOrImageOnlyPages.slice(0, 15),
  };

  const warnings: string[] = [];
  if (pagesText.length === 0) {
    warnings.push(
      `Este PDF (${totalPages} pág.) não possui texto selecionável — parece composto por imagens digitalizadas ou fontes convertidas em curva. Converta-o via OCR ou envie em DOCX/EPUB/TXT.`
    );
  } else {
    if (failedPages.length > 0) {
      warnings.push(
        `Atenção: ${failedPages.length} de ${totalPages} página(s) falharam durante a leitura (ex.: pág. ${failedPages.slice(0, 8).join(', ')}).`
      );
    }
    if (emptyOrImageOnlyPages.length > 0) {
      const pct = Math.round((emptyOrImageOnlyPages.length / totalPages) * 100);
      warnings.push(
        `${emptyOrImageOnlyPages.length} de ${totalPages} páginas (${pct}%) não têm texto selecionável (imagens, gráficos ou páginas em branco; ex.: pág. ${emptyOrImageOnlyPages.slice(0, 10).join(', ')}).`
      );
    }
    if (totalPages >= 10 && pagesText.length / totalPages < 0.7) {
      warnings.push(
        `Cobertura crítica: apenas ${pagesText.length} de ${totalPages} páginas tinham texto extraível. A diagramação automática só receberá essas páginas até que o PDF passe por OCR.`
      );
    }
  }

  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    formatLabel: 'PDF',
    extension: 'pdf',
    detectedTitle: detectedTitle || baseName,
    detectedAuthor,
    ...(dominantHeadingColor ? { detectedHeadingColor: dominantHeadingColor } : {}),
    ...(detectedHeadingColors.length > 0 ? { detectedHeadingColorCount: detectedHeadingColors.length } : {}),
    ...(detectedHeadingHasMixedColors ? { detectedHeadingHasMixedColors: true } : {}),
    detectedHeadingAlign:
      chapterHeadingLines.length > 0 && centeredHeadingCount >= chapterHeadingLines.length * 0.4
        ? 'center'
        : 'left',
    detectedHeadingBold:
      chapterHeadingLines.length > 0 ? boldHeadingCount >= chapterHeadingLines.length * 0.4 : false,
    detectedHeadingUppercase,
    ...(detectedHeadingFontSizePt ? { detectedHeadingFontSizePt } : {}),
    detectedBodyTextColor,
    ...(bodyMedianFontSize >= 8 && bodyMedianFontSize <= 18
      ? { detectedBodyFontSizePt: Math.round(bodyMedianFontSize) }
      : {}),
    pageCountHint: totalPages,
    extractedChars,
    extractedWords,
    extractionAudit,
    chapters,
    totalWords: chapters.reduce((s, c) => s + c.wordCount, 0),
    warnings,
  };
}

async function parseFb2(file: File, autoSplit: boolean): Promise<ParsedManuscriptResult> {
  const xmlText = decodeTextBytes(await file.arrayBuffer());
  const parser = new DOMParser();
  const xml = parser.parseFromString(xmlText, 'application/xml');

  const detectedTitle =
    xml.getElementsByTagName('book-title')[0]?.textContent?.trim() || file.name.replace(/\.[^.]+$/, '');
  const firstName = xml.getElementsByTagName('first-name')[0]?.textContent?.trim() || '';
  const lastName = xml.getElementsByTagName('last-name')[0]?.textContent?.trim() || '';
  const detectedAuthor = [firstName, lastName].filter(Boolean).join(' ') || undefined;
  const detectedSynopsis = xml.getElementsByTagName('annotation')[0]?.textContent?.trim() || undefined;

  const sections = Array.from(xml.getElementsByTagName('section'));
  const chapters: ParsedChapterDraft[] = [];

  if (sections.length > 0 && autoSplit) {
    for (const sec of sections) {
      if (sec.getElementsByTagName('section').length > 0) continue; // Only leaf sections
      const title =
        sec.getElementsByTagName('title')[0]?.textContent?.replace(/\s+/g, ' ').trim() ||
        `Capítulo ${chapters.length + 1}`;
      const ps = Array.from(sec.getElementsByTagName('p'))
        .map((p) => (p.textContent || '').trim())
        .filter(Boolean);
      if (ps.length === 0) continue;
      chapters.push(...splitOversizedContent(title, inferChapterType(title), ps.join('\n\n')));
    }
  }

  if (chapters.length === 0) {
    const bodyText = Array.from(xml.getElementsByTagName('p'))
      .map((p) => (p.textContent || '').trim())
      .filter(Boolean)
      .join('\n\n');
    chapters.push(...splitTextIntoChapters(bodyText, detectedTitle, autoSplit));
  }

  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    formatLabel: 'FictionBook (FB2)',
    extension: 'fb2',
    detectedTitle,
    detectedAuthor,
    detectedSynopsis,
    chapters,
    totalWords: chapters.reduce((s, c) => s + c.wordCount, 0),
    warnings: [],
  };
}

export async function parseBookFile(
  file: File,
  options: {
    autoSplitChapters: boolean;
    onProgress?: (info: ParseProgressInfo) => void;
  }
): Promise<ParsedManuscriptResult> {
  const nameParts = file.name.toLowerCase().split('.');
  const ext = nameParts.length > 1 ? nameParts.pop() || '' : '';
  const baseName = file.name.replace(/\.[^.]+$/, '');
  const autoSplit = options.autoSplitChapters;

  if (file.size > 40 * 1024 * 1024) {
    throw new Error('Arquivo muito grande (limite de 40 MB por importação no navegador).');
  }

  if (ext === 'docx') return parseDocx(file, autoSplit);
  if (ext === 'epub') return parseEpub(file, autoSplit);
  if (ext === 'pdf') return parsePdf(file, autoSplit, options.onProgress);
  if (ext === 'odt') return parseOdt(file, autoSplit);
  if (ext === 'fb2') return parseFb2(file, autoSplit);

  if (ext === 'html' || ext === 'htm') {
    const rawHtml = decodeTextBytes(await file.arrayBuffer());
    const parsed = htmlToStructuredText(rawHtml);
    const chapters: ParsedChapterDraft[] =
      autoSplit && parsed.sections.length > 1
        ? parsed.sections.flatMap((sec, i) =>
            splitOversizedContent(
              sec.title || `Capítulo ${i + 1}`,
              inferChapterType(sec.title),
              sec.content,
              { titleColor: sec.titleColor, headingKind: 'capitulo' }
            )
          )
        : splitTextIntoChapters(parsed.text, parsed.title || baseName, autoSplit).map((ch, idx) => ({
            ...ch,
            ...(parsed.sections[idx]?.titleColor ? { titleColor: parsed.sections[idx].titleColor } : {}),
            headingKind: 'capitulo' as HeadingKind,
          }));

    const dominantHeadingColor = pickDominantHeadingColor(parsed.detectedHeadingColors);
    const reconciledHtml = reconcileHeadingColors(chapters, dominantHeadingColor);
    const finalHtmlChapters = reconciledHtml.chapters;
    const hasMixedColors = reconciledHtml.hasMixedColors;
    const headingUppercases = finalHtmlChapters.map((c) => isAllCapsTitle(c.title));
    const detectedHeadingAlign = pickMode(parsed.detectedHeadingAligns);
    const detectedHeadingFontFamily = pickMode(parsed.detectedHeadingFonts);
    const detectedHeadingBold =
      parsed.detectedHeadingBolds.length > 0
        ? parsed.detectedHeadingBolds.filter(Boolean).length >= parsed.detectedHeadingBolds.length * 0.5
        : undefined;
    const detectedHeadingUppercase =
      headingUppercases.length > 0
        ? headingUppercases.filter(Boolean).length >= headingUppercases.length * 0.6
        : undefined;
    const detectedBodyTextColor = pickMode(parsed.detectedBodyColors);
    const detectedBodyFontFamily = pickMode(parsed.detectedBodyFonts);
    const detectedBodyTextAlign = pickMode(parsed.detectedBodyAligns);

    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      formatLabel: 'HTML',
      extension: ext,
      detectedTitle: parsed.title || baseName,
      detectedAuthor: parsed.author,
      ...(dominantHeadingColor ? { detectedHeadingColor: dominantHeadingColor } : {}),
      ...(parsed.detectedHeadingColors.length > 0
        ? { detectedHeadingColorCount: parsed.detectedHeadingColors.length }
        : {}),
      ...(hasMixedColors ? { detectedHeadingHasMixedColors: true } : {}),
      ...(detectedHeadingAlign ? { detectedHeadingAlign } : {}),
      ...(detectedHeadingBold !== undefined ? { detectedHeadingBold } : {}),
      ...(detectedHeadingUppercase !== undefined ? { detectedHeadingUppercase } : {}),
      ...(detectedHeadingFontFamily ? { detectedHeadingFontFamily } : {}),
      ...(detectedBodyTextColor ? { detectedBodyTextColor } : {}),
      ...(detectedBodyFontFamily ? { detectedBodyFontFamily } : {}),
      ...(detectedBodyTextAlign ? { detectedBodyTextAlign } : {}),
      chapters: finalHtmlChapters,
      totalWords: finalHtmlChapters.reduce((s, c) => s + c.wordCount, 0),
      warnings: [],
    };
  }

  if (ext === 'rtf') {
    const rawRtf = decodeTextBytes(await file.arrayBuffer());
    const text = parseRtfToText(rawRtf);
    const chapters = splitTextIntoChapters(text, baseName, autoSplit);
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      formatLabel: 'Rich Text (RTF)',
      extension: ext,
      detectedTitle: baseName,
      chapters,
      totalWords: chapters.reduce((s, c) => s + c.wordCount, 0),
      warnings: [],
    };
  }

  if (ext === 'txt' || ext === 'md' || ext === 'markdown' || ext === 'text' || ext === 'csv' || ext === 'log') {
    const rawText = decodeTextBytes(await file.arrayBuffer());
    const chapters = splitTextIntoChapters(rawText, baseName, autoSplit);
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      formatLabel: ext === 'md' || ext === 'markdown' ? 'Markdown' : 'Texto (TXT)',
      extension: ext,
      detectedTitle: baseName,
      chapters,
      totalWords: chapters.reduce((s, c) => s + c.wordCount, 0),
      warnings: [],
    };
  }

  // Legacy proprietary binary formats guidance
  if (['doc', 'mobi', 'azw', 'azw3', 'lit', 'pdb', 'kpf'].includes(ext)) {
    throw new Error(
      `O formato ".${ext.toUpperCase()}" é binário proprietário e não pode ser lido com precisão diretamente no navegador. Converta-o gratuitamente para DOCX, EPUB, PDF ou TXT (no Word, LibreOffice ou Calibre) e envie novamente.`
    );
  }

  // Generic safe text attempt for unknown extensions (e.g. .story, .manuscript)
  const buf = await file.arrayBuffer();
  const sample = new Uint8Array(buf.slice(0, 1024));
  const zeroBytes = sample.filter((b) => b === 0).length;
  if (zeroBytes > 20) {
    throw new Error(
      `Não foi possível ler o arquivo "${file.name}" porque ele parece ser binário. Use DOCX, PDF, EPUB, ODT, RTF, HTML, FB2, MD ou TXT.`
    );
  }

  const rawText = decodeTextBytes(buf);
  const chapters = splitTextIntoChapters(rawText, baseName, autoSplit);
  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    formatLabel: ext ? `Texto (.${ext.toUpperCase()})` : 'Texto',
    extension: ext || 'txt',
    detectedTitle: baseName,
    chapters,
    totalWords: chapters.reduce((s, c) => s + c.wordCount, 0),
    warnings: [
      `Formato ".${ext || 'desconhecido'}" importado como texto simples. Confira a divisão de capítulos abaixo antes de concluir.`,
    ],
  };
}
