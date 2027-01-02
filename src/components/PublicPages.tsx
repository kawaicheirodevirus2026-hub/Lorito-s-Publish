import { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  ChevronDown,
  Globe,
  Headphones,
  LayoutTemplate,
  Lock,
  PenTool,
  Printer,
  ShieldCheck,
  Star,
  UploadCloud,
} from 'lucide-react';
import {
  BOOK_CATEGORIES,
  Book,
  BookReview,
  PlatformReview,
  formatCurrencyBRL,
} from '../types/publishing';
import {
  BRAND_GLOBE_SRC,
  BRAND_LOCKUP_SRC,
  BRAND_NAME,
  BRAND_SIGNATURE,
  BRAND_SLOGAN,
} from '../lib/assets';
import { AppRouteId } from '../lib/router';
import { BookCoverPreview } from './BookCoverPreview';
import {
  PlatformReviewsSection,
  StarRatingBadge,
  computeReviewStats,
} from './ReviewsSection';

interface HomeViewProps {
  publishedBooks: Book[];
  isLoadingBooks: boolean;
  isSignedIn: boolean;
  isCreator: boolean;
  bookReviews: BookReview[];
  platformReviews: PlatformReview[];
  isLoadingReviews: boolean;
  currentUserId: string | null;
  currentUserName: string;
  onRequestSignIn: () => Promise<void>;
  onSavePlatformReview: (input: { rating: number; comment: string }) => Promise<void>;
  onDeletePlatformReview: (userId: string) => Promise<void>;
  onNavigate: (route: AppRouteId) => void;
  onReadBook: (book: Book) => void;
  onOpenSupport: () => void;
}

const FAQ_ITEMS = [
  {
    q: 'Como funciona a publicação na Lorito’s Publish?',
    a: 'Você cria sua obra no Estúdio de Criação passo a passo: preenche metadados, escreve ou cola os capítulos, personaliza capa e diagramação, define os formatos (eBook, físico e audiolivro), revisa o checklist editorial e publica diretamente na vitrine.',
  },
  {
    q: 'Os meus rascunhos ficam salvos na nuvem?',
    a: 'Sim. Todos os livros, capítulos e configurações ficam vinculados à sua conta autenticada no banco de dados Firebase Firestore, com proteção de acesso por permissões.',
  },
  {
    q: 'Quais formatos de livro são suportados?',
    a: 'Você pode preparar eBooks digitais para leitura no navegador e download, livros físicos com cálculo de margens espelhadas e lombada (PDF/HTML pronto para gráfica) e audiolivros com gravação própria ou leitura assistida em 7 idiomas (Português, Inglês, Francês, Espanhol, Japonês, Coreano e Russo).',
  },
  {
    q: 'Como funcionam as vendas e pagamentos?',
    a: 'As configurações financeiras oficiais são gerenciadas diretamente no painel administrativo e de pagamentos, utilizando Pix real e links externos configurados pelo proprietário, sem cobranças fictícias.',
  },
  {
    q: 'Posso alternar entre tema escuro e tema claro?',
    a: 'Sim. A identidade oficial da plataforma é azul-marinho profundo com dourado metálico, e você pode alternar para a versão clara editorial ou outras paletas no topo e no rodapé a qualquer momento.',
  },
];

export function HomeView({
  publishedBooks,
  isLoadingBooks,
  isSignedIn,
  isCreator,
  bookReviews,
  platformReviews,
  isLoadingReviews,
  currentUserId,
  currentUserName,
  onRequestSignIn,
  onSavePlatformReview,
  onDeletePlatformReview,
  onNavigate,
  onReadBook,
  onOpenSupport,
}: HomeViewProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const featured = publishedBooks.slice(0, 12);

  const getLowestPrice = (book: Book): number => {
    const prices: number[] = [];
    if (book.formats.ebook) prices.push(book.pricing.ebook);
    if (book.formats.audiobook) prices.push(book.pricing.audiobook);
    if (book.formats.print) prices.push(book.pricing.print);
    return prices.length > 0 ? Math.min(...prices) : 0;
  };

  return (
    <div className="space-y-24 pb-24">
      {/* Official Brand Hero */}
      <section className="relative overflow-hidden border-b border-hairline bg-subtle/40">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-16 sm:py-24">
          <div className="grid lg:grid-cols-[1.08fr_0.92fr] gap-12 lg:gap-16 items-center">
            <div className="space-y-7">
              <p className="text-xs font-medium tracking-wide text-accent">
                {BRAND_SLOGAN}
              </p>
              <h1 className="font-serif text-[clamp(2.5rem,5vw,4.25rem)] font-semibold leading-[1.06] tracking-tight text-ink max-w-xl">
                {BRAND_SIGNATURE}
              </h1>
              <p className="text-base sm:text-lg text-ink-muted leading-relaxed max-w-lg">
                A plataforma editorial completa para escrever, diagramar, criar capas, publicar livros físicos, eBooks e audiolivros e acompanhar suas vendas em um só lugar.
              </p>
              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                {isSignedIn && isCreator ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('autor-dashboard')}
                    className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Ir para o Painel do Autor
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : isSignedIn ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('biblioteca')}
                    className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Abrir minha biblioteca
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigate('cadastro')}
                      className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Criar minha conta
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('login')}
                      className="px-6 py-3 text-sm font-medium bg-surface border border-hairline text-ink rounded-lg hover:border-accent/50 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Entrar
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('livros')}
                  className="px-5 py-3 text-sm font-medium text-ink-muted hover:text-ink transition-colors cursor-pointer whitespace-nowrap underline-offset-4 hover:underline"
                >
                  Descobrir livros
                </button>
                <button
                  type="button"
                  onClick={() =>
                    document
                      .getElementById('avaliar-plataforma')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium bg-surface border border-hairline text-ink rounded-lg hover:border-amber-400/60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Star className="w-4 h-4 text-amber-500 fill-amber-400" />
                  Avaliar plataforma
                </button>
              </div>
            </div>

            <div className="flex flex-col items-center justify-center gap-6 w-full min-w-0">
              <div className="w-full max-w-md rounded-2xl overflow-hidden bg-[#0A0F1C] border border-accent/25 shadow-2xl p-6 sm:p-8 flex items-center justify-center">
                <img
                  src={BRAND_LOCKUP_SRC}
                  alt={`Logotipo oficial ${BRAND_NAME}`}
                  className="w-full h-auto object-contain"
                />
              </div>

              {publishedBooks.length > 0 && (() => {
                const baseList =
                  publishedBooks.length >= 4
                    ? publishedBooks
                    : [...publishedBooks, ...publishedBooks, ...publishedBooks].slice(0, 6);
                const loopList = [...baseList, ...baseList];
                return (
                  <div className="w-full max-w-lg space-y-2.5 min-w-0">
                    <div className="flex items-center justify-between px-1">
                      <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-accent">
                        Obras publicadas
                      </p>
                      <button
                        type="button"
                        onClick={() => onNavigate('livros')}
                        className="text-[11px] font-medium text-ink-muted hover:text-ink cursor-pointer"
                      >
                        Ver todas ({publishedBooks.length})
                      </button>
                    </div>
                    <div
                      className="hero-books-marquee-mask overflow-hidden w-full py-1"
                      aria-label="Vitrine em movimento dos livros publicados"
                    >
                      <div className="hero-books-marquee-track gap-4 pr-4">
                        {loopList.map((book, idx) => (
                          <button
                            key={`${book.id}-${idx}`}
                            type="button"
                            onClick={() => onReadBook(book)}
                            title={`${book.title} — ${book.authorName}`}
                            className="group w-[108px] sm:w-[120px] shrink-0 text-left space-y-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-lg"
                          >
                            <div className="rounded-lg overflow-hidden shadow-lg ring-1 ring-accent/20 transition-transform duration-200 group-hover:-translate-y-1 group-hover:ring-accent/60">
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
                            <p className="text-[11px] font-medium text-ink/85 truncate leading-tight px-0.5 group-hover:text-accent transition-colors">
                              {book.title}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      </section>

      {/* Editorial Tools Showcase */}
      <section className="max-w-7xl mx-auto px-5 sm:px-8 space-y-12">
        <div className="max-w-2xl space-y-3">
          <p className="text-xs font-medium text-accent">Ferramentas editoriais</p>
          <h2 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-ink">
            Tudo o que um autor precisa, do rascunho à publicação
          </h2>
          <p className="text-sm sm:text-base text-ink-muted leading-relaxed">
            Estruturado em módulos integrados para oferecer acabamento de editora profissional sem depender de múltiplos programas.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {[
            {
              num: '01',
              title: 'Crie',
              icon: PenTool,
              desc: 'Escreva e organize capítulos, folha de rosto, dedicatória, sinopse e metadados com salvamento seguro.',
            },
            {
              num: '02',
              title: 'Publique',
              icon: UploadCloud,
              desc: 'Prepare edições em eBook, livro físico com margens e lombada automática e audiolivro narrado.',
            },
            {
              num: '03',
              title: 'Distribua',
              icon: Globe,
              desc: 'Disponibilize obras na loja digital oficial com leitura de amostra gratuita e liberação controlada.',
            },
            {
              num: '04',
              title: 'Venda e acompanhe',
              icon: BarChart3,
              desc: 'Acompanhe pedidos, páginas lidas, minutos ouvidos e royalties calculados diretamente no painel.',
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.num}
                className="bg-surface border border-hairline rounded-xl p-6 space-y-4 transition-transform duration-150 hover:-translate-y-0.5"
              >
                <div className="flex items-center justify-between">
                  <Icon className="w-5 h-5 text-accent" aria-hidden="true" />
                  <span className="font-mono text-xs text-ink-muted tabular-nums">{item.num}</span>
                </div>
                <h3 className="font-serif text-2xl font-semibold text-ink">{item.title}</h3>
                <p className="text-sm text-ink-muted leading-relaxed">{item.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Published Catalog Section (Real Firestore Data Only) */}
      <section className="max-w-7xl mx-auto px-5 sm:px-8 space-y-10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-hairline">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-accent">Catálogo oficial</p>
            <h2 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-ink">
              Livros publicados
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('livros')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline cursor-pointer whitespace-nowrap"
          >
            Ver loja completa
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {isLoadingBooks ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-96 rounded-xl bg-surface border border-hairline animate-pulse"
              />
            ))}
          </div>
        ) : featured.length === 0 ? (
          <div className="bg-surface border border-hairline rounded-xl p-12 text-center space-y-4">
            <p className="font-serif text-2xl font-semibold text-ink">
              Nenhum livro publicado na vitrine ainda
            </p>
            <p className="text-sm text-ink-muted max-w-lg mx-auto">
              Assim que um título for revisado e publicado no Estúdio, ele aparecerá automaticamente aqui com leitura de amostra e opções de aquisição.
            </p>
            {isCreator && (
              <button
                type="button"
                onClick={() => onNavigate('autor-livros')}
                className="px-5 py-2.5 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
              >
                Abrir Meus Livros
              </button>
            )}
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-8">
            {featured.map((book) => (
              <article
                key={book.id}
                className="bg-surface border border-hairline rounded-xl p-6 flex flex-col justify-between gap-5 transition-transform duration-150 hover:-translate-y-0.5"
              >
                <div className="space-y-4">
                  <div className="max-w-[180px] mx-auto">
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
                  <div className="space-y-1">
                    <p className="text-xs text-ink-muted">{book.category}</p>
                    <h3 className="font-serif text-xl font-semibold text-ink leading-snug">
                      {book.title}
                    </h3>
                    <p className="text-sm text-ink-muted">{book.authorName}</p>
                    {(() => {
                      const stats = computeReviewStats(bookReviews.filter((r) => r.bookId === book.id));
                      return <StarRatingBadge average={stats.average} count={stats.count} />;
                    })()}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-4 border-t border-hairline gap-2">
                  <span className="font-mono text-sm font-semibold tabular-nums text-ink">
                    {formatCurrencyBRL(getLowestPrice(book))}
                  </span>
                  <button
                    type="button"
                    onClick={() => onReadBook(book)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline cursor-pointer whitespace-nowrap"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    Ler amostra
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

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

      {/* Literary Categories */}
      <section className="max-w-7xl mx-auto px-5 sm:px-8 space-y-8">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-medium text-accent">Gêneros literários</p>
          <h2 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-ink">
            Categorias para cada tipo de obra
          </h2>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {BOOK_CATEGORIES.slice(0, 12).map((category) => (
            <button
              key={category}
              type="button"
              onClick={() => onNavigate('livros')}
              className="px-4 py-3 text-left text-sm font-medium bg-surface border border-hairline rounded-lg text-ink hover:border-accent/60 hover:text-accent transition-colors cursor-pointer"
            >
              {category}
            </button>
          ))}
        </div>
      </section>

      {/* How Publishing Works */}
      <section className="max-w-7xl mx-auto px-5 sm:px-8 space-y-10">
        <div className="grid lg:grid-cols-2 gap-12 items-start">
          <div className="space-y-4">
            <p className="text-xs font-medium text-accent">Fluxo editorial</p>
            <h2 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-ink">
              Do manuscrito ao leitor em etapas claras
            </h2>
            <p className="text-sm sm:text-base text-ink-muted leading-relaxed max-w-lg">
              Cada obra segue uma sequência guiada que garante acabamento gráfico, revisão técnica e validação antes de chegar à loja.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => onNavigate('como-publicar')}
                className="inline-flex items-center gap-2 text-sm font-semibold text-accent hover:underline cursor-pointer"
              >
                Ver o passo a passo completo
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="divide-y divide-hairline border-t border-b border-hairline">
            {[
              { step: '01', label: 'Cadastro da obra', desc: 'Título, subtítulo, autor, categoria, idioma, sinopse e ISBN.' },
              { step: '02', label: 'Manuscrito e capítulos', desc: 'Escrita estruturada, ordenação segura e contagem automática.' },
              { step: '03', label: 'Capa e diagramação', desc: 'Formatos físico, eBook e audiolivro com cálculo de lombada.' },
              { step: '04', label: 'Preços e revisão', desc: 'Checklist pré-publicação, valores e aprovação editorial.' },
              { step: '05', label: 'Publicação na vitrine', desc: 'Amostra grátis, compra protegida e liberação para leitura e download.' },
            ].map((row) => (
              <div key={row.step} className="py-5 flex items-start gap-5">
                <span className="font-mono text-xs text-accent tabular-nums pt-1 shrink-0">
                  {row.step}
                </span>
                <div>
                  <h3 className="font-serif text-xl font-semibold text-ink">{row.label}</h3>
                  <p className="text-sm text-ink-muted mt-0.5">{row.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* International Publishing Banner (Official Cropped Asset) */}
      <section className="max-w-7xl mx-auto px-5 sm:px-8">
        <div className="rounded-2xl overflow-hidden border border-accent/25 bg-[#050912]">
          <img
            src={BRAND_GLOBE_SRC}
            alt="De onde você estiver, sua história pode chegar a qualquer lugar — Lorito's Publish"
            className="w-full h-auto block object-contain"
          />
          <div className="border-t border-accent/15 px-6 py-5 sm:px-8 sm:py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#0A0F1C]">
            <div className="space-y-1">
              <p className="text-xs font-medium text-[#F1D98A]">Publicação internacional</p>
              <p className="text-sm text-white/85 max-w-xl">
                Arquitetura preparada para autores no Brasil e no exterior, com narração assistida em 7 idiomas (Português, Inglês, Francês, Espanhol, Japonês, Coreano e Russo) e padrões gráficos internacionais.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('autores')}
              className="px-5 py-2.5 text-sm font-semibold bg-[#D6AD45] text-[#101625] rounded-lg hover:bg-[#F1D98A] transition-colors cursor-pointer whitespace-nowrap shrink-0 w-fit"
            >
              Conhecer área do autor
            </button>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="max-w-4xl mx-auto px-5 sm:px-8 space-y-8">
        <div className="text-center space-y-2">
          <p className="text-xs font-medium text-accent">Dúvidas frequentes</p>
          <h2 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-ink">
            Perguntas e respostas
          </h2>
        </div>

        <div className="divide-y divide-hairline border-t border-b border-hairline">
          {FAQ_ITEMS.map((item, idx) => {
            const open = openFaq === idx;
            return (
              <div key={item.q}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(open ? null : idx)}
                  aria-expanded={open}
                  className="w-full py-5 flex items-center justify-between gap-4 text-left cursor-pointer group"
                >
                  <span className="font-serif text-xl font-semibold text-ink group-hover:text-accent transition-colors">
                    {item.q}
                  </span>
                  <ChevronDown
                    className={`w-5 h-5 text-ink-muted shrink-0 transition-transform ${
                      open ? 'rotate-180 text-accent' : ''
                    }`}
                  />
                </button>
                {open && (
                  <p className="pb-5 text-sm text-ink-muted leading-relaxed pr-8">{item.a}</p>
                )}
              </div>
            );
          })}
        </div>

        <div className="text-center pt-2">
          <button
            type="button"
            onClick={onOpenSupport}
            className="text-sm font-medium text-accent hover:underline cursor-pointer"
          >
            Ainda tem dúvidas? Fale com o suporte
          </button>
        </div>
      </section>
    </div>
  );
}

export function AuthorsInfoView({
  onNavigate,
}: {
  onNavigate: (route: AppRouteId) => void;
}) {
  return (
    <div className="max-w-7xl mx-auto px-5 sm:px-8 py-14 space-y-16">
      <div className="max-w-3xl space-y-5">
        <p className="text-xs font-medium text-accent">Para autores</p>
        <h1 className="font-serif text-4xl sm:text-5xl font-semibold tracking-tight text-ink">
          Liberdade editorial com padrão internacional
        </h1>
        <p className="text-base sm:text-lg text-ink-muted leading-relaxed">
          Na {BRAND_NAME}, você mantém o controle criativo da obra do início ao fim — do texto bruto à capa, diagramação gráfica, eBook e audiolivro.
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            onClick={() => onNavigate('autor-dashboard')}
            className="px-6 py-3 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
          >
            Abrir Painel do Autor
          </button>
          <button
            type="button"
            onClick={() => onNavigate('precos')}
            className="px-6 py-3 text-sm font-medium bg-surface border border-hairline text-ink rounded-lg hover:border-accent/50 cursor-pointer"
          >
            Ver preços e royalties
          </button>
        </div>
      </div>

      <div className="grid md:grid-cols-3 gap-6">
        {[
          {
            icon: LayoutTemplate,
            title: 'Estúdio e diagramação',
            desc: 'Folha de rosto, ficha catalográfica, margens espelhadas, sangria e cálculo automático de lombada para diferentes gramaturas.',
          },
          {
            icon: Headphones,
            title: 'Audiolivro integrado',
            desc: 'Grave sua própria narração por capítulo, anexe arquivos ou utilize o catálogo neural gratuito em 7 idiomas (Português, Inglês, Francês, Espanhol, Japonês, Coreano e Russo).',
          },
          {
            icon: ShieldCheck,
            title: 'Controle de acesso real',
            desc: 'Apenas leitores com pagamento confirmado têm acesso completo ao conteúdo e download, protegendo os direitos da obra.',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.title} className="bg-surface border border-hairline rounded-xl p-7 space-y-3">
              <Icon className="w-5 h-5 text-accent" />
              <h2 className="font-serif text-2xl font-semibold text-ink">{card.title}</h2>
              <p className="text-sm text-ink-muted leading-relaxed">{card.desc}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function HowToPublishView({
  onNavigate,
}: {
  onNavigate: (route: AppRouteId) => void;
}) {
  const steps = [
    { n: '01', t: 'Cadastro da obra', d: 'Informe título, subtítulo, autor, pseudônimo, sinopse, categoria, idioma, direitos autorais e ISBN.' },
    { n: '02', t: 'Escrita e envio do manuscrito', d: 'Crie, edite, organize e reordene capítulos no Estúdio com contagem automática de palavras e páginas.' },
    { n: '03', t: 'Criação de capa', d: 'Configure capa frontal, contracapa e versão digital com prévia em tempo real.' },
    { n: '04', t: 'Diagramação e formatos', d: 'Defina tamanho de corte, papel, sangria, margens, tipografia e formatos (físico, eBook e audiolivro).' },
    { n: '05', t: 'Exportação e validação', d: 'Gere arquivos prontos para editoras físicas, eBook HTML, manuscrito Markdown e dossiê editorial.' },
    { n: '06', t: 'Preços e publicação', d: 'Defina o valor de cada edição, conclua o checklist de pré-publicação e publique na loja digital.' },
  ];

  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 py-14 space-y-12">
      <div className="space-y-4">
        <p className="text-xs font-medium text-accent">Como publicar</p>
        <h1 className="font-serif text-4xl sm:text-5xl font-semibold tracking-tight text-ink">
          Roteiro completo de publicação
        </h1>
        <p className="text-base text-ink-muted max-w-2xl leading-relaxed">
          Nosso fluxo editorial une simplicidade para autores independentes com rigor técnico para quem deseja publicar em nível profissional.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 gap-6">
        {steps.map((s) => (
          <div key={s.n} className="bg-surface border border-hairline rounded-xl p-6 space-y-2">
            <span className="font-mono text-xs text-accent tabular-nums">{s.n}</span>
            <h2 className="font-serif text-2xl font-semibold text-ink">{s.t}</h2>
            <p className="text-sm text-ink-muted leading-relaxed">{s.d}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => onNavigate('autor-dashboard')}
          className="px-6 py-3 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
        >
          Começar agora
        </button>
        <button
          type="button"
          onClick={() => onNavigate('livros')}
          className="px-6 py-3 text-sm font-medium bg-surface border border-hairline text-ink rounded-lg hover:border-accent/50 cursor-pointer"
        >
          Explorar livros publicados
        </button>
      </div>
    </div>
  );
}

export function PricingRoyaltiesView({
  onNavigate,
}: {
  onNavigate: (route: AppRouteId) => void;
}) {
  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 py-14 space-y-12">
      <div className="space-y-4">
        <p className="text-xs font-medium text-accent">Preços e royalties</p>
        <h1 className="font-serif text-4xl sm:text-5xl font-semibold tracking-tight text-ink">
          Transparência real em cada venda e leitura
        </h1>
        <p className="text-base text-ink-muted max-w-2xl leading-relaxed">
          Não trabalhamos com taxas ocultas nem números fictícios. Os percentuais de royalties, valores por página lida e minutos de áudio são configuráveis diretamente no painel financeiro da plataforma.
        </p>
      </div>

      <div className="grid md:grid-cols-3 gap-6">
        <div className="bg-surface border border-hairline rounded-xl p-7 space-y-3">
          <BookOpen className="w-5 h-5 text-accent" />
          <h2 className="font-serif text-2xl font-semibold text-ink">eBook digital</h2>
          <p className="text-sm text-ink-muted leading-relaxed">
            Venda direta com liberação automática após confirmação do pagamento e acesso permanente na biblioteca do leitor.
          </p>
        </div>
        <div className="bg-surface border border-hairline rounded-xl p-7 space-y-3">
          <Headphones className="w-5 h-5 text-accent" />
          <h2 className="font-serif text-2xl font-semibold text-ink">Audiolivro</h2>
          <p className="text-sm text-ink-muted leading-relaxed">
            Controle por minuto ouvido e acesso protegido para obras narradas com voz própria ou síntese neural assistida.
          </p>
        </div>
        <div className="bg-surface border border-hairline rounded-xl p-7 space-y-3">
          <Printer className="w-5 h-5 text-accent" />
          <h2 className="font-serif text-2xl font-semibold text-ink">Livro físico</h2>
          <p className="text-sm text-ink-muted leading-relaxed">
            Arquivos preparados com sangria, ficha catalográfica e cálculo de lombada. O frete e a produção sob demanda são configuráveis no painel.
          </p>
        </div>
      </div>

      <div className="bg-surface border border-hairline rounded-xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="font-serif text-2xl font-semibold text-ink">Configuração de pagamentos</h3>
          <p className="text-sm text-ink-muted">
            O proprietário define Pix oficial, links de checkout e taxas de royalties no painel financeiro.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('autor-pagamentos')}
          className="px-5 py-2.5 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap"
        >
          Acessar Financeiro
        </button>
      </div>
    </div>
  );
}

export function HelpView({
  onOpenSupport,
  onNavigate,
}: {
  onOpenSupport: () => void;
  onNavigate: (route: AppRouteId) => void;
}) {
  return (
    <div className="max-w-4xl mx-auto px-5 sm:px-8 py-14 space-y-10">
      <div className="space-y-3">
        <p className="text-xs font-medium text-accent">Ajuda e suporte</p>
        <h1 className="font-serif text-4xl font-semibold tracking-tight text-ink">
          Como podemos ajudar?
        </h1>
        <p className="text-base text-ink-muted leading-relaxed">
          Consulte as orientações principais ou envie um chamado direto para nossa equipe de suporte.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 gap-6">
        <div className="bg-surface border border-hairline rounded-xl p-6 space-y-3">
          <h2 className="font-serif text-2xl font-semibold text-ink">Central de chamados</h2>
          <p className="text-sm text-ink-muted leading-relaxed">
            Envie dúvidas sobre pedidos, pagamentos, acesso a livros ou suporte técnico diretamente pelo sistema.
          </p>
          <button
            type="button"
            onClick={onOpenSupport}
            className="px-4 py-2 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
          >
            Abrir chamado de suporte
          </button>
        </div>
        <div className="bg-surface border border-hairline rounded-xl p-6 space-y-3">
          <h2 className="font-serif text-2xl font-semibold text-ink">Guia de publicação</h2>
          <p className="text-sm text-ink-muted leading-relaxed">
            Veja como estruturar capítulos, gerar arquivos para gráfica e publicar sua obra na vitrine digital.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('como-publicar')}
            className="px-4 py-2 text-sm font-medium bg-paper border border-hairline text-ink rounded-lg hover:border-accent/50 cursor-pointer"
          >
            Ler como publicar
          </button>
        </div>
      </div>
    </div>
  );
}

export function AuthView({
  mode,
  onSwitchMode,
  onGoogleSignIn,
  onNavigate,
}: {
  mode: 'login' | 'cadastro';
  onSwitchMode: (next: 'login' | 'cadastro') => void;
  onGoogleSignIn: () => Promise<void>;
  onNavigate: (route: AppRouteId) => void;
}) {
  const isRegister = mode === 'cadastro';

  return (
    <div className="max-w-md mx-auto px-5 py-16 sm:py-24">
      <div className="bg-surface border border-hairline rounded-2xl p-8 space-y-6 shadow-xl">
        <div className="text-center space-y-4">
          <div className="w-56 mx-auto rounded-xl overflow-hidden bg-[#0A0F1C] border border-accent/25 p-3">
            <img
              src={BRAND_LOCKUP_SRC}
              alt={BRAND_NAME}
              className="w-full h-auto object-contain"
            />
          </div>
          <div className="space-y-1">
            <h1 className="font-serif text-3xl font-semibold text-ink">
              {isRegister ? 'Criar minha conta' : 'Bem-vindo de volta'}
            </h1>
            <p className="text-sm text-ink-muted">
              {isRegister
                ? 'Acesse sua biblioteca e o ambiente editorial da plataforma.'
                : 'Entre na sua conta para continuar lendo ou publicando.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void onGoogleSignIn()}
          className="w-full py-3 px-4 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover transition-colors cursor-pointer"
        >
          {isRegister ? 'Continuar com Google' : 'Entrar com Google'}
        </button>

        <div className="p-4 rounded-xl bg-paper border border-hairline text-xs text-ink-muted leading-relaxed flex items-start gap-2.5">
          <Lock className="w-4 h-4 shrink-0 mt-0.5 text-accent" />
          <span>
            O login com Google está ativo e protegido pelo Firebase Authentication. O cadastro tradicional por e-mail/senha e recuperação de senha exigem ativar o provedor <strong>Email/Password</strong> no console do Firebase.
          </span>
        </div>

        <div className="text-center text-xs text-ink-muted space-y-3 pt-2 border-t border-hairline">
          <p>
            {isRegister ? 'Já possui conta?' : 'Ainda não tem uma conta?'}{' '}
            <button
              type="button"
              onClick={() => onSwitchMode(isRegister ? 'login' : 'cadastro')}
              className="font-semibold text-accent hover:underline cursor-pointer"
            >
              {isRegister ? 'Entrar' : 'Criar conta'}
            </button>
          </p>
          <button
            type="button"
            onClick={() => onNavigate('inicio')}
            className="text-ink-muted hover:text-ink cursor-pointer"
          >
            Voltar para a página inicial
          </button>
        </div>
      </div>
    </div>
  );
}
