import { HeadingKind, normalizeHexColor } from '../types/publishing';

export interface ColorTextRun {
  text: string;
  x: number;
  y: number;
  fontSize: number;
  fontName: string;
  color: string;
  isBold: boolean;
}

export interface PdfLineInfo {
  text: string;
  x: number;
  xEnd: number;
  y: number;
  fontSize: number;
  color: string;
  isBold: boolean;
  isCentered: boolean;
  isBlue: boolean;
  isNeutralDark: boolean;
  pageNum: number;
  pageWidth: number;
  pageHeight: number;
  gapBefore: number;
  gapAfter: number;
  kind?: HeadingKind;
}

export interface PdfColorOpsEnum {
  save: number;
  restore: number;
  transform: number;
  beginText: number;
  endText?: number;
  setTextMatrix: number;
  moveText: number;
  setLeadingMoveText: number;
  setLeading: number;
  nextLine: number;
  setFont: number;
  setFillRGBColor: number;
  setFillGray: number;
  setFillCMYKColor: number;
  setFillColor?: number;
  setFillColorN?: number;
  setFillColorSpace?: number;
  paintFormXObjectBegin?: number;
  paintFormXObjectEnd?: number;
  showText: number;
  showSpacedText: number;
  nextLineShowText: number;
  nextLineSetSpacingShowText: number;
}

type Matrix6 = [number, number, number, number, number, number];

function mulMatrix(a: Matrix6, b: Matrix6): Matrix6 {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function clamp255(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    clamp255(r).toString(16).padStart(2, '0') +
    clamp255(g).toString(16).padStart(2, '0') +
    clamp255(b).toString(16).padStart(2, '0')
  ).toUpperCase();
}

export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const safe = normalizeHexColor(hex, '#000000').slice(1);
  const r = parseInt(safe.slice(0, 2), 16) / 255;
  const g = parseInt(safe.slice(2, 4), 16) / 255;
  const b = parseInt(safe.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (d !== 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h *= 60;
  }
  return { h, s, l };
}

/**
 * Returns true if the hex color represents an editorial blue/navy/indigo/cerulean shade.
 */
export function isEditorialBlueHex(hex: string): boolean {
  if (!hex || typeof hex !== 'string') return false;
  const { h, s, l } = hexToHsl(hex);
  const safe = normalizeHexColor(hex, '#000000').slice(1);
  const r = parseInt(safe.slice(0, 2), 16);
  const g = parseInt(safe.slice(2, 4), 16);
  const b = parseInt(safe.slice(4, 6), 16);
  const blueDominant = b > r + 18 && b >= g;
  return blueDominant && h >= 185 && h <= 265 && s >= 0.14 && l >= 0.06 && l <= 0.85;
}

/**
 * Returns true if the hex color represents any distinct non-neutral chromatic color
 * (blue, red, burgundy, green, gold, purple, teal, orange, etc.) — never near-black or near-white.
 */
export function isDistinctChromaticHex(hex: string): boolean {
  if (!hex || typeof hex !== 'string') return false;
  const safe = normalizeHexColor(hex, '#000000');
  if (isNeutralDarkHex(safe)) return false;
  const { s, l } = hexToHsl(safe);
  return s >= 0.14 && l >= 0.06 && l <= 0.85;
}

export function isNeutralDarkHex(hex: string): boolean {
  if (!hex || typeof hex !== 'string') return true;
  const { s, l } = hexToHsl(hex);
  return l <= 0.16 || (l <= 0.36 && s <= 0.28);
}

export function parsePdfColorArgs(
  kind: 'rgb' | 'gray' | 'cmyk',
  args: unknown
): string | null {
  if (!args) return null;

  if (typeof args === 'string') {
    const trimmed = args.trim();
    if (/^#[0-9a-fA-F]{3,6}$/.test(trimmed)) return normalizeHexColor(trimmed, '#000000');
    const rgbMatch = trimmed.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
    if (rgbMatch) {
      return rgbToHex(Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3]));
    }
    return null;
  }

  const arr = Array.isArray(args)
    ? args
    : typeof (args as ArrayLike<unknown>).length === 'number'
      ? Array.from(args as ArrayLike<unknown>)
      : [];
  if (arr.length === 0) return null;

  if (arr.length === 1 && typeof arr[0] === 'string') {
    return parsePdfColorArgs('rgb', arr[0]);
  }

  if (arr.length === 1 && typeof arr[0] === 'object' && arr[0] !== null) {
    // e.g. Uint8ClampedArray nested inside args
    return parsePdfColorArgs(kind, arr[0]);
  }

  if (kind === 'gray') {
    const gRaw = Number(arr[0]);
    if (!Number.isFinite(gRaw)) return null;
    const g = gRaw <= 1 ? gRaw * 255 : gRaw;
    return rgbToHex(g, g, g);
  }

  if (kind === 'cmyk' && arr.length >= 4) {
    let c = Number(arr[0]);
    let m = Number(arr[1]);
    let y = Number(arr[2]);
    let k = Number(arr[3]);
    if (![c, m, y, k].every(Number.isFinite)) return null;
    if (c > 1 || m > 1 || y > 1 || k > 1) {
      c /= 100;
      m /= 100;
      y /= 100;
      k /= 100;
    }
    const r = 255 * (1 - c) * (1 - k);
    const g = 255 * (1 - m) * (1 - k);
    const b = 255 * (1 - y) * (1 - k);
    return rgbToHex(r, g, b);
  }

  if (kind === 'rgb' && arr.length >= 3) {
    const rRaw = Number(arr[0]);
    const gRaw = Number(arr[1]);
    const bRaw = Number(arr[2]);
    if (![rRaw, gRaw, bRaw].every(Number.isFinite)) return null;
    const isNormalized = rRaw <= 1 && gRaw <= 1 && bRaw <= 1;
    const scale = isNormalized ? 255 : 1;
    return rgbToHex(rRaw * scale, gRaw * scale, bRaw * scale);
  }

  return null;
}

function glyphRunToString(arg: unknown): string {
  if (!arg) return '';
  if (typeof arg === 'string') return arg;
  if (!Array.isArray(arg)) return '';
  let out = '';
  for (const g of arg) {
    if (typeof g === 'string') {
      out += g;
    } else if (typeof g === 'number') {
      // Negative kerning value large enough means word spacing
      if (g < -140) out += ' ';
    } else if (g && typeof g === 'object') {
      const unicode = (g as { unicode?: string }).unicode;
      if (typeof unicode === 'string') out += unicode;
    }
  }
  return out;
}

function isNumericArrayLike(val: unknown): val is ArrayLike<unknown> {
  return Array.isArray(val) || ArrayBuffer.isView(val);
}

function toNumberArray(val: unknown): number[] {
  if (!isNumericArrayLike(val)) return [];
  if (val.length === 1 && isNumericArrayLike(val[0])) {
    const inner = val[0];
    return Array.from(inner as ArrayLike<number>, (n) => Number(n) || 0);
  }
  return Array.from(val as ArrayLike<number>, (n) => Number(n) || 0);
}

function toMatrix6(val: unknown): Matrix6 | null {
  const nums = toNumberArray(val);
  if (nums.length < 6) return null;
  return [nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]];
}

export function extractTextColorRunsFromOps(
  fnArray: ArrayLike<number>,
  argsArray: ArrayLike<unknown>,
  ops: PdfColorOpsEnum,
  isFontBold?: (fontId: string) => boolean
): ColorTextRun[] {
  const runs: ColorTextRun[] = [];
  const stack: Array<{
    ctm: Matrix6;
    fillColor: string;
    fillSpace: 'gray' | 'rgb' | 'cmyk' | 'other';
    fontName: string;
    fontSize: number;
    leading: number;
  }> = [];

  let ctm: Matrix6 = [1, 0, 0, 1, 0, 0];
  let tm: Matrix6 = [1, 0, 0, 1, 0, 0];
  let tlm: Matrix6 = [1, 0, 0, 1, 0, 0];
  let fillColor = '#000000';
  let fillSpace: 'gray' | 'rgb' | 'cmyk' | 'other' = 'rgb';
  let fontName = '';
  let fontSize = 11;
  let leading = 0;

  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const args = argsArray[i] as unknown[];

    if (fn === ops.save) {
      stack.push({ ctm: [...ctm] as Matrix6, fillColor, fillSpace, fontName, fontSize, leading });
      continue;
    }
    if (fn === ops.restore) {
      const prev = stack.pop();
      if (prev) {
        ctm = prev.ctm;
        fillColor = prev.fillColor;
        fillSpace = prev.fillSpace;
        fontName = prev.fontName;
        fontSize = prev.fontSize;
        leading = prev.leading;
      }
      continue;
    }
    if (ops.paintFormXObjectBegin && fn === ops.paintFormXObjectBegin) {
      stack.push({ ctm: [...ctm] as Matrix6, fillColor, fillSpace, fontName, fontSize, leading });
      const fm = isNumericArrayLike(args) ? toMatrix6(args[0]) : null;
      if (fm) {
        ctm = mulMatrix(ctm, fm);
      }
      continue;
    }
    if (ops.paintFormXObjectEnd && fn === ops.paintFormXObjectEnd) {
      const prev = stack.pop();
      if (prev) {
        ctm = prev.ctm;
        fillColor = prev.fillColor;
        fillSpace = prev.fillSpace;
        fontName = prev.fontName;
        fontSize = prev.fontSize;
        leading = prev.leading;
      }
      continue;
    }
    if (fn === ops.transform) {
      const m = toMatrix6(args);
      if (m) {
        ctm = mulMatrix(ctm, m);
      }
      continue;
    }
    if (fn === ops.beginText) {
      tm = [1, 0, 0, 1, 0, 0];
      tlm = [1, 0, 0, 1, 0, 0];
      continue;
    }
    if (fn === ops.setTextMatrix) {
      const m = toMatrix6(args);
      if (m) {
        tm = m;
        tlm = [...m] as Matrix6;
      }
      continue;
    }
    if (fn === ops.moveText) {
      const nums = toNumberArray(args);
      if (nums.length >= 2) {
        tlm = mulMatrix(tlm, [1, 0, 0, 1, nums[0], nums[1]]);
        tm = [...tlm] as Matrix6;
      }
      continue;
    }
    if (fn === ops.setLeadingMoveText) {
      const nums = toNumberArray(args);
      if (nums.length >= 2) {
        leading = -nums[1];
        tlm = mulMatrix(tlm, [1, 0, 0, 1, nums[0], nums[1]]);
        tm = [...tlm] as Matrix6;
      }
      continue;
    }
    if (fn === ops.setLeading) {
      const nums = toNumberArray(args);
      if (nums.length >= 1) {
        leading = nums[0];
      }
      continue;
    }
    if (fn === ops.nextLine) {
      tlm = mulMatrix(tlm, [1, 0, 0, 1, 0, -leading]);
      tm = [...tlm] as Matrix6;
      continue;
    }
    if (fn === ops.setFont && Array.isArray(args) && args.length >= 2) {
      fontName = typeof args[0] === 'string' ? args[0] : fontName;
      const sz = Number(args[1]);
      if (Number.isFinite(sz) && sz > 0) fontSize = sz;
      continue;
    }
    if (ops.setFillColorSpace && fn === ops.setFillColorSpace && Array.isArray(args)) {
      const cs = String(args[0] || '').toLowerCase();
      if (cs.includes('gray')) fillSpace = 'gray';
      else if (cs.includes('cmyk')) fillSpace = 'cmyk';
      else if (cs.includes('rgb')) fillSpace = 'rgb';
      else fillSpace = 'other';
      continue;
    }
    if (fn === ops.setFillRGBColor) {
      fillSpace = 'rgb';
      const hex = parsePdfColorArgs('rgb', args);
      if (hex) fillColor = hex;
      continue;
    }
    if (fn === ops.setFillGray) {
      fillSpace = 'gray';
      const hex = parsePdfColorArgs('gray', args);
      if (hex) fillColor = hex;
      continue;
    }
    if (fn === ops.setFillCMYKColor) {
      fillSpace = 'cmyk';
      const hex = parsePdfColorArgs('cmyk', args);
      if (hex) fillColor = hex;
      continue;
    }
    if ((ops.setFillColor && fn === ops.setFillColor) || (ops.setFillColorN && fn === ops.setFillColorN)) {
      const rawFlat: unknown[] = isNumericArrayLike(args)
        ? args.length === 1 && isNumericArrayLike(args[0])
          ? Array.from(args[0] as ArrayLike<unknown>)
          : Array.from(args as ArrayLike<unknown>)
        : [];
      const flat = rawFlat;
      const firstIsStr = flat.length === 1 && typeof flat[0] === 'string';
      if (firstIsStr) {
        const hex = parsePdfColorArgs('rgb', flat);
        if (hex) fillColor = hex;
      } else if (flat.length === 4 || fillSpace === 'cmyk') {
        const hex = parsePdfColorArgs('cmyk', flat);
        if (hex) fillColor = hex;
      } else if (flat.length === 1 && typeof flat[0] === 'number') {
        const hex = parsePdfColorArgs('gray', flat);
        if (hex) fillColor = hex;
      } else {
        const hex = parsePdfColorArgs('rgb', flat);
        if (hex) fillColor = hex;
      }
      continue;
    }

    let rawText = '';
    if (fn === ops.showText || fn === ops.showSpacedText) {
      rawText = glyphRunToString(Array.isArray(args) ? args[0] : args);
    } else if (fn === ops.nextLineShowText) {
      tlm = mulMatrix(tlm, [1, 0, 0, 1, 0, -leading]);
      tm = [...tlm] as Matrix6;
      rawText = glyphRunToString(Array.isArray(args) ? args[0] : args);
    } else if (fn === ops.nextLineSetSpacingShowText && Array.isArray(args) && args.length >= 3) {
      tlm = mulMatrix(tlm, [1, 0, 0, 1, 0, -leading]);
      tm = [...tlm] as Matrix6;
      rawText = glyphRunToString(args[2]);
    } else {
      continue;
    }

    const cleaned = rawText.replace(/\u00A0/g, ' ').trim();
    if (!cleaned) continue;

    const combined = mulMatrix(ctm, tm);
    const scaleY = Math.hypot(combined[2], combined[3]) || 1;
    const effectiveFontSize = Math.max(4, Math.abs(fontSize * scaleY));
    const boldGuess =
      (isFontBold ? isFontBold(fontName) : false) || /bold|black|heavy|semibold|demi/i.test(fontName);

    runs.push({
      text: cleaned,
      x: combined[4],
      y: combined[5],
      fontSize: effectiveFontSize,
      fontName,
      color: fillColor,
      isBold: boldGuess,
    });
  }

  return runs;
}

/**
 * Returns the most frequent distinct chromatic hex shade from the document headings, without inventing a new color.
 */
export function pickDominantHeadingColor(colors: string[]): string | null {
  const counts = new Map<string, number>();
  for (const c of colors) {
    const hex = normalizeHexColor(c, '');
    if (!hex || !isDistinctChromaticHex(hex)) continue;
    counts.set(hex, (counts.get(hex) || 0) + 1);
  }
  let bestHex: string | null = null;
  let bestCount = 0;
  for (const [hex, count] of counts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      bestHex = hex;
    }
  }
  return bestHex;
}

/**
 * Returns the most frequent blue hex shade from the PDF reference titles, without inventing a new color.
 */
export function pickDominantChapterBlue(colors: string[]): string | null {
  const counts = new Map<string, number>();
  for (const c of colors) {
    const hex = normalizeHexColor(c, '');
    if (!hex || !isEditorialBlueHex(hex)) continue;
    counts.set(hex, (counts.get(hex) || 0) + 1);
  }
  let bestHex: string | null = null;
  let bestCount = 0;
  for (const [hex, count] of counts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      bestHex = hex;
    }
  }
  return bestHex;
}

const PT_NUM_WORD_PATTERN =
  '(?:um|uma|dois|duas|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|catorze|quatorze|quinze|dez[eê]sseis|dezessete|dezoito|dezenove|(?:vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa)(?:\\s+e\\s+(?:um|uma|dois|duas|tr[eê]s|quatro|cinco|seis|sete|oito|nove))?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty(?:[\\s-]+(?:one|two|three|four|five|six|seven|eight|nine))?)';

const VALID_ROMAN_PATTERN =
  '(?=[IVXLCDMivxlcdm]+$)M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})';

const VALID_ROMAN_TOKEN_PATTERN =
  '(?:M{1,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})|(?:CM|CD|D?C{1,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})|(?:XC|XL|L?X{1,3})(?:IX|IV|V?I{0,3})|(?:IX|IV|V?I{1,3}))';

export function normalizeHeadingCandidate(text: string): string {
  return (text || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Collapses letter-spaced display headings exported by Word/InDesign/Canva
 * (e.g. "C A P Í T U L O  1" -> "CAPÍTULO 1", "P R Ó L O G O" -> "PRÓLOGO").
 */
export function collapseLetterSpacedHeading(text: string): string {
  const cleaned = normalizeHeadingCandidate(text);
  if (!cleaned) return '';
  const tokens = cleaned.split(' ');
  const singleCharCount = tokens.filter((t) => /^[A-Za-zÀ-ÖØ-öø-ÿ]$/.test(t)).length;
  if (singleCharCount < 3 || singleCharCount < tokens.length * 0.55) {
    return cleaned;
  }
  // Collapse runs of 3+ single-letter tokens into words while keeping digits/separators spaced
  const out: string[] = [];
  let buf = '';
  for (const tok of tokens) {
    if (/^[A-Za-zÀ-ÖØ-öø-ÿ]$/.test(tok)) {
      buf += tok;
    } else {
      if (buf) {
        out.push(buf);
        buf = '';
      }
      out.push(tok);
    }
  }
  if (buf) out.push(buf);
  return out.join(' ').trim();
}

export const EXPLICIT_CHAPTER_RE = new RegExp(
  `^(?:cap[ií]tulo|cap\\.?|chapter|chapitre)\\s*(?:\\d{1,4}|${VALID_ROMAN_TOKEN_PATTERN}|${PT_NUM_WORD_PATTERN})(?:\\s*[:.\\-–—]\\s*.*|\\s+[A-ZÀ-ÖØ-Þ0-9"'“‘].{0,95}|\\s*)$`,
  'i'
);

export const BARE_CHAPTER_WORD_RE = /^(?:cap[ií]tulo|cap\.?|chapter|chapitre)$/i;

export const CHAPTER_NUMBER_ONLY_RE = new RegExp(
  `^(?:\\d{1,4}|${VALID_ROMAN_PATTERN}|${PT_NUM_WORD_PATTERN})(?:\\s*[:.\\-–—]\\s*.*)?$`,
  'i'
);

export const EXPLICIT_SPECIAL_SECTION_RE =
  /^(?:dedicat[oó]ria|pref[aá]cio|pr[oó]logo|introdu[cç][aã]o|ep[ií]logo|posf[aá]cio|agradecimentos|conclus[aã]o|apresenta[cç][aã]o|nota do autor|notas?|ap[eê]ndice(?:\s+[a-z0-9]+)?|epilogue|prologue|preface|afterword|dedication|acknowledgements?|introduction)(?:\s*[:.\-–—]\s*.*)?$/i;

export const EXPLICIT_PART_RE = new RegExp(
  `^(?:parte|part|livro|book|se[cç][aã]o|volume|ato)\\s+(?:\\d{1,3}|${VALID_ROMAN_TOKEN_PATTERN}|${PT_NUM_WORD_PATTERN})(?:\\s*[:.\\-–—]\\s*.*|\\s+[A-ZÀ-ÖØ-Þ0-9"'“‘].{0,95})?$`,
  'i'
);

export const NUMBERED_CHAPTER_TITLE_RE = new RegExp(
  `^(?:[1-9]\\d{0,2}(?:\\.\\s+|\\s*:\\s*|\\s*[-–—]\\s+)|${VALID_ROMAN_TOKEN_PATTERN}(?:\\.\\s+|\\s*:\\s*|\\s*[-–—]\\s+))[A-ZÀ-ÖØ-Þ"'“‘](?=.*[A-Za-zÀ-ÖØ-öø-ÿ].*[A-Za-zÀ-ÖØ-öø-ÿ]).{1,90}$`
);

export const STANDALONE_ROMAN_RE = new RegExp(`^${VALID_ROMAN_PATTERN}$`);

export const PROSE_VERB_AFTER_CHAPTER_RE =
  /^(?:cap[ií]tulo|chapter|cap\.?)\s+(?:\d+|[ivxlcdm]+)\s+(?:do|da|dos|das|de|deste|dessa|foi|era|trata|explica|aborda|apresenta|mostra|narra|relata|define|estabelece|prev[eê]|diz|fala|menciona|descreve|n[aã]o|se|j[aá]|ainda|tamb[eé]m|mais|menos|muito|pouco|est[aá]|estava|termina|come[cç]a|ocorre|acontece|segue|mostrou|contou|disse|fez|tem|tinha)\b/i;

export function isExplicitHeadingText(rawText: string): boolean {
  const norm = normalizeHeadingCandidate(rawText);
  const collapsed = collapseLetterSpacedHeading(norm);
  const candidates = collapsed !== norm ? [norm, collapsed] : [norm];
  return candidates.some(
    (c) =>
      c.length > 0 &&
      c.length <= 130 &&
      !PROSE_VERB_AFTER_CHAPTER_RE.test(c) &&
      (EXPLICIT_CHAPTER_RE.test(c) || EXPLICIT_SPECIAL_SECTION_RE.test(c) || EXPLICIT_PART_RE.test(c))
  );
}

/**
 * Classifies a PDF line into chapter heading, part title, subtitle, running header, or normal body prose.
 * Prevents confusing numbers mentioned inside narrative sentences with chapter headings.
 */
export function classifyPdfLine(
  line: PdfLineInfo,
  bodyMedianFontSize: number,
  repeatedHeaderNorms: Set<string>,
  repeatedExactHeaderNorms?: Set<string>
): HeadingKind {
  const rawTxt = normalizeHeadingCandidate(line.text);
  if (!rawTxt) return 'texto';
  const collapsedTxt = collapseLetterSpacedHeading(rawTxt);
  const txt =
    collapsedTxt !== rawTxt &&
    (EXPLICIT_CHAPTER_RE.test(collapsedTxt) ||
      EXPLICIT_SPECIAL_SECTION_RE.test(collapsedTxt) ||
      EXPLICIT_PART_RE.test(collapsedTxt))
      ? collapsedTxt
      : rawTxt;

  const exactNorm = txt
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  const norm = exactNorm.replace(/\d+/g, '#');

  const isTopEdge = line.pageHeight > 0 && line.y > line.pageHeight * 0.89;
  const isBottomEdge = line.pageHeight > 0 && line.y < line.pageHeight * 0.085;
  const isSmall = line.fontSize <= bodyMedianFontSize * 0.94;
  const isLarger = line.fontSize >= bodyMedianFontSize * 1.08;
  const isMuchLarger = line.fontSize >= bodyMedianFontSize * 1.24;
  const isStandalone = line.gapBefore >= bodyMedianFontSize * 0.85 || line.gapAfter >= bodyMedianFontSize * 0.85;
  const wordCount = txt.split(/\s+/).length;
  const endsAsSentence =
    !EXPLICIT_CHAPTER_RE.test(txt) &&
    ((/[.!?…;]$/.test(txt) && wordCount >= 6) || (/[?!]$/.test(txt) && wordCount >= 3));

  const hasHeadingColor = line.isBlue || isDistinctChromaticHex(line.color);
  const matchesExplicitChapter = EXPLICIT_CHAPTER_RE.test(txt);
  const matchesSpecialSection = EXPLICIT_SPECIAL_SECTION_RE.test(txt);
  const matchesPart = EXPLICIT_PART_RE.test(txt);
  const matchesNumberedTitle = NUMBERED_CHAPTER_TITLE_RE.test(txt);
  const matchesStandaloneRoman =
    STANDALONE_ROMAN_RE.test(txt) &&
    txt.length >= 1 &&
    txt.length <= 7 &&
    txt === txt.toUpperCase() &&
    (txt !== 'I' || isLarger || line.isBold || line.isCentered || hasHeadingColor);

  // 1. Running headers / footers / standalone page numbers (never drop sequential chapter headings!)
  if (/^\d{1,4}$/.test(txt) && (isTopEdge || isBottomEdge)) {
    if (!(isMuchLarger && line.isCentered && !repeatedHeaderNorms.has(norm))) {
      return 'cabecalho';
    }
  }
  const repeatsExactSameHeader = Boolean(repeatedExactHeaderNorms && repeatedExactHeaderNorms.has(exactNorm));
  if ((isTopEdge || isBottomEdge) && repeatsExactSameHeader && (isSmall || (!hasHeadingColor && !line.isBold && line.fontSize <= bodyMedianFontSize * 1.05))) {
    return 'cabecalho';
  }
  const isSequentialChapterProtected =
    (matchesExplicitChapter || matchesSpecialSection || matchesPart) && !repeatsExactSameHeader;
  if (
    (isTopEdge || isBottomEdge) &&
    repeatedHeaderNorms.has(norm) &&
    line.fontSize <= bodyMedianFontSize * 1.08 &&
    !(isSequentialChapterProtected && (hasHeadingColor || line.isBold || line.isCentered || line.fontSize >= bodyMedianFontSize * 0.96))
  ) {
    return 'cabecalho';
  }
  if (
    (isTopEdge || isBottomEdge) &&
    isSmall &&
    !matchesExplicitChapter &&
    !matchesSpecialSection &&
    (repeatsExactSameHeader ||
      repeatedHeaderNorms.has(norm) ||
      (wordCount <= 5 && !/[.!?…;]$/.test(txt)))
  ) {
    return 'cabecalho';
  }
  // Reject Table of Contents lines with dotted leaders or trailing page numbers (avoids fake duplicate chapters)
  if (/(?:\.\s*){3,}\d{1,4}$|…{2,}\s*\d{1,4}$|\s{4,}\d{1,4}$/.test(txt)) {
    return 'texto';
  }

  // 2. Reject narrative prose that merely mentions a chapter number (e.g. "Capítulo 3 do acordo...")
  if (PROSE_VERB_AFTER_CHAPTER_RE.test(txt) && !hasHeadingColor && !isLarger) return 'texto';
  if (txt.length > 130) return 'texto';

  // 3. Explicit Part / Book / Section markers (kept distinct from chapters; promoted later only if no chapters exist)
  if (matchesPart && (line.isBold || isLarger || line.isCentered || isStandalone || hasHeadingColor || txt === txt.toUpperCase())) {
    return 'parte';
  }

  // 4. Explicit Chapter or front/back matter headings
  if (matchesExplicitChapter) {
    const looksLikeProse =
      PROSE_VERB_AFTER_CHAPTER_RE.test(txt) ||
      (/[.!?…;]$/.test(txt) && wordCount >= 7 && !/[:\-–—]/.test(txt));
    if (!looksLikeProse && !endsAsSentence) return 'capitulo';
  }
  if (matchesSpecialSection) {
    const looksLikeHeading =
      hasHeadingColor || isLarger || line.isBold || line.isCentered || isStandalone || txt === txt.toUpperCase();
    if (looksLikeHeading && !endsAsSentence) return 'capitulo';
  }

  // 5. Colored (blue, red, burgundy, green, gold, purple...) + prominent + concise standalone line => likely chapter heading
  if (
    hasHeadingColor &&
    txt.length <= 95 &&
    !endsAsSentence &&
    (isLarger || line.isBold || line.isCentered || txt === txt.toUpperCase())
  ) {
    // Reject obvious inline references / links and bulleted metadata lines (e.g. cover genres)
    if (!/^(https?:\/\/|www\.|mailto:)/i.test(txt) && !/[•·▪■]/.test(txt)) {
      return 'capitulo';
    }
  }

  // 6. Strong numbered / Roman chapter marker without the word "Capítulo"
  if (
    !endsAsSentence &&
    !(isTopEdge || isBottomEdge) &&
    (matchesNumberedTitle || matchesStandaloneRoman) &&
    (isLarger || line.isBold || line.isCentered || hasHeadingColor)
  ) {
    return 'capitulo';
  }

  // 7. Standalone numeric chapter marker (e.g. "1", "2", ..., "24") only when clearly styled as display heading
  if (
    /^\d{1,3}$/.test(txt) &&
    !(isTopEdge || isBottomEdge) &&
    (isMuchLarger || (hasHeadingColor && (isLarger || line.isBold)) || (line.isCentered && isLarger && line.isBold))
  ) {
    return 'capitulo';
  }

  // 8. Larger or bold short standalone non-colored heading => subtitle (may be promoted at book level if no chapters detected)
  if (
    !hasHeadingColor &&
    !endsAsSentence &&
    txt.length <= 90 &&
    (isLarger || (line.isBold && isStandalone && wordCount <= 12)) &&
    !/^\d+\s+[a-zà-öø-ÿ]/.test(txt) // Don't treat "12 passos foram dados" as a heading
  ) {
    return 'subtitulo';
  }

  return 'texto';
}

/**
 * Balances a chapter title across lines so words are evenly distributed instead of leaving a lone orphan word.
 */
export function balanceTitleLines(
  title: string,
  maxWidth: number,
  measureWidth: (text: string) => number
): string[] {
  const clean = (title || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (measureWidth(clean) <= maxWidth) return [clean];

  const words = clean.split(' ');
  if (words.length <= 1) return [clean];

  // Try increasing line counts and pick the minimum count with balanced widths
  const maxLines = Math.min(6, words.length);
  for (let numLines = 2; numLines <= maxLines; numLines++) {
    // Greedy balanced partition using DP minimizing max variance while respecting maxWidth
    const n = words.length;
    const widthOf = (i: number, j: number) => measureWidth(words.slice(i, j).join(' '));

    const INF = 1e18;
    const dp: number[][] = Array.from({ length: numLines + 1 }, () => Array(n + 1).fill(INF));
    const prev: number[][] = Array.from({ length: numLines + 1 }, () => Array(n + 1).fill(-1));
    dp[0][0] = 0;

    for (let k = 1; k <= numLines; k++) {
      for (let j = k; j <= n; j++) {
        for (let i = k - 1; i < j; i++) {
          if (dp[k - 1][i] >= INF) continue;
          const w = widthOf(i, j);
          if (w > maxWidth && j - i > 1) continue;
          // Penalize short lines quadratically to balance widths evenly
          const slack = Math.max(0, maxWidth - w);
          const cost = dp[k - 1][i] + slack * slack;
          if (cost < dp[k][j]) {
            dp[k][j] = cost;
            prev[k][j] = i;
          }
        }
      }
    }

    if (dp[numLines][n] < INF) {
      const out: string[] = [];
      let cur = n;
      for (let k = numLines; k >= 1; k--) {
        const start = prev[k][cur];
        out.unshift(words.slice(start, cur).join(' '));
        cur = start;
      }
      if (out.every((ln, idx) => ln.length > 0 || idx >= 0)) return out;
    }
  }

  // Fallback greedy wrap
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && measureWidth(candidate) > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}
