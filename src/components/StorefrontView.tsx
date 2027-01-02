import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Download, Headphones, Lock, ShoppingBag, Star, X } from 'lucide-react';
import { ExternalLink } from 'lucide-react';
import {
  Book,
  BookReview,
  CLUB_SUBSCRIPTION_PRICE_BRL,
  ClubSubscriptionBank,
  ClubSubscriptionRecord,
  DEFAULT_PLATFORM_FINANCE,
  Entitlement,
  FORMAT_LABEL,
  ORDER_STATUS_LABEL,
  Order,
  OrderFormat,
  PlatformFinanceConfig,
  PlatformReview,
  TRIM_SIZE_META,
  cleanSynopsisText,
  estimatePages,
  formatCurrencyBRL,
} from '../types/publishing';
import { BookCoverPreview } from './BookCoverPreview';
import { HERO_IMAGE_SRC } from '../lib/assets';
import {
  BookReviewsPanel,
  PlatformReviewsSection,
  StarRatingBadge,
  computeReviewStats,
} from './ReviewsSection';

type FilterMode = 'todos' | 'ebook' | 'audiobook' | 'fisico';
type StoreTab = 'vitrine' | 'biblioteca';

export interface SubscriptionStatusSnapshot {
  active: boolean;
  status: string;
  currentPeriodEnd: number;
  planPriceBrl: number;
  subscriptionId: string;
}

interface StorefrontViewProps {
  books: Book[];
  isLoading: boolean;
  entitlements: Entitlement[];
  buyerOrders: Order[];
  isSignedIn: boolean;
  isCreator: boolean;
  initialTab?: StoreTab;
  stripeConfigured?: boolean;
  subscriptionStatus?: SubscriptionStatusSnapshot | null;
  subscriptionCheckoutUrl?: string;
  subscriptionBusy?: boolean;
  platformFinance?: PlatformFinanceConfig;
  clubSubscription?: ClubSubscriptionRecord | null;
  bookReviews?: BookReview[];
  platformReviews?: PlatformReview[];
  isLoadingReviews?: boolean;
  currentUserId?: string | null;
  currentUserName?: string;
  onSaveBookReview?: (input: { bookId: string; bookTitle: string; rating: number; comment: string }) => Promise<void>;
  onDeleteBookReview?: (reviewId: string) => Promise<void>;
  onSavePlatformReview?: (input: { rating: number; comment: string }) => Promise<void>;
  onDeletePlatformReview?: (userId: string) => Promise<void>;
  onRequestSignIn: () => Promise<void>;
  onRequestClubSubscription?: (input: { bank: ClubSubscriptionBank; note: string }) => Promise<void>;
  onStartSubscription?: () => Promise<void>;
  onManageSubscription?: () => Promise<void>;
  onOpenSupport?: () => void;
  onStartPublishing: () => void;
  onReadSample: (book: Book) => void;
  onListenSample: (book: Book) => void;
  onDownloadPurchased: (book: Book) => void;
  onAddToCart: (book: Book, format: OrderFormat) => void;
}

const HERO_IMAGE = HERO_IMAGE_SRC;

export function StorefrontView({
  books,
  isLoading,
  entitlements,
  buyerOrders,
  isSignedIn,
  isCreator,
  initialTab = 'vitrine',
  stripeConfigured = false,
  subscriptionStatus = null,
  subscriptionCheckoutUrl = '',
  subscriptionBusy = false,
  platformFinance = DEFAULT_PLATFORM_FINANCE,
  clubSubscription = null,
  bookReviews = [],
  platformReviews = [],
  isLoadingReviews = false,
  currentUserId = null,
  currentUserName = 'Leitor',
  onSaveBookReview,
  onDeleteBookReview,
  onSavePlatformReview,
  onDeletePlatformReview,
  onRequestSignIn,
  onRequestClubSubscription,
  onOpenSupport,
  onStartPublishing,
  onReadSample,
  onListenSample,
  onDownloadPurchased,
  onAddToCart,
}: StorefrontViewProps) {
  const [storeTab, setStoreTab] = useState<StoreTab>(initialTab);
  const [clubPaymentOpen, setClubPaymentOpen] = useState(false);
  const [clubBank, setClubBank] = useState<ClubSubscriptionBank>('nubank');
  const [clubNote, setClubNote] = useState('');
  const [clubSubmitting, setClubSubmitting] = useState(false);
  useEffect(() => {
    setStoreTab(initialTab);
  }, [initialTab]);
  const [filter, setFilter] = useState<FilterMode>('todos');
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [selectedFormat, setSelectedFormat] = useState<OrderFormat>('ebook');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [pdpCoverSide, setPdpCoverSide] = useState<'digital' | 'front' | 'back'>('digital');

  const entitlementMap = useMemo(() => {
    const map: Record<string, Entitlement> = {};
    for (const ent of entitlements) {
      map[ent.bookId] = ent;
    }
    return map;
  }, [entitlements]);

  const filteredBooks = useMemo(() => {
    return books.filter((b) => {
      if (filter === 'todos') return true;
      if (filter === 'ebook') return b.formats.ebook;
      if (filter === 'audiobook') return b.formats.audiobook;
      return b.formats.print;
    });
  }, [books, filter]);

  const openDetail = (book: Book, scrollToReviews = false) => {
    setSelectedBook(book);
    setPdpCoverSide('digital');
    if (book.formats.ebook) setSelectedFormat('ebook');
    else if (book.formats.audiobook) setSelectedFormat('audiobook');
    else setSelectedFormat('fisico');
    if (scrollToReviews) {
      window.setTimeout(() => {
        document.getElementById('avaliacoes-livro')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    }
  };

  const getPriceForFormat = (book: Book, fmt: OrderFormat): number => {
    if (fmt === 'ebook') return book.pricing.ebook;
    if (fmt === 'audiobook') return book.pricing.audiobook;
    return book.pricing.print;
  };

  const getLowestPrice = (book: Book): number => {
    const prices: number[] = [];
    if (book.formats.ebook) prices.push(book.pricing.ebook);
    if (book.formats.audiobook) prices.push(book.pricing.audiobook);
    if (book.formats.print) prices.push(book.pricing.print);
    return prices.length > 0 ? Math.min(...prices) : 0;
  };

  return (
    <div className="space-y-16 sm:space-y-20 pb-20">
      {/* Split-Screen Editorial Hero */}
      <section className="max-w-7xl mx-auto px-5 sm:px-8 pt-8 sm:pt-12">
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-10 lg:gap-12 items-stretch">
          <div className="flex flex-col justify-center py-4 lg:py-8">
            <p className="text-xs font-medium text-ink-muted mb-4">
              Publicação independente · Físico, digital e áudio
            </p>
            <h1 className="font-serif text-[clamp(2.25rem,4vw,3.75rem)] font-semibold leading-[1.08] tracking-tight text-ink max-w-xl">
              Escreva passo a passo. Publique em papel, eBook e voz.
            </h1>
            <p className="text-base sm:text-lg text-ink-muted leading-relaxed mt-6 max-w-lg">
              Do primeiro capítulo ao arquivo pronto para editora física. Leitores leem trechos grátis gerando receita por página lida e compram para liberar a leitura completa e o download.
            </p>
            <div className="flex flex-wrap items-center gap-3 mt-8">
              {!isSignedIn || isCreator ? (
                <button
                  type="button"
                  onClick={onStartPublishing}
                  className="px-6 py-3 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover transition-colors cursor-pointer whitespace-nowrap"
                >
                  Criar meu livro
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setStoreTab('vitrine');
                    document.getElementById('vitrine')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="px-6 py-3 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover transition-colors cursor-pointer whitespace-nowrap"
                >
                  Explorar livros
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setStoreTab('biblioteca');
                  document.getElementById('vitrine')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="px-6 py-3 text-sm font-medium bg-surface border border-hairline text-ink rounded-lg hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
              >
                Minha biblioteca{entitlements.length > 0 ? ` (${entitlements.length})` : ''}
              </button>
              {onSavePlatformReview && onDeletePlatformReview && (
                <button
                  type="button"
                  onClick={() =>
                    document
                      .getElementById('avaliar-plataforma')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-3 text-sm font-medium bg-surface border border-hairline text-ink rounded-lg hover:border-amber-400/60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Star className="w-4 h-4 text-amber-500 fill-amber-400" />
                  Avaliar plataforma
                </button>
              )}
            </div>
          </div>

          <div className="relative rounded-2xl overflow-hidden bg-subtle aspect-[16/9] w-full self-center">
            {!heroImgFailed ? (
              <img
                src={HERO_IMAGE}
                alt="Mesa editorial com livro impresso, páginas manuscritas e fones de ouvido para audiolivro"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="w-full h-full object-cover object-center"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-8 bg-gradient-to-br from-[#1E3A8A] to-[#0F172A] text-white text-center gap-4">
                <span className="w-36 h-36 rounded-2xl overflow-hidden bg-[#0A0F1C] ring-2 ring-[#D6AD45]/40 shadow-lg">
                  <img
                    src="/assets/aistudio/loritos_publish_icon.png"
                    alt="Logotipo Lorito's Publish"
                    className="w-full h-full object-cover"
                  />
                </span>
                <div>
                  <p className="font-serif text-2xl font-semibold">Estúdio Lorito's Publish</p>
                  <p className="text-sm text-white/80 mt-1">Edição impressa, eBook e audiolivro</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Full-width 3-column discipline strip below hero split */}
        <div className="grid md:grid-cols-3 gap-8 pt-10 mt-12 border-t border-hairline">
          <div>
            <h2 className="font-serif text-lg font-semibold text-ink">
              01. Pronto para editora física
            </h2>
            <p className="text-sm text-ink-muted leading-relaxed mt-1.5">
              Miolo com margens espelhadas, folha de rosto, ficha catalográfica e capa aberta com cálculo automático da lombada.
            </p>
          </div>
          <div>
            <h2 className="font-serif text-lg font-semibold text-ink">
              02. Compra com desbloqueio e download
            </h2>
            <p className="text-sm text-ink-muted leading-relaxed mt-1.5">
              O comprador acessa a amostra grátis, realiza o pagamento e libera automaticamente o livro completo para ler online e baixar.
            </p>
          </div>
          <div>
            <h2 className="font-serif text-lg font-semibold text-ink">
              03. Clube mensal de leitura e áudio
            </h2>
            <p className="text-sm text-ink-muted leading-relaxed mt-1.5">
              Assinantes pagam uma mensalidade real para liberar todo o catálogo de eBooks e audiolivros, sustentando os ganhos por leitura.
            </p>
          </div>
        </div>
      </section>

      {/* Monthly Reading & Audiobook Club */}
      <section className="max-w-7xl mx-auto px-5 sm:px-8">
        <div className="bg-surface border border-hairline rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-wide text-accent">
                Assinatura Mensal · Acesso Total
              </p>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-ink">
                Leia e ouça todos os livros publicados por{' '}
                <span className="font-mono text-accent">
                  {formatCurrencyBRL(subscriptionStatus?.planPriceBrl || CLUB_SUBSCRIPTION_PRICE_BRL)}/mês
                </span>
              </h2>
              <p className="text-sm text-ink-muted leading-relaxed">
                Acesso completo a todos os eBooks e audiolivros do catálogo. Pagamento exclusivo via{' '}
                <span className="text-ink font-medium">Nubank (Pix / transferência)</span> ou{' '}
                <span className="text-ink font-medium">Wise Brasil</span>.
              </p>
              {subscriptionStatus?.active ? (
                <p className="text-xs font-semibold text-emerald-700 pt-1">
                  Sua assinatura está ativa
                  {subscriptionStatus.currentPeriodEnd > 0
                    ? ` até ${new Date(subscriptionStatus.currentPeriodEnd).toLocaleDateString('pt-BR')}.`
                    : '.'}
                </p>
              ) : clubSubscription?.status === 'aguardando_pagamento' ? (
                <p className="text-xs font-semibold text-amber-700 pt-1">
                  Solicitação registrada ({clubSubscription.bank === 'wise' ? 'Wise Brasil' : 'Nubank'}) · Aguardando confirmação do pagamento pelo administrador.
                </p>
              ) : clubSubscription?.status === 'suspenso' ? (
                <p className="text-xs font-semibold text-red-700 pt-1">
                  Sua assinatura anterior está vencida ou suspensa. Você pode solicitar uma nova liberação abaixo.
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {subscriptionStatus?.active ? (
                <span className="px-4 py-2.5 text-xs font-semibold text-emerald-700 bg-paper border border-emerald-200 rounded-lg">
                  Acesso mensal ativo
                </span>
              ) : !isSignedIn ? (
                <button
                  type="button"
                  onClick={() => void onRequestSignIn()}
                  className="px-5 py-3 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap"
                >
                  Entrar para assinar
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setClubPaymentOpen((prev) => !prev)}
                  className="px-5 py-3 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap"
                >
                  {clubPaymentOpen
                    ? 'Fechar dados de pagamento'
                    : clubSubscription?.status === 'aguardando_pagamento'
                      ? 'Ver dados / atualizar aviso'
                      : `Assinar por ${formatCurrencyBRL(subscriptionStatus?.planPriceBrl || CLUB_SUBSCRIPTION_PRICE_BRL)}/mês`}
                </button>
              )}
            </div>
          </div>

          {clubPaymentOpen && !subscriptionStatus?.active && (
            <div className="pt-5 border-t border-hairline space-y-4 text-xs">
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-paper border border-hairline space-y-2">
                  <p className="font-semibold text-ink text-sm">
                    Nubank · {platformFinance.nubankInstitution || 'Nu Pagamentos S.A.'}
                  </p>
                  <p className="text-ink-muted">
                    Favorecido: <span className="font-medium text-ink">{platformFinance.pixReceiverName}</span>
                  </p>
                  <p className="font-mono text-ink/90">
                    Banco {platformFinance.nubankBankCode} · Ag. {platformFinance.nubankAgency} · Conta {platformFinance.nubankAccount}
                  </p>
                  {platformFinance.pixOfficialLink && (
                    <a
                      href={platformFinance.pixOfficialLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 mt-1 rounded-lg bg-accent text-on-accent font-semibold hover:bg-accent-hover"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Abrir link Pix Nubank
                    </a>
                  )}
                </div>

                <div className="p-4 rounded-xl bg-paper border border-hairline space-y-2">
                  <p className="font-semibold text-ink text-sm">Wise Brasil</p>
                  <p className="text-ink-muted">
                    Favorecido: <span className="font-medium text-ink">{platformFinance.wiseReceiverName}</span>
                  </p>
                  <p className="text-ink-muted leading-relaxed">{platformFinance.wiseNotes}</p>
                  <div className="pt-1 flex flex-wrap items-center gap-3">
                    {onOpenSupport && (
                      <button
                        type="button"
                        onClick={onOpenSupport}
                        className="text-accent font-semibold underline cursor-pointer"
                      >
                        Enviar comprovante pelo suporte
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {onRequestClubSubscription && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setClubSubmitting(true);
                    void onRequestClubSubscription({ bank: clubBank, note: clubNote })
                      .then(() => {
                        setClubNote('');
                      })
                      .finally(() => setClubSubmitting(false));
                  }}
                  className="p-4 rounded-xl bg-paper border border-hairline space-y-3"
                >
                  <p className="font-semibold text-ink text-sm">
                    Já fez o pagamento de {formatCurrencyBRL(CLUB_SUBSCRIPTION_PRICE_BRL)}? Avise o administrador:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setClubBank('nubank')}
                      className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer ${
                        clubBank === 'nubank'
                          ? 'bg-accent text-on-accent border-accent'
                          : 'bg-surface text-ink border-hairline'
                      }`}
                    >
                      Paguei pela Nubank
                    </button>
                    <button
                      type="button"
                      onClick={() => setClubBank('wise')}
                      className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer ${
                        clubBank === 'wise'
                          ? 'bg-accent text-on-accent border-accent'
                          : 'bg-surface text-ink border-hairline'
                      }`}
                    >
                      Paguei pela Wise Brasil
                    </button>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      maxLength={300}
                      value={clubNote}
                      onChange={(e) => setClubNote(e.target.value)}
                      placeholder="Nome de quem fez o Pix ou observação (opcional)"
                      className="flex-1 px-3 py-2 text-xs bg-surface border border-hairline rounded-lg text-ink"
                    />
                    <button
                      type="submit"
                      disabled={clubSubmitting}
                      className="px-4 py-2 text-xs font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover disabled:opacity-60 cursor-pointer whitespace-nowrap"
                    >
                      {clubSubmitting ? 'Enviando aviso...' : 'Já paguei · Solicitar liberação'}
                    </button>
                  </div>
                  <p className="text-[11px] text-ink-muted">
                    Este aviso registra seu pedido no painel do administrador. O acesso total é liberado por 30 dias assim que o depósito cair na Nubank ou Wise Brasil.
                  </p>
                </form>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Featured Bookstore Collection / Buyer Library */}
      <section id="vitrine" className="max-w-7xl mx-auto px-5 sm:px-8 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-hairline">
          <div className="space-y-3">
            <div className="flex items-center gap-1 p-1 bg-subtle rounded-lg w-fit">
              <button
                type="button"
                onClick={() => setStoreTab('vitrine')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  storeTab === 'vitrine' ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
                }`}
              >
                Vitrine de livros
              </button>
              <button
                type="button"
                onClick={() => setStoreTab('biblioteca')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  storeTab === 'biblioteca' ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
                }`}
              >
                Minha biblioteca ({entitlements.length})
              </button>
            </div>
            <h2 className="font-serif text-3xl font-semibold tracking-tight text-ink">
              {storeTab === 'vitrine' ? 'Obras publicadas' : 'Livros liberados e pedidos'}
            </h2>
          </div>

          {storeTab === 'vitrine' && (
            <div
              role="tablist"
              aria-label="Filtrar por formato"
              className="flex items-center gap-1 p-1 bg-subtle rounded-lg overflow-x-auto"
            >
              {(
                [
                  { id: 'todos', label: 'Todos' },
                  { id: 'ebook', label: 'eBook' },
                  { id: 'audiobook', label: 'Audiolivro' },
                  { id: 'fisico', label: 'Físico' },
                ] as Array<{ id: FilterMode; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab.id}
                  onClick={() => setFilter(tab.id)}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    filter === tab.id
                      ? 'bg-surface text-ink shadow-sm'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {storeTab === 'biblioteca' ? (
          !isSignedIn ? (
            <div className="bg-surface border border-hairline rounded-xl p-12 text-center space-y-4 max-w-xl mx-auto">
              <h3 className="font-serif text-2xl font-semibold text-ink">
                Acesse seus livros comprados
              </h3>
              <p className="text-sm text-ink-muted">
                Entre com sua conta Google para ler obras desbloqueadas, ouvir audiolivros, baixar eBooks e acompanhar seus pedidos.
              </p>
              <button
                type="button"
                onClick={() => void onRequestSignIn()}
                className="px-6 py-2.5 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
              >
                Entrar com Google
              </button>
            </div>
          ) : (
            <div className="space-y-10">
              {entitlements.length === 0 ? (
                <div className="bg-surface border border-hairline rounded-xl p-10 text-center space-y-2">
                  <p className="font-serif text-xl font-semibold text-ink">
                    Você ainda não tem livros liberados
                  </p>
                  <p className="text-sm text-ink-muted">
                    Assim que o pagamento de um pedido for confirmado, o livro aparece aqui com leitura completa e download liberados.
                  </p>
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {entitlements.map((ent) => {
                    const matched = books.find((b) => b.id === ent.bookId);
                    if (!matched) {
                      return (
                        <div key={ent.id} className="bg-surface border border-hairline rounded-xl p-6 space-y-2">
                          <p className="font-serif text-lg font-semibold text-ink">{ent.bookTitle}</p>
                          <p className="text-xs text-ink-muted">Acesso liberado · Pedido {ent.orderId}</p>
                        </div>
                      );
                    }
                    return (
                      <article
                        key={ent.id}
                        className="bg-surface border border-hairline rounded-xl p-6 flex flex-col justify-between gap-5"
                      >
                        <div className="space-y-4">
                          <div className="max-w-[220px] w-full mx-auto">
                            <BookCoverPreview
                              bookId={matched.id}
                              title={matched.title}
                              authorName={matched.authorName}
                              publisher={matched.publisher}
                              cover={matched.cover}
                              variant="digital"
                              size="sm"
                            />
                          </div>
                          <div>
                            <p className="text-xs text-ink-muted">
                              Liberado · {[ent.hasEbook ? 'eBook' : null, ent.hasAudiobook ? 'Audiolivro' : null, ent.hasPrint ? 'Físico' : null].filter(Boolean).join(' · ')}
                            </p>
                            <h3 className="font-serif text-lg font-semibold text-ink mt-1">
                              {matched.title}
                            </h3>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2 pt-3 border-t border-hairline">
                          <button
                            type="button"
                            onClick={() => onReadSample(matched)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-accent text-on-accent rounded-md hover:bg-accent-hover cursor-pointer"
                          >
                            <BookOpen className="w-3.5 h-3.5" />
                            Ler completo
                          </button>
                          {ent.hasAudiobook && (
                            <button
                              type="button"
                              onClick={() => onListenSample(matched)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-paper border border-hairline text-ink rounded-md hover:bg-subtle cursor-pointer"
                            >
                              <Headphones className="w-3.5 h-3.5" />
                              Ouvir
                            </button>
                          )}
                          {ent.hasEbook && (
                            <button
                              type="button"
                              onClick={() => onDownloadPurchased(matched)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-paper border border-hairline text-ink rounded-md hover:bg-subtle cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Baixar
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openDetail(matched, true)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-paper border border-hairline text-ink rounded-md hover:bg-subtle cursor-pointer"
                          >
                            <Star className="w-3.5 h-3.5 text-amber-500" />
                            Avaliar
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {buyerOrders.length > 0 && (
                <div className="bg-surface border border-hairline rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-hairline">
                    <h3 className="font-serif text-lg font-semibold text-ink">
                      Meus pedidos ({buyerOrders.length})
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-hairline text-xs font-medium text-ink-muted bg-paper">
                          <th className="py-3 px-6">Livro</th>
                          <th className="py-3 px-4">Formato</th>
                          <th className="py-3 px-4 text-right">Valor</th>
                          <th className="py-3 px-6">Situação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {buyerOrders.map((ord) => (
                          <tr key={ord.id}>
                            <td className="py-3.5 px-6">
                              <p className="font-medium text-ink">{ord.bookTitle}</p>
                              <p className="font-mono text-xs text-ink-muted">{ord.id}</p>
                            </td>
                            <td className="py-3.5 px-4 text-ink/80">{FORMAT_LABEL[ord.format]}</td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums">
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
                </div>
              )}
            </div>
          )
        ) : isLoading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-8">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-[460px] rounded-xl bg-surface border border-hairline animate-pulse" />
            ))}
          </div>
        ) : filteredBooks.length === 0 ? (
          <div className="bg-surface border border-hairline rounded-xl p-12 text-center space-y-4">
            <p className="font-serif text-xl font-semibold text-ink">
              {books.length === 0
                ? 'Nenhum livro publicado ainda'
                : 'Nenhum título encontrado neste formato'}
            </p>
            <p className="text-sm text-ink-muted max-w-md mx-auto">
              {books.length === 0
                ? isCreator
                  ? 'Se o seu livro estiver salvo como rascunho no Catálogo, abra o Catálogo e clique em Publicar para exibi-lo aqui na loja.'
                  : 'Em breve os livros publicados estarão disponíveis aqui para leitura, audiolivro e compra.'
                : 'Selecione outro filtro para ver todos os livros publicados.'}
            </p>
            {books.length === 0 && isCreator && (
              <button
                type="button"
                onClick={onStartPublishing}
                className="px-5 py-2.5 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
              >
                Abrir meu Catálogo
              </button>
            )}
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-8">
            {filteredBooks.map((book) => {
              const ent = entitlementMap[book.id];
              const hasEbookAccess = Boolean(isCreator || ent?.hasEbook);
              const hasAudioAccess = Boolean(isCreator || ent?.hasAudiobook);
              const hasAnyDigitalAccess = Boolean(ent?.hasEbook || ent?.hasAudiobook);
              const formatsLine = [
                book.formats.ebook ? 'eBook' : null,
                book.formats.audiobook ? 'Audiolivro' : null,
                book.formats.print ? 'Físico' : null,
              ]
                .filter(Boolean)
                .join(' · ');

              return (
                <article
                  key={book.id}
                  className="bg-surface border border-hairline rounded-xl overflow-hidden flex flex-col justify-between transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-md"
                >
                  <button
                    type="button"
                    onClick={() => openDetail(book)}
                    className="p-7 text-left space-y-5 cursor-pointer flex-1 flex flex-col"
                  >
                    <div className="max-w-[250px] mx-auto w-full">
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
                    <div className="space-y-1.5 flex-1">
                      <p className="text-xs text-ink-muted">
                        {book.category} · {formatsLine}
                        {ent ? ' · Adquirido' : ''}
                      </p>
                      <h3 className="font-serif text-xl font-semibold text-ink leading-snug">
                        {book.title}
                      </h3>
                      <p className="text-sm text-ink-muted">{book.authorName}</p>
                      <div className="pt-0.5">
                        {(() => {
                          const stats = computeReviewStats(bookReviews.filter((r) => r.bookId === book.id));
                          return (
                            <StarRatingBadge
                              average={stats.average}
                              count={stats.count}
                              emptyLabel="Sem avaliações"
                            />
                          );
                        })()}
                      </div>
                    </div>
                    <p className="font-mono text-base font-semibold tabular-nums text-ink pt-2 border-t border-hairline">
                      {hasAnyDigitalAccess
                        ? 'Liberado na sua biblioteca'
                        : `A partir de ${formatCurrencyBRL(getLowestPrice(book))}`}
                    </p>
                  </button>

                  <div className="px-7 py-3.5 bg-paper border-t border-hairline flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      {hasEbookAccess || hasAudioAccess || book.allowSampleRead ? (
                        <>
                          {(hasEbookAccess || book.allowSampleRead) && (
                            <button
                              type="button"
                              onClick={() => onReadSample(book)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-ink/80 hover:text-accent cursor-pointer whitespace-nowrap"
                            >
                              <BookOpen className="w-3.5 h-3.5" />
                              {hasEbookAccess ? 'Ler completo' : 'Prévia grátis'}
                            </button>
                          )}
                          {book.formats.audiobook && (hasAudioAccess || book.allowSampleRead) && (
                            <button
                              type="button"
                              onClick={() => onListenSample(book)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-ink/80 hover:text-accent cursor-pointer whitespace-nowrap"
                            >
                              <Headphones className="w-3.5 h-3.5" />
                              {hasAudioAccess ? 'Ouvir' : 'Ouvir prévia'}
                            </button>
                          )}
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openDetail(book)}
                          className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-ink cursor-pointer whitespace-nowrap"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          Sem prévia grátis
                        </button>
                      )}
                    </div>
                    {ent?.hasEbook ? (
                      <button
                        type="button"
                        onClick={() => onDownloadPurchased(book)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline cursor-pointer whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Baixar
                      </button>
                    ) : !hasEbookAccess && book.formats.ebook ? (
                      <button
                        type="button"
                        onClick={() => openDetail(book)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline cursor-pointer whitespace-nowrap"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        Baixar eBook
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openDetail(book)}
                        className="text-xs font-semibold text-accent hover:underline cursor-pointer whitespace-nowrap"
                      >
                        Comprar
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Platform Reader Ratings */}
      {onSavePlatformReview && onDeletePlatformReview && (
        <PlatformReviewsSection
          reviews={platformReviews}
          isLoading={isLoadingReviews}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          isAdmin={isCreator}
          onRequestSignIn={onRequestSignIn}
          onSaveReview={onSavePlatformReview}
          onDeleteReview={onDeletePlatformReview}
        />
      )}

      {/* Product Detail Modal (PDP) */}
      {selectedBook && (() => {
        const pdpEnt = entitlementMap[selectedBook.id];
        const pdpHasEbook = Boolean(isCreator || pdpEnt?.hasEbook);
        const pdpHasAudio = Boolean(isCreator || pdpEnt?.hasAudiobook);
        return (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Detalhes de ${selectedBook.title}`}
        >
          <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto bg-surface rounded-2xl border border-hairline shadow-xl grid md:grid-cols-[310px_1fr]">
            <div className="bg-paper p-8 border-b md:border-b-0 md:border-r border-hairline flex flex-col justify-between gap-6">
              <div className="space-y-3">
                <div className="max-w-[250px] mx-auto w-full">
                  <BookCoverPreview
                    bookId={selectedBook.id}
                    title={selectedBook.title}
                    subtitle={selectedBook.subtitle}
                    authorName={selectedBook.authorName}
                    publisher={selectedBook.publisher}
                    synopsis={selectedBook.synopsis}
                    isbn={selectedBook.isbn}
                    category={selectedBook.category}
                    cover={selectedBook.cover}
                    variant={pdpCoverSide}
                    size="lg"
                  />
                </div>
                <div className="flex items-center justify-center gap-1.5">
                  {([
                    { id: 'digital' as const, label: 'Digital' },
                    { id: 'front' as const, label: 'Frente' },
                    { id: 'back' as const, label: 'Contracapa' },
                  ]).map((side) => (
                    <button
                      key={side.id}
                      type="button"
                      onClick={() => setPdpCoverSide(side.id)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md border cursor-pointer ${
                        pdpCoverSide === side.id
                          ? 'bg-accent text-on-accent border-accent'
                          : 'bg-surface border-hairline text-ink-muted hover:text-ink'
                      }`}
                    >
                      {side.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="text-xs text-ink-muted space-y-1 font-mono tabular-nums">
                <p>
                  Formato físico: {TRIM_SIZE_META[selectedBook.printSpec.trimSize].widthCm}×
                  {TRIM_SIZE_META[selectedBook.printSpec.trimSize].heightCm} cm
                </p>
                <p>
                  ~{estimatePages(selectedBook.wordCount, selectedBook.printSpec.trimSize, selectedBook.chapterCount)} pág. · {selectedBook.chapterCount} cap.
                </p>
                {selectedBook.isbn && <p>ISBN {selectedBook.isbn}</p>}
              </div>
            </div>

            <div className="p-6 sm:p-8 flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-ink-muted">
                      {selectedBook.category} · {selectedBook.publisher || 'Edição do Autor'} · {selectedBook.year}
                    </p>
                    <h2 className="font-serif text-3xl font-semibold text-ink leading-tight mt-1">
                      {selectedBook.title}
                    </h2>
                    {selectedBook.subtitle && (
                      <p className="font-serif italic text-base text-ink-muted mt-1">
                        {selectedBook.subtitle}
                      </p>
                    )}
                    <p className="text-sm font-medium text-ink/80 mt-2">
                      {selectedBook.authorName}
                    </p>
                    <div className="mt-1.5">
                      {(() => {
                        const stats = computeReviewStats(
                          bookReviews.filter((r) => r.bookId === selectedBook.id)
                        );
                        return (
                          <StarRatingBadge
                            average={stats.average}
                            count={stats.count}
                            emptyLabel="Ainda sem avaliações"
                          />
                        );
                      })()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedBook(null)}
                    className="p-2 rounded-lg border border-hairline hover:bg-paper cursor-pointer shrink-0"
                    aria-label="Fechar detalhes"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-sm text-ink-muted leading-relaxed whitespace-pre-line">
                  {cleanSynopsisText(selectedBook.synopsis) ||
                    "Obra publicada independentemente pela Lorito's Publish."}
                </p>

                <div className="p-3.5 rounded-lg bg-paper border border-hairline text-xs text-ink-muted flex items-start gap-2.5">
                  <Lock className="w-4 h-4 shrink-0 mt-0.5 text-ink/70" />
                  <span>
                    {pdpHasEbook && pdpHasAudio
                      ? 'Acesso completo liberado. Você pode ler, ouvir e baixar a obra inteira.'
                      : pdpHasEbook
                        ? 'eBook completo liberado para leitura e download. Para ouvir todos os capítulos em áudio, adquira a edição Audiolivro.'
                        : pdpHasAudio
                          ? 'Audiolivro completo liberado. Para ler e baixar o eBook completo, adquira a edição eBook.'
                          : selectedBook.allowSampleRead
                            ? 'O primeiro capítulo (e capítulos marcados como amostra) está liberado grátis para leitura e áudio. Após o pagamento confirmado, o livro completo e o download ficam liberados imediatamente.'
                            : 'Este título não oferece prévia gratuita. Após o pagamento confirmado, o livro completo e o download ficam liberados imediatamente.'}
                  </span>
                </div>

                {/* Sample preview buttons */}
                <div className="flex flex-wrap gap-2.5 pt-1">
                  {(pdpHasEbook || selectedBook.allowSampleRead) && (
                    <button
                      type="button"
                      onClick={() => {
                        const b = selectedBook;
                        setSelectedBook(null);
                        onReadSample(b);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-paper border border-hairline rounded-lg hover:bg-subtle cursor-pointer whitespace-nowrap"
                    >
                      <BookOpen className="w-4 h-4" />
                      {pdpHasEbook
                        ? 'Abrir leitor completo'
                        : 'Ler 1º capítulo grátis'}
                    </button>
                  )}
                  {selectedBook.formats.audiobook &&
                    (pdpHasAudio || selectedBook.allowSampleRead ? (
                      <button
                        type="button"
                        onClick={() => {
                          const b = selectedBook;
                          setSelectedBook(null);
                          onListenSample(b);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-paper border border-hairline rounded-lg hover:bg-subtle cursor-pointer whitespace-nowrap"
                      >
                        <Headphones className="w-4 h-4" />
                        {pdpHasAudio
                          ? 'Ouvir audiolivro'
                          : 'Ouvir prévia grátis'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSelectedFormat('audiobook')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-paper border border-hairline text-ink-muted rounded-lg hover:bg-subtle cursor-pointer whitespace-nowrap"
                      >
                        <Lock className="w-4 h-4" />
                        Ouvir todo o livro
                      </button>
                    ))}
                  {selectedBook.formats.ebook &&
                    (pdpHasEbook ? (
                      <button
                        type="button"
                        onClick={() => onDownloadPurchased(selectedBook)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap"
                      >
                        <Download className="w-4 h-4" />
                        Baixar eBook
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSelectedFormat('ebook')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-paper border border-hairline text-ink-muted rounded-lg hover:bg-subtle cursor-pointer whitespace-nowrap"
                      >
                        <Lock className="w-4 h-4" />
                        Baixar eBook
                      </button>
                    ))}
                </div>
              </div>

              {/* Format selection & contiguous buy module */}
              <div className="space-y-4 pt-5 border-t border-hairline">
                <p className="text-xs font-semibold text-ink">Escolha a edição para comprar:</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(['ebook', 'audiobook', 'fisico'] as OrderFormat[]).map((fmt) => {
                    const enabled =
                      fmt === 'ebook'
                        ? selectedBook.formats.ebook
                        : fmt === 'audiobook'
                          ? selectedBook.formats.audiobook
                          : selectedBook.formats.print;
                    if (!enabled) return null;
                    const price = getPriceForFormat(selectedBook, fmt);
                    const active = selectedFormat === fmt;
                    return (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setSelectedFormat(fmt)}
                        className={`p-3 text-left rounded-lg border transition-colors cursor-pointer ${
                          active
                            ? 'border-accent bg-accent-soft'
                            : 'border-hairline bg-surface hover:bg-paper'
                        }`}
                      >
                        <span className="block text-xs font-medium text-ink">
                          {FORMAT_LABEL[fmt]}
                        </span>
                        <span className="block font-mono text-sm font-semibold tabular-nums text-accent mt-0.5">
                          {formatCurrencyBRL(price)}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                  <div>
                    <span className="block text-xs text-ink-muted">Valor selecionado</span>
                    <span className="font-mono text-2xl font-semibold tabular-nums text-ink">
                      {formatCurrencyBRL(getPriceForFormat(selectedBook, selectedFormat))}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onAddToCart(selectedBook, selectedFormat);
                      setSelectedBook(null);
                    }}
                    className="inline-flex items-center gap-2 px-6 py-3 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    Comprar agora
                  </button>
                </div>
              </div>

              {onSaveBookReview && onDeleteBookReview && (
                <BookReviewsPanel
                  bookId={selectedBook.id}
                  bookTitle={selectedBook.title}
                  reviews={bookReviews.filter((r) => r.bookId === selectedBook.id)}
                  currentUserId={currentUserId}
                  currentUserName={currentUserName}
                  isAdmin={isCreator}
                  onRequestSignIn={onRequestSignIn}
                  onSaveReview={onSaveBookReview}
                  onDeleteReview={onDeleteBookReview}
                />
              )}
            </div>
          </div>
        </div>
        );
      })()}
    </div>
  );
}
