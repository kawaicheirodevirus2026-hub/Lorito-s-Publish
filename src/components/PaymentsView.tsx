import { useEffect, useMemo, useState } from 'react';
import { Check, LogOut } from 'lucide-react';
import {
  ExternalProvider,
  FORMAT_LABEL,
  ORDER_STATUS_LABEL,
  Order,
  OrderStatus,
  PROVIDER_LABEL,
  ReadingLog,
  StorePrivate,
  StorePublic,
  formatCurrencyBRL,
} from '../types/publishing';

interface PaymentsViewProps {
  storePublic: StorePublic;
  storePrivate: StorePrivate;
  orders: Order[];
  readingLogs: ReadingLog[];
  userEmail: string;
  isSaving: boolean;
  onSaveStore: (pub: StorePublic, priv: StorePrivate) => Promise<void>;
  onConfirmPaidAndUnlock: (order: Order) => Promise<void>;
  onUpdateOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function PaymentsView({
  storePublic,
  storePrivate,
  orders,
  readingLogs,
  userEmail,
  isSaving,
  onSaveStore,
  onConfirmPaidAndUnlock,
  onUpdateOrderStatus,
  onSignOut,
}: PaymentsViewProps) {
  const [pub, setPub] = useState<StorePublic>(storePublic);
  const [priv, setPriv] = useState<StorePrivate>({
    ...storePrivate,
    kenpRateBrl: storePrivate.kenpRateBrl ?? 0.02,
    audioRatePerMinBrl: storePrivate.audioRatePerMinBrl ?? 0.03,
  });
  const [orderFilter, setOrderFilter] = useState<'todos' | OrderStatus>('todos');
  const [gatewayStatus, setGatewayStatus] = useState<{
    stripeConfigured: boolean;
    mode: 'manual' | 'gateway';
  } | null>(null);

  useEffect(() => {
    let active = true;
    void fetch('/api/payments/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data && typeof data.mode === 'string') {
          setGatewayStatus({
            stripeConfigured: Boolean(data.stripeConfigured),
            mode: data.mode === 'gateway' ? 'gateway' : 'manual',
          });
        }
      })
      .catch(() => {
        // ignore status fetch error
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setPub(storePublic);
  }, [storePublic]);

  useEffect(() => {
    setPriv({
      ...storePrivate,
      kenpRateBrl: storePrivate.kenpRateBrl ?? 0.02,
      audioRatePerMinBrl: storePrivate.audioRatePerMinBrl ?? 0.03,
    });
  }, [storePrivate]);

  const visibleOrders = orders.filter((o) => orderFilter === 'todos' || o.status === orderFilter);
  const totalSalesPaid = orders
    .filter((o) => o.status === 'pago' || o.status === 'enviado')
    .reduce((sum, o) => sum + o.totalAmount, 0);
  const pendingCount = orders.filter((o) => o.status === 'aguardando_pagamento').length;

  const readingSummary = useMemo(() => {
    const byBook: Record<
      string,
      { bookTitle: string; pagesRead: number; minutesListened: number; sessions: number; revenue: number }
    > = {};
    let totalPages = 0;
    let totalMinutes = 0;

    for (const log of readingLogs) {
      totalPages += log.pagesRead || 0;
      totalMinutes += log.minutesListened || 0;
      if (!byBook[log.bookId]) {
        byBook[log.bookId] = {
          bookTitle: log.bookTitle,
          pagesRead: 0,
          minutesListened: 0,
          sessions: 0,
          revenue: 0,
        };
      }
      const row = byBook[log.bookId];
      row.pagesRead += log.pagesRead || 0;
      row.minutesListened += log.minutesListened || 0;
      row.sessions += 1;
      row.revenue =
        row.pagesRead * (priv.kenpRateBrl || 0) +
        row.minutesListened * (priv.audioRatePerMinBrl || 0);
    }

    const totalReadingRevenue =
      totalPages * (priv.kenpRateBrl || 0) +
      totalMinutes * (priv.audioRatePerMinBrl || 0);

    return {
      totalPages,
      totalMinutes,
      totalReadingRevenue,
      rows: Object.values(byBook).sort((a, b) => b.revenue - a.revenue),
    };
  }, [readingLogs, priv.kenpRateBrl, priv.audioRatePerMinBrl]);

  const handleSave = async () => {
    const hasMethod =
      (pub.pixEnabled && pub.pixKey.trim().length > 0) ||
      pub.externalCheckoutUrl.trim().length > 0;
    await onSaveStore(
      {
        ...pub,
        paymentConfigured: hasMethod,
        showPublicCheckout: hasMethod ? pub.showPublicCheckout : false,
      },
      priv
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-5 sm:px-8 py-10 space-y-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-hairline">
        <div>
          <p className="text-xs font-medium text-ink-muted mb-1">
            Receitas, vendas e liberações · {userEmail}
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-ink">
            Pagamentos e receitas
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            Receba pela venda direta (com liberação após confirmação do pagamento) e acompanhe a receita estimada por páginas lidas e minutos ouvidos.
          </p>
          {gatewayStatus && (
            <p className="text-xs text-ink-muted mt-2">
              {gatewayStatus.mode === 'gateway'
                ? 'Checkout automático ativo.'
                : 'Confirmação de pagamentos em modo manual: valide o comprovante e o valor pago antes de clicar em "Confirmar pago e liberar".'}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => void onSignOut()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-surface border border-hairline rounded-lg hover:bg-subtle cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          <LogOut className="w-4 h-4" />
          Sair da conta
        </button>
      </div>

      {/* Unified Revenue KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 pb-8 border-b border-hairline">
        <div>
          <p className="text-xs text-ink-muted">Vendas diretas confirmadas</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-ink mt-1">
            {formatCurrencyBRL(totalSalesPaid)}
          </p>
        </div>
        <div>
          <p className="text-xs text-ink-muted">Receita por leitura / áudio (KENP)</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-accent mt-1">
            {formatCurrencyBRL(readingSummary.totalReadingRevenue)}
          </p>
        </div>
        <div>
          <p className="text-xs text-ink-muted">Receita total estimada</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-ink mt-1">
            {formatCurrencyBRL(totalSalesPaid + readingSummary.totalReadingRevenue)}
          </p>
        </div>
        <div>
          <p className="text-xs text-ink-muted">Pedidos aguardando liberação</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-ink mt-1">
            {pendingCount}
          </p>
        </div>
      </div>

      {/* Kindle Unlimited Style Reading Revenue Section */}
      <section className="bg-surface border border-hairline rounded-xl overflow-hidden">
        <div className="px-6 py-5 border-b border-hairline flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="font-serif text-xl font-semibold text-ink">
              Leituras e audições (estilo Kindle Unlimited)
            </h2>
            <p className="text-xs text-ink-muted mt-1">
              Cada sessão de leitor conectado no Leitor Digital ou Player contabiliza páginas lidas e minutos ouvidos para o criador.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-2">
              <span className="text-ink-muted">R$ / página lida</span>
              <input
                type="number"
                min={0}
                max={50}
                step={0.01}
                value={priv.kenpRateBrl}
                onChange={(e) => setPriv({ ...priv, kenpRateBrl: Number(e.target.value) })}
                className="w-20 px-2 py-1 font-mono tabular-nums bg-paper border border-hairline rounded"
              />
            </label>
            <label className="inline-flex items-center gap-2">
              <span className="text-ink-muted">R$ / min ouvido</span>
              <input
                type="number"
                min={0}
                max={50}
                step={0.01}
                value={priv.audioRatePerMinBrl}
                onChange={(e) =>
                  setPriv({ ...priv, audioRatePerMinBrl: Number(e.target.value) })
                }
                className="w-20 px-2 py-1 font-mono tabular-nums bg-paper border border-hairline rounded"
              />
            </label>
          </div>
        </div>

        <div className="px-6 py-4 bg-paper border-b border-hairline flex flex-wrap gap-6 text-xs font-mono tabular-nums text-ink-muted">
          <span>{readingSummary.totalPages} páginas lidas</span>
          <span>{readingSummary.totalMinutes} minutos ouvidos</span>
          <span>{readingLogs.length} sessões registradas</span>
        </div>

        {readingSummary.rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-ink-muted">
            As leituras de trechos gratuitos e de livros completos aparecerão aqui automaticamente quando leitores abrirem suas obras.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-hairline text-xs font-medium text-ink-muted bg-paper">
                  <th className="py-3 px-6">Obra</th>
                  <th className="py-3 px-4 text-right">Sessões</th>
                  <th className="py-3 px-4 text-right">Páginas lidas</th>
                  <th className="py-3 px-4 text-right">Min. ouvidos</th>
                  <th className="py-3 px-6 text-right">Receita est.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {readingSummary.rows.map((row) => (
                  <tr key={row.bookTitle}>
                    <td className="py-3.5 px-6 font-medium text-ink">{row.bookTitle}</td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink/80">
                      {row.sessions}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink/80">
                      {row.pagesRead}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink/80">
                      {row.minutesListened}
                    </td>
                    <td className="py-3.5 px-6 text-right font-mono tabular-nums font-semibold text-accent">
                      {formatCurrencyBRL(row.revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Orders Table */}
      <section className="bg-surface border border-hairline rounded-xl overflow-hidden">
        <div className="px-6 py-5 border-b border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-xl font-semibold text-ink">
              Pedidos de compradores ({visibleOrders.length})
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Confira se o valor pago no comprovante corresponde ao total do pedido. Ao clicar em "Confirmar pago e liberar", o comprador recebe acesso imediato ao livro completo e ao download em Minha Biblioteca.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-paper rounded-lg overflow-x-auto">
            {(
              [
                { id: 'todos', label: 'Todos' },
                { id: 'aguardando_pagamento', label: 'Pendentes' },
                { id: 'pago', label: 'Pagos' },
                { id: 'enviado', label: 'Liberados' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setOrderFilter(f.id)}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  orderFilter === f.id ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {visibleOrders.length === 0 ? (
          <div className="p-10 text-center text-sm text-ink-muted">
            Nenhum pedido registrado nesta categoria ainda.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-hairline text-xs font-medium text-ink-muted bg-paper">
                  <th className="py-3 px-6">Obra</th>
                  <th className="py-3 px-4">Formato</th>
                  <th className="py-3 px-4">Comprador</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-6 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {visibleOrders.map((ord) => (
                  <tr key={ord.id}>
                    <td className="py-4 px-6">
                      <p className="font-medium text-ink">{ord.bookTitle}</p>
                      <p className="font-mono text-xs text-ink-muted">{ord.id}</p>
                    </td>
                    <td className="py-4 px-4 whitespace-nowrap text-ink/80">
                      {FORMAT_LABEL[ord.format]} × {ord.quantity}
                    </td>
                    <td className="py-4 px-4">
                      <p className="text-ink">{ord.buyerName}</p>
                      <p className="text-xs text-ink-muted">{ord.buyerContact}</p>
                    </td>
                    <td className="py-4 px-4 text-right font-mono tabular-nums font-medium">
                      {formatCurrencyBRL(ord.totalAmount)}
                    </td>
                    <td className="py-4 px-4 whitespace-nowrap text-xs font-medium text-ink/80">
                      {ORDER_STATUS_LABEL[ord.status]}
                    </td>
                    <td className="py-4 px-6 text-right whitespace-nowrap">
                      {ord.status === 'aguardando_pagamento' && (
                        <button
                          type="button"
                          onClick={() => void onConfirmPaidAndUnlock(ord)}
                          className="text-xs font-semibold text-accent hover:underline mr-3 cursor-pointer"
                        >
                          Confirmar pago e liberar
                        </button>
                      )}
                      {ord.status === 'pago' && (
                        <button
                          type="button"
                          onClick={() => void onUpdateOrderStatus(ord.id, 'enviado')}
                          className="text-xs font-semibold text-accent hover:underline mr-3 cursor-pointer"
                        >
                          Marcar enviado
                        </button>
                      )}
                      {ord.status !== 'cancelado' && ord.status !== 'enviado' && (
                        <button
                          type="button"
                          onClick={() => void onUpdateOrderStatus(ord.id, 'cancelado')}
                          className="text-xs font-medium text-ink-muted hover:text-danger cursor-pointer"
                        >
                          Cancelar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Payment Setup Form */}
      <div className="grid lg:grid-cols-2 gap-8 items-start">
        <section className="bg-surface border border-hairline rounded-xl p-6 sm:p-8 space-y-5">
          <div>
            <h2 className="font-serif text-2xl font-semibold text-ink">
              PIX Direto para receber compras
            </h2>
            <p className="text-sm text-ink-muted mt-1">
              Quando ativado, sua chave PIX e o nome do titular abaixo são exibidos ao comprador após fechar o pedido na Loja.
            </p>
          </div>

          <label className="inline-flex items-center gap-2.5 text-sm font-medium text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={pub.pixEnabled}
              onChange={(e) => setPub({ ...pub, pixEnabled: e.target.checked })}
              className="accent-accent w-4 h-4"
            />
            Ativar recebimento via PIX na loja
          </label>

          <div className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">Chave PIX</span>
              <input
                type="text"
                maxLength={160}
                value={pub.pixKey}
                onChange={(e) => setPub({ ...pub, pixKey: e.target.value })}
                placeholder="CPF, CNPJ, e-mail, telefone ou chave aleatória"
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-paper border border-hairline rounded-lg"
              />
            </label>

            <div className="grid sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-ink">Nome do titular</span>
                <input
                  type="text"
                  maxLength={120}
                  value={pub.pixReceiverName}
                  onChange={(e) => setPub({ ...pub, pixReceiverName: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-ink">Cidade</span>
                <input
                  type="text"
                  maxLength={80}
                  value={pub.pixCity}
                  onChange={(e) => setPub({ ...pub, pixCity: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg"
                />
              </label>
            </div>
          </div>

          <div className="pt-4 border-t border-hairline space-y-4">
            <h3 className="text-sm font-semibold text-ink">Loja e entrega física</h3>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-ink-muted">Nome da livraria / selo</span>
              <input
                type="text"
                maxLength={120}
                value={pub.storeName}
                onChange={(e) => setPub({ ...pub, storeName: e.target.value })}
                className="w-full px-3.5 py-2 text-sm bg-paper border border-hairline rounded-lg"
              />
            </label>
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-ink-muted">Frete fixo físico (R$)</span>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={pub.printShippingFlatFee}
                  onChange={(e) =>
                    setPub({ ...pub, printShippingFlatFee: Number(e.target.value) })
                  }
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-paper border border-hairline rounded-lg"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-ink-muted">Prazo de envio impresso</span>
                <input
                  type="text"
                  maxLength={400}
                  value={pub.printShippingNote}
                  onChange={(e) => setPub({ ...pub, printShippingNote: e.target.value })}
                  placeholder="Ex.: 7 a 12 dias úteis"
                  className="w-full px-3.5 py-2 text-sm bg-paper border border-hairline rounded-lg"
                />
              </label>
            </div>
          </div>
        </section>

        <section className="bg-surface border border-hairline rounded-xl p-6 sm:p-8 space-y-5">
          <div>
            <h2 className="font-serif text-2xl font-semibold text-ink">
              Gateway / Link de Checkout
            </h2>
            <p className="text-sm text-ink-muted mt-1">
              Opcional: informe um link oficial de pagamento externo, se utilizar. Enquanto não houver confirmação automática conectada no servidor, confirme cada pedido manualmente na tabela de pedidos.
            </p>
          </div>

          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-ink">Provedor</span>
            <select
              value={pub.externalProvider}
              onChange={(e) =>
                setPub({ ...pub, externalProvider: e.target.value as ExternalProvider })
              }
              className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg"
            >
              {(Object.keys(PROVIDER_LABEL) as ExternalProvider[]).map((p) => (
                <option key={p} value={p}>
                  {PROVIDER_LABEL[p]}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-ink">
              URL do link de pagamento (HTTPS)
            </span>
            <input
              type="url"
              maxLength={500}
              value={pub.externalCheckoutUrl}
              onChange={(e) => setPub({ ...pub, externalCheckoutUrl: e.target.value })}
              placeholder="https://..."
              className="w-full px-3.5 py-2.5 text-sm font-mono bg-paper border border-hairline rounded-lg"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-ink">
              Instruções ao comprador (público)
            </span>
            <textarea
              rows={2}
              maxLength={1000}
              value={pub.externalInstructions}
              onChange={(e) => setPub({ ...pub, externalInstructions: e.target.value })}
              placeholder="Ex.: Assim que o pagamento for identificado, liberamos seu livro para leitura e download."
              className="w-full px-3.5 py-2 text-sm bg-paper border border-hairline rounded-lg"
            />
          </label>

          <div className="pt-4 border-t border-hairline space-y-4">
            <h3 className="text-sm font-semibold text-ink">
              Dados internos (visíveis apenas para você)
            </h3>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-ink-muted">E-mail comercial privado</span>
              <input
                type="email"
                maxLength={160}
                value={priv.contactEmail}
                onChange={(e) => setPriv({ ...priv, contactEmail: e.target.value })}
                className="w-full px-3.5 py-2 text-sm bg-paper border border-hairline rounded-lg"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-ink-muted">
                Anotações de repasse / integração
              </span>
              <textarea
                rows={2}
                maxLength={1500}
                value={priv.gatewayNotes}
                onChange={(e) => setPriv({ ...priv, gatewayNotes: e.target.value })}
                placeholder="Use este campo apenas para notas operacionais."
                className="w-full px-3.5 py-2 text-sm bg-paper border border-hairline rounded-lg"
              />
            </label>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-ink/80 cursor-pointer">
            <input
              type="checkbox"
              checked={pub.showPublicCheckout}
              onChange={(e) => setPub({ ...pub, showPublicCheckout: e.target.checked })}
              className="accent-accent"
            />
            Exibir instruções de pagamento configuradas aos compradores no checkout
          </label>

          <div className="pt-2">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Check className="w-4 h-4" />
              {isSaving ? 'Salvando...' : 'Salvar configurações e taxas'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
