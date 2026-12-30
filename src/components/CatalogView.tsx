import { useState } from 'react';
import { BookOpen, Edit3, Globe, Headphones, Loader2, Plus, Trash2, X } from 'lucide-react';
import { Book, formatCurrencyBRL } from '../types/publishing';
import { BookCoverPreview } from './BookCoverPreview';

interface CatalogViewProps {
  books: Book[];
  isLoading: boolean;
  onCreateNew: () => void;
  onEditBook: (book: Book) => void;
  onReadBook: (book: Book) => void;
  onListenBook: (book: Book) => void;
  onToggleStatus: (book: Book) => Promise<void>;
  onDeleteBook: (book: Book) => Promise<void>;
}

export function CatalogView({
  books,
  isLoading,
  onCreateNew,
  onEditBook,
  onReadBook,
  onListenBook,
  onToggleStatus,
  onDeleteBook,
}: CatalogViewProps) {
  const [pendingDeleteBook, setPendingDeleteBook] = useState<Book | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleConfirmDelete = async () => {
    if (!pendingDeleteBook) return;
    setIsDeleting(true);
    try {
      await onDeleteBook(pendingDeleteBook);
      setPendingDeleteBook(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-5 sm:px-8 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-hairline">
        <div>
          <p className="text-xs font-medium text-ink-muted mb-1">Acervo do autor</p>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-ink">
            Catálogo de livros
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            Gerencie seus rascunhos, edições impressas, eBooks digitais e audiolivros em um só lugar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Novo Livro
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-96 rounded-xl bg-surface border border-hairline animate-pulse" />
          ))}
        </div>
      ) : books.length === 0 ? (
        <div className="bg-surface border border-hairline rounded-xl p-12 sm:p-16 text-center max-w-2xl mx-auto">
          <h2 className="font-serif text-2xl font-semibold text-ink mb-2">
            Sua estante ainda está vazia
          </h2>
          <p className="text-sm text-ink-muted mb-6 leading-relaxed">
            Crie sua obra passo a passo com texto completo, capa, exportação em PDF pronto para gráfica, eBook e audiolivro.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={onCreateNew}
              className="px-5 py-2.5 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap"
            >
              Criar meu primeiro livro
            </button>
          </div>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-8">
          {books.map((book) => {
            const activeFormats = [
              book.formats.ebook ? 'eBook' : null,
              book.formats.audiobook ? 'Audiolivro' : null,
              book.formats.print ? 'Físico' : null,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <article
                key={book.id}
                className="bg-surface border border-hairline rounded-xl overflow-hidden flex flex-col justify-between transition-transform duration-150 hover:-translate-y-0.5"
              >
                <div className="p-5 sm:p-6 space-y-5">
                  <div className="max-w-[260px] w-full mx-auto">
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
                  <div className="space-y-1.5">
                    <p className="text-xs text-ink-muted">
                      {book.status === 'publicado' ? 'Publicado' : 'Rascunho'} · {activeFormats || 'Sem formato'}
                    </p>
                    <h2 className="font-serif text-xl font-semibold text-ink leading-snug line-clamp-2">
                      {book.title}
                    </h2>
                    <p className="text-sm text-ink-muted truncate">{book.authorName}</p>
                    <p className="text-xs font-mono tabular-nums text-ink/80 pt-1">
                      {book.wordCount.toLocaleString('pt-BR')} palavras · {book.chapterCount} cap.
                      {book.formats.ebook ? ` · eBook ${formatCurrencyBRL(book.pricing.ebook)}` : ''}
                    </p>
                  </div>
                </div>

                <div className="px-6 py-4 bg-paper border-t border-hairline flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onEditBook(book)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-accent text-on-accent rounded-md hover:bg-accent-hover cursor-pointer whitespace-nowrap"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => onReadBook(book)}
                      className="p-1.5 text-ink/80 bg-surface border border-hairline rounded-md hover:bg-subtle cursor-pointer"
                      aria-label={`Ler ${book.title}`}
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onListenBook(book)}
                      className="p-1.5 text-ink/80 bg-surface border border-hairline rounded-md hover:bg-subtle cursor-pointer"
                      aria-label={`Ouvir ${book.title}`}
                    >
                      <Headphones className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void onToggleStatus(book)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-surface border border-hairline text-ink rounded-md hover:bg-subtle cursor-pointer whitespace-nowrap"
                    >
                      <Globe className="w-3.5 h-3.5" />
                      {book.status === 'publicado' ? 'Ocultar' : 'Publicar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteBook(book)}
                      className="p-1.5 text-ink-muted hover:text-danger rounded-md cursor-pointer"
                      aria-label={`Excluir ${book.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {pendingDeleteBook && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-book-modal-title"
        >
          <div className="w-full max-w-md bg-surface border border-hairline rounded-xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 id="delete-book-modal-title" className="font-serif text-xl font-semibold text-ink">
                  Excluir livro permanentemente?
                </h2>
                <p className="text-sm text-ink-muted">
                  Você está prestes a excluir <strong className="text-ink">{pendingDeleteBook.title}</strong>, junto com todos os capítulos, arquivos importados, PDFs e áudios associados.
                </p>
              </div>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setPendingDeleteBook(null)}
                className="p-1 text-ink-muted hover:text-ink cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-lg bg-paper border border-hairline text-xs text-ink-muted">
              Dica: se quiser remover apenas um PDF de teste ou uma versão antiga de diagramação, clique em <strong>Editar → 3. Manuscrito e Diagramação → Gerenciador de arquivos</strong> para manter o livro intacto.
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setPendingDeleteBook(null)}
                className="px-4 py-2 text-xs font-medium border border-hairline bg-paper hover:bg-subtle rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-danger text-white rounded-lg hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Excluindo…
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    Excluir livro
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
