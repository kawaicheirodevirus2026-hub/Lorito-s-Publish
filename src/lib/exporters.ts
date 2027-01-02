import {
  Book,
  Chapter,
  CHAPTER_TYPE_LABEL,
  PAPER_META,
  TRIM_SIZE_META,
  cleanSynopsisText,
  estimatePages,
  estimateSpineMm,
  resolveChapterHeadingStyle,
} from '../types/publishing';
import { resolveAssetUrl } from './assets';

function escapeHtml(raw: string): string {
  return (raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugify(value: string): string {
  return (value || 'livro')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || 'livro';
}

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function formatInlineHtml(raw: string): string {
  const escaped = escapeHtml(raw);
  return escaped
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_\n]+)__/g, '<span style="text-decoration:underline;">$1</span>')
    .replace(/~~([^~\n]+)~~/g, '<span style="text-decoration:line-through;opacity:0.75;">$1</span>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
}

function formatParagraphsHtml(text: string): string {
  const blocks = (text || '')
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  if (blocks.length === 0) {
    return '<p class="empty-note">[Conteúdo em revisão]</p>';
  }
  return blocks
    .map((block) => {
      if (block.startsWith('> ')) {
        return `<blockquote>${formatInlineHtml(block.replace(/^>\s*/, ''))}</blockquote>`;
      }
      if (block.startsWith('## ')) {
        return `<h3>${formatInlineHtml(block.replace(/^##\s*/, ''))}</h3>`;
      }
      return `<p>${formatInlineHtml(block).replace(/\n/g, '<br/>')}</p>`;
    })
    .join('\n');
}

export function buildPrintReadyHtml(book: Book, chapters: Chapter[]): string {
  const trim = TRIM_SIZE_META[book.printSpec.trimSize] ?? TRIM_SIZE_META['14x21'];
  const paper = PAPER_META[book.printSpec.paperType] ?? PAPER_META.polen_soft_80;
  const pages = estimatePages(book.wordCount, book.printSpec.trimSize, chapters.length);
  const spineMm = estimateSpineMm(pages, book.printSpec.paperType);
  const sorted = [...chapters].sort((a, b) => a.orderIndex - b.orderIndex);

  const tocHtml = sorted
    .map(
      (ch, idx) =>
        `<li><span>${ch.type === 'capitulo' ? `${idx + 1}. ` : ''}${escapeHtml(ch.title)}</span><span class="toc-type">${escapeHtml(CHAPTER_TYPE_LABEL[ch.type])}</span></li>`
    )
    .join('');

  const hStyle = resolveChapterHeadingStyle(book.printSpec);
  const hFontStack =
    hStyle.fontFamily === 'sans'
      ? 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
      : hStyle.fontFamily === 'garamond'
        ? '"EB Garamond", "Palatino Linotype", Palatino, Garamond, Georgia, serif'
        : hStyle.fontFamily === 'mono'
          ? '"Courier New", Courier, monospace'
          : 'Georgia, "Times New Roman", serif';

  const chaptersHtml = sorted
    .map((ch) => {
      const chHeading = resolveChapterHeadingStyle(book.printSpec, ch.titleColor);
      return `
      <section class="chapter">
        ${hStyle.showKicker ? `<div class="chapter-kicker">${escapeHtml(CHAPTER_TYPE_LABEL[ch.type])}</div>` : ''}
        <h2 style="color:${escapeHtml(chHeading.color)};">${escapeHtml(ch.title)}</h2>
        ${hStyle.showDivider ? `<div class="chapter-divider" style="background:${escapeHtml(chHeading.color)};"></div>` : ''}
        ${formatParagraphsHtml(ch.content)}
      </section>
    `;
    })
    .join('\n');

  const fontStack =
    book.printSpec.fontFamily === 'sans'
      ? 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
      : book.printSpec.fontFamily === 'garamond'
        ? '"EB Garamond", "Palatino Linotype", Palatino, Garamond, Georgia, serif'
        : book.printSpec.fontFamily === 'mono'
          ? '"Courier New", Courier, monospace'
          : 'Georgia, "Times New Roman", serif';
  const textAlign = book.printSpec.textAlign === 'left' ? 'left' : 'justify';
  const indentEm = Math.max(0, Math.min(3, Number(book.printSpec.firstLineIndentEm ?? 1.2)));
  const paraSpacingPt = Math.max(0, Math.min(24, Number(book.printSpec.paragraphSpacingPt ?? 6)));
  const showRunningHeader = book.printSpec.showRunningHeader !== false;
  const showPageNumbers = book.printSpec.showPageNumbers !== false;
  const dropCap = book.printSpec.dropCap !== false;
  const chapterStartOdd = book.printSpec.chapterStartOdd !== false;
  const sheetBg =
    book.printSpec.pageBgTone === 'white'
      ? '#FFFFFF'
      : book.printSpec.pageBgTone === 'sepia'
        ? '#F6EFE2'
        : '#FCFBF7';

  const escCss = (s: string) => (s || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]/g, ' ');

  return `<!doctype html>
<html lang="${escapeHtml(book.language || 'pt-BR')}">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(book.title)} — Miolo para Impressão</title>
  <style>
    @page {
      size: ${trim.widthCm}cm ${trim.heightCm}cm;
      margin: ${book.printSpec.marginTopMm}mm ${book.printSpec.marginOutsideMm}mm ${book.printSpec.marginBottomMm}mm ${book.printSpec.marginInsideMm}mm;
    }
    @page :left {
      margin-left: ${book.printSpec.marginOutsideMm}mm;
      margin-right: ${book.printSpec.marginInsideMm}mm;
      ${showRunningHeader ? `@top-left { content: "${escCss(book.authorName)}"; font-family: ${fontStack}; font-size: 7.5pt; letter-spacing: 0.08em; text-transform: uppercase; color: #6B7280; }` : ''}
      ${showPageNumbers ? `@bottom-left { content: counter(page); font-family: ${fontStack}; font-size: 9pt; color: #555; }` : ''}
    }
    @page :right {
      margin-left: ${book.printSpec.marginInsideMm}mm;
      margin-right: ${book.printSpec.marginOutsideMm}mm;
      ${showRunningHeader ? `@top-right { content: "${escCss(book.title)}"; font-family: ${fontStack}; font-size: 7.5pt; letter-spacing: 0.08em; text-transform: uppercase; color: #6B7280; }` : ''}
      ${showPageNumbers ? `@bottom-right { content: counter(page); font-family: ${fontStack}; font-size: 9pt; color: #555; }` : ''}
    }
    * { box-sizing: border-box; }
    body {
      font-family: ${fontStack};
      font-size: ${book.printSpec.fontSizePt}pt;
      line-height: ${book.printSpec.lineHeight};
      color: ${escapeHtml(hStyle.bodyTextColor)};
      margin: 0;
      padding: 0;
      background: ${sheetBg};
    }
    .print-toolbar {
      position: fixed; top: 0; left: 0; right: 0;
      background: #14181F; color: #fff; padding: 10px 18px;
      display: flex; justify-content: space-between; align-items: center;
      font-family: system-ui, sans-serif; font-size: 13px; z-index: 10;
    }
    .print-toolbar button {
      background: #D6AD45; color: #101625; border: none; border-radius: 6px;
      padding: 6px 14px; font-weight: 700; cursor: pointer;
    }
    @media print { .print-toolbar { display: none; } body { background: ${sheetBg}; } }
    .page-block {
      page-break-after: always;
      min-height: calc(${trim.heightCm}cm - ${book.printSpec.marginTopMm + book.printSpec.marginBottomMm}mm);
      display: flex; flex-direction: column; justify-content: space-between;
    }
    .title-page { text-align: center; justify-content: center; gap: 18pt; }
    .title-page h1 { font-size: 24pt; margin: 0; line-height: 1.15; }
    .title-page .subtitle { font-size: 13pt; color: #4B5563; font-style: italic; margin: 0; }
    .title-page .author { font-size: 13pt; letter-spacing: 0.08em; text-transform: uppercase; margin-top: 24pt; }
    .title-page .publisher { font-size: 10pt; color: #4B5563; margin-top: 40pt; }
    .catalog-card {
      border: 1px solid #14181F; padding: 12pt; font-size: 8.5pt; line-height: 1.45;
      margin-top: auto;
    }
    .toc h2 { font-size: 16pt; border-bottom: 1px solid #D1D5DB; padding-bottom: 6pt; }
    .toc ul { list-style: none; padding: 0; margin: 12pt 0 0; }
    .toc li { display: flex; justify-content: space-between; padding: 5pt 0; border-bottom: 1px dotted #E5E7EB; font-size: 10pt; }
    .toc .toc-type { color: #6B7280; font-size: 8.5pt; }
    .chapter { page-break-before: ${chapterStartOdd ? 'right' : 'always'}; padding-top: ${hStyle.spaceBeforePt}pt; }
    .chapter-kicker { font-size: 8.5pt; letter-spacing: 0.14em; text-transform: uppercase; color: #6B7280; margin-bottom: 6pt; text-align: ${hStyle.align}; }
    .chapter h2 {
      font-family: ${hFontStack};
      font-size: ${hStyle.fontSizePt}pt;
      font-weight: ${hStyle.bold ? 700 : 400};
      text-transform: ${hStyle.uppercase ? 'uppercase' : 'none'};
      text-align: ${hStyle.align};
      color: ${escapeHtml(hStyle.color)};
      margin: 0 0 ${hStyle.showDivider ? 10 : hStyle.spaceAfterPt}pt;
      line-height: 1.25;
      text-wrap: balance;
    }
    .chapter-divider {
      width: 38pt;
      height: 1pt;
      opacity: 0.55;
      margin: ${hStyle.align === 'center' ? '0 auto' : hStyle.align === 'right' ? '0 0 0 auto' : '0'} ${hStyle.spaceAfterPt}pt;
    }
    .chapter h3 { font-size: 12.5pt; margin: 14pt 0 6pt; color: ${escapeHtml(hStyle.bodyTextColor)}; }
    .chapter p { margin: 0 0 ${paraSpacingPt}pt; text-align: ${textAlign}; text-indent: ${indentEm}em; color: ${escapeHtml(hStyle.bodyTextColor)}; orphans: 2; widows: 2; hyphens: auto; }
    .chapter p:first-of-type { text-indent: 0; }
    ${dropCap ? `.chapter p:first-of-type::first-letter { float: left; font-size: 3.1em; line-height: 0.82; padding-right: 0.12em; padding-top: 0.06em; font-weight: 700; }` : ''}
    blockquote { margin: 12pt 18pt; font-style: italic; color: #374151; border-left: 2px solid #9CA3AF; padding-left: 10pt; }
    .empty-note { color: #9CA3AF; font-style: italic; text-indent: 0 !important; }
    @media screen {
      body { background: #1B2235; padding: 62px 20px 40px; }
      .sheet {
        max-width: ${trim.widthCm}cm; margin: 0 auto; background: ${sheetBg};
        padding: ${book.printSpec.marginTopMm}mm ${book.printSpec.marginOutsideMm}mm ${book.printSpec.marginBottomMm}mm ${book.printSpec.marginInsideMm}mm;
        box-shadow: 0 16px 45px rgba(0,0,0,0.35);
      }
    }
  </style>
</head>
<body>
  <div class="print-toolbar">
    <span><strong>${escapeHtml(book.title)}</strong> · ${trim.label} · ${paper.label} · Lombada est. ${spineMm} mm · ~${pages} pág.</span>
    <button onclick="window.print()">Salvar PDF / Imprimir para Gráfica</button>
  </div>
  <div class="sheet">
    <div class="page-block title-page">
      <div>
        <h1>${escapeHtml(book.title)}</h1>
        ${book.subtitle ? `<p class="subtitle">${escapeHtml(book.subtitle)}</p>` : ''}
        <p class="author">${escapeHtml(book.authorName)}${book.coAuthors ? ` · ${escapeHtml(book.coAuthors)}` : ''}</p>
      </div>
      <div class="publisher">
        ${escapeHtml(book.publisher || 'Edição do Autor')} · ${book.year}
      </div>
    </div>

    <div class="page-block">
      <div>
        <p style="font-size:9pt;color:#4B5563;">© ${book.year} ${escapeHtml(book.copyrightHolder || book.authorName)}. Todos os direitos reservados.</p>
        <p style="font-size:9pt;color:#4B5563;">Nenhuma parte desta obra pode ser reproduzida sem autorização expressa do detentor dos direitos autorais.</p>
        <p style="font-size:9pt;color:#4B5563;margin-top:12pt;">Formato gráfico: ${trim.label}<br/>Papel recomendado: ${paper.label}<br/>Sangria da capa: ${book.printSpec.bleedMm} mm · Lombada estimada: ${spineMm} mm</p>
      </div>
      <div class="catalog-card">
        <strong>Dados Internacionais de Catalogação na Publicação (CIP)</strong><br/><br/>
        ${escapeHtml(book.authorName)}<br/>
        ${escapeHtml(book.title)}${book.subtitle ? ` : ${escapeHtml(book.subtitle)}` : ''} / ${escapeHtml(book.authorName)}. — ${book.year}.<br/>
        ${pages} p. ; ${trim.widthCm} × ${trim.heightCm} cm.<br/>
        ${book.isbn ? `ISBN ${escapeHtml(book.isbn)}<br/>` : 'ISBN: A ser registrado pela editora / CBL<br/>'}
        1. ${escapeHtml(book.category)}. I. Título.
      </div>
    </div>

    <div class="page-block toc">
      <div>
        <h2>Sumário</h2>
        <ul>${tocHtml}</ul>
      </div>
    </div>

    ${chaptersHtml}
  </div>
</body>
</html>`;
}

export function exportPrintReadyPdfFile(book: Book, chapters: Chapter[]): void {
  const html = buildPrintReadyHtml(book, chapters);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank', 'noopener,noreferrer');
  if (!win) {
    // Fallback direct download if popup blocked
    triggerDownload(`${slugify(book.title)}-miolo-grafica.html`, html, 'text/html;charset=utf-8');
  } else {
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}

export function exportPrintReadyHtmlDownload(book: Book, chapters: Chapter[]): void {
  const html = buildPrintReadyHtml(book, chapters);
  triggerDownload(`${slugify(book.title)}-miolo-grafica.html`, html, 'text/html;charset=utf-8');
}

export function exportEbookHtml(book: Book, chapters: Chapter[]): void {
  const sorted = [...chapters].sort((a, b) => a.orderIndex - b.orderIndex);
  const navLinks = sorted
    .map((ch, i) => `<a href="#cap-${i + 1}">${escapeHtml(ch.title)}</a>`)
    .join('');
  const ebStyle = resolveChapterHeadingStyle(book.printSpec);
  const body = sorted
    .map((ch, i) => {
      const chH = resolveChapterHeadingStyle(book.printSpec, ch.titleColor);
      return `
      <article id="cap-${i + 1}">
        ${ebStyle.showKicker ? `<p class="kicker">${escapeHtml(CHAPTER_TYPE_LABEL[ch.type])}</p>` : ''}
        <h2 style="color:${escapeHtml(chH.color)};">${escapeHtml(ch.title)}</h2>
        ${formatParagraphsHtml(ch.content)}
      </article>`;
    })
    .join('\n');

  const html = `<!doctype html>
<html lang="${escapeHtml(book.language || 'pt-BR')}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(book.title)} — eBook</title>
  <style>
    body { font-family: Georgia, serif; background: #FAF9F6; color: ${escapeHtml(ebStyle.bodyTextColor)}; margin: 0; line-height: 1.75; }
    .wrap { max-width: 68ch; margin: 0 auto; padding: 48px 24px 96px; }
    header { border-bottom: 1px solid #DDD; padding-bottom: 32px; margin-bottom: 40px; }
    h1 { font-size: 2.3rem; margin: 0 0 10px; line-height: 1.15; }
    .author { font-family: system-ui, sans-serif; color: #4B5563; font-size: 1rem; margin: 0 0 16px; }
    nav { display: flex; flex-direction: column; gap: 6px; margin-bottom: 48px; font-family: system-ui, sans-serif; font-size: 0.95rem; }
    nav a { color: ${escapeHtml(ebStyle.color)}; text-decoration: none; }
    article { margin-bottom: 64px; border-top: 1px solid #EAEAEA; padding-top: 32px; }
    .kicker { font-family: system-ui, sans-serif; font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.1em; color: #6B7280; margin: 0 0 6px; text-align: ${ebStyle.align}; }
    h2 { font-size: 1.6rem; font-weight: ${ebStyle.bold ? 700 : 400}; text-transform: ${ebStyle.uppercase ? 'uppercase' : 'none'}; text-align: ${ebStyle.align}; color: ${escapeHtml(ebStyle.color)}; margin: 0 0 20px; text-wrap: balance; }
    h3 { font-size: 1.2rem; margin: 20px 0 8px; color: ${escapeHtml(ebStyle.bodyTextColor)}; }
    p { margin: 0 0 16px; }
    blockquote { border-left: 2px solid #9CA3AF; padding-left: 16px; margin: 20px 0; font-style: italic; color: #374151; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>${escapeHtml(book.title)}</h1>
      ${book.subtitle ? `<p style="font-size:1.15rem;color:#4B5563;font-style:italic;margin:0 0 12px;">${escapeHtml(book.subtitle)}</p>` : ''}
      <p class="author">${escapeHtml(book.authorName)} · ${escapeHtml(book.publisher || 'Edição Independente')} · ${book.year}</p>
      ${cleanSynopsisText(book.synopsis) ? `<p style="color:#374151;">${escapeHtml(cleanSynopsisText(book.synopsis))}</p>` : ''}
    </header>
    <nav aria-label="Sumário">${navLinks}</nav>
    ${body}
  </div>
</body>
</html>`;
  triggerDownload(`${slugify(book.title)}-ebook.html`, html, 'text/html;charset=utf-8');
}

export function exportCoverSpreadHtml(book: Book, chapters: Chapter[]): void {
  const trim = TRIM_SIZE_META[book.printSpec.trimSize] ?? TRIM_SIZE_META['14x21'];
  const pages = estimatePages(book.wordCount, book.printSpec.trimSize, chapters.length);
  const spineMm = estimateSpineMm(pages, book.printSpec.paperType);
  const bleedMm = book.printSpec.bleedMm;
  const totalWidthMm = trim.widthCm * 10 * 2 + spineMm + bleedMm * 2;
  const totalHeightMm = trim.heightCm * 10 + bleedMm * 2;

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>Capa Completa — ${escapeHtml(book.title)}</title>
  <style>
    @page { size: ${totalWidthMm.toFixed(1)}mm ${totalHeightMm.toFixed(1)}mm; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Georgia, serif; background: #e5e7eb; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 24px; }
    .toolbar { position: fixed; top: 0; left: 0; right: 0; background: #14181F; color: #fff; padding: 10px 18px; display: flex; justify-content: space-between; font-family: system-ui, sans-serif; font-size: 13px; }
    .toolbar button { background: #fff; color: #14181F; border: none; border-radius: 6px; padding: 6px 14px; font-weight: 600; cursor: pointer; }
    @media print { body { background: #fff; padding: 0; } .toolbar { display: none; } }
    .spread {
      width: ${totalWidthMm.toFixed(1)}mm;
      height: ${totalHeightMm.toFixed(1)}mm;
      background: ${escapeHtml(book.cover.backgroundColor)};
      color: ${escapeHtml(book.cover.textColor)};
      display: grid;
      grid-template-columns: ${trim.widthCm * 10 + bleedMm}mm ${spineMm}mm ${trim.widthCm * 10 + bleedMm}mm;
      position: relative;
      overflow: hidden;
      box-shadow: 0 18px 50px rgba(0,0,0,0.2);
    }
    .back, .front { padding: ${bleedMm + 16}mm 14mm; display: flex; flex-direction: column; justify-content: space-between; position: relative; overflow: hidden; }
    .cover-bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; z-index: 0; }
    .cover-scrim { position: absolute; inset: 0; background: rgba(0,0,0,0.45); z-index: 1; }
    .cover-fg { position: relative; z-index: 2; display: flex; flex-direction: column; justify-content: space-between; height: 100%; }
    .spine {
      display: flex; align-items: center; justify-content: center;
      border-left: 1px dashed rgba(255,255,255,0.25);
      border-right: 1px dashed rgba(255,255,255,0.25);
      writing-mode: vertical-rl; transform: rotate(180deg);
      font-size: 9pt; letter-spacing: 0.08em; white-space: nowrap;
      position: relative; z-index: 2;
    }
    .isbn-box { background: #fff; color: #14181F; padding: 6px 10px; font-family: monospace; font-size: 9pt; display: inline-block; }
  </style>
</head>
<body>
  <div class="toolbar">
    <span>Capa aberta: ${totalWidthMm.toFixed(1)} × ${totalHeightMm.toFixed(1)} mm (com sangria de ${bleedMm} mm e lombada de ${spineMm} mm)</span>
    <button onclick="window.print()">Imprimir / Salvar PDF da Capa</button>
  </div>
  <div class="spread">
    <div class="back">
      ${book.cover.backImageUrl ? `<img class="cover-bg" src="${escapeHtml(resolveAssetUrl(book.cover.backImageUrl))}" alt="" />` : ''}
      ${book.cover.backImageUrl && book.cover.backSynopsisEnabled !== false && !book.cover.customArtworkMode ? `<div class="cover-scrim"></div>` : ''}
      ${book.cover.backSynopsisEnabled !== false && !book.cover.customArtworkMode ? `
      <div class="cover-fg">
        <div>
          <div style="font-family:system-ui,sans-serif;font-size:8pt;text-transform:uppercase;letter-spacing:0.12em;opacity:0.75;margin-bottom:10px;">Sinopse</div>
          <p style="font-size:9.5pt;line-height:1.55;margin:0;white-space:pre-line;">${escapeHtml(cleanSynopsisText(book.synopsis) || 'Adicione a sinopse na Etapa 1 do Estúdio para exibi-la na contracapa.')}</p>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:12px;">
          <div style="font-family:system-ui,sans-serif;font-size:8pt;opacity:0.8;">${escapeHtml(book.publisher || 'Edição do Autor')}<br/>${escapeHtml(book.category)}</div>
          <div class="isbn-box">ISBN ${escapeHtml(book.isbn || '000-00-00000-00-0')}</div>
        </div>
      </div>` : ''}
    </div>
    <div class="spine">${escapeHtml(book.title)} — ${escapeHtml(book.authorName)}</div>
    <div class="front" style="text-align:center;">
      ${book.cover.imageUrl ? `<img class="cover-bg" src="${escapeHtml(resolveAssetUrl(book.cover.imageUrl))}" alt="" />` : ''}
      ${book.cover.imageUrl && !book.cover.customArtworkMode ? `<div class="cover-scrim"></div>` : ''}
      ${!book.cover.customArtworkMode ? `
      <div class="cover-fg">
        <div style="font-family:system-ui,sans-serif;font-size:9pt;letter-spacing:0.16em;text-transform:uppercase;color:${escapeHtml(book.cover.accentColor)};">${escapeHtml(book.authorName)}</div>
        <div>
          ${book.cover.tagline ? `<div style="font-family:system-ui,sans-serif;font-size:8.5pt;opacity:0.85;margin-bottom:10px;">${escapeHtml(book.cover.tagline)}</div>` : ''}
          <h1 style="font-size:26pt;line-height:1.1;margin:0 0 10px;">${escapeHtml(book.title)}</h1>
          ${book.subtitle ? `<p style="font-size:11pt;opacity:0.85;font-style:italic;margin:0;">${escapeHtml(book.subtitle)}</p>` : ''}
        </div>
        <div style="font-family:system-ui,sans-serif;font-size:8pt;letter-spacing:0.12em;text-transform:uppercase;opacity:0.75;">${escapeHtml(book.publisher || 'Edição Independente')}</div>
      </div>` : ''}
    </div>
  </div>
</body>
</html>`;
  triggerDownload(`${slugify(book.title)}-capa-aberta.html`, html, 'text/html;charset=utf-8');
}

export function exportMarkdownManuscript(book: Book, chapters: Chapter[]): void {
  const sorted = [...chapters].sort((a, b) => a.orderIndex - b.orderIndex);
  const lines = [
    `# ${book.title}`,
    book.subtitle ? `*${book.subtitle}*` : '',
    '',
    `**Autor:** ${book.authorName}${book.coAuthors ? `, ${book.coAuthors}` : ''}`,
    `**Categoria:** ${book.category}`,
    `**ISBN:** ${book.isbn || 'A definir'}`,
    `**Editora / Selo:** ${book.publisher || 'Edição do Autor'}`,
    '',
    '## Sinopse',
    cleanSynopsisText(book.synopsis) || '(Sem sinopse cadastrada)',
    '',
    '---',
    '',
    ...sorted.flatMap((ch) => [
      `## [${CHAPTER_TYPE_LABEL[ch.type]}] ${ch.title}`,
      '',
      ch.content || '',
      '',
      '---',
      '',
    ]),
  ];
  triggerDownload(`${slugify(book.title)}-manuscrito.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
}

export function exportEditorialDossierJson(book: Book, chapters: Chapter[]): void {
  const pages = estimatePages(book.wordCount, book.printSpec.trimSize, chapters.length);
  const spineMm = estimateSpineMm(pages, book.printSpec.paperType);
  const payload = {
    geradoEm: new Date().toISOString(),
    plataforma: "Lorito's Publish",
    especificacoesGraficas: {
      ...book.printSpec,
      paginasEstimadas: pages,
      lombadaEstimadaMm: spineMm,
    },
    livro: {
      ...book,
      createdAt: undefined,
      updatedAt: undefined,
    },
    capitulos: [...chapters]
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((ch) => ({
        title: ch.title,
        type: ch.type,
        orderIndex: ch.orderIndex,
        wordCount: ch.wordCount,
        isSample: ch.isSample,
        audioSourceType: ch.audioSourceType,
        audioUrl: ch.audioUrl,
        audioDurationSec: ch.audioDurationSec,
        content: ch.content,
      })),
  };
  triggerDownload(
    `${slugify(book.title)}-dossie-editora.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8'
  );
}
