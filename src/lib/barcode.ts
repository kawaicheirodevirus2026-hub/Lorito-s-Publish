// Real GS1 EAN-13 / ISBN-13 barcode encoder for print-ready back covers.

const L_CODES = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011',
];

const G_CODES = [
  '0100111', '0110011', '0011011', '0100001', '0011101',
  '0111001', '0000101', '0010001', '0001001', '0010111',
];

const R_CODES = [
  '1110010', '1100110', '1101100', '1000010', '1011100',
  '1001110', '1010000', '1000100', '1001000', '1110100',
];

const PARITY_PATTERNS = [
  'LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
  'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL',
];

export interface BarcodeBar {
  x: number;
  width: number;
  tall: boolean;
}

export interface Ean13BarcodeData {
  digits: string;
  firstDigit: string;
  leftGroup: string;
  rightGroup: string;
  bars: BarcodeBar[];
  totalModules: number;
  isValidCheckDigit: boolean;
}

export function normalizeIsbnDigits(isbn: string | undefined | null): string {
  const onlyDigits = (isbn || '').replace(/\D/g, '');
  if (onlyDigits.length === 13) return onlyDigits;
  if (onlyDigits.length === 12) {
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      sum += Number(onlyDigits[i]) * (i % 2 === 0 ? 1 : 3);
    }
    const check = (10 - (sum % 10)) % 10;
    return `${onlyDigits}${check}`;
  }
  return '';
}

export function computeEan13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return (10 - (sum % 10)) % 10;
}

export function encodeEan13Barcode(isbn: string | undefined | null): Ean13BarcodeData | null {
  const digits = normalizeIsbnDigits(isbn);
  if (digits.length !== 13 || !/^\d{13}$/.test(digits)) return null;

  const expectedCheck = computeEan13CheckDigit(digits.slice(0, 12));
  const isValidCheckDigit = Number(digits[12]) === expectedCheck;

  const first = Number(digits[0]);
  const parity = PARITY_PATTERNS[first];

  // Build binary pattern with guard markers
  const bits: Array<{ bit: string; tall: boolean }> = [];
  const pushBits = (str: string, tall: boolean) => {
    for (const bit of str) bits.push({ bit, tall });
  };

  pushBits('101', true); // Left guard
  for (let i = 0; i < 6; i++) {
    const d = Number(digits[i + 1]);
    pushBits(parity[i] === 'L' ? L_CODES[d] : G_CODES[d], false);
  }
  pushBits('01010', true); // Center guard
  for (let i = 0; i < 6; i++) {
    const d = Number(digits[i + 7]);
    pushBits(R_CODES[d], false);
  }
  pushBits('101', true); // Right guard

  // Compress adjacent 1-bits of same height into crisp SVG rects
  const bars: BarcodeBar[] = [];
  let i = 0;
  while (i < bits.length) {
    if (bits[i].bit === '1') {
      const start = i;
      const tall = bits[i].tall;
      while (i < bits.length && bits[i].bit === '1' && bits[i].tall === tall) {
        i++;
      }
      bars.push({ x: start, width: i - start, tall });
    } else {
      i++;
    }
  }

  return {
    digits,
    firstDigit: digits[0],
    leftGroup: digits.slice(1, 7),
    rightGroup: digits.slice(7, 13),
    bars,
    totalModules: bits.length, // 95
    isValidCheckDigit,
  };
}

export function formatIsbnLabel(isbn: string | undefined | null): string {
  const trimmed = (isbn || '').trim();
  if (trimmed) {
    return trimmed.toUpperCase().startsWith('ISBN') ? trimmed : `ISBN ${trimmed}`;
  }
  return 'ISBN 000-00-00000-00-0';
}
