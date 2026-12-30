import { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { Check, Copy, CreditCard, ExternalLink, Minus, Plus, QrCode, Trash2, X } from 'lucide-react';
import {
  CartItem,
  DEFAULT_PLATFORM_FINANCE,
  ExternalProvider,
  FORMAT_LABEL,
  OrderFormat,
  PROVIDER_LABEL,
  PaymentMethod,
  PlatformFinanceConfig,
  StorePublic,
  createSafeId,
  formatCurrencyBRL,
} from '../types/publishing';
import { createOrderRecord } from '../lib/firestoreService';
import { getLocalCoverImage } from '../lib/coverDb';

const roundMoney = (v: number): number => Math.round((Number(v) || 0) * 100) / 100;

interface CartDrawerProps {
  open: boolean;
  items: CartItem[];
  user: User | null;
  storeConfigMap: Record<string, StorePublic | null>;
  platformFinance?: PlatformFinanceConfig;
  onClose: () => void;
  onUpdateQty: (bookId: string, format: OrderFormat, delta: number) => void;
  onRemoveItem: (bookId: string, format: OrderFormat) => void;
  onClearCart: () => void;
  onRequestSignIn: () => Promise<void>;
  onOpenSupport?: () => void;
  onNotify: (msg: string) => void;
}

export function CartDrawer({
  open,
  items,
  user,
  storeConfigMap,
  platformFinance = DEFAULT_PLATFORM_FINANCE,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onRequestSignIn,
  onOpenSupport,
  onNotify,
}: CartDrawerProps) {
  const [buyerName, setBuyerName] = useState(user?.displayName || '');
  const [buyerContact, setBuyerContact] = useState(user?.email || '');
  const [shippingAddress, setShippingAddress] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmedOrders, setConfirmedOrders] = useState<
    Array<{
      id: string;
      bookId: string;
      format: OrderFormat;
      quantity: number;
      title: string;
      total: number;
      paymentMethod: PaymentMethod;
      pixKey?: string;
      pixReceiverName?: string;
      pixCity?: string;
      checkoutUrl?: string;
      externalProvider?: ExternalProvider;
      externalInstructions?: string;
      stripeCheckoutUrl?: string;
    }>
  >([]);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
  const [openPixOrderIds, setOpenPixOrderIds] = useState<Record<string, boolean>>({});
  const [localQrUrl, setLocalQrUrl] = useState('');
  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [stripeLoadingOrderId, setStripeLoadingOrderId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setBuyerName((prev) => prev || user.displayName || '');
    setBuyerContact((prev) => prev || user.email || '');
  }, [user?.uid, user?.displayName, user?.email]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let objUrl = '';
    void getLocalCoverImage('platform', 'platform_pix_qr')
      .then((rec) => {
        if (cancelled) return;
        if (rec?.blob) {
          objUrl = URL.createObjectURL(rec.blob);
          setLocalQrUrl(objUrl);
        } else {
          setLocalQrUrl('');
        }
      })
      .catch(() => {
        if (!cancelled) setLocalQrUrl('');
      });
    void fetch('/api/payments/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setStripeConfigured(Boolean(data.stripeConfigured));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [open]);

  if (!open) return null;

  const officialPixLink = platformFinance.pixOfficialLink;
  const resolvedQrUrl = localQrUrl || platformFinance.pixQrCodeUrl;
  const canCopyValidatedKey = Boolean(platformFinance.pixKeyValidated && platformFinance.pixKey.trim());

  const hasPhysical = items.some((i) => i.format === 'fisico');
  const subtotal = roundMoney(items.reduce((sum, i) => sum + roundMoney(i.unitPrice) * i.quantity, 0));
  const physicalSellerIds = Array.from(
    new Set(items.filter((i) => i.format === 'fisico').map((i) => i.book.ownerId))
  );
  const shippingFee = roundMoney(
    physicalSellerIds.reduce((sum, sellerId) => {
      const fee = storeConfigMap[sellerId]?.printShippingFlatFee || 0;
      return sum + (fee > 0 ? roundMoney(fee) : 0);
    }, 0)
  );
  const grandTotal = roundMoney(subtotal + shippingFee);

  const handleCheckout = async () => {
    if (items.length === 0) return;

    const realItems = items;

    if (!user) {
      await onRequestSignIn();
      return;
    }

    if (!buyerName.trim() || !buyerContact.trim()) {
      onNotify('Preencha seu nome e e-mail/WhatsApp para registrar o pedido.');
      return;
    }

    if (hasPhysical && !shippingAddress.trim()) {
      onNotify('Informe o endereço completo para envio do livro físico.');
      return;
    }

    setSubmitting(true);
    try {
      const results: typeof confirmedOrders = [];
      const chargedShippingSellers = new Set<string>();
      for (const item of realItems) {
        const st = storeConfigMap[item.book.ownerId] || null;
        const unitPrice = roundMoney(item.unitPrice);
        // Charge each seller's flat physical shipping fee once per seller in the cart
        let itemShip = 0;
        if (item.format === 'fisico' && !chargedShippingSellers.has(item.book.ownerId)) {
          itemShip = st?.printShippingFlatFee ? roundMoney(st.printShippingFlatFee) : 0;
          chargedShippingSellers.add(item.book.ownerId);
        }
        const hasAuthorPix = Boolean(st?.pixEnabled && st.pixKey.trim());
        const method: PaymentMethod = hasAuthorPix
          ? 'pix'
          : st?.externalCheckoutUrl
            ? 'link_externo'
            : 'pendente_configuracao';
        const orderId = createSafeId('ord');
        const total = roundMoney(unitPrice * item.quantity + itemShip);

        await createOrderRecord({
          id: orderId,
          buyerId: user.uid,
          sellerId: item.book.ownerId,
          bookId: item.book.id,
          bookTitle: item.book.title,
          format: item.format,
          quantity: item.quantity,
          unitPrice,
          shippingFee: itemShip,
          totalAmount: total,
          status: 'aguardando_pagamento',
          paymentMethod: method,
          buyerName: buyerName.trim(),
          buyerContact: buyerContact.trim(),
          shippingAddress: item.format === 'fisico' ? shippingAddress.trim() : '',
          notes: '',
        });

        results.push({
          id: orderId,
          bookId: item.book.id,
          format: item.format,
          quantity: item.quantity,
          title: `${item.book.title} (${FORMAT_LABEL[item.format]})`,
          total,
          paymentMethod: method,
          pixKey: hasAuthorPix ? st?.pixKey.trim() : undefined,
          pixReceiverName: hasAuthorPix ? st?.pixReceiverName?.trim() : undefined,
          pixCity: hasAuthorPix ? st?.pixCity?.trim() : undefined,
          checkoutUrl: st?.externalCheckoutUrl || undefined,
          externalProvider: st?.externalProvider,
          externalInstructions: st?.externalInstructions?.trim() || undefined,
        });
      }

      setConfirmedOrders(results);
      onClearCart();
      onNotify('Pedido registrado com sucesso.');
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (/permission|insufficient/i.test(msg)) {
        onNotify('Não foi possível validar o preço ou disponibilidade deste item. Atualize a página e tente novamente.');
      } else {
        onNotify('Não foi possível registrar o pedido agora. Verifique sua conexão e login.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartStripeCheckout = async (ord: (typeof confirmedOrders)[number]) => {
    if (!user) {
      await onRequestSignIn();
      return;
    }
    setStripeLoadingOrderId(ord.id);
    try {
      const token = await user.getIdToken();
      const resp = await fetch('/api/payments/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          bookId: ord.bookId,
          format: ord.format,
          quantity: ord.quantity,
          orderId: ord.id,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        checkoutUrl?: string;
        error?: string;
      };
      if (!resp.ok || !data.checkoutUrl) {
        onNotify(data.error || 'Não foi possível iniciar o pagamento com cartão agora.');
        return;
      }
      setConfirmedOrders((prev) =>
        prev.map((item) =>
          item.id === ord.id ? { ...item, stripeCheckoutUrl: data.checkoutUrl } : item
        )
      );
      onNotify('Link seguro da Stripe pronto. Clique em "Abrir checkout Stripe" para concluir.');
    } catch {
      onNotify('Erro de conexão ao iniciar o pagamento com cartão.');
    } finally {
      setStripeLoadingOrderId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Sacola de compras"
        className="relative z-10 w-full max-w-md bg-surface h-full border-l border-hairline shadow-2xl flex flex-col"
      >
        <div className="h-16 px-6 border-b border-hairline flex items-center justify-between shrink-0">
          <h2 className="font-serif text-xl font-semibold text-ink">
            Sacola ({items.reduce((s, i) => s + i.quantity, 0)})
          </h2>
          <button
            type="button"
            onClick={() => {
              setConfirmedOrders([]);
              onClose();
            }}
            className="p-2 rounded-lg hover:bg-paper cursor-pointer"
            aria-label="Fechar sacola"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {confirmedOrders.length > 0 ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-accent-soft border border-accent-border">
                <p className="text-sm font-semibold text-accent">
                  Pedido registrado — aguardando confirmação de pagamento
                </p>
                <p className="text-xs text-ink/80 mt-1">
                  O acesso ao livro e download em <strong>Minha biblioteca</strong> é liberado após a validação do comprovante pelo administrador.
                </p>
              </div>
              {confirmedOrders.map((ord) => {
                const usingAuthorPix = Boolean(ord.pixKey);
                const pixPanelOpen = Boolean(openPixOrderIds[ord.id] || ord.paymentMethod === 'pix');
                const activeReceiverName = usingAuthorPix
                  ? ord.pixReceiverName || 'Vendedor da obra'
                  : platformFinance.pixReceiverName;
                const activePixKey = usingAuthorPix
                  ? ord.pixKey || ''
                  : canCopyValidatedKey
                    ? platformFinance.pixKey
                    : '';
                const providerLabel =
                  ord.externalProvider && ord.externalProvider !== 'nenhum'
                    ? PROVIDER_LABEL[ord.externalProvider]
                    : 'Link de pagamento';
                return (
                  <div key={ord.id} className="p-4 rounded-xl border border-hairline space-y-3 text-sm">
                    <div>
                      <p className="font-semibold text-ink">{ord.title}</p>
                      <p className="font-mono text-xs tabular-nums text-ink-muted">
                        Pedido {ord.id} · Total {formatCurrencyBRL(ord.total)}
                      </p>
                    </div>

                    {stripeConfigured && (
                      <div className="space-y-2">
                        {ord.stripeCheckoutUrl ? (
                          <a
                            href={ord.stripeCheckoutUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full py-2.5 px-4 text-xs font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover inline-flex items-center justify-center gap-2"
                          >
                            <ExternalLink className="w-4 h-4" />
                            Abrir checkout seguro Stripe
                          </a>
                        ) : (
                          <button
                            type="button"
                            disabled={stripeLoadingOrderId === ord.id}
                            onClick={() => void handleStartStripeCheckout(ord)}
                            className="w-full py-2.5 px-4 text-xs font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover disabled:opacity-60 cursor-pointer inline-flex items-center justify-center gap-2"
                          >
                            <CreditCard className="w-4 h-4" />
                            {stripeLoadingOrderId === ord.id
                              ? 'Gerando link Stripe...'
                              : 'PAGAR COM CARTÃO (STRIPE)'}
                          </button>
                        )}
                      </div>
                    )}

                    {ord.paymentMethod === 'link_externo' && ord.checkoutUrl && (
                      <div className="space-y-2">
                        <a
                          href={ord.checkoutUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full py-2.5 px-4 text-xs font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover inline-flex items-center justify-center gap-2"
                        >
                          <ExternalLink className="w-4 h-4" />
                          Pagar via {providerLabel}
                        </a>
                        {ord.externalInstructions && (
                          <p className="text-[11px] text-ink-muted leading-relaxed">
                            {ord.externalInstructions}
                          </p>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        setOpenPixOrderIds((prev) => ({ ...prev, [ord.id]: !prev[ord.id] }))
                      }
                      className={`w-full py-2.5 px-4 text-xs font-semibold rounded-lg cursor-pointer inline-flex items-center justify-center gap-2 ${
                        stripeConfigured || ord.paymentMethod === 'link_externo'
                          ? 'border border-hairline bg-surface text-ink hover:bg-paper'
                          : 'bg-accent text-on-accent hover:bg-accent-hover'
                      }`}
                    >
                      <QrCode className="w-4 h-4" />
                      {ord.paymentMethod === 'link_externo'
                        ? 'Ou pagar via Pix da plataforma'
                        : usingAuthorPix
                          ? 'PAGAR COM PIX DO VENDEDOR'
                          : 'PAGAR COM PIX'}
                    </button>

                    {pixPanelOpen && (
                      <div className="pt-3 border-t border-hairline space-y-3 text-xs">
                        {!usingAuthorPix && resolvedQrUrl && (
                          <div className="flex flex-col items-center gap-1.5 py-2">
                            <img
                              src={resolvedQrUrl}
                              alt="QR Code Pix oficial"
                              className="w-44 h-44 object-contain bg-white rounded-lg p-2 border border-hairline"
                            />
                            <span className="text-[11px] text-ink-muted">Escaneie com o app do seu banco</span>
                          </div>
                        )}

                        {!usingAuthorPix && officialPixLink && (
                          <a
                            href={officialPixLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-accent text-accent font-semibold hover:bg-accent-soft"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Abrir link de pagamento Pix Nubank
                          </a>
                        )}

                        {activePixKey && (
                          <div className="space-y-1">
                            <p className="text-ink-muted">
                              {usingAuthorPix ? 'Chave Pix do vendedor:' : 'Chave Pix validada:'}
                            </p>
                            <div className="flex items-center gap-2">
                              <code className="flex-1 px-2.5 py-1.5 bg-paper rounded text-xs font-mono truncate">
                                {activePixKey}
                              </code>
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(activePixKey);
                                  setCopiedOrderId(ord.id);
                                  window.setTimeout(() => setCopiedOrderId(null), 2000);
                                }}
                                className="p-1.5 rounded border border-hairline hover:bg-paper cursor-pointer"
                                aria-label="Copiar chave PIX"
                              >
                                {copiedOrderId === ord.id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="p-3 rounded-lg bg-paper border border-hairline text-ink-muted leading-relaxed">
                          <p className="font-medium text-ink">
                            Favorecido: {activeReceiverName}
                            {usingAuthorPix && ord.pixCity ? ` · ${ord.pixCity}` : ''}
                          </p>
                          <p className="mt-1">
                            {usingAuthorPix
                              ? ord.externalInstructions ||
                                'Faça o Pix do valor exato do pedido usando a chave acima e envie o comprovante para confirmação.'
                              : platformFinance.pixInstructions}
                          </p>
                          <p className="mt-1.5 text-[11px] font-medium text-ink">
                            Importante: abrir o link ou visualizar o QR Code não confirma o pagamento automaticamente.
                          </p>
                        </div>

                        {onOpenSupport && (
                          <button
                            type="button"
                            onClick={onOpenSupport}
                            className="text-xs font-medium text-accent underline cursor-pointer"
                          >
                            Enviar comprovante ou consultar suporte
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <p className="font-serif text-lg font-semibold text-ink">
                Sua sacola está vazia
              </p>
              <p className="text-sm text-ink-muted">
                Escolha um eBook, audiolivro ou edição física na Loja para finalizar seu pedido.
              </p>
            </div>
          ) : (
            <>
              <ul className="divide-y divide-hairline">
                {items.map((item) => (
                  <li key={`${item.book.id}_${item.format}`} className="py-4 flex gap-4 justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink truncate">
                        {item.book.title}
                      </p>
                      <p className="text-xs text-ink-muted mt-0.5">
                        {FORMAT_LABEL[item.format]} · {formatCurrencyBRL(item.unitPrice)}
                      </p>
                      <div className="flex items-center gap-2 mt-2">
                        <button
                          type="button"
                          onClick={() => onUpdateQty(item.book.id, item.format, -1)}
                          className="p-1 rounded border border-hairline hover:bg-paper cursor-pointer"
                          aria-label="Diminuir quantidade"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="font-mono text-xs tabular-nums w-6 text-center">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateQty(item.book.id, item.format, 1)}
                          className="p-1 rounded border border-hairline hover:bg-paper cursor-pointer"
                          aria-label="Aumentar quantidade"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-col items-end justify-between shrink-0">
                      <span className="font-mono text-sm font-semibold tabular-nums">
                        {formatCurrencyBRL(item.unitPrice * item.quantity)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.book.id, item.format)}
                        className="p-1 text-ink-muted hover:text-danger cursor-pointer"
                        aria-label="Remover item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>

              <div className="pt-4 border-t border-hairline space-y-3">
                <p className="text-xs font-semibold text-ink">Dados do comprador</p>
                <input
                  type="text"
                  maxLength={120}
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  placeholder="Seu nome completo"
                  className="w-full px-3 py-2 text-sm bg-paper border border-hairline rounded-lg"
                />
                <input
                  type="text"
                  maxLength={160}
                  value={buyerContact}
                  onChange={(e) => setBuyerContact(e.target.value)}
                  placeholder="E-mail ou WhatsApp para receber o acesso"
                  className="w-full px-3 py-2 text-sm bg-paper border border-hairline rounded-lg"
                />
                {hasPhysical && (
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={shippingAddress}
                    onChange={(e) => setShippingAddress(e.target.value)}
                    placeholder="Endereço completo com CEP para entrega física"
                    className="w-full px-3 py-2 text-sm bg-paper border border-hairline rounded-lg"
                  />
                )}
              </div>

              <div className="p-4 rounded-xl bg-paper border border-hairline text-xs text-ink-muted leading-relaxed space-y-1.5">
                <p className="font-semibold text-ink">
                  {stripeConfigured
                    ? 'Cartão (Stripe) e Pix disponíveis'
                    : 'Pagamento via Pix Nubank disponível'}
                </p>
                <p>
                  {stripeConfigured
                    ? 'Ao confirmar o pedido, você poderá pagar com cartão pela Stripe (liberação automática após confirmação) ou via Pix.'
                    : 'Ao confirmar o pedido, exibiremos o botão PAGAR COM PIX com o link oficial e orientações. O status permanece Aguardando confirmação até a validação do comprovante.'}
                </p>
              </div>
            </>
          )}
        </div>

        {items.length > 0 && confirmedOrders.length === 0 && (
          <div className="p-6 border-t border-hairline bg-paper space-y-3 shrink-0">
            <div className="space-y-1 text-sm">
              <div className="flex justify-between text-ink-muted">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatCurrencyBRL(subtotal)}</span>
              </div>
              {hasPhysical && (
                <div className="flex justify-between text-ink-muted">
                  <span>Frete estimado</span>
                  <span className="font-mono tabular-nums">
                    {shippingFee > 0 ? formatCurrencyBRL(shippingFee) : 'A combinar'}
                  </span>
                </div>
              )}
              <div className="flex justify-between font-semibold text-ink pt-2 border-t border-hairline">
                <span>Total</span>
                <span className="font-mono tabular-nums">{formatCurrencyBRL(grandTotal)}</span>
              </div>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleCheckout()}
              className="w-full py-3 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover disabled:opacity-60 cursor-pointer"
            >
              {submitting
                ? 'Registrando pedido...'
                : user
                  ? 'Confirmar pedido'
                  : 'Entrar com Google para finalizar'}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
