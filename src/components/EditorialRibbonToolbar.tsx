import { RefObject, useEffect, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  ClipboardPaste,
  Copy,
  Eraser,
  IndentDecrease,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  Quote,
  Redo2,
  Replace,
  Scissors,
  Search,
  Strikethrough,
  TextSelect,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
import {
  Book,
  Chapter,
  DEFAULT_CHAPTER_HEADING_STYLE,
  InteriorFontFamily,
  normalizeHexColor,
  resolveChapterHeadingStyle,
} from '../types/publishing';

interface EditorialRibbonToolbarProps {
  book: Book;
  chapter: Chapter;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  onChangeBook: (next: Book) => void;
  onChangeChapter: (next: Chapter) => void;
  onNotify: (msg: string) => void;
}

const FONT_SIZE_PRESETS = [8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12, 13, 14, 15, 16];
const LINE_HEIGHT_PRESETS = [1.15, 1.25, 1.4, 1.5, 1.65, 1.8, 2.0];

const FONT_OPTIONS: Array<{ value: InteriorFontFamily; label: string; css: string }> = [
  { value: 'serif', label: 'Times New Roman / Georgia', css: 'Georgia, "Times New Roman", serif' },
  { value: 'garamond', label: 'Garamond Editorial', css: '"EB Garamond", Palatino, Georgia, serif' },
  { value: 'sans', label: 'Sans Moderna', css: 'system-ui, -apple-system, "Segoe UI", sans-serif' },
  { value: 'mono', label: 'Monoespaçada', css: '"Courier New", Courier, monospace' },
];

export function EditorialRibbonToolbar({
  book,
  chapter,
  textareaRef,
  onChangeBook,
  onChangeChapter,
  onNotify,
}: EditorialRibbonToolbarProps) {
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [lastChapterId, setLastChapterId] = useState(chapter.id);

  // Collapsible popovers
  const [showFindReplace, setShowFindReplace] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [showLineHeightMenu, setShowLineHeightMenu] = useState(false);
  const [colorTarget, setColorTarget] = useState<'title' | 'body'>('title');
  const [activeStyleCard, setActiveStyleCard] = useState<'normal' | 'compact' | 'heading'>('normal');

  // Reset undo/redo history when switching chapters
  useEffect(() => {
    if (chapter.id !== lastChapterId) {
      setLastChapterId(chapter.id);
      setUndoStack([]);
      setRedoStack([]);
    }
  }, [chapter.id, lastChapterId]);

  const spec = book.printSpec;
  const headingStyle = resolveChapterHeadingStyle(spec, chapter.titleColor);
  const currentFont: InteriorFontFamily = spec.fontFamily || 'serif';
  const currentSizePt = Number(spec.fontSizePt) || 11;
  const currentLineHeight = Number(spec.lineHeight) || 1.5;
  const currentIndentEm = Number(spec.firstLineIndentEm ?? 1.2);
  const currentTextAlign = spec.textAlign === 'left' ? 'left' : 'justify';
  const activeColor = colorTarget === 'title' ? headingStyle.color : headingStyle.bodyTextColor;

  const updatePrintSpec = (patch: Partial<Book['printSpec']>) => {
    onChangeBook({
      ...book,
      printSpec: {
        ...book.printSpec,
        ...patch,
      },
    });
  };

  const updateHeadingStyle = (patch: Partial<typeof headingStyle>) => {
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

  const pushUndoAndSetContent = (nextContent: string, selStart?: number, selEnd?: number) => {
    if (nextContent === chapter.content) return;
    setUndoStack((prev) => [...prev.slice(-29), chapter.content]);
    setRedoStack([]);
    onChangeChapter({ ...chapter, content: nextContent });
    if (typeof selStart === 'number' && typeof selEnd === 'number') {
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(selStart, selEnd);
      });
    }
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prevContent = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r.slice(-29), chapter.content]);
    onChangeChapter({ ...chapter, content: prevContent });
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const nextContent = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s.slice(-29), chapter.content]);
    onChangeChapter({ ...chapter, content: nextContent });
  };

  const wrapSelection = (markerOpen: string, markerClose = markerOpen, placeholder = 'texto') => {
    const el = textareaRef.current;
    const content = chapter.content || '';
    const start = el ? el.selectionStart : content.length;
    const end = el ? el.selectionEnd : content.length;
    const selected = content.slice(start, end);

    if (selected) {
      // Toggle off if already wrapped
      if (selected.startsWith(markerOpen) && selected.endsWith(markerClose) && selected.length > markerOpen.length + markerClose.length) {
        const unwrapped = selected.slice(markerOpen.length, selected.length - markerClose.length);
        const next = content.slice(0, start) + unwrapped + content.slice(end);
        pushUndoAndSetContent(next, start, start + unwrapped.length);
        return;
      }
      const wrapped = `${markerOpen}${selected}${markerClose}`;
      const next = content.slice(0, start) + wrapped + content.slice(end);
      pushUndoAndSetContent(next, start, start + wrapped.length);
    } else {
      const inserted = `${markerOpen}${placeholder}${markerClose}`;
      const next = content.slice(0, start) + inserted + content.slice(end);
      pushUndoAndSetContent(
        next,
        start + markerOpen.length,
        start + markerOpen.length + placeholder.length
      );
    }
  };

  const prefixSelectedLines = (mode: 'bullet' | 'number' | 'quote' | 'heading' | 'clear_prefix') => {
    const el = textareaRef.current;
    const content = chapter.content || '';
    const rawStart = el ? el.selectionStart : 0;
    const rawEnd = el ? el.selectionEnd : 0;
    const lineStart = content.lastIndexOf('\n', Math.max(0, rawStart - 1)) + 1;
    const lineEndIdx = content.indexOf('\n', rawEnd);
    const lineEnd = lineEndIdx === -1 ? content.length : lineEndIdx;
    const block = content.slice(lineStart, lineEnd);
    const lines = block.split('\n');

    const transformed = lines.map((ln, idx) => {
      const stripped = ln.replace(/^(?:##\s+|>\s+|•\s+|-\s+|\d+\.\s+)/, '');
      if (mode === 'clear_prefix') return stripped;
      if (mode === 'bullet') return stripped.trim() ? `• ${stripped}` : ln;
      if (mode === 'number') return stripped.trim() ? `${idx + 1}. ${stripped}` : ln;
      if (mode === 'quote') return stripped.trim() ? `> ${stripped}` : ln;
      return stripped.trim() ? `## ${stripped}` : ln;
    });

    const resultBlock = transformed.join('\n');
    const next = content.slice(0, lineStart) + resultBlock + content.slice(lineEnd);
    pushUndoAndSetContent(next, lineStart, lineStart + resultBlock.length);
  };

  const handleClearInlineFormatting = () => {
    const el = textareaRef.current;
    const content = chapter.content || '';
    const start = el ? el.selectionStart : 0;
    const end = el ? el.selectionEnd : 0;
    const hasSelection = end > start;
    const target = hasSelection ? content.slice(start, end) : content;
    const cleaned = target
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/__(.*?)__/g, '$1')
      .replace(/~~(.*?)~~/g, '$1')
      .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s.,;:!?)]|$)/g, '$1$2')
      .replace(/^(?:##\s+|>\s+)/gm, '');

    if (hasSelection) {
      pushUndoAndSetContent(
        content.slice(0, start) + cleaned + content.slice(end),
        start,
        start + cleaned.length
      );
      onNotify('Formatação removida da seleção (texto mantido).');
    } else {
      pushUndoAndSetContent(cleaned);
      onNotify('Formatação limpa no capítulo (nenhuma palavra removida).');
    }
  };

  const handleClipboard = async (action: 'cut' | 'copy' | 'paste') => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = chapter.content.slice(start, end);

    try {
      if (action === 'copy') {
        if (!selected) {
          onNotify('Selecione um trecho do texto para copiar.');
          return;
        }
        await navigator.clipboard.writeText(selected);
        onNotify('Trecho copiado.');
      } else if (action === 'cut') {
        if (!selected) {
          onNotify('Selecione um trecho do texto para recortar.');
          return;
        }
        await navigator.clipboard.writeText(selected);
        pushUndoAndSetContent(
          chapter.content.slice(0, start) + chapter.content.slice(end),
          start,
          start
        );
        onNotify('Trecho recortado.');
      } else {
        const pasted = await navigator.clipboard.readText();
        if (!pasted) return;
        const next = chapter.content.slice(0, start) + pasted + chapter.content.slice(end);
        pushUndoAndSetContent(next, start + pasted.length, start + pasted.length);
        onNotify('Texto colado.');
      }
    } catch {
      onNotify('Use Ctrl+C / Ctrl+X / Ctrl+V no navegador caso a permissão da área de transferência esteja bloqueada.');
    }
  };

  const handleSelectAll = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(0, el.value.length);
  };

  const handleFindNext = () => {
    if (!findQuery.trim()) return;
    const el = textareaRef.current;
    if (!el) return;
    const hay = chapter.content.toLowerCase();
    const needle = findQuery.toLowerCase();
    const from = el.selectionEnd > el.selectionStart ? el.selectionEnd : 0;
    let idx = hay.indexOf(needle, from);
    if (idx === -1) idx = hay.indexOf(needle, 0);
    if (idx === -1) {
      onNotify(`"${findQuery}" não encontrado neste capítulo.`);
      return;
    }
    el.focus();
    el.setSelectionRange(idx, idx + findQuery.length);
  };

  const handleReplaceAll = () => {
    if (!findQuery) return;
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(escaped, 'gi');
    const matches = chapter.content.match(re);
    if (!matches || matches.length === 0) {
      onNotify(`Nenhuma ocorrência de "${findQuery}" encontrada.`);
      return;
    }
    const next = chapter.content.replace(re, replaceQuery);
    pushUndoAndSetContent(next);
    onNotify(`${matches.length} ocorrência(s) substituída(s) com sucesso.`);
  };

  const handleStepFontSize = (delta: number) => {
    const next = Math.max(8.5, Math.min(16, Math.round((currentSizePt + delta) * 2) / 2));
    updatePrintSpec({ fontSizePt: next });
  };

  const handleApplyStyleCard = (card: 'normal' | 'compact' | 'heading') => {
    setActiveStyleCard(card);
    if (card === 'normal') {
      updatePrintSpec({ paragraphSpacingPt: 6, lineHeight: 1.5, firstLineIndentEm: 1.2 });
      prefixSelectedLines('clear_prefix');
      onNotify('Estilo "Normal" aplicado.');
    } else if (card === 'compact') {
      updatePrintSpec({ paragraphSpacingPt: 0, lineHeight: 1.15, firstLineIndentEm: 0 });
      onNotify('Estilo "Sem Espaçamento" aplicado.');
    } else {
      prefixSelectedLines('heading');
      onNotify('Linha marcada como Cabeçalho / Subtítulo (##).');
    }
  };

  const handleColorPicked = (hex: string) => {
    const safe = normalizeHexColor(hex, DEFAULT_CHAPTER_HEADING_STYLE.color);
    if (colorTarget === 'title') {
      updateHeadingStyle({ color: safe });
      onChangeChapter({ ...chapter, titleColor: safe });
    } else {
      updateHeadingStyle({ bodyTextColor: safe });
    }
  };

  const btnBase =
    'inline-flex items-center justify-center rounded-md border border-transparent hover:bg-white/10 hover:border-white/15 active:bg-white/15 text-ink transition-colors disabled:opacity-35 disabled:pointer-events-none cursor-pointer';

  return (
    <div className="rounded-xl border border-hairline bg-[#181B22] shadow-inner overflow-visible">
      {/* Compact Ribbon Tab Label Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-white/10 bg-[#13161C] rounded-t-xl">
        <div className="flex items-center gap-3 text-[11px] font-medium">
          <span className="text-accent border-b-2 border-accent pb-0.5">Início</span>
          <span className="text-ink-muted">Formatação do capítulo e da diagramação</span>
        </div>
        <span className="text-[10px] font-mono text-ink-muted hidden sm:inline">
          Sincronizado com a prévia e o PDF
        </span>
      </div>

      {/* Main Ribbon Toolbar Groups */}
      <div className="flex flex-wrap items-stretch gap-y-2 px-2 py-2 overflow-visible">
        {/* Group 1: Desfazer / Refazer */}
        <div className="flex flex-col justify-between items-center px-2 border-r border-white/10">
          <div className="flex flex-col gap-0.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              title="Desfazer (última alteração do capítulo)"
              aria-label="Desfazer"
              className={`${btnBase} p-1.5`}
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              title="Refazer"
              aria-label="Refazer"
              className={`${btnBase} p-1.5`}
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>
          <span className="text-[10px] text-ink-muted pt-1 leading-none">Desfazer</span>
        </div>

        {/* Group 2: Área de Transferência */}
        <div className="flex flex-col justify-between items-center px-2 border-r border-white/10">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void handleClipboard('paste')}
              title="Colar texto"
              className={`${btnBase} flex-col gap-0.5 px-2 py-1 text-[10px]`}
            >
              <ClipboardPaste className="w-4 h-4 text-amber-300" />
              <span>Colar</span>
            </button>
            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                onClick={() => void handleClipboard('cut')}
                title="Recortar seleção"
                aria-label="Recortar"
                className={`${btnBase} px-1.5 py-0.5 gap-1 text-[11px]`}
              >
                <Scissors className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">Recortar</span>
              </button>
              <button
                type="button"
                onClick={() => void handleClipboard('copy')}
                title="Copiar seleção"
                aria-label="Copiar"
                className={`${btnBase} px-1.5 py-0.5 gap-1 text-[11px]`}
              >
                <Copy className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">Copiar</span>
              </button>
            </div>
          </div>
          <span className="text-[10px] text-ink-muted pt-1 leading-none">Transferência</span>
        </div>

        {/* Group 3: Fonte */}
        <div className="flex flex-col justify-between px-2.5 border-r border-white/10">
          <div className="space-y-1.5">
            {/* Row 1: Font family, Size, A^, Av, Clear */}
            <div className="flex flex-wrap items-center gap-1">
              <select
                value={currentFont}
                onChange={(e) =>
                  updatePrintSpec({ fontFamily: e.target.value as InteriorFontFamily })
                }
                aria-label="Fonte do miolo"
                title="Fonte da diagramação"
                className="h-7 px-2 text-xs bg-[#222630] border border-white/15 rounded text-ink max-w-[165px]"
              >
                {FONT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                value={currentSizePt}
                onChange={(e) => updatePrintSpec({ fontSizePt: Number(e.target.value) })}
                aria-label="Tamanho da fonte em pontos"
                title="Tamanho da fonte"
                className="h-7 px-1.5 text-xs font-mono bg-[#222630] border border-white/15 rounded text-ink w-14"
              >
                {!FONT_SIZE_PRESETS.includes(currentSizePt) && (
                  <option value={currentSizePt}>{currentSizePt}</option>
                )}
                {FONT_SIZE_PRESETS.map((sz) => (
                  <option key={sz} value={sz}>
                    {sz}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => handleStepFontSize(0.5)}
                title="Aumentar fonte (+0,5 pt)"
                aria-label="Aumentar fonte"
                className={`${btnBase} h-7 px-1.5 text-xs font-semibold`}
              >
                A<sup className="text-[9px] ml-0.5 text-sky-300">▲</sup>
              </button>
              <button
                type="button"
                onClick={() => handleStepFontSize(-0.5)}
                title="Diminuir fonte (-0,5 pt)"
                aria-label="Diminuir fonte"
                className={`${btnBase} h-7 px-1.5 text-xs font-semibold`}
              >
                A<sub className="text-[9px] ml-0.5 text-sky-300">▼</sub>
              </button>
              <button
                type="button"
                onClick={handleClearInlineFormatting}
                title="Limpar formatação (preserva todo o texto)"
                aria-label="Limpar formatação"
                className={`${btnBase} h-7 w-7`}
              >
                <Eraser className="w-3.5 h-3.5 text-fuchsia-300" />
              </button>
            </div>

            {/* Row 2: Bold, Italic, Underline, Strikethrough, Text/Title Color */}
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => wrapSelection('**', '**', 'negrito')}
                title="Negrito (**texto**)"
                aria-label="Negrito"
                className={`${btnBase} h-7 w-7`}
              >
                <Bold className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => wrapSelection('*', '*', 'itálico')}
                title="Itálico (*texto*)"
                aria-label="Itálico"
                className={`${btnBase} h-7 w-7`}
              >
                <Italic className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => wrapSelection('__', '__', 'sublinhado')}
                title="Sublinhado (__texto__)"
                aria-label="Sublinhado"
                className={`${btnBase} h-7 w-7`}
              >
                <Underline className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => wrapSelection('~~', '~~', 'tachado')}
                title="Tachado (~~texto~~)"
                aria-label="Tachado"
                className={`${btnBase} h-7 w-7`}
              >
                <Strikethrough className="w-3.5 h-3.5" />
              </button>

              <span className="h-4 w-px bg-white/15 mx-1" />

              {/* Color target switch + color picker like Word's A-underline button */}
              <div className="inline-flex items-center gap-1 rounded bg-[#222630] border border-white/15 px-1 h-7">
                <label
                  className="inline-flex flex-col items-center justify-center cursor-pointer px-1"
                  title={colorTarget === 'title' ? 'Cor do título do capítulo' : 'Cor do corpo do texto'}
                >
                  <span className="text-[11px] font-bold leading-none text-ink">A</span>
                  <span
                    className="w-3.5 h-1 rounded-xs mt-0.5"
                    style={{ backgroundColor: activeColor }}
                  />
                  <input
                    type="color"
                    value={activeColor}
                    onChange={(e) => handleColorPicked(e.target.value)}
                    className="sr-only"
                    aria-label={colorTarget === 'title' ? 'Escolher cor do título' : 'Escolher cor do texto'}
                  />
                </label>
                <select
                  value={colorTarget}
                  onChange={(e) => setColorTarget(e.target.value as 'title' | 'body')}
                  aria-label="Alvo da cor"
                  className="bg-transparent text-[10px] text-ink-muted focus:outline-none cursor-pointer pr-0.5"
                >
                  <option value="title" className="bg-[#181B22] text-ink">
                    Título
                  </option>
                  <option value="body" className="bg-[#181B22] text-ink">
                    Corpo
                  </option>
                </select>
              </div>
            </div>
          </div>
          <span className="text-[10px] text-ink-muted text-center pt-1 leading-none">Fonte</span>
        </div>

        {/* Group 4: Parágrafo */}
        <div className="flex flex-col justify-between px-2.5 border-r border-white/10">
          <div className="space-y-1.5">
            {/* Row 1: Bullets, Numbering, Quote, Indent -, Indent + */}
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => prefixSelectedLines('bullet')}
                title="Lista com marcadores"
                aria-label="Marcadores"
                className={`${btnBase} h-7 w-7`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => prefixSelectedLines('number')}
                title="Lista numerada"
                aria-label="Lista numerada"
                className={`${btnBase} h-7 w-7`}
              >
                <ListOrdered className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => prefixSelectedLines('quote')}
                title="Bloco de citação (>)"
                aria-label="Citação"
                className={`${btnBase} h-7 w-7`}
              >
                <Quote className="w-3.5 h-3.5" />
              </button>
              <span className="h-4 w-px bg-white/15 mx-0.5" />
              <button
                type="button"
                onClick={() =>
                  updatePrintSpec({
                    firstLineIndentEm: Math.max(0, Number((currentIndentEm - 0.3).toFixed(1))),
                  })
                }
                title="Diminuir recuo de 1ª linha"
                aria-label="Diminuir recuo"
                className={`${btnBase} h-7 w-7`}
              >
                <IndentDecrease className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  updatePrintSpec({
                    firstLineIndentEm: Math.min(3, Number((currentIndentEm + 0.3).toFixed(1))),
                  })
                }
                title="Aumentar recuo de 1ª linha"
                aria-label="Aumentar recuo"
                className={`${btnBase} h-7 w-7`}
              >
                <IndentIncrease className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Row 2: Alignment (body + heading) & Line Spacing */}
            <div className="flex items-center gap-0.5 relative">
              <button
                type="button"
                onClick={() => updatePrintSpec({ textAlign: 'left' })}
                title="Corpo alinhado à esquerda"
                aria-label="Alinhar texto à esquerda"
                className={`${btnBase} h-7 w-7 ${
                  currentTextAlign === 'left' ? 'bg-accent/25 border-accent/50 text-accent' : ''
                }`}
              >
                <AlignLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => updateHeadingStyle({ align: 'center' })}
                title="Título do capítulo centralizado"
                aria-label="Centralizar título"
                className={`${btnBase} h-7 w-7 ${
                  headingStyle.align === 'center' ? 'bg-sky-500/20 border-sky-400/40 text-sky-300' : ''
                }`}
              >
                <AlignCenter className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => updateHeadingStyle({ align: 'right' })}
                title="Título do capítulo à direita"
                aria-label="Alinhar título à direita"
                className={`${btnBase} h-7 w-7 ${
                  headingStyle.align === 'right' ? 'bg-sky-500/20 border-sky-400/40 text-sky-300' : ''
                }`}
              >
                <AlignRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => updatePrintSpec({ textAlign: 'justify' })}
                title="Corpo justificado"
                aria-label="Justificar texto"
                className={`${btnBase} h-7 w-7 ${
                  currentTextAlign === 'justify' ? 'bg-accent/25 border-accent/50 text-accent' : ''
                }`}
              >
                <AlignJustify className="w-3.5 h-3.5" />
              </button>

              <span className="h-4 w-px bg-white/15 mx-0.5" />

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowLineHeightMenu((v) => !v)}
                  title={`Entrelinha atual: ${currentLineHeight.toFixed(2)}`}
                  className={`${btnBase} h-7 px-1.5 gap-0.5 text-[11px] font-mono`}
                >
                  <span>{currentLineHeight.toFixed(2)}</span>
                  <ChevronDown className="w-3 h-3" />
                </button>
                {showLineHeightMenu && (
                  <div className="absolute left-0 top-8 z-30 w-24 rounded-lg border border-white/15 bg-[#1B1F27] shadow-xl py-1">
                    {LINE_HEIGHT_PRESETS.map((lh) => (
                      <button
                        key={lh}
                        type="button"
                        onClick={() => {
                          updatePrintSpec({ lineHeight: lh });
                          setShowLineHeightMenu(false);
                        }}
                        className={`w-full px-3 py-1 text-left text-xs font-mono hover:bg-white/10 cursor-pointer ${
                          Math.abs(currentLineHeight - lh) < 0.01 ? 'text-accent font-semibold' : 'text-ink'
                        }`}
                      >
                        {lh.toFixed(2)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
          <span className="text-[10px] text-ink-muted text-center pt-1 leading-none">Parágrafo</span>
        </div>

        {/* Group 5: Estilos (Normal, Sem Espaçamento, Cabeçalho) */}
        <div className="flex flex-col justify-between px-2.5 border-r border-white/10">
          <div className="flex items-stretch gap-1.5">
            <button
              type="button"
              onClick={() => handleApplyStyleCard('normal')}
              className={`px-2.5 py-1.5 rounded-md border text-center min-w-[78px] cursor-pointer transition-colors ${
                activeStyleCard === 'normal'
                  ? 'border-accent bg-accent/15 text-ink'
                  : 'border-white/15 bg-[#222630] text-ink/85 hover:border-white/30'
              }`}
            >
              <p className="text-xs font-serif font-medium leading-tight">Normal</p>
              <p className="text-[9px] text-ink-muted mt-0.5 leading-tight">
                {currentSizePt} pt · 1,50
              </p>
            </button>
            <button
              type="button"
              onClick={() => handleApplyStyleCard('compact')}
              className={`px-2.5 py-1.5 rounded-md border text-center min-w-[84px] cursor-pointer transition-colors ${
                activeStyleCard === 'compact'
                  ? 'border-accent bg-accent/15 text-ink'
                  : 'border-white/15 bg-[#222630] text-ink/85 hover:border-white/30'
              }`}
            >
              <p className="text-xs font-serif leading-tight">Sem Espaço</p>
              <p className="text-[9px] text-ink-muted mt-0.5 leading-tight">
                0 pt · 1,15
              </p>
            </button>
            <button
              type="button"
              onClick={() => handleApplyStyleCard('heading')}
              className={`px-2.5 py-1.5 rounded-md border text-center min-w-[84px] cursor-pointer transition-colors ${
                activeStyleCard === 'heading'
                  ? 'border-sky-400/60 bg-sky-500/15'
                  : 'border-white/15 bg-[#222630] hover:border-white/30'
              }`}
            >
              <p
                className="text-xs font-serif font-bold leading-tight"
                style={{ color: headingStyle.color }}
              >
                Cabeçalho
              </p>
              <p className="text-[9px] text-ink-muted mt-0.5 leading-tight">
                {headingStyle.fontSizePt} pt · ##
              </p>
            </button>
          </div>
          <span className="text-[10px] text-ink-muted text-center pt-1 leading-none">Estilos</span>
        </div>

        {/* Group 6: Editando */}
        <div className="flex flex-col justify-between px-2">
          <div className="flex flex-col gap-0.5">
            <button
              type="button"
              onClick={() => setShowFindReplace((v) => !v)}
              className={`${btnBase} justify-start gap-1.5 px-2 py-0.5 text-[11px] ${
                showFindReplace ? 'bg-accent/20 text-accent' : ''
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              Localizar / Substituir
            </button>
            <button
              type="button"
              onClick={handleSelectAll}
              className={`${btnBase} justify-start gap-1.5 px-2 py-0.5 text-[11px]`}
            >
              <TextSelect className="w-3.5 h-3.5" />
              Selecionar tudo
            </button>
          </div>
          <span className="text-[10px] text-ink-muted text-center pt-1 leading-none">Editando</span>
        </div>
      </div>

      {/* Collapsible Find & Replace Strip */}
      {showFindReplace && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-t border-white/10 bg-[#13161C] rounded-b-xl text-xs">
          <div className="flex items-center gap-1.5 flex-1 min-w-[170px]">
            <Search className="w-3.5 h-3.5 text-ink-muted shrink-0" />
            <input
              type="text"
              value={findQuery}
              onChange={(e) => setFindQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleFindNext();
                }
              }}
              placeholder="Localizar palavra ou frase..."
              className="w-full px-2.5 py-1 bg-[#222630] border border-white/15 rounded text-xs text-ink"
            />
          </div>
          <div className="flex items-center gap-1.5 flex-1 min-w-[170px]">
            <Replace className="w-3.5 h-3.5 text-ink-muted shrink-0" />
            <input
              type="text"
              value={replaceQuery}
              onChange={(e) => setReplaceQuery(e.target.value)}
              placeholder="Substituir por..."
              className="w-full px-2.5 py-1 bg-[#222630] border border-white/15 rounded text-xs text-ink"
            />
          </div>
          <button
            type="button"
            onClick={handleFindNext}
            className="px-2.5 py-1 rounded border border-white/15 bg-[#222630] hover:bg-white/10 text-ink cursor-pointer"
          >
            Localizar
          </button>
          <button
            type="button"
            onClick={handleReplaceAll}
            className="px-2.5 py-1 rounded bg-accent text-on-accent font-medium hover:bg-accent-hover cursor-pointer"
          >
            Substituir tudo
          </button>
          <button
            type="button"
            onClick={() => setShowFindReplace(false)}
            aria-label="Fechar localizar e substituir"
            className="p-1 text-ink-muted hover:text-ink cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
