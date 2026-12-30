import { jsPDF } from 'jspdf';
import {
  Book,
  CHAPTER_TYPE_LABEL,
  Chapter,
  PAPER_META,
  TRIM_SIZE_META,
  estimateSpineMm,
  hexToRgb,
  resolveChapterHeadingStyle,
} from '../types/publishing';
import { balanceTitleLines } from './pdfColorExtractor';

function slugifyFileName(raw: string): string {
  return (
    (raw || 'livro')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'livro'
  );
}

// Convert typographic characters jsPDF standard fonts struggle with into safe Latin-1 equivalents
function safePdfText(raw: string): string {
  return (raw || '')
    .replace(/\u2014/g, '—')
    .replace(/\u2013/g, '–')
    .replace(/\u2026/g, '...')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\u00A0/g, ' ');
}

export interface GeneratedPdfMetrics {
  pageWidthMm: number;
  pageHeightMm: number;
  printableWidthMm: number;
  printableHeightMm: number;
  inputChapters: number;
  inputChars: number;
  inputWords: number;
  renderedChars: number;
  renderedWords: number;
  blankPages: number;
  contentPages: number;
}

export interface GeneratedPdfResult {
  blob: Blob;
  fileName: string;
  pageCount: number;
  sizeBytes: number;
  metrics: GeneratedPdfMetrics;
}

function countWordsQuick(text: string): number {
  const cleaned = (text || '').trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function generateBookPdfBlob(book: Book, chapters: Chapter[]): GeneratedPdfResult {
  const spec = book.printSpec;
  const trim = TRIM_SIZE_META[spec.trimSize] ?? TRIM_SIZE_META['14x21'];
  const paper = PAPER_META[spec.paperType] ?? PAPER_META.polen_soft_80;
  const pageW = trim.widthCm * 10; // mm
  const pageH = trim.heightCm * 10; // mm
  const mTop = Math.max(8, spec.marginTopMm || 20);
  const mBot = Math.max(8, spec.marginBottomMm || 20);
  const mIn = Math.max(8, spec.marginInsideMm || 22);
  const mOut = Math.max(8, spec.marginOutsideMm || 16);
  const printableWidthMm = Math.max(40, pageW - mIn - mOut);
  const printableHeightMm = Math.max(60, pageH - mTop - mBot);
  const fontSizePt = Math.max(8.5, Math.min(14, spec.fontSizePt || 11));
  const lineHeightFactor = Math.max(1.15, Math.min(2.0, spec.lineHeight || 1.5));
  const lineH = (fontSizePt * 0.352778) * lineHeightFactor; // mm
  const paraGapMm = Math.max(0, (spec.paragraphSpacingPt ?? 6) * 0.352778);
  const indentMm = Math.max(0, (spec.firstLineIndentEm ?? 1.2) * fontSizePt * 0.352778);
  const pdfFont =
    spec.fontFamily === 'sans' ? 'helvetica' : spec.fontFamily === 'mono' ? 'courier' : 'times';
  const showRunningHeader = spec.showRunningHeader !== false;
  const showPageNumbers = spec.showPageNumbers !== false;
  const chapterStartOdd = spec.chapterStartOdd !== false;
  const bgTone =
    spec.pageBgTone === 'cream'
      ? ([252, 251, 247] as const)
      : spec.pageBgTone === 'sepia'
        ? ([246, 239, 226] as const)
        : ([255, 255, 255] as const);

  const sorted = [...chapters].sort((a, b) => a.orderIndex - b.orderIndex);
  const inputChars = sorted.reduce((s, c) => s + (c.content || '').length, 0);
  const inputWords = sorted.reduce((s, c) => s + countWordsQuick(c.content || ''), 0);
  let renderedChars = 0;
  let renderedWords = 0;
  let blankPages = 0;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [pageW, pageH],
    compress: true,
  });

  const paintPageBg = () => {
    doc.setFillColor(bgTone[0], bgTone[1], bgTone[2]);
    doc.rect(0, 0, pageW, pageH, 'F');
  };

  const getMargins = (pageNum: number) => {
    const isEven = pageNum % 2 === 0;
    return {
      left: isEven ? mOut : mIn,
      right: isEven ? mIn : mOut,
      isEven,
    };
  };

  const drawHeaderFooter = (pageNum: number, suppressHeader: boolean) => {
    const { left, right, isEven } = getMargins(pageNum);
    doc.setTextColor(107, 114, 128);
    if (showRunningHeader && !suppressHeader) {
      doc.setFont(pdfFont, 'normal');
      doc.setFontSize(7.5);
      const label = safePdfText(isEven ? book.authorName : book.title).toUpperCase();
      doc.text(label.slice(0, 56), isEven ? left : pageW - right, Math.max(5, mTop - 6), {
        align: isEven ? 'left' : 'right',
      });
    }
    if (showPageNumbers) {
      doc.setFont(pdfFont, 'normal');
      doc.setFontSize(8.5);
      doc.text(String(pageNum), isEven ? left : pageW - right, pageH - Math.max(5, mBot / 2), {
        align: isEven ? 'left' : 'right',
      });
    }
    doc.setTextColor(20, 24, 31);
  };

  // --- Page 1: Title Page ---
  paintPageBg();
  doc.setTextColor(20, 24, 31);
  doc.setFont(pdfFont, 'bold');
  doc.setFontSize(20);
  const titleLines = doc.splitTextToSize(safePdfText(book.title || 'Sem Título'), printableWidthMm);
  doc.text(titleLines, pageW / 2, pageH * 0.34, { align: 'center' });

  let cursorY = pageH * 0.34 + titleLines.length * 9;
  if (book.subtitle) {
    doc.setFont(pdfFont, 'italic');
    doc.setFontSize(12);
    doc.setTextColor(75, 85, 99);
    const subLines = doc.splitTextToSize(safePdfText(book.subtitle), printableWidthMm);
    doc.text(subLines, pageW / 2, cursorY + 3, { align: 'center' });
    cursorY += subLines.length * 6 + 6;
  }

  doc.setTextColor(20, 24, 31);
  doc.setFont(pdfFont, 'normal');
  doc.setFontSize(11);
  doc.text(safePdfText(book.authorName || 'Autor Independente').toUpperCase(), pageW / 2, pageH * 0.58, {
    align: 'center',
  });

  doc.setFontSize(9);
  doc.setTextColor(107, 114, 128);
  doc.text(
    safePdfText(`${book.publisher || "Lorito's Publish"} · ${book.year || new Date().getFullYear()}`),
    pageW / 2,
    pageH - mBot,
    { align: 'center' }
  );

  // --- Page 2: Copyright & CIP Card ---
  doc.addPage([pageW, pageH]);
  paintPageBg();
  const estTotalPages = Math.max(
    4,
    Math.ceil(inputWords / Math.max(120, trim.wordsPerPage)) + sorted.length + 4
  );
  const spineMm = estimateSpineMm(estTotalPages, spec.paperType);

  doc.setTextColor(75, 85, 99);
  doc.setFont(pdfFont, 'normal');
  doc.setFontSize(8.5);
  const p2X = mOut;
  const p2W = printableWidthMm;
  doc.text(
    doc.splitTextToSize(
      safePdfText(
        `© ${book.year || new Date().getFullYear()} ${book.copyrightHolder || book.authorName}. Todos os direitos reservados.`
      ),
      p2W
    ),
    p2X,
    mTop + 8
  );
  doc.text(
    safePdfText(`Formato: ${trim.label} · Papel: ${paper.label} · Lombada est.: ${spineMm} mm`),
    p2X,
    mTop + 20
  );

  // CIP box
  const cipY = pageH - mBot - 38;
  doc.setDrawColor(120, 125, 135);
  doc.setLineWidth(0.3);
  doc.rect(p2X, cipY, p2W, 32);
  doc.setFont(pdfFont, 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(20, 24, 31);
  doc.text('Dados Internacionais de Catalogação na Publicação (CIP)', p2X + 3, cipY + 5.5);
  doc.setFont(pdfFont, 'normal');
  doc.setFontSize(7.5);
  const cipText = [
    safePdfText(book.authorName || ''),
    safePdfText(`${book.title}${book.subtitle ? ` : ${book.subtitle}` : ''}. — ${book.year}.`),
    safePdfText(`${trim.widthCm} x ${trim.heightCm} cm. · ${book.isbn ? `ISBN ${book.isbn}` : 'ISBN pendente'}`),
    safePdfText(`1. ${book.category || 'Literatura'}. I. Título.`),
  ];
  doc.text(cipText, p2X + 3, cipY + 11.5);

  // --- Chapters (unlimited dynamic pagination) ---
  for (const ch of sorted) {
    let pageNum = doc.getNumberOfPages();
    doc.addPage([pageW, pageH]);
    paintPageBg();
    pageNum += 1;

    if (chapterStartOdd && pageNum % 2 === 0) {
      // Blank even page so chapter begins on odd right page
      blankPages += 1;
      doc.addPage([pageW, pageH]);
      paintPageBg();
      pageNum += 1;
    }

    let { left, right } = getMargins(pageNum);
    let contentW = Math.max(40, pageW - left - right);
    // Chapter opener using persistent editorial heading style (real color stored in PDF!)
    const hStyle = resolveChapterHeadingStyle(spec, ch.titleColor);
    const [hr, hg, hb] = hexToRgb(hStyle.color);
    const [br, bg, bb] = hexToRgb(hStyle.bodyTextColor);
    const hPdfFont =
      hStyle.fontFamily === 'sans'
        ? 'helvetica'
        : hStyle.fontFamily === 'mono'
          ? 'courier'
          : 'times';
    const hFontWeight = hStyle.bold ? 'bold' : 'normal';
    const hAlign = hStyle.align;
    const hAnchorX = hAlign === 'center' ? left + contentW / 2 : hAlign === 'right' ? pageW - right : left;
    const spaceBeforeMm = Math.max(0, hStyle.spaceBeforePt * 0.352778);
    const spaceAfterMm = Math.max(2, hStyle.spaceAfterPt * 0.352778);

    let y = mTop + spaceBeforeMm;

    if (hStyle.showKicker) {
      doc.setFont(pdfFont, 'normal');
      doc.setFontSize(8);
      doc.setTextColor(107, 114, 128);
      doc.text(
        safePdfText((CHAPTER_TYPE_LABEL[ch.type] || 'Capítulo').toUpperCase()),
        hAnchorX,
        y,
        { align: hAlign }
      );
      y += 6.5;
    }

    doc.setFont(hPdfFont, hFontWeight);
    doc.setFontSize(hStyle.fontSizePt);
    doc.setTextColor(hr, hg, hb);
    const rawChapterTitle = safePdfText(ch.title || 'Capítulo');
    const displayChapterTitle = hStyle.uppercase ? rawChapterTitle.toUpperCase() : rawChapterTitle;
    const hLineStepMm = hStyle.fontSizePt * 0.352778 * 1.25;
    const chTitleLines = balanceTitleLines(displayChapterTitle, contentW, (s) => doc.getTextWidth(s));
    for (const tl of chTitleLines) {
      if (y + hLineStepMm > pageH - mBot) {
        doc.addPage([pageW, pageH]);
        paintPageBg();
        pageNum = doc.getNumberOfPages();
        ({ left, right } = getMargins(pageNum));
        contentW = Math.max(40, pageW - left - right);
        drawHeaderFooter(pageNum, false);
        y = mTop;
      }
      const lineAnchor = hAlign === 'center' ? left + contentW / 2 : hAlign === 'right' ? pageW - right : left;
      doc.setFont(hPdfFont, hFontWeight);
      doc.setFontSize(hStyle.fontSizePt);
      doc.setTextColor(hr, hg, hb);
      doc.text(tl, lineAnchor, y, { align: hAlign });
      y += hLineStepMm;
    }

    if (hStyle.showDivider) {
      const divW = 14;
      const divX =
        hAlign === 'center'
          ? left + (contentW - divW) / 2
          : hAlign === 'right'
            ? pageW - right - divW
            : left;
      doc.setDrawColor(hr, hg, hb);
      doc.setLineWidth(0.35);
      doc.line(divX, y - 1, divX + divW, y - 1);
      y += 3;
    }

    y += spaceAfterMm;

    // Reset immediately back to body text color (black) — NEVER bleed heading blue into body prose
    doc.setTextColor(br, bg, bb);
    drawHeaderFooter(pageNum, true);
    doc.setTextColor(br, bg, bb);

    const blocks = (ch.content || '')
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean);

    let firstPara = true;
    const ensureSpace = (neededMm: number) => {
      if (y + neededMm > pageH - mBot) {
        doc.addPage([pageW, pageH]);
        paintPageBg();
        pageNum = doc.getNumberOfPages();
        ({ left, right } = getMargins(pageNum));
        contentW = Math.max(40, pageW - left - right);
        drawHeaderFooter(pageNum, false);
        y = mTop;
      }
    };

    for (const block of blocks) {
      if (block.startsWith('## ')) {
        ensureSpace(lineH * 2 + 4);
        y += 3;
        doc.setFont(pdfFont, 'bold');
        doc.setFontSize(fontSizePt + 1.5);
        doc.setTextColor(br, bg, bb);
        const subText = safePdfText(block.replace(/^##\s*/, ''));
        const subLines = doc.splitTextToSize(subText, contentW) as string[];
        for (const sl of subLines) {
          ensureSpace(lineH + 1);
          doc.setTextColor(br, bg, bb);
          doc.text(sl, left, y);
          renderedChars += sl.length;
          renderedWords += countWordsQuick(sl);
          y += lineH * 1.1;
        }
        y += 2;
        continue;
      }

      if (block.startsWith('> ')) {
        doc.setFont(pdfFont, 'italic');
        doc.setFontSize(Math.max(8, fontSizePt - 0.5));
        doc.setTextColor(55, 65, 81);
        const qText = safePdfText(block.replace(/^>\s*/, ''));
        const qLines = doc.splitTextToSize(qText, Math.max(30, contentW - 10)) as string[];
        ensureSpace(lineH);
        doc.setDrawColor(160, 165, 175);
        let qStart = y - lineH * 0.7;
        for (const ql of qLines) {
          const prevPage = doc.getNumberOfPages();
          ensureSpace(lineH);
          if (doc.getNumberOfPages() !== prevPage) {
            qStart = y - lineH * 0.7;
          }
          doc.text(ql, left + 7, y);
          doc.line(left + 3, Math.max(mTop, y - lineH * 0.75), left + 3, y + lineH * 0.25);
          renderedChars += ql.length;
          renderedWords += countWordsQuick(ql);
          y += lineH * 0.95;
        }
        void qStart;
        doc.setTextColor(br, bg, bb);
        y += paraGapMm;
        continue;
      }

      doc.setFont(pdfFont, 'normal');
      doc.setFontSize(fontSizePt);
      doc.setTextColor(br, bg, bb);

      const parseInlineRuns = (rawLine: string): Array<{
        text: string;
        bold: boolean;
        italic: boolean;
        underline: boolean;
        strike: boolean;
      }> => {
        const out: Array<{
          text: string;
          bold: boolean;
          italic: boolean;
          underline: boolean;
          strike: boolean;
        }> = [];
        const re = /(\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*)/g;
        let lastIdx = 0;
        let m: RegExpExecArray | null;
        while ((m = re.exec(rawLine)) !== null) {
          if (m.index > lastIdx) {
            out.push({
              text: rawLine.slice(lastIdx, m.index),
              bold: false,
              italic: false,
              underline: false,
              strike: false,
            });
          }
          const tok = m[0];
          if (tok.startsWith('**') && tok.endsWith('**')) {
            out.push({ text: tok.slice(2, -2), bold: true, italic: false, underline: false, strike: false });
          } else if (tok.startsWith('__') && tok.endsWith('__')) {
            out.push({ text: tok.slice(2, -2), bold: false, italic: false, underline: true, strike: false });
          } else if (tok.startsWith('~~') && tok.endsWith('~~')) {
            out.push({ text: tok.slice(2, -2), bold: false, italic: false, underline: false, strike: true });
          } else if (tok.startsWith('*') && tok.endsWith('*')) {
            out.push({ text: tok.slice(1, -1), bold: false, italic: true, underline: false, strike: false });
          }
          lastIdx = re.lastIndex;
        }
        if (lastIdx < rawLine.length) {
          out.push({
            text: rawLine.slice(lastIdx),
            bold: false,
            italic: false,
            underline: false,
            strike: false,
          });
        }
        return out;
      };

      // Preserve intentional single line breaks inside paragraphs (poetry, dialogue, lists, extracted lines)
      const subLinesRaw = block.split('\n');
      const useIndent = !firstPara && indentMm > 0;
      for (let rawIdx = 0; rawIdx < subLinesRaw.length; rawIdx++) {
        const lineText = safePdfText(subLinesRaw[rawIdx].trim());
        if (!lineText) continue;
        const applyIndent = rawIdx === 0 && useIndent;
        const hasInlineMarkers = /[*_~]{1,2}[^*_~\n]+[*_~]{1,2}/.test(lineText);

        if (!hasInlineMarkers) {
          const wrappedLines = doc.splitTextToSize(
            lineText,
            applyIndent ? Math.max(30, contentW - indentMm) : contentW
          ) as string[];
          for (let i = 0; i < wrappedLines.length; i++) {
            ensureSpace(lineH);
            doc.setFont(pdfFont, 'normal');
            doc.setTextColor(br, bg, bb);
            doc.text(wrappedLines[i], applyIndent && i === 0 ? left + indentMm : left, y);
            renderedChars += wrappedLines[i].length;
            renderedWords += countWordsQuick(wrappedLines[i]);
            y += lineH;
          }
          continue;
        }

        // Styled word-by-word inline renderer (preserves bold, italic, underline, strikethrough)
        const runs = parseInlineRuns(lineText);
        const wordTokens: Array<{
          text: string;
          bold: boolean;
          italic: boolean;
          underline: boolean;
          strike: boolean;
          width: number;
        }> = [];
        for (const run of runs) {
          const fontStyle = run.bold && run.italic ? 'bolditalic' : run.bold ? 'bold' : run.italic ? 'italic' : 'normal';
          doc.setFont(pdfFont, fontStyle);
          const pieces = run.text.split(/(\s+)/);
          for (const piece of pieces) {
            if (!piece) continue;
            wordTokens.push({
              text: piece,
              bold: run.bold,
              italic: run.italic,
              underline: run.underline,
              strike: run.strike,
              width: doc.getTextWidth(piece),
            });
          }
        }

        let isFirstWrappedLine = true;
        let curLine: typeof wordTokens = [];
        let curWidth = 0;
        const flushStyledLine = () => {
          if (curLine.length === 0) return;
          ensureSpace(lineH);
          let cursorX = applyIndent && isFirstWrappedLine ? left + indentMm : left;
          let plainLine = '';
          for (const tok of curLine) {
            const fontStyle = tok.bold && tok.italic ? 'bolditalic' : tok.bold ? 'bold' : tok.italic ? 'italic' : 'normal';
            doc.setFont(pdfFont, fontStyle);
            doc.setTextColor(br, bg, bb);
            doc.text(tok.text, cursorX, y);
            if (tok.underline && tok.text.trim()) {
              doc.setDrawColor(br, bg, bb);
              doc.setLineWidth(0.2);
              doc.line(cursorX, y + 0.55, cursorX + tok.width, y + 0.55);
            }
            if (tok.strike && tok.text.trim()) {
              doc.setDrawColor(br, bg, bb);
              doc.setLineWidth(0.2);
              doc.line(cursorX, y - fontSizePt * 0.12, cursorX + tok.width, y - fontSizePt * 0.12);
            }
            cursorX += tok.width;
            plainLine += tok.text;
          }
          renderedChars += plainLine.trim().length;
          renderedWords += countWordsQuick(plainLine);
          y += lineH;
          isFirstWrappedLine = false;
          curLine = [];
          curWidth = 0;
        };

        for (const tok of wordTokens) {
          const maxLineW = applyIndent && isFirstWrappedLine ? Math.max(30, contentW - indentMm) : contentW;
          const isSpace = /^\s+$/.test(tok.text);
          if (curLine.length === 0 && isSpace) continue;
          if (!isSpace && curLine.length > 0 && curWidth + tok.width > maxLineW) {
            while (curLine.length > 0 && /^\s+$/.test(curLine[curLine.length - 1].text)) {
              curLine.pop();
            }
            flushStyledLine();
          }
          curLine.push(tok);
          curWidth += tok.width;
        }
        while (curLine.length > 0 && /^\s+$/.test(curLine[curLine.length - 1].text)) {
          curLine.pop();
        }
        flushStyledLine();
      }
      firstPara = false;
      y += paraGapMm;
    }
  }

  const blob = doc.output('blob');
  const totalPages = doc.getNumberOfPages();
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `${slugifyFileName(book.title)}-miolo-${stamp}.pdf`;
  return {
    blob,
    fileName,
    pageCount: totalPages,
    sizeBytes: blob.size,
    metrics: {
      pageWidthMm: pageW,
      pageHeightMm: pageH,
      printableWidthMm,
      printableHeightMm,
      inputChapters: sorted.length,
      inputChars,
      inputWords,
      renderedChars,
      renderedWords,
      blankPages,
      contentPages: Math.max(0, totalPages - blankPages),
    },
  };
}
