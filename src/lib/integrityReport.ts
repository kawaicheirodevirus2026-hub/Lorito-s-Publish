import { PdfExtractionAudit } from '../types/publishing';

export type IntegrityStatus = 'ok' | 'warning' | 'blocked';

export interface IntegrityCheckItem {
  label: string;
  value: string;
  status: IntegrityStatus;
  detail?: string;
}

export interface IntegrityReportInput {
  audit?: PdfExtractionAudit | null;
  originalPageCount?: number;
  importedChaptersCount: number;
  importedChars: number;
  importedWords: number;
  engineInputChars: number;
  engineInputWords: number;
  renderedPagesCount: number;
  renderedChars?: number;
  renderedWords?: number;
  trimLabel?: string;
}

export interface IntegrityReport {
  status: IntegrityStatus;
  blockingReasons: string[];
  warnings: string[];
  checks: IntegrityCheckItem[];
  coveragePct: number;
  pageRatioPct: number | null;
}

function fmtPct(ratio: number): string {
  return `${Math.max(0, Math.min(999, Math.round(ratio * 1000) / 10)).toFixed(1)}%`;
}

export function evaluateIntegrityReport(input: IntegrityReportInput): IntegrityReport {
  const blockingReasons: string[] = [];
  const warnings: string[] = [];
  const checks: IntegrityCheckItem[] = [];

  const audit = input.audit || null;
  const origPages = audit?.originalPageCount ?? input.originalPageCount ?? 0;
  const processedPages = audit?.processedPageCount ?? origPages;
  const pagesWithText = audit?.pagesWithText ?? origPages;
  const emptyCount = audit?.emptyOrImageOnlyCount ?? 0;
  const failedCount = audit?.failedPageCount ?? 0;
  const imagePages = audit?.imagePagesDetected ?? 0;
  const extractedChars = audit?.extractedChars ?? input.importedChars;
  const extractedWords = audit?.extractedWords ?? input.importedWords;

  // 1. Original vs processed pages
  if (origPages > 0) {
    const pagesStatus: IntegrityStatus =
      processedPages < origPages || failedCount > 0 ? 'blocked' : 'ok';
    if (processedPages < origPages) {
      blockingReasons.push(
        `Apenas ${processedPages} de ${origPages} páginas do arquivo original foram processadas.`
      );
    }
    if (failedCount > 0) {
      blockingReasons.push(
        `${failedCount} página(s) apresentaram erro de leitura durante a extração do PDF.`
      );
    }
    checks.push({
      label: 'Páginas processadas',
      value: `${processedPages} / ${origPages}`,
      status: pagesStatus,
      detail: failedCount > 0 ? `${failedCount} página(s) com erro` : 'Leitura concluída até o fim',
    });

    // Image / empty pages check
    if (audit) {
      const textCoverage = origPages > 0 ? pagesWithText / origPages : 1;
      const isSevereImageOnly = origPages >= 10 && textCoverage < 0.7;
      const emptyStatus: IntegrityStatus = isSevereImageOnly
        ? 'blocked'
        : emptyCount > 0
          ? 'warning'
          : 'ok';
      if (isSevereImageOnly) {
        blockingReasons.push(
          `O PDF original tem ${origPages} páginas, mas apenas ${pagesWithText} (${fmtPct(textCoverage)}) possuem texto selecionável. ${emptyCount} página(s) parecem ser imagens/escaneadas ou fontes em curva (necessário OCR antes de diagramar texto).`
        );
      } else if (emptyCount > 0) {
        warnings.push(
          `${emptyCount} de ${origPages} páginas não têm texto selecionável (possíveis ilustrações, páginas em branco ou capas internas).`
        );
      }
      checks.push({
        label: 'Páginas com texto extraído',
        value: `${pagesWithText} / ${origPages} (${fmtPct(textCoverage)})`,
        status: emptyStatus,
        detail:
          imagePages > 0
            ? `${imagePages} página(s) contêm imagens/objetos gráficos`
            : emptyCount > 0
              ? `${emptyCount} página(s) vazias ou só imagem`
              : 'Todas as páginas contêm texto',
      });
    }
  }

  // 2. Extracted text vs imported chapters
  const importRatio = extractedWords > 0 ? input.importedWords / extractedWords : 1;
  const missingWords = Math.max(0, extractedWords - input.importedWords);
  const hasHeaderAudit = typeof audit?.strippedHeaderWords === 'number';
  const strippedHeadersCount = audit?.strippedHeaderWords ?? 0;
  const strippedHeaderLinesCount = audit?.strippedHeaderLines ?? 0;

  // Legacy audits counted running headers, footers, page numbers, and chapter titles inside extractedWords.
  // Only allow warning (never bypass real drops) when the gap is <= 8% and plausibly explained by page chrome.
  const plausibleHeaderAndTitleBudget =
    origPages > 0
      ? Math.min(Math.floor(extractedWords * 0.08), origPages * 5 + input.importedChaptersCount * 10)
      : 0;
  const isLegacyHeaderDelta =
    !hasHeaderAudit &&
    origPages > 0 &&
    importRatio >= 0.92 &&
    importRatio < 0.98 &&
    missingWords <= plausibleHeaderAndTitleBudget;

  const importStatus: IntegrityStatus =
    input.importedChaptersCount === 0
      ? 'blocked'
      : extractedWords > 0 && importRatio < 0.98
        ? isLegacyHeaderDelta
          ? 'warning'
          : 'blocked'
        : 'ok';

  if (input.importedChaptersCount === 0) {
    blockingReasons.push('Nenhum capítulo foi importado para diagramação.');
  } else if (extractedWords > 0 && importRatio < 0.98) {
    if (isLegacyHeaderDelta) {
      warnings.push(
        `Diferença de ${missingWords.toLocaleString('pt-BR')} palavras (${fmtPct(1 - importRatio)}) entre o texto bruto do PDF e o miolo importado — compatível com remoção de cabeçalhos, rodapés, numeração das ${origPages} páginas e títulos de capítulos. Confira na prévia antes de aprovar.`
      );
    } else {
      blockingReasons.push(
        `Perda detectada na importação: ${extractedWords.toLocaleString('pt-BR')} palavras extraídas, mas apenas ${input.importedWords.toLocaleString('pt-BR')} (${fmtPct(importRatio)}) importadas nos capítulos.`
      );
    }
  }
  const importDetailParts: string[] = [];
  if (extractedWords > 0) {
    importDetailParts.push(
      `${fmtPct(importRatio)} do texto ${hasHeaderAudit ? 'útil extraído' : 'extraído'} (${extractedChars.toLocaleString('pt-BR')} → ${input.importedChars.toLocaleString('pt-BR')} caract.)`
    );
    if (hasHeaderAudit && strippedHeadersCount > 0) {
      importDetailParts.push(
        `${strippedHeaderLinesCount} cabeçalho(s)/rodapé(s)/nº de pág. removidos (${strippedHeadersCount.toLocaleString('pt-BR')} pal.)`
      );
    } else if (isLegacyHeaderDelta) {
      importDetailParts.push(
        `${missingWords.toLocaleString('pt-BR')} pal. de cabeçalhos/rodapés/títulos`
      );
    }
  } else {
    importDetailParts.push(`${input.importedChars.toLocaleString('pt-BR')} caracteres`);
  }
  checks.push({
    label: 'Texto importado',
    value: `${input.importedWords.toLocaleString('pt-BR')} pal. (${input.importedChaptersCount} cap.)`,
    status: importStatus,
    detail: importDetailParts.join(' · '),
  });

  // 3. Imported vs sent to pagination engine
  const engineRatio = input.importedWords > 0 ? input.engineInputWords / input.importedWords : 1;
  const engineStatus: IntegrityStatus =
    input.importedWords > 0 && engineRatio < 0.99 ? 'blocked' : 'ok';
  if (input.importedWords > 0 && engineRatio < 0.99) {
    blockingReasons.push(
      `Apenas ${input.engineInputWords.toLocaleString('pt-BR')} de ${input.importedWords.toLocaleString('pt-BR')} palavras chegaram ao motor de diagramação.`
    );
  }
  checks.push({
    label: 'Enviado ao motor de diagramação',
    value: `${input.engineInputWords.toLocaleString('pt-BR')} pal.`,
    status: engineStatus,
    detail: `${input.engineInputChars.toLocaleString('pt-BR')} caracteres (${fmtPct(engineRatio)})`,
  });

  // 4. Rendered output coverage (if provided)
  let renderedRatio = 1;
  if (typeof input.renderedWords === 'number' && input.engineInputWords > 0) {
    renderedRatio = input.renderedWords / input.engineInputWords;
    const renderStatus: IntegrityStatus = renderedRatio < 0.98 ? 'blocked' : 'ok';
    if (renderedRatio < 0.98) {
      blockingReasons.push(
        `Perda na paginação: ${input.engineInputWords.toLocaleString('pt-BR')} palavras enviadas, mas apenas ${input.renderedWords.toLocaleString('pt-BR')} (${fmtPct(renderedRatio)}) distribuídas nas páginas.`
      );
    }
    checks.push({
      label: 'Texto distribuído nas páginas',
      value: `${input.renderedWords.toLocaleString('pt-BR')} pal. (${fmtPct(renderedRatio)})`,
      status: renderStatus,
      detail:
        typeof input.renderedChars === 'number'
          ? `${input.renderedChars.toLocaleString('pt-BR')} caracteres renderizados`
          : undefined,
    });
  }

  // 5. Final page count sanity vs original PDF pages
  const pageRatio = origPages > 0 ? input.renderedPagesCount / origPages : null;
  let pageCountStatus: IntegrityStatus = 'ok';
  if (origPages >= 50 && input.renderedPagesCount < Math.ceil(origPages * 0.35)) {
    pageCountStatus = 'blocked';
    blockingReasons.push(
      `Queda crítica de páginas: o arquivo original possui ${origPages} páginas, mas a diagramação produziu apenas ${input.renderedPagesCount} página(s) (${pageRatio !== null ? fmtPct(pageRatio) : '0%'}). Aprovação bloqueada para evitar perda de conteúdo.`
    );
  } else if (origPages >= 10 && input.renderedPagesCount < Math.ceil(origPages * 0.5)) {
    pageCountStatus = 'warning';
    warnings.push(
      `Atenção: o original tem ${origPages} páginas e a diagramação gerou ${input.renderedPagesCount} páginas (${pageRatio !== null ? fmtPct(pageRatio) : ''}). Confirme se não houve falta de texto (ou se o tamanho da fonte/margens reduziu muito o número de páginas).`
    );
  }
  checks.push({
    label: input.trimLabel ? `Páginas produzidas (${input.trimLabel})` : 'Páginas produzidas',
    value: `${input.renderedPagesCount} pág.`,
    status: pageCountStatus,
    detail:
      origPages > 0 && pageRatio !== null
        ? `${fmtPct(pageRatio)} em relação às ${origPages} páginas originais`
        : 'Calculado integralmente pelo conteúdo',
  });

  const status: IntegrityStatus =
    blockingReasons.length > 0 ? 'blocked' : warnings.length > 0 ? 'warning' : 'ok';

  return {
    status,
    blockingReasons,
    warnings,
    checks,
    coveragePct: Math.round(Math.min(importRatio, engineRatio, renderedRatio) * 1000) / 10,
    pageRatioPct: pageRatio !== null ? Math.round(pageRatio * 1000) / 10 : null,
  };
}
