import { useMemo } from 'react';
import {
  BookOpen,
  Edit3,
  FileText,
  Globe,
  Headphones,
  LayoutDashboard,
  Library,
  Plus,
  Settings,
  ShoppingBag,
  Wallet,
} from 'lucide-react';
import {
  Book,
  ORDER_STATUS_LABEL,
  Order,
  ReadingLog,
  StorePrivate,
  estimatePages,
  formatCurrencyBRL,
} from '../types/publishing';
import { BRAND_ICON_SRC, BRAND_NAME } from '../lib/assets';
import { AppRouteId } from '../lib/router';
import { BookCoverPreview } from './BookCoverPreview';

export interface StripeSummarySnapshot {
  configured: boolean;
  liveMode: boolean;
  activeSubscribers: number;
  mrrBrl: number;
  paidOrdersRevenueBrl: number;
  paidOrdersCount: number;
  subscriptionPriceBrl: number;
}

interface AuthorDashboardViewProps {
  userName: string;
  userEmail: string;
  books: Book[];
  orders: Order[];
  readingLogs: ReadingLog[];
  storePrivate: StorePrivate | null;
  stripeSummary?: StripeSummarySnapshot | null;
  activeClubSubsCount?: number;
  activeClubRevenueBrl?: number;
  onNavigate: (route: AppRouteId) => void;
  onCreateNewBook: () => void;
  onEditBook: (book: Book) => void;
  onReadBook: (book: Book) => void;
  onToggleStatus?: (book: Book) => Promise<void> | void;
  onOpenAdmin: () => void;
}

export function AuthorDashboardView({
  userName,
  userEmail,
  books,
  orders,
  readingLogs,
  storePrivate,
  stripeSummary,
  activeClubSubsCount = 0,
  activeClubRevenueBrl = 0,
  onNavigate,
  onCreateNewBook,
  onEditBook,
  onReadBook,
  onToggleStatus,
  onOpenAdmin,
}: AuthorDashboardViewProps) {
  const stats = useMemo(() => {
    const publishedCount = books.filter((b) => b.status === 'publicado').length;
    const draftCount = books.filter((b) => b.status !== 'publicado').length;
    const totalPages = books.reduce(
      (sum, b) => sum + estimatePages(b.wordCount, b.printSpec.trimSize, b.chapterCount),
      0
    );

    const paidOrders = orders.filter((o) => o.status === 'pago' || o.status === 'enviado');
    const unitsSold = paidOrders.reduce((sum, o) => sum + (o.quantity || 1), 0);
    const grossRevenue = paidOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);

    const pagesRead = readingLogs.reduce((sum, l) => sum + (l.pagesRead || 0), 0);
    const audioMinutes = readingLogs.reduce((sum, l) => sum + (l.minutesListened || 0), 0);

    const royaltyPct = storePrivate?.royaltyPercent ?? 100;
    const kenpRate = storePrivate?.kenpRateBrl ?? 0.02;
    const audioRate = storePrivate?.audioRatePerMinBrl ?? 0.03;

    const royaltiesFromSales = (grossRevenue * royaltyPct) / 100;
    const royaltiesFromReads = pagesRead * kenpRate + audioMinutes * audioRate;
    const availableRoyalties = royaltiesFromSales + royaltiesFromReads;

    return {
      totalBooks: books.length,
      publishedCount,
      draftCount,
      totalPages,
      unitsSold,
      grossRevenue,
      pagesRead,
      audioMinutes,
      royaltyPct,
      availableRoyalties,
    };
  }, [books, orders, readingLogs, storePrivate]);

  const recentBooks = useMemo(() => {
    const getMs = (v: unknown): number => {
      if (!v) return 0;
      if (typeof v === 'number' && Number.isFinite(v)) return v;
      if (typeof v === 'string') {
        const p = Date.parse(v);
        return Number.isFinite(p) ? p : 0;
      }
      if (typeof v === 'object') {
        const o = v as { toMillis?: () => number; seconds?: number };
        if (typeof o.toMillis === 'function') {
          try {
            return o.toMillis();
          } catch {
            return 0;
          }
        }
        if (typeof o.seconds === 'number') return o.seconds * 1000;
      }
      return 0;
    };
    return [...books]
      .sort((a, b) => {
        const diff =
          (getMs(b.updatedAt) || getMs(b.createdAt)) -
          (getMs(a.updatedAt) || getMs(a.createdAt));
        return diff !== 0 ? diff : b.id.localeCompare(a.id);
      })
      .slice(0, 6);
  }, [books]);
  const recentOrders = useMemo(() => orders.slice(0, 5), [orders]);

  return (
    <div className="max-w-7xl mx-auto px-5 sm:px-8 py-10">
      <div className="grid lg:grid-cols-[240px_1fr] gap-8 items-start">
        {/* Sidebar Navigation */}
        <aside className="bg-surface border border-hairline rounded-2xl p-4 space-y-5 lg:sticky lg:top-24">
          <div className="flex items-center gap-3 px-2 pt-1 pb-4 border-b border-hairline">
            <span className="w-10 h-10 rounded-lg overflow-hidden bg-[#0A0F1C] ring-1 ring-accent/30 shrink-0">
              <img src={BRAND_ICON_SRC} alt={BRAND_NAME} className="w-full h-full object-cover" />
            </span>
            <div className="min-w-0">
              <p className="font-serif text-base font-semibold text-ink truncate">
                {userName || 'Autor'}
              </p>
              <p className="text-[11px] text-ink-muted truncate">{userEmail}</p>
            </div>
          </div>

          <nav aria-label="Menu do autor" className="space-y-1 text-sm">
            {[
              { id: 'autor-dashboard' as AppRouteId, label: 'Visão geral', icon: LayoutDashboard, active: true },
              { id: 'autor-livros' as AppRouteId, label: `Meus livros (${books.length})`, icon: BookOpen, active: false },
              { id: 'autor-editor' as AppRouteId, label: 'Estúdio de criação', icon: Edit3, active: false },
              { id: 'autor-audiolivros' as AppRouteId, label: 'Meus audiolivros', icon: Headphones, active: false },
              { id: 'autor-pagamentos' as AppRouteId, label: 'Vendas e royalties', icon: Wallet, active: false },
              { id: 'biblioteca' as AppRouteId, label: 'Minha biblioteca', icon: Library, active: false },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer ${
                    item.active
                      ? 'bg-accent-soft text-accent font-semibold'
                      : 'text-ink-muted hover:text-ink hover:bg-paper font-medium'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={onOpenAdmin}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-ink-muted hover:text-ink hover:bg-paper font-medium transition-colors cursor-pointer"
            >
              <Settings className="w-4 h-4 shrink-0" />
              <span className="truncate">Administração</span>
            </button>
          </nav>

          <button
            type="button"
            onClick={onCreateNewBook}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-3 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Novo livro
          </button>
        </aside>

        {/* Main Dashboard Canvas */}
        <div className="space-y-8 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-hairline">
            <div className="space-y-1">
              <p className="text-xs font-medium text-accent">Painel do autor</p>
              <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-ink">
                Olá, {userName || 'Autor'}
              </h1>
              <p className="text-sm text-ink-muted">
                Todos os indicadores abaixo refletem exclusivamente os dados reais salvos no Firebase.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('autor-livros')}
              className="px-4 py-2 text-sm font-medium bg-surface border border-hairline text-ink rounded-lg hover:border-accent/50 cursor-pointer whitespace-nowrap"
            >
              Ver catálogo completo
            </button>
          </div>

          {/* KPI Strip (100% Real Firestore Metrics) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                label: 'Total de livros',
                value: String(stats.totalBooks),
                detail: `${stats.publishedCount} publicado(s) · ${stats.draftCount} rascunho(s)`,
                icon: BookOpen,
              },
              {
                label: 'Páginas produzidas',
                value: stats.totalPages.toLocaleString('pt-BR'),
                detail: 'Estimativa pelo total de palavras',
                icon: FileText,
              },
              {
                label: 'Leituras e áudio',
                value: stats.pagesRead.toLocaleString('pt-BR'),
                detail: `${Math.round(stats.audioMinutes)} min ouvidos`,
                icon: Headphones,
              },
              {
                label: 'Unidades vendidas',
                value: String(stats.unitsSold),
                detail: `Receita: ${formatCurrencyBRL(stats.grossRevenue)}`,
                icon: ShoppingBag,
              },
            ].map((kpi) => {
              const Icon = kpi.icon;
              return (
                <div
                  key={kpi.label}
                  className="bg-surface border border-hairline rounded-xl p-5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-ink-muted">
                    <span className="text-xs font-medium">{kpi.label}</span>
                    <Icon className="w-4 h-4 text-accent shrink-0" />
                  </div>
                  <p className="font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-ink">
                    {kpi.value}
                  </p>
                  <p className="text-[11px] text-ink-muted">{kpi.detail}</p>
                </div>
              );
            })}
          </div>

          {/* Secondary Financial Summary */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="bg-surface border border-hairline rounded-xl p-6 flex items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-medium text-ink-muted">
                  Receita real confirmada
                </p>
                <p className="font-mono text-3xl font-semibold tabular-nums text-accent">
                  {formatCurrencyBRL(stats.grossRevenue + activeClubRevenueBrl)}
                </p>
                <p className="text-xs text-ink-muted">
                  Livros pagos: {formatCurrencyBRL(stats.grossRevenue)} · Assinaturas ativas ({activeClubSubsCount}): {formatCurrencyBRL(activeClubRevenueBrl)} · Leituras/áudio são apenas métrica interna
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('autor-pagamentos')}
                className="px-4 py-2 text-xs font-semibold bg-paper border border-hairline text-ink rounded-lg hover:border-accent/50 cursor-pointer whitespace-nowrap"
              >
                Ver financeiro
              </button>
            </div>

            <div className="bg-surface border border-hairline rounded-xl p-6 flex items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-medium text-ink-muted">Publicações em edição</p>
                <p className="font-mono text-3xl font-semibold tabular-nums text-ink">
                  {stats.draftCount}
                </p>
                <p className="text-xs text-ink-muted">
                  Rascunhos prontos para continuar no Estúdio
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('autor-livros')}
                className="px-4 py-2 text-xs font-semibold bg-paper border border-hairline text-ink rounded-lg hover:border-accent/50 cursor-pointer whitespace-nowrap"
              >
                Gerenciar obras
              </button>
            </div>
          </div>

          {/* Recent Books */}
          <div className="bg-surface border border-hairline rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-hairline flex items-center justify-between gap-3">
              <h2 className="font-serif text-xl font-semibold text-ink">Meus livros recentes</h2>
              <button
                type="button"
                onClick={() => onNavigate('autor-livros')}
                className="text-xs font-medium text-accent hover:underline cursor-pointer"
              >
                Ver todos
              </button>
            </div>

            {recentBooks.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="font-serif text-xl font-semibold text-ink">
                  Você ainda não criou nenhum livro
                </p>
                <p className="text-sm text-ink-muted max-w-md mx-auto">
                  Clique em &ldquo;Novo livro&rdquo; para abrir o Estúdio e começar seu manuscrito com salvamento na nuvem.
                </p>
                <button
                  type="button"
                  onClick={onCreateNewBook}
                  className="px-5 py-2.5 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
                >
                  Criar meu primeiro livro
                </button>
              </div>
            ) : (
              <div className="divide-y divide-hairline">
                {recentBooks.map((book) => (
                  <div
                    key={book.id}
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-paper/40 transition-colors"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <div className="w-12 shrink-0">
                        <BookCoverPreview
                          bookId={book.id}
                          title={book.title}
                          authorName={book.authorName}
                          publisher={book.publisher}
                          cover={book.cover}
                          variant="digital"
                          size="sm"
                        />
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-serif text-lg font-semibold text-ink truncate">
                          {book.title}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {book.status === 'publicado' ? 'Publicado' : 'Rascunho'} · {book.category} ·{' '}
                          {book.chapterCount} cap. · {book.wordCount.toLocaleString('pt-BR')} palavras
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {onToggleStatus && (
                        <button
                          type="button"
                          onClick={() => void onToggleStatus(book)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
                            book.status === 'publicado'
                              ? 'bg-paper border border-hairline text-ink hover:border-accent/50'
                              : 'bg-emerald-700 text-white hover:bg-emerald-800'
                          }`}
                        >
                          <Globe className="w-3.5 h-3.5" />
                          {book.status === 'publicado' ? 'Ocultar' : 'Publicar'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onEditBook(book)}
                        className="px-3.5 py-2 text-xs font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap"
                      >
                        Editar no Estúdio
                      </button>
                      <button
                        type="button"
                        onClick={() => onReadBook(book)}
                        className="px-3.5 py-2 text-xs font-medium bg-paper border border-hairline text-ink rounded-lg hover:border-accent/50 cursor-pointer whitespace-nowrap"
                      >
                        Ler prévia
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Orders */}
          <div className="bg-surface border border-hairline rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-hairline flex items-center justify-between gap-3">
              <h2 className="font-serif text-xl font-semibold text-ink">Pedidos recentes</h2>
              <button
                type="button"
                onClick={() => onNavigate('autor-pagamentos')}
                className="text-xs font-medium text-accent hover:underline cursor-pointer"
              >
                Abrir vendas
              </button>
            </div>
            {recentOrders.length === 0 ? (
              <p className="p-8 text-sm text-ink-muted text-center">
                Nenhum pedido registrado até o momento.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-hairline text-xs font-medium text-ink-muted bg-paper">
                      <th className="py-3 px-6">Obra</th>
                      <th className="py-3 px-4">Comprador</th>
                      <th className="py-3 px-4 text-right">Valor</th>
                      <th className="py-3 px-6">Situação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {recentOrders.map((ord) => (
                      <tr key={ord.id}>
                        <td className="py-3.5 px-6 font-medium text-ink">{ord.bookTitle}</td>
                        <td className="py-3.5 px-4 text-ink-muted">{ord.buyerName}</td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink">
                          {formatCurrencyBRL(ord.totalAmount)}
                        </td>
                        <td className="py-3.5 px-6 text-xs font-medium text-ink">
                          {ORDER_STATUS_LABEL[ord.status]}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
