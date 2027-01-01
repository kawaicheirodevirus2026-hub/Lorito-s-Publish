import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Check, Share2, Star, Trash2 } from 'lucide-react';
import { BookReview, FIELD_LIMITS, PlatformReview } from '../types/publishing';

function formatReviewDate(raw: unknown): string {
  if (!raw) return '';
  try {
    if (raw instanceof Date) return raw.toLocaleDateString('pt-BR');
    if (typeof raw === 'object' && raw !== null && 'toDate' in raw && typeof (raw as { toDate: () => Date }).toDate === 'function') {
      return (raw as { toDate: () => Date }).toDate().toLocaleDateString('pt-BR');
    }
    if (typeof raw === 'object' && raw !== null && 'seconds' in raw && typeof (raw as { seconds: number }).seconds === 'number') {
      return new Date((raw as { seconds: number }).seconds * 1000).toLocaleDateString('pt-BR');
    }
    const parsed = new Date(String(raw));
    return Number.isNaN(parsed.getTime()) ? '' : parsed.toLocaleDateString('pt-BR');
  } catch {
    return '';
  }
}

function getReviewTimestampMs(raw: unknown): number {
  if (!raw) return 0;
  try {
    if (raw instanceof Date) return raw.getTime();
    if (typeof raw === 'object' && raw !== null && 'toDate' in raw && typeof (raw as { toDate: () => Date }).toDate === 'function') {
      return (raw as { toDate: () => Date }).toDate().getTime();
    }
    if (typeof raw === 'object' && raw !== null && 'seconds' in raw && typeof (raw as { seconds: number }).seconds === 'number') {
      return (raw as { seconds: number }).seconds * 1000;
    }
    const parsed = new Date(String(raw)).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
  } catch {
    return 0;
  }
}

export interface ReviewStats {
  average: number;
  count: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

export function computeReviewStats(items: Array<{ rating: number }>): ReviewStats {
  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  let count = 0;
  for (const item of items) {
    const r = Math.max(1, Math.min(5, Math.round(Number(item.rating) || 0))) as 1 | 2 | 3 | 4 | 5;
    if (r >= 1 && r <= 5) {
      distribution[r] += 1;
      sum += r;
      count += 1;
    }
  }
  return {
    average: count > 0 ? sum / count : 0,
    count,
    distribution,
  };
}

interface StarRatingBadgeProps {
  average: number;
  count: number;
  emptyLabel?: string;
}

export function StarRatingBadge({ average, count, emptyLabel }: StarRatingBadgeProps) {
  if (count === 0) {
    if (!emptyLabel) return null;
    return (
      <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
        <Star className="w-3.5 h-3.5" />
        <span>{emptyLabel}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink">
      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500 shrink-0" />
      <span className="font-mono font-semibold tabular-nums">{average.toFixed(1).replace('.', ',')}</span>
      <span className="text-ink-muted">
        ({count} {count === 1 ? 'avaliação' : 'avaliações'})
      </span>
    </span>
  );
}

interface StarPickerProps {
  value: number;
  onChange: (value: number) => void;
  size?: 'sm' | 'md';
  label?: string;
}

function StarPicker({ value, onChange, size = 'md', label = 'Escolha uma nota' }: StarPickerProps) {
  const [hovered, setHovered] = useState(0);
  const active = hovered || value;
  const iconCls = size === 'sm' ? 'w-5 h-5' : 'w-6 h-6';
  const labels = ['', 'Muito ruim', 'Regular', 'Bom', 'Muito bom', 'Excelente'];

  return (
    <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={label}>
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={value === star}
            aria-label={`${star} ${star === 1 ? 'estrela' : 'estrelas'}`}
            onMouseEnter={() => setHovered(star)}
            onMouseLeave={() => setHovered(0)}
            onClick={() => onChange(star)}
            className="p-0.5 rounded hover:scale-110 transition-transform cursor-pointer focus:outline-none focus:ring-2 focus:ring-accent"
          >
            <Star
              className={`${iconCls} transition-colors ${
                star <= active
                  ? 'fill-amber-400 text-amber-500'
                  : 'text-ink-muted/40'
              }`}
            />
          </button>
        ))}
      </div>
      <span className="text-xs text-ink-muted font-medium">
        {active > 0 ? `${active}/5 · ${labels[active]}` : 'Toque para dar sua nota'}
      </span>
    </div>
  );
}

function ReadOnlyStars({ rating, size = 'sm' }: { rating: number; size?: 'sm' | 'md' }) {
  const iconCls = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating} de 5 estrelas`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={`${iconCls} ${
            star <= rating ? 'fill-amber-400 text-amber-500' : 'text-ink-muted/30'
          }`}
        />
      ))}
    </span>
  );
}

interface DistributionBarsProps {
  stats: ReviewStats;
}

function DistributionBars({ stats }: DistributionBarsProps) {
  return (
    <div className="space-y-1.5">
      {([5, 4, 3, 2, 1] as const).map((star) => {
        const amount = stats.distribution[star];
        const pct = stats.count > 0 ? Math.round((amount / stats.count) * 100) : 0;
        return (
          <div key={star} className="flex items-center gap-2.5 text-xs">
            <span className="w-8 text-right font-mono tabular-nums text-ink-muted">{star}★</span>
            <div className="flex-1 h-2 rounded-full bg-subtle overflow-hidden">
              <div
                className="h-full bg-amber-400 transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="w-7 font-mono tabular-nums text-ink-muted text-right">{amount}</span>
          </div>
        );
      })}
    </div>
  );
}

interface BookReviewsPanelProps {
  bookId: string;
  bookTitle: string;
  reviews: BookReview[];
  currentUserId: string | null;
  currentUserName: string;
  isAdmin: boolean;
  onRequestSignIn: () => Promise<void>;
  onSaveReview: (input: { bookId: string; bookTitle: string; rating: number; comment: string }) => Promise<void>;
  onDeleteReview: (reviewId: string) => Promise<void>;
}

export function BookReviewsPanel({
  bookId,
  bookTitle,
  reviews,
  currentUserId,
  currentUserName,
  isAdmin,
  onRequestSignIn,
  onSaveReview,
  onDeleteReview,
}: BookReviewsPanelProps) {
  const sorted = useMemo(
    () =>
      [...reviews].sort(
        (a, b) =>
          getReviewTimestampMs(b.updatedAt || b.createdAt) -
          getReviewTimestampMs(a.updatedAt || a.createdAt)
      ),
    [reviews]
  );
  const stats = useMemo(() => computeReviewStats(sorted), [sorted]);
  const myReview = useMemo(
    () => (currentUserId ? sorted.find((r) => r.userId === currentUserId) || null : null),
    [sorted, currentUserId]
  );

  const [rating, setRating] = useState<number>(myReview?.rating || 0);
  const [comment, setComment] = useState<string>(myReview?.comment || '');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    setRating(myReview?.rating || 0);
    setComment(myReview?.comment || '');
    setFeedback('');
  }, [bookId, myReview?.id, myReview?.rating, myReview?.comment]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentUserId) {
      await onRequestSignIn();
      return;
    }
    if (rating < 1 || rating > 5) {
      setFeedback('Selecione de 1 a 5 estrelas antes de enviar.');
      return;
    }
    setBusy(true);
    setFeedback('');
    try {
      await onSaveReview({ bookId, bookTitle, rating, comment: comment.trim() });
      setFeedback(myReview ? 'Avaliação atualizada.' : 'Avaliação publicada. Obrigado!');
    } catch {
      setFeedback('Não foi possível salvar sua avaliação agora. Tente novamente.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (reviewId: string) => {
    setBusy(true);
    setFeedback('');
    try {
      await onDeleteReview(reviewId);
      if (myReview?.id === reviewId) {
        setRating(0);
        setComment('');
      }
      setFeedback('Avaliação removida.');
    } catch {
      setFeedback('Não foi possível remover a avaliação.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="avaliacoes-livro" className="space-y-5 pt-6 border-t border-hairline">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-ink-muted">Opinião dos leitores</p>
          <h3 className="font-serif text-xl font-semibold text-ink mt-0.5">
            Avaliações deste livro
          </h3>
        </div>
        <StarRatingBadge
          average={stats.average}
          count={stats.count}
          emptyLabel="Seja o primeiro a avaliar"
        />
      </div>

      {stats.count > 0 && (
        <div className="grid sm:grid-cols-[120px_1fr] gap-4 items-center p-4 rounded-xl bg-paper border border-hairline">
          <div className="text-center sm:border-r sm:border-hairline sm:pr-4">
            <p className="font-mono text-3xl font-semibold tabular-nums text-ink">
              {stats.average.toFixed(1).replace('.', ',')}
            </p>
            <div className="flex justify-center mt-1">
              <ReadOnlyStars rating={Math.round(stats.average)} size="sm" />
            </div>
            <p className="text-[11px] text-ink-muted mt-1">
              {stats.count} {stats.count === 1 ? 'nota' : 'notas'}
            </p>
          </div>
          <DistributionBars stats={stats} />
        </div>
      )}

      {/* Review form */}
      <form onSubmit={(e) => void handleSubmit(e)} className="p-4 rounded-xl bg-paper border border-hairline space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-ink">
            {myReview
              ? 'Sua avaliação (você pode editar)'
              : currentUserId
                ? `Avaliar como ${currentUserName}`
                : 'Avalie este livro'}
          </p>
          {myReview && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDelete(myReview.id)}
              className="inline-flex items-center gap-1 text-[11px] text-danger hover:underline disabled:opacity-60 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              Remover minha nota
            </button>
          )}
        </div>

        {!currentUserId ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-ink-muted">
              Entre com sua conta Google para dar estrelas e comentar sobre esta obra.
            </p>
            <button
              type="button"
              onClick={() => void onRequestSignIn()}
              className="px-4 py-2 text-xs font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer whitespace-nowrap"
            >
              Entrar para avaliar
            </button>
          </div>
        ) : (
          <>
            <StarPicker value={rating} onChange={setRating} size="sm" label="Nota do livro" />
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              maxLength={FIELD_LIMITS.reviewComment}
              rows={3}
              placeholder="Conte o que achou da leitura ou do audiolivro (opcional)..."
              className="w-full px-3 py-2 text-xs bg-surface border border-hairline rounded-lg text-ink placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-accent resize-y"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-ink-muted">
                {comment.length}/{FIELD_LIMITS.reviewComment}
                {feedback ? ` · ${feedback}` : ''}
              </span>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {busy ? 'Salvando...' : myReview ? 'Atualizar avaliação' : 'Publicar avaliação'}
              </button>
            </div>
          </>
        )}
      </form>

      {/* Review list */}
      {sorted.length > 0 && (
        <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
          {sorted.map((rev) => {
            const canDelete = Boolean(currentUserId && (rev.userId === currentUserId || isAdmin));
            return (
              <article
                key={rev.id}
                className="p-3.5 rounded-lg bg-surface border border-hairline space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <ReadOnlyStars rating={rev.rating} size="sm" />
                    <span className="text-xs font-semibold text-ink">{rev.userName}</span>
                    {formatReviewDate(rev.updatedAt || rev.createdAt) && (
                      <span className="text-[11px] text-ink-muted">
                        {formatReviewDate(rev.updatedAt || rev.createdAt)}
                      </span>
                    )}
                  </div>
                  {canDelete && rev.userId !== currentUserId && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDelete(rev.id)}
                      className="p-1 text-ink-muted hover:text-danger cursor-pointer"
                      aria-label={`Remover avaliação de ${rev.userName}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {rev.comment && (
                  <p className="text-xs text-ink/85 leading-relaxed whitespace-pre-line">
                    {rev.comment}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

interface PlatformReviewsSectionProps {
  reviews: PlatformReview[];
  isLoading?: boolean;
  currentUserId: string | null;
  currentUserName: string;
  isAdmin: boolean;
  onRequestSignIn: () => Promise<void>;
  onSaveReview: (input: { rating: number; comment: string }) => Promise<void>;
  onDeleteReview: (userId: string) => Promise<void>;
}

export function PlatformReviewsSection({
  reviews,
  isLoading = false,
  currentUserId,
  currentUserName,
  isAdmin,
  onRequestSignIn,
  onSaveReview,
  onDeleteReview,
}: PlatformReviewsSectionProps) {
  const sorted = useMemo(
    () =>
      [...reviews].sort(
        (a, b) =>
          getReviewTimestampMs(b.updatedAt || b.createdAt) -
          getReviewTimestampMs(a.updatedAt || a.createdAt)
      ),
    [reviews]
  );
  const stats = useMemo(() => computeReviewStats(sorted), [sorted]);
  const myReview = useMemo(
    () => (currentUserId ? sorted.find((r) => r.userId === currentUserId) || null : null),
    [sorted, currentUserId]
  );

  const [rating, setRating] = useState<number>(myReview?.rating || 0);
  const [comment, setComment] = useState<string>(myReview?.comment || '');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/#avaliar-plataforma`
      : 'https://loritosdigital.online/#avaliar-plataforma';
  const whatsappShareHref = `https://wa.me/?text=${encodeURIComponent(
    `O que achou da Lorito's Publish? Deixe sua avaliação real em: ${shareUrl}`
  )}`;

  const handleCopyInviteLink = () => {
    void navigator.clipboard?.writeText(shareUrl).catch(() => {});
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2500);
  };

  useEffect(() => {
    setRating(myReview?.rating || 0);
    setComment(myReview?.comment || '');
  }, [myReview?.id, myReview?.rating, myReview?.comment]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentUserId) {
      await onRequestSignIn();
      return;
    }
    if (rating < 1 || rating > 5) {
      setFeedback('Selecione de 1 a 5 estrelas para avaliar a plataforma.');
      return;
    }
    setBusy(true);
    setFeedback('');
    try {
      await onSaveReview({ rating, comment: comment.trim() });
      setFeedback(myReview ? 'Sua avaliação foi atualizada.' : 'Obrigado por avaliar a Lorito’s Publish!');
    } catch {
      setFeedback('Não foi possível enviar sua avaliação agora. Tente novamente.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (targetUserId: string) => {
    setBusy(true);
    setFeedback('');
    try {
      await onDeleteReview(targetUserId);
      if (currentUserId === targetUserId) {
        setRating(0);
        setComment('');
      }
      setFeedback('Avaliação removida.');
    } catch {
      setFeedback('Não foi possível remover a avaliação.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="avaliar-plataforma" className="scroll-mt-20 max-w-7xl mx-auto px-5 sm:px-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-hairline">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-accent">
            Avaliação da plataforma
          </p>
          <h2 className="font-serif text-3xl font-semibold tracking-tight text-ink">
            O que dizem os leitores
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <StarRatingBadge
            average={stats.average}
            count={stats.count}
            emptyLabel="Seja o primeiro a avaliar a plataforma"
          />
          <button
            type="button"
            onClick={handleCopyInviteLink}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-surface border border-hairline text-ink rounded-lg hover:border-accent/60 cursor-pointer whitespace-nowrap"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Share2 className="w-3.5 h-3.5 text-accent" />}
            {copiedLink ? 'Link copiado!' : 'Copiar link para avaliar'}
          </button>
          <a
            href={whatsappShareHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-accent-soft text-accent rounded-lg hover:opacity-90 whitespace-nowrap"
          >
            Convidar no WhatsApp
          </a>
        </div>
      </div>

      <div className="grid lg:grid-cols-[0.95fr_1.05fr] gap-8 items-start">
        {/* Left: Average summary + Form */}
        <div className="bg-surface border border-hairline rounded-2xl p-6 space-y-6">
          <div className="grid sm:grid-cols-[130px_1fr] gap-5 items-center pb-5 border-b border-hairline">
            <div className="text-center sm:border-r sm:border-hairline sm:pr-5">
              <p className="font-mono text-4xl font-semibold tabular-nums text-ink">
                {stats.count > 0 ? stats.average.toFixed(1).replace('.', ',') : '—'}
              </p>
              <div className="flex justify-center mt-1.5">
                <ReadOnlyStars rating={Math.round(stats.average)} size="md" />
              </div>
              <p className="text-xs text-ink-muted mt-1.5">
                {stats.count} {stats.count === 1 ? 'avaliação' : 'avaliações'}
              </p>
            </div>
            <DistributionBars stats={stats} />
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-serif text-lg font-semibold text-ink">
                {myReview ? 'Editar sua avaliação' : 'Avalie a Lorito’s Publish'}
              </h3>
              {myReview && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDelete(myReview.userId)}
                  className="inline-flex items-center gap-1 text-xs text-danger hover:underline disabled:opacity-60 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remover
                </button>
              )}
            </div>

            {!currentUserId ? (
              <div className="space-y-3">
                <p className="text-sm text-ink-muted leading-relaxed">
                  Conte como foi sua experiência lendo, ouvindo ou navegando pela plataforma. Sua opinião ajuda a melhorar cada detalhe.
                </p>
                <button
                  type="button"
                  onClick={() => void onRequestSignIn()}
                  className="px-5 py-2.5 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
                >
                  Entrar com Google para avaliar
                </button>
              </div>
            ) : (
              <>
                <p className="text-xs text-ink-muted">
                  Publicando como <strong className="text-ink">{currentUserName}</strong>
                </p>
                <StarPicker
                  value={rating}
                  onChange={setRating}
                  label="Nota da plataforma"
                />
                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  maxLength={FIELD_LIMITS.reviewComment}
                  rows={3}
                  placeholder="Deixe um elogio, sugestão ou relato sobre o leitor, audiolivro ou catálogo (opcional)..."
                  className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg text-ink placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-accent resize-y"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-ink-muted">
                    {comment.length}/{FIELD_LIMITS.reviewComment}
                    {feedback ? ` · ${feedback}` : ''}
                  </span>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-5 py-2.5 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {busy ? 'Salvando...' : myReview ? 'Atualizar avaliação' : 'Enviar avaliação'}
                  </button>
                </div>
              </>
            )}
          </form>
        </div>

        {/* Right: Recent reader reviews */}
        <div className="space-y-3">
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2].map((i) => (
                <div key={i} className="h-28 rounded-xl bg-surface border border-hairline animate-pulse" />
              ))}
            </div>
          ) : sorted.length === 0 ? (
            <div className="bg-surface border border-hairline rounded-2xl p-10 text-center space-y-2.5">
              <p className="font-serif text-xl font-semibold text-ink">
                Seja um dos primeiros leitores a avaliar
              </p>
              <p className="text-sm text-ink-muted max-w-sm mx-auto leading-relaxed">
                Cada estrela e comentário aqui vem de leitores reais com conta Google. Use o botão acima para convidar seus leitores pelo WhatsApp ou redes sociais.
              </p>
            </div>
          ) : (
            <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
              {sorted.map((rev) => {
                const canModerate = Boolean(currentUserId && isAdmin && rev.userId !== currentUserId);
                return (
                  <article
                    key={rev.id}
                    className="bg-surface border border-hairline rounded-xl p-5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-ink">{rev.userName}</span>
                          {rev.userId === currentUserId && (
                            <span className="text-[11px] font-medium text-accent">Você</span>
                          )}
                          {formatReviewDate(rev.updatedAt || rev.createdAt) && (
                            <span className="text-xs text-ink-muted">
                              {formatReviewDate(rev.updatedAt || rev.createdAt)}
                            </span>
                          )}
                        </div>
                        <ReadOnlyStars rating={rev.rating} size="sm" />
                      </div>
                      {canModerate && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDelete(rev.userId)}
                          className="p-1.5 text-ink-muted hover:text-danger cursor-pointer"
                          aria-label={`Remover avaliação de ${rev.userName}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    {rev.comment && (
                      <p className="text-sm text-ink/85 leading-relaxed whitespace-pre-line">
                        {rev.comment}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
