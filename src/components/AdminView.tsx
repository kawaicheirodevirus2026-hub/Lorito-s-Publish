import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowLeft,
  Check,
  ExternalLink,
  LogOut,
  Plus,
  QrCode,
  Shield,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import {
  AdminLog,
  AdminRole,
  AdminUser,
  BOOK_CATEGORIES,
  Book,
  CategoryItem,
  ClubSubscriptionRecord,
  DEFAULT_PLATFORM_FINANCE,
  FORMAT_LABEL,
  ORDER_STATUS_LABEL,
  Order,
  OrderStatus,
  PayoutRecord,
  PayoutStatus,
  PayoutType,
  PlatformFinanceConfig,
  ReadingLog,
  SupportTicket,
  TicketStatus,
  formatCurrencyBRL,
  isOwnerEmail,
} from '../types/publishing';
import {
  bootstrapFirstAdmin,
  createPayoutRecord,
  fetchAdminLogs,
  fetchAdminProfile,
  fetchAllAdmins,
  fetchAllBooksAdmin,
  fetchAllClubSubscriptionsAdmin,
  fetchAllOrdersAdmin,
  fetchAllPayoutsAdmin,
  fetchAllReadingLogsAdmin,
  fetchAllSupportTickets,
  fetchCategories,
  fetchPlatformFinanceConfig,
  markOrderPaidAndGrantAccess,
  recordAdminLog,
  saveAdminUser,
  saveCategory,
  savePlatformFinanceConfig,
  setBookStatus,
  updateClubSubscriptionAdmin,
  updateOrderStatus,
  updatePayoutStatus,
  updateSupportTicket,
} from '../lib/firestoreService';
import {
  deleteLocalCoverImage,
  getLocalCoverImage,
  saveLocalCoverImage,
} from '../lib/coverDb';

type AdminTab =
  | 'dashboard'
  | 'pedidos'
  | 'assinaturas'
  | 'financeiro'
  | 'livros'
  | 'suporte'
  | 'admins'
  | 'logs';

interface AdminViewProps {
  user: User | null;
  authReady: boolean;
  onRequestSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onExitAdmin: () => void;
  onOpenStudio?: () => void;
  onFinanceConfigUpdated: (cfg: PlatformFinanceConfig) => void;
  onNotify: (msg: string) => void;
}

const ROLE_LABEL: Record<AdminRole, string> = {
  super_admin: 'Administrador geral',
  financeiro: 'Financeiro',
  operacoes: 'Operações e catálogo',
};

const PAYOUT_TYPE_LABEL: Record<PayoutType, string> = {
  repasse_autor: 'Repasse ao autor',
  saque: 'Saque',
  reembolso: 'Reembolso',
  estorno: 'Estorno',
};

const PAYOUT_STATUS_LABEL: Record<PayoutStatus, string> = {
  pendente: 'Pendente',
  processando: 'Em processamento',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
};

const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  aberto: 'Aberto',
  em_analise: 'Em análise',
  resolvido: 'Resolvido',
  cancelado: 'Cancelado',
};

export function AdminView({
  user,
  authReady,
  onRequestSignIn,
  onSignOut,
  onExitAdmin,
  onOpenStudio,
  onFinanceConfigUpdated,
  onNotify,
}: AdminViewProps) {
  const [adminProfile, setAdminProfile] = useState<AdminUser | null>(null);
  const [checkingAdmin, setCheckingAdmin] = useState(false);
  const [tab, setTab] = useState<AdminTab>('dashboard');
  const [loadingData, setLoadingData] = useState(false);
  const [saving, setSaving] = useState(false);

  const [books, setBooks] = useState<Book[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [clubSubs, setClubSubs] = useState<ClubSubscriptionRecord[]>([]);
  const [readingLogs, setReadingLogs] = useState<ReadingLog[]>([]);
  const [payouts, setPayouts] = useState<PayoutRecord[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [adminsList, setAdminsList] = useState<AdminUser[]>([]);
  const [logs, setLogs] = useState<AdminLog[]>([]);
  const [finance, setFinance] = useState<PlatformFinanceConfig>(DEFAULT_PLATFORM_FINANCE);
  const [localQrPreview, setLocalQrPreview] = useState<string>('');

  const [orderFilter, setOrderFilter] = useState<'todos' | OrderStatus>('todos');
  const [orderSearch, setOrderSearch] = useState('');

  // Form states
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [newPayout, setNewPayout] = useState<{
    type: PayoutType;
    recipientName: string;
    recipientId: string;
    orderId: string;
    amount: string;
    method: string;
    reference: string;
    notes: string;
  }>({
    type: 'repasse_autor',
    recipientName: '',
    recipientId: '',
    orderId: '',
    amount: '',
    method: 'Pix',
    reference: '',
    notes: '',
  });
  const [newAdminForm, setNewAdminForm] = useState<{
    uid: string;
    email: string;
    displayName: string;
    role: AdminRole;
  }>({
    uid: '',
    email: '',
    displayName: '',
    role: 'operacoes',
  });
  const [ticketNotes, setTicketNotes] = useState<Record<string, string>>({});

  const localQrUrlRef = useRef('');

  // Load local QR preview stored in IndexedDB (if owner uploaded one)
  useEffect(() => {
    let cancelled = false;
    void getLocalCoverImage('platform', 'platform_pix_qr')
      .then((rec) => {
        if (cancelled) return;
        if (rec?.blob) {
          const objUrl = URL.createObjectURL(rec.blob);
          if (localQrUrlRef.current) URL.revokeObjectURL(localQrUrlRef.current);
          localQrUrlRef.current = objUrl;
          setLocalQrPreview(objUrl);
        } else {
          if (localQrUrlRef.current) URL.revokeObjectURL(localQrUrlRef.current);
          localQrUrlRef.current = '';
          setLocalQrPreview('');
        }
      })
      .catch(() => {
        if (!cancelled) setLocalQrPreview('');
      });
    return () => {
      cancelled = true;
      if (localQrUrlRef.current) {
        URL.revokeObjectURL(localQrUrlRef.current);
        localQrUrlRef.current = '';
      }
    };
  }, []);

  const loadAdminWorkspace = async () => {
    setLoadingData(true);
    try {
      const [bks, ords, subs, rLogs, fin, pays, cats, tks, admList, aLogs] = await Promise.all([
        fetchAllBooksAdmin().catch(() => []),
        fetchAllOrdersAdmin().catch(() => []),
        fetchAllClubSubscriptionsAdmin().catch(() => []),
        fetchAllReadingLogsAdmin().catch(() => []),
        fetchPlatformFinanceConfig().catch(() => null),
        fetchAllPayoutsAdmin().catch(() => []),
        fetchCategories(true).catch(() => []),
        fetchAllSupportTickets().catch(() => []),
        fetchAllAdmins().catch(() => []),
        fetchAdminLogs().catch(() => []),
      ]);
      setBooks(bks);
      setOrders(ords);
      setClubSubs(subs);
      setReadingLogs(rLogs);
      if (fin) {
        setFinance({
          ...DEFAULT_PLATFORM_FINANCE,
          ...fin,
          supportContactEmail:
            fin.supportContactEmail || DEFAULT_PLATFORM_FINANCE.supportContactEmail,
        });
      }
      setPayouts(pays);
      setCategories(cats);
      setTickets(tks);
      setAdminsList(admList);
      setLogs(aLogs);
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setAdminProfile(null);
      return;
    }
    setCheckingAdmin(true);
    void fetchAdminProfile(user.uid)
      .then((profile) => {
        setAdminProfile(profile);
        if (profile && profile.active) {
          void loadAdminWorkspace();
        }
      })
      .catch(() => {
        setAdminProfile(null);
      })
      .finally(() => setCheckingAdmin(false));
  }, [authReady, user?.uid]);

  const appendAudit = async (action: string, targetType: string, targetId: string, details: string) => {
    if (!user) return;
    try {
      const created = await recordAdminLog({
        adminId: user.uid,
        adminEmail: user.email || '',
        action,
        targetType,
        targetId,
        details,
      });
      setLogs((prev) => [created, ...prev]);
    } catch {
      // Não interrompe operação se log falhar
    }
  };

  const handleBootstrap = async () => {
    if (!user) return;
    setSaving(true);
    try {
      const created = await bootstrapFirstAdmin(
        user.uid,
        user.email || '',
        user.displayName || 'Administrador Principal'
      );
      setAdminProfile(created);
      await appendAudit('bootstrap_admin', 'admin', user.uid, 'Primeiro administrador principal ativado.');
      await loadAdminWorkspace();
      onNotify('Acesso administrativo principal ativado.');
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
        onNotify(
          `Permissão negada ao ativar o administrador (${user.email || 'conta atual'}). Confirme se a conta Google está verificada e autorizada.`
        );
      } else {
        onNotify('Não foi possível ativar o administrador. Verifique a conta autenticada.');
      }
    } finally {
      setSaving(false);
    }
  };

  // Real computed metrics (zero fake numbers)
  const metrics = useMemo(() => {
    const uniqueBuyers = new Set(orders.map((o) => o.buyerId).filter(Boolean));
    const uniqueAuthors = new Set(books.map((b) => b.ownerId).filter(Boolean));
    const publishedBooks = books.filter((b) => b.status === 'publicado').length;
    const draftBooks = books.filter((b) => b.status === 'rascunho').length;
    const pendingOrders = orders.filter((o) => o.status === 'aguardando_pagamento');
    const paidOrders = orders.filter((o) => o.status === 'pago' || o.status === 'enviado');
    const canceledOrders = orders.filter((o) => o.status === 'cancelado');

    const activeClubSubs = clubSubs.filter(
      (s) => s.status === 'ativo' && Number(s.expiresAtMs) > Date.now()
    );
    const activeClubRevenue = activeClubSubs.reduce((s, sub) => s + (Number(sub.amountBrl) || 0), 0);
    const ordersRevenue = paidOrders.reduce((s, o) => s + (o.totalAmount || 0), 0);
    const grossRevenue = ordersRevenue + activeClubRevenue;
    const pendingAmount = pendingOrders.reduce((s, o) => s + (o.totalAmount || 0), 0);
    const commissionAmount = (grossRevenue * (finance.commissionPercent || 0)) / 100;
    const completedPayouts = payouts
      .filter((p) => p.status === 'concluido')
      .reduce((s, p) => s + (p.amount || 0), 0);
    const availableBalance = Math.max(0, grossRevenue - completedPayouts);
    const totalPagesRead = readingLogs.reduce((s, r) => s + (r.pagesRead || 0), 0);
    const totalAudioMin = readingLogs.reduce((s, r) => s + (r.minutesListened || 0), 0);

    return {
      buyersCount: uniqueBuyers.size,
      authorsCount: uniqueAuthors.size,
      publishedBooks,
      draftBooks,
      totalOrders: orders.length,
      pendingCount: pendingOrders.length,
      paidCount: paidOrders.length,
      canceledCount: canceledOrders.length,
      grossRevenue,
      pendingAmount,
      commissionAmount,
      completedPayouts,
      availableBalance,
      totalPagesRead,
      totalAudioMin,
      openTickets: tickets.filter((t) => t.status === 'aberto' || t.status === 'em_analise').length,
    };
  }, [orders, clubSubs, books, payouts, readingLogs, tickets, finance.commissionPercent]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderFilter !== 'todos' && o.status !== orderFilter) return false;
      if (!q) return true;
      return (
        o.bookTitle.toLowerCase().includes(q) ||
        o.buyerName.toLowerCase().includes(q) ||
        o.buyerContact.toLowerCase().includes(q) ||
        o.id.toLowerCase().includes(q)
      );
    });
  }, [orders, orderFilter, orderSearch]);

  const handleSaveFinance = async () => {
    setSaving(true);
    try {
      await savePlatformFinanceConfig(finance);
      onFinanceConfigUpdated(finance);
      await appendAudit(
        'atualizar_financeiro',
        'platformConfig',
        'finance',
        `Comissão: ${finance.commissionPercent}%, Chave Pix validada: ${finance.pixKeyValidated ? 'sim' : 'não'}.`
      );
      onNotify('Configurações financeiras e Pix salvas.');
    } catch {
      onNotify('Erro ao salvar configurações financeiras.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmOrderPaid = async (order: Order) => {
    setSaving(true);
    try {
      await markOrderPaidAndGrantAccess(order);
      setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, status: 'pago' } : o)));
      await appendAudit(
        'confirmar_pagamento_liberar',
        'order',
        order.id,
        `Confirmado pago manualmente após validação de comprovante: ${order.bookTitle} (${formatCurrencyBRL(order.totalAmount)}).`
      );
      onNotify('Pagamento confirmado e acesso liberado na biblioteca do comprador.');
    } catch {
      onNotify('Erro ao confirmar pagamento.');
    } finally {
      setSaving(false);
    }
  };

  const handleAdminOrderStatus = async (order: Order, nextStatus: OrderStatus) => {
    setSaving(true);
    try {
      await updateOrderStatus(order.id, nextStatus);
      setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, status: nextStatus } : o)));
      await appendAudit(
        'alterar_status_pedido',
        'order',
        order.id,
        `Status alterado para ${ORDER_STATUS_LABEL[nextStatus]}.`
      );
      onNotify('Status do pedido atualizado.');
    } catch {
      onNotify('Erro ao atualizar pedido.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreatePayout = async () => {
    if (!user) return;
    const amountNum = Number(newPayout.amount);
    if (!newPayout.recipientName.trim() || !Number.isFinite(amountNum) || amountNum <= 0) {
      onNotify('Informe o destinatário e um valor válido maior que zero.');
      return;
    }
    setSaving(true);
    try {
      const created = await createPayoutRecord({
        type: newPayout.type,
        status: 'pendente',
        recipientId: newPayout.recipientId.trim(),
        recipientName: newPayout.recipientName.trim(),
        orderId: newPayout.orderId.trim(),
        amount: amountNum,
        method: newPayout.method.trim() || 'Pix',
        reference: newPayout.reference.trim(),
        notes: newPayout.notes.trim(),
        createdBy: user.uid,
      });
      setPayouts((prev) => [created, ...prev]);
      setNewPayout({
        type: 'repasse_autor',
        recipientName: '',
        recipientId: '',
        orderId: '',
        amount: '',
        method: 'Pix',
        reference: '',
        notes: '',
      });
      await appendAudit(
        'registrar_lancamento_financeiro',
        'payout',
        created.id,
        `${PAYOUT_TYPE_LABEL[created.type]} de ${formatCurrencyBRL(created.amount)} para ${created.recipientName}.`
      );
      onNotify('Lançamento registrado como pendente.');
    } catch {
      onNotify('Não foi possível registrar o lançamento financeiro.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleBookStatus = async (book: Book) => {
    const nextStatus = book.status === 'publicado' ? 'rascunho' : 'publicado';
    setSaving(true);
    try {
      await setBookStatus(book.id, nextStatus);
      setBooks((prev) => prev.map((b) => (b.id === book.id ? { ...b, status: nextStatus } : b)));
      await appendAudit(
        'alterar_status_livro',
        'book',
        book.id,
        `Livro "${book.title}" alterado para ${nextStatus}.`
      );
      onNotify(`Livro alterado para ${nextStatus}.`);
    } catch {
      onNotify('Erro ao atualizar livro.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddCategory = async () => {
    if (newCatName.trim().length < 2) {
      onNotify('Informe um nome válido para a categoria.');
      return;
    }
    setSaving(true);
    try {
      const created = await saveCategory(newCatName.trim(), newCatDesc.trim(), true);
      setCategories((prev) => [created, ...prev]);
      setNewCatName('');
      setNewCatDesc('');
      await appendAudit('criar_categoria', 'category', created.id, `Categoria "${created.name}".`);
      onNotify('Categoria adicionada.');
    } catch {
      onNotify('Erro ao criar categoria.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddAdmin = async () => {
    if (!newAdminForm.uid.trim() || !newAdminForm.email.trim()) {
      onNotify('Informe o UID do Firebase Auth e o e-mail do administrador.');
      return;
    }
    setSaving(true);
    try {
      await saveAdminUser(
        newAdminForm.uid.trim(),
        {
          email: newAdminForm.email.trim(),
          displayName: newAdminForm.displayName.trim() || newAdminForm.email.trim(),
          role: newAdminForm.role,
          active: true,
        },
        true
      );
      const list = await fetchAllAdmins();
      setAdminsList(list);
      await appendAudit(
        'adicionar_admin',
        'admin',
        newAdminForm.uid.trim(),
        `Concedido papel ${ROLE_LABEL[newAdminForm.role]} para ${newAdminForm.email.trim()}.`
      );
      setNewAdminForm({ uid: '', email: '', displayName: '', role: 'operacoes' });
      onNotify('Administrador cadastrado.');
    } catch {
      onNotify('Apenas o Administrador geral pode gerenciar administradores.');
    } finally {
      setSaving(false);
    }
  };

  const handleQrFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      onNotify('Envie uma imagem de QR Code com até 3 MB.');
      return;
    }

    void (async () => {
      try {
        await saveLocalCoverImage('platform', 'platform_pix_qr', file, file.name);
        const nextUrl = URL.createObjectURL(file);
        if (localQrUrlRef.current) URL.revokeObjectURL(localQrUrlRef.current);
        localQrUrlRef.current = nextUrl;
        setLocalQrPreview(nextUrl);

        if (user) {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Falha ao ler imagem.'));
            reader.readAsDataURL(file);
          });
          const token = await user.getIdToken();
          const resp = await fetch('/api/admin/upload-pix-qr', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ dataUrl }),
          });
          const body = (await resp.json().catch(() => ({}))) as { url?: string; error?: string };
          if (resp.ok && body.url) {
            const nextFinance = { ...finance, pixQrCodeUrl: body.url };
            setFinance(nextFinance);
            await savePlatformFinanceConfig(nextFinance);
            onFinanceConfigUpdated(nextFinance);
            onNotify('QR Code enviado com URL HTTPS pública e salvo para todos os compradores.');
            return;
          }
        }

        onNotify(
          'Prévia salva só neste navegador. Para exibir a todos os visitantes, informe também uma URL HTTPS pública no campo ao lado.'
        );
      } catch {
        onNotify('Erro ao salvar imagem do QR Code.');
      }
    })();
  };

  // --- DEDICATED LOGIN / UNAUTHORIZED GATE ---
  if (!authReady || checkingAdmin) {
    return (
      <div className="min-h-screen bg-paper text-ink flex items-center justify-center p-6">
        <p className="text-sm text-ink-muted">Verificando permissões administrativas...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-paper text-ink flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-md bg-surface border border-hairline rounded-2xl p-8 space-y-6 shadow-sm text-center">
          <div className="w-16 h-16 rounded-full bg-accent-soft text-accent flex items-center justify-center mx-auto">
            <Shield className="w-8 h-8" />
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-ink-muted uppercase tracking-wider">
              Área restrita
            </p>
            <h1 className="font-serif text-3xl font-semibold text-ink">
              Login Administrativo
            </h1>
            <p className="text-sm text-ink-muted leading-relaxed">
              Painel exclusivo da administração de <strong>Lorito's Publish</strong>. Separado da vitrine e da área de autores.
            </p>
          </div>
          <div className="space-y-3 pt-2">
            <button
              type="button"
              onClick={() => void onRequestSignIn()}
              className="w-full py-3 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
            >
              Entrar com conta Google autorizada
            </button>
            <button
              type="button"
              onClick={onExitAdmin}
              className="w-full py-2.5 text-sm font-medium border border-hairline rounded-lg hover:bg-paper cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" />
              Voltar para a Loja
            </button>
          </div>
          <p className="text-[11px] text-ink-muted">
            Por segurança, nenhuma senha fixa ou credencial pública é utilizada.
          </p>
        </div>
      </div>
    );
  }

  if (!adminProfile || !adminProfile.active) {
    const canBootstrap =
      !adminProfile &&
      isOwnerEmail(user.email) &&
      user.emailVerified;

    return (
      <div className="min-h-screen bg-paper text-ink flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-md bg-surface border border-hairline rounded-2xl p-8 space-y-5 shadow-sm text-center">
          <div className="w-16 h-16 rounded-full bg-subtle text-danger flex items-center justify-center mx-auto">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <h1 className="font-serif text-2xl font-semibold text-ink">
            {canBootstrap
              ? 'Preparar primeiro administrador'
              : adminProfile && !adminProfile.active
                ? 'Acesso administrativo desativado'
                : 'Acesso não autorizado'}
          </h1>
          <p className="text-sm text-ink-muted leading-relaxed">
            {canBootstrap
              ? `Sua conta verificada (${user.email}) pode ativar o perfil de Administrador geral da plataforma.`
              : `A conta ${user.email} não possui permissão ativa para acessar o painel administrativo.`}
          </p>
          <div className="space-y-2.5 pt-2">
            {canBootstrap && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleBootstrap()}
                className="w-full py-3 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Ativando...' : 'Ativar administrador principal'}
              </button>
            )}
            <button
              type="button"
              onClick={onExitAdmin}
              className="w-full py-2.5 text-sm font-medium border border-hairline rounded-lg hover:bg-paper cursor-pointer"
            >
              Voltar para a Loja
            </button>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="w-full py-2 text-xs text-ink-muted hover:text-ink cursor-pointer"
            >
              Sair da conta
            </button>
          </div>
        </div>
      </div>
    );
  }

  const pendingClubCount = clubSubs.filter((s) => s.status === 'aguardando_pagamento').length;

  const handleApproveClubSub = async (sub: ClubSubscriptionRecord) => {
    setSaving(true);
    try {
      const base = Math.max(Date.now(), Number(sub.expiresAtMs) || 0);
      const nextExpires = base + 30 * 24 * 60 * 60 * 1000;
      await updateClubSubscriptionAdmin(sub.userId, 'ativo', nextExpires);
      setClubSubs((prev) =>
        prev.map((item) =>
          item.userId === sub.userId
            ? { ...item, status: 'ativo', expiresAtMs: nextExpires }
            : item
        )
      );
      await appendAudit(
        'aprovar_assinatura',
        'clubSubscription',
        sub.userId,
        `Assinatura mensal liberada por 30 dias (${sub.bank === 'wise' ? 'Wise Brasil' : 'Nubank'}): ${sub.userEmail}.`
      );
      onNotify(`Assinatura de ${sub.userName} ativada por 30 dias!`);
    } catch {
      onNotify('Não foi possível liberar esta assinatura agora.');
    } finally {
      setSaving(false);
    }
  };

  const handleSuspendClubSub = async (sub: ClubSubscriptionRecord) => {
    setSaving(true);
    try {
      await updateClubSubscriptionAdmin(sub.userId, 'suspenso', 0);
      setClubSubs((prev) =>
        prev.map((item) =>
          item.userId === sub.userId ? { ...item, status: 'suspenso', expiresAtMs: 0 } : item
        )
      );
      await appendAudit(
        'suspender_assinatura',
        'clubSubscription',
        sub.userId,
        `Assinatura mensal suspensa: ${sub.userEmail}.`
      );
      onNotify(`Assinatura de ${sub.userName} suspensa.`);
    } catch {
      onNotify('Não foi possível suspender esta assinatura agora.');
    } finally {
      setSaving(false);
    }
  };

  const visibleTabs: Array<{ id: AdminTab; label: string }> = [
    { id: 'dashboard', label: 'Visão geral' },
    { id: 'pedidos', label: `Pedidos (${metrics.pendingCount})` },
    { id: 'assinaturas', label: `Assinaturas (${pendingClubCount})` },
    { id: 'financeiro', label: 'Financeiro & Pix' },
    { id: 'livros', label: 'Livros & Categorias' },
    { id: 'suporte', label: `Suporte (${metrics.openTickets})` },
    ...(adminProfile.role === 'super_admin'
      ? [{ id: 'admins' as const, label: 'Administradores' }]
      : []),
    { id: 'logs', label: 'Atividades' },
  ];

  const qrDisplayUrl = localQrPreview || finance.pixQrCodeUrl;

  return (
    <div className="min-h-screen bg-paper text-ink flex flex-col">
      {/* Dedicated Admin Header */}
      <header className="sticky top-0 z-40 bg-surface border-b border-hairline">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-lg overflow-hidden bg-[#0A0F1C] ring-1 ring-accent/30 shrink-0">
              <img
                src="/assets/aistudio/loritos_publish_icon.png"
                alt="Lorito's Publish"
                className="w-full h-full object-cover"
              />
            </span>
            <div className="min-w-0">
              <p className="font-serif text-base font-semibold text-ink truncate">
                Painel Administrativo · Lorito's Publish
              </p>
              <p className="text-[11px] text-ink-muted truncate">
                {ROLE_LABEL[adminProfile.role]} · {user.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenStudio && (
              <button
                type="button"
                onClick={onOpenStudio}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Estúdio / Criar livro
              </button>
            )}
            <button
              type="button"
              onClick={onExitAdmin}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-hairline rounded-lg hover:bg-paper cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Voltar ao site
            </button>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-hairline rounded-lg hover:bg-paper cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sair
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-5 sm:px-8 py-8 space-y-8">
        {/* Tabs */}
        <nav aria-label="Menu administrativo" className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-hairline">
          {visibleTabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id
                  ? 'bg-accent text-on-accent'
                  : 'bg-surface border border-hairline text-ink-muted hover:text-ink'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {loadingData && (
          <p className="text-xs text-ink-muted">Atualizando dados reais do banco...</p>
        )}

        {/* TAB 1: DASHBOARD */}
        {tab === 'dashboard' && (
          <div className="space-y-8">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
              {[
                { label: 'Leitores / compradores únicos', value: String(metrics.buyersCount) },
                { label: 'Autores com livros', value: String(metrics.authorsCount) },
                { label: 'Livros publicados', value: String(metrics.publishedBooks) },
                { label: 'Livros em rascunho', value: String(metrics.draftBooks) },
                { label: 'Total de pedidos', value: String(metrics.totalOrders) },
                { label: 'Aguardando pagamento', value: String(metrics.pendingCount) },
                { label: 'Pedidos pagos / concluídos', value: String(metrics.paidCount) },
                { label: 'Pedidos cancelados', value: String(metrics.canceledCount) },
                { label: 'Faturamento confirmado', value: formatCurrencyBRL(metrics.grossRevenue) },
                {
                  label: `Comissão plataforma (${finance.commissionPercent}%)`,
                  value: formatCurrencyBRL(metrics.commissionAmount),
                },
                { label: 'Valores disponíveis', value: formatCurrencyBRL(metrics.availableBalance) },
                { label: 'Valores pendentes', value: formatCurrencyBRL(metrics.pendingAmount) },
                { label: 'Repasses / estornos concluídos', value: formatCurrencyBRL(metrics.completedPayouts) },
                { label: 'Páginas lidas registradas', value: String(metrics.totalPagesRead) },
                { label: 'Minutos ouvidos', value: String(metrics.totalAudioMin) },
                { label: 'Chamados de suporte abertos', value: String(metrics.openTickets) },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="bg-surface border border-hairline rounded-xl p-5 space-y-1"
                >
                  <p className="text-xs text-ink-muted">{kpi.label}</p>
                  <p className="font-mono text-xl sm:text-2xl font-semibold tabular-nums text-ink">
                    {kpi.value}
                  </p>
                </div>
              ))}
            </div>

            <div className="bg-surface border border-hairline rounded-xl p-6 text-xs text-ink-muted leading-relaxed">
              Todos os indicadores acima são calculados diretamente sobre os registros reais gravados no banco de dados. Nenhum valor é simulado ou demonstrativo.
            </div>
          </div>
        )}

        {/* TAB: ASSINATURAS MENSAIS (Nubank / Wise) */}
        {tab === 'assinaturas' && (
          <section className="bg-surface border border-hairline rounded-xl overflow-hidden">
            <div className="p-6 border-b border-hairline">
              <h2 className="font-serif text-xl font-semibold text-ink">
                Assinaturas mensais ({clubSubs.length})
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Confira o depósito de R$ 10,40 na sua Nubank ou Wise Brasil antes de clicar em &quot;Confirmar pago e liberar 30 dias&quot;.
              </p>
            </div>
            {clubSubs.length === 0 ? (
              <div className="p-10 text-center text-sm text-ink-muted">
                Nenhuma solicitação de assinatura registrada ainda.
              </div>
            ) : (
              <div className="divide-y divide-hairline">
                {clubSubs.map((sub) => {
                  const isActiveNow = sub.status === 'ativo' && Number(sub.expiresAtMs) > Date.now();
                  return (
                    <div
                      key={sub.userId}
                      className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 text-sm"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-ink">{sub.userName}</p>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                              isActiveNow
                                ? 'bg-emerald-100 text-emerald-800'
                                : sub.status === 'aguardando_pagamento'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-red-100 text-red-800'
                            }`}
                          >
                            {isActiveNow
                              ? 'Ativa'
                              : sub.status === 'aguardando_pagamento'
                                ? 'Aguardando confirmação'
                                : 'Vencida / suspensa'}
                          </span>
                          <span className="text-[11px] font-medium text-ink-muted">
                            {sub.bank === 'wise' ? 'Wise Brasil' : 'Nubank'} · {formatCurrencyBRL(sub.amountBrl)}
                          </span>
                        </div>
                        <p className="text-xs text-ink-muted">{sub.userEmail}</p>
                        {sub.note && (
                          <p className="text-xs text-ink/90 bg-paper border border-hairline rounded px-2.5 py-1 inline-block">
                            Obs.: {sub.note}
                          </p>
                        )}
                        {isActiveNow && (
                          <p className="text-[11px] text-emerald-700 font-medium">
                            Válida até {new Date(sub.expiresAtMs).toLocaleDateString('pt-BR')}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleApproveClubSub(sub)}
                          className="px-3.5 py-2 text-xs font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover disabled:opacity-60 cursor-pointer whitespace-nowrap"
                        >
                          {isActiveNow ? 'Renovar +30 dias' : 'Confirmar pago e liberar 30 dias'}
                        </button>
                        {sub.status !== 'suspenso' && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleSuspendClubSub(sub)}
                            className="px-3 py-2 text-xs font-medium border border-hairline rounded-lg hover:bg-paper disabled:opacity-60 cursor-pointer whitespace-nowrap"
                          >
                            Suspender
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: PEDIDOS */}
        {tab === 'pedidos' && (
          <section className="bg-surface border border-hairline rounded-xl overflow-hidden">
            <div className="p-6 border-b border-hairline flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="font-serif text-xl font-semibold text-ink">
                  Todos os pedidos ({filteredOrders.length})
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Confirme como pago apenas após validar o comprovante real do Pix ou plataforma de pagamento.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Buscar por livro, comprador ou ID"
                  className="px-3 py-1.5 text-xs bg-paper border border-hairline rounded-lg w-56"
                />
                <select
                  value={orderFilter}
                  onChange={(e) => setOrderFilter(e.target.value as 'todos' | OrderStatus)}
                  className="px-3 py-1.5 text-xs bg-paper border border-hairline rounded-lg"
                >
                  <option value="todos">Todos os status</option>
                  <option value="aguardando_pagamento">Aguardando pagamento</option>
                  <option value="pago">Pago</option>
                  <option value="enviado">Enviado / Liberado</option>
                  <option value="cancelado">Cancelado</option>
                </select>
              </div>
            </div>

            {filteredOrders.length === 0 ? (
              <div className="p-10 text-center text-sm text-ink-muted">
                Nenhum pedido encontrado com esse filtro.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-paper border-b border-hairline text-xs text-ink-muted">
                      <th className="py-3 px-5">Obra / Formato</th>
                      <th className="py-3 px-4">Comprador</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Valor</th>
                      <th className="py-3 px-5 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {filteredOrders.map((ord) => (
                      <tr key={ord.id}>
                        <td className="py-3.5 px-5">
                          <p className="font-medium text-ink">{ord.bookTitle}</p>
                          <p className="text-xs text-ink-muted font-mono">
                            {FORMAT_LABEL[ord.format]} · {ord.id}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-xs">
                          <p className="font-medium text-ink">{ord.buyerName}</p>
                          <p className="text-ink-muted">{ord.buyerContact}</p>
                        </td>
                        <td className="py-3.5 px-4 text-xs font-medium text-ink">
                          {ORDER_STATUS_LABEL[ord.status]}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                          {formatCurrencyBRL(ord.totalAmount)}
                        </td>
                        <td className="py-3.5 px-5 text-right whitespace-nowrap space-x-2">
                          {ord.status === 'aguardando_pagamento' && (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleConfirmOrderPaid(ord)}
                              className="px-2.5 py-1 text-xs font-medium bg-accent text-on-accent rounded-md hover:bg-accent-hover cursor-pointer"
                            >
                              Confirmar pago e liberar
                            </button>
                          )}
                          {ord.status !== 'cancelado' && (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleAdminOrderStatus(ord, 'cancelado')}
                              className="px-2.5 py-1 text-xs border border-hairline rounded-md hover:bg-paper cursor-pointer"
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
        )}

        {/* TAB 3: FINANCEIRO & PIX */}
        {tab === 'financeiro' && (
          <div className="space-y-8">
            <section className="bg-surface border border-hairline rounded-xl p-6 sm:p-8 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="font-serif text-2xl font-semibold text-ink">
                    Configuração Pix Nubank e dados bancários oficiais
                  </h2>
                  <p className="text-xs text-ink-muted mt-1">
                    Os pedidos nunca são marcados como pagos apenas por abrir o link ou visualizar o QR Code.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveFinance()}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover disabled:opacity-60 cursor-pointer self-start"
                >
                  <Check className="w-4 h-4" />
                  {saving ? 'Salvando...' : 'Salvar configurações'}
                </button>
              </div>

              <div className="grid lg:grid-cols-[1fr_280px] gap-6">
                <div className="grid sm:grid-cols-2 gap-4">
                  <label className="sm:col-span-2 block space-y-1">
                    <span className="text-xs font-medium text-ink">Link oficial de cobrança Pix Nubank</span>
                    <div className="flex gap-2">
                      <input
                        type="url"
                        value={finance.pixOfficialLink}
                        onChange={(e) => setFinance({ ...finance, pixOfficialLink: e.target.value })}
                        className="flex-1 px-3 py-2 text-xs font-mono bg-paper border border-hairline rounded-lg"
                      />
                      {finance.pixOfficialLink && (
                        <a
                          href={finance.pixOfficialLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium border border-hairline rounded-lg hover:bg-paper whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Testar
                        </a>
                      )}
                    </div>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-ink">Chave Pix completa (opcional)</span>
                    <input
                      type="text"
                      value={finance.pixKey}
                      onChange={(e) => setFinance({ ...finance, pixKey: e.target.value })}
                      placeholder="Informe a chave completa validada"
                      className="w-full px-3 py-2 text-xs font-mono bg-paper border border-hairline rounded-lg"
                    />
                  </label>

                  <label className="flex items-end pb-2 gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={finance.pixKeyValidated}
                      onChange={(e) => setFinance({ ...finance, pixKeyValidated: e.target.checked })}
                      className="accent-accent"
                    />
                    <span>Chave Pix completa validada (libera botão copiar)</span>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-ink">Favorecido Pix</span>
                    <input
                      type="text"
                      value={finance.pixReceiverName}
                      onChange={(e) => setFinance({ ...finance, pixReceiverName: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-paper border border-hairline rounded-lg"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-ink">Comissão da plataforma (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={finance.commissionPercent}
                      onChange={(e) =>
                        setFinance({ ...finance, commissionPercent: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-paper border border-hairline rounded-lg"
                    />
                  </label>

                  <label className="sm:col-span-2 block space-y-1">
                    <span className="text-xs font-medium text-ink">URL HTTPS da imagem do QR Code Pix (para todos os clientes)</span>
                    <input
                      type="url"
                      value={finance.pixQrCodeUrl}
                      onChange={(e) => setFinance({ ...finance, pixQrCodeUrl: e.target.value })}
                      placeholder="https://.../qrcode-pix.png"
                      className="w-full px-3 py-2 text-xs font-mono bg-paper border border-hairline rounded-lg"
                    />
                  </label>

                  <label className="sm:col-span-2 block space-y-1">
                    <span className="text-xs font-medium text-ink">Orientações ao comprador</span>
                    <textarea
                      rows={2}
                      value={finance.pixInstructions}
                      onChange={(e) => setFinance({ ...finance, pixInstructions: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-paper border border-hairline rounded-lg"
                    />
                  </label>

                  {/* Bank Details */}
                  <div className="sm:col-span-2 grid sm:grid-cols-2 gap-4 pt-3 border-t border-hairline">
                    <div className="p-4 rounded-xl bg-paper border border-hairline space-y-2 text-xs">
                      <p className="font-semibold text-ink">Conta Nubank</p>
                      <input
                        type="text"
                        value={finance.nubankInstitution}
                        onChange={(e) => setFinance({ ...finance, nubankInstitution: e.target.value })}
                        placeholder="Instituição"
                        className="w-full px-2.5 py-1.5 bg-surface border border-hairline rounded"
                      />
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={finance.nubankBankCode}
                          onChange={(e) => setFinance({ ...finance, nubankBankCode: e.target.value })}
                          placeholder="Banco"
                          className="px-2 py-1.5 font-mono bg-surface border border-hairline rounded"
                        />
                        <input
                          type="text"
                          value={finance.nubankAgency}
                          onChange={(e) => setFinance({ ...finance, nubankAgency: e.target.value })}
                          placeholder="Agência"
                          className="px-2 py-1.5 font-mono bg-surface border border-hairline rounded"
                        />
                        <input
                          type="text"
                          value={finance.nubankAccount}
                          onChange={(e) => setFinance({ ...finance, nubankAccount: e.target.value })}
                          placeholder="Conta"
                          className="px-2 py-1.5 font-mono bg-surface border border-hairline rounded"
                        />
                      </div>
                    </div>

                    <div className="p-4 rounded-xl bg-paper border border-hairline space-y-2 text-xs">
                      <p className="font-semibold text-ink">Wise Brasil</p>
                      <input
                        type="text"
                        value={finance.wiseReceiverName}
                        onChange={(e) => setFinance({ ...finance, wiseReceiverName: e.target.value })}
                        placeholder="Titular / favorecido"
                        className="w-full px-2.5 py-1.5 bg-surface border border-hairline rounded"
                      />
                      <textarea
                        rows={2}
                        value={finance.wiseNotes}
                        onChange={(e) => setFinance({ ...finance, wiseNotes: e.target.value })}
                        placeholder="Observações da conta Wise"
                        className="w-full px-2.5 py-1.5 bg-surface border border-hairline rounded"
                      />
                    </div>
                  </div>

                  {/* Support contacts */}
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-ink">E-mail oficial de suporte</span>
                    <input
                      type="email"
                      value={finance.supportContactEmail}
                      onChange={(e) => setFinance({ ...finance, supportContactEmail: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-paper border border-hairline rounded-lg"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-ink">WhatsApp oficial de suporte</span>
                    <input
                      type="text"
                      value={finance.supportContactWhatsapp}
                      onChange={(e) =>
                        setFinance({ ...finance, supportContactWhatsapp: e.target.value })
                      }
                      placeholder="+55 ..."
                      className="w-full px-3 py-2 text-sm bg-paper border border-hairline rounded-lg"
                    />
                  </label>
                </div>

                {/* QR Code Upload & Preview */}
                <div className="p-5 rounded-xl bg-paper border border-hairline flex flex-col items-center justify-between gap-4 text-center">
                  <p className="text-xs font-semibold text-ink">Imagem oficial do QR Code Pix</p>
                  {qrDisplayUrl ? (
                    <img
                      src={qrDisplayUrl}
                      alt="QR Code Pix Nubank"
                      className="w-48 h-48 object-contain rounded-lg bg-white p-2 border border-hairline"
                    />
                  ) : (
                    <div className="w-48 h-48 rounded-lg border border-dashed border-hairline bg-surface flex flex-col items-center justify-center p-4 text-xs text-ink-muted gap-2">
                      <QrCode className="w-8 h-8 opacity-40" />
                      <span>Nenhum QR Code enviado ainda. Suba a imagem original enviada pelo proprietário.</span>
                    </div>
                  )}
                  <div className="w-full space-y-2">
                    <label className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-surface border border-hairline rounded-lg hover:bg-subtle cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      Subir QR Code original
                      <input type="file" accept="image/*" className="hidden" onChange={handleQrFileUpload} />
                    </label>
                    {localQrPreview && !finance.pixQrCodeUrl.trim() && (
                      <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5 leading-snug">
                        Visível apenas neste navegador. Preencha uma URL HTTPS pública para todos os compradores verem.
                      </p>
                    )}
                    {localQrPreview && (
                      <button
                        type="button"
                        onClick={() => {
                          void deleteLocalCoverImage('platform', 'platform_pix_qr')
                            .then(() => {
                              if (localQrUrlRef.current) {
                                URL.revokeObjectURL(localQrUrlRef.current);
                                localQrUrlRef.current = '';
                              }
                              setLocalQrPreview('');
                              onNotify('QR Code local removido.');
                            })
                            .catch(() => onNotify('Não foi possível remover o QR Code local.'));
                        }}
                        className="text-xs text-danger hover:underline cursor-pointer"
                      >
                        Remover QR Code local
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* Repasses / Reembolsos / Estornos */}
            <section className="bg-surface border border-hairline rounded-xl p-6 sm:p-8 space-y-6">
              <div>
                <h2 className="font-serif text-xl font-semibold text-ink">
                  Repasses, saques, reembolsos e estornos
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Controle manual de movimentações reais (nenhuma transferência é simulada).
                </p>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-paper p-4 rounded-xl border border-hairline">
                <select
                  value={newPayout.type}
                  onChange={(e) => setNewPayout({ ...newPayout, type: e.target.value as PayoutType })}
                  className="px-3 py-2 text-xs bg-surface border border-hairline rounded-lg"
                >
                  <option value="repasse_autor">Repasse ao autor</option>
                  <option value="saque">Saque</option>
                  <option value="reembolso">Reembolso</option>
                  <option value="estorno">Estorno</option>
                </select>
                <input
                  type="text"
                  value={newPayout.recipientName}
                  onChange={(e) => setNewPayout({ ...newPayout, recipientName: e.target.value })}
                  placeholder="Nome do destinatário"
                  className="px-3 py-2 text-xs bg-surface border border-hairline rounded-lg"
                />
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={newPayout.amount}
                  onChange={(e) => setNewPayout({ ...newPayout, amount: e.target.value })}
                  placeholder="Valor (R$)"
                  className="px-3 py-2 text-xs font-mono bg-surface border border-hairline rounded-lg"
                />
                <input
                  type="text"
                  value={newPayout.reference}
                  onChange={(e) => setNewPayout({ ...newPayout, reference: e.target.value })}
                  placeholder="Comprovante / ID Pix"
                  className="px-3 py-2 text-xs font-mono bg-surface border border-hairline rounded-lg"
                />
                <input
                  type="text"
                  value={newPayout.orderId}
                  onChange={(e) => setNewPayout({ ...newPayout, orderId: e.target.value })}
                  placeholder="ID pedido (opcional)"
                  className="px-3 py-2 text-xs font-mono bg-surface border border-hairline rounded-lg"
                />
                <input
                  type="text"
                  value={newPayout.notes}
                  onChange={(e) => setNewPayout({ ...newPayout, notes: e.target.value })}
                  placeholder="Observações"
                  className="sm:col-span-2 px-3 py-2 text-xs bg-surface border border-hairline rounded-lg"
                />
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleCreatePayout()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Registrar
                </button>
              </div>

              {payouts.length === 0 ? (
                <p className="text-sm text-ink-muted text-center py-6">
                  Nenhum lançamento de repasse, saque, reembolso ou estorno registrado.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-hairline text-xs text-ink-muted">
                        <th className="py-2.5 px-3">Tipo</th>
                        <th className="py-2.5 px-3">Destinatário</th>
                        <th className="py-2.5 px-3">Referência</th>
                        <th className="py-2.5 px-3 text-right">Valor</th>
                        <th className="py-2.5 px-3 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {payouts.map((p) => (
                        <tr key={p.id}>
                          <td className="py-3 px-3 text-xs font-medium">{PAYOUT_TYPE_LABEL[p.type]}</td>
                          <td className="py-3 px-3 text-xs">{p.recipientName}</td>
                          <td className="py-3 px-3 text-xs font-mono text-ink-muted">{p.reference || '—'}</td>
                          <td className="py-3 px-3 text-xs font-mono tabular-nums text-right">
                            {formatCurrencyBRL(p.amount)}
                          </td>
                          <td className="py-3 px-3 text-right">
                            <select
                              value={p.status}
                              onChange={(e) => {
                                const st = e.target.value as PayoutStatus;
                                void updatePayoutStatus(p.id, st)
                                  .then(() => {
                                    setPayouts((prev) =>
                                      prev.map((x) => (x.id === p.id ? { ...x, status: st } : x))
                                    );
                                    void appendAudit(
                                      'atualizar_repasse',
                                      'payout',
                                      p.id,
                                      `Status alterado para ${PAYOUT_STATUS_LABEL[st]}.`
                                    );
                                    onNotify('Status do lançamento atualizado.');
                                  })
                                  .catch(() => onNotify('Erro ao atualizar status do lançamento.'));
                              }}
                              className="px-2 py-1 text-xs bg-paper border border-hairline rounded"
                            >
                              <option value="pendente">Pendente</option>
                              <option value="processando">Em processamento</option>
                              <option value="concluido">Concluído</option>
                              <option value="cancelado">Cancelado</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 4: LIVROS & CATEGORIAS */}
        {tab === 'livros' && (
          <div className="space-y-8">
            <section className="bg-surface border border-hairline rounded-xl overflow-hidden">
              <div className="p-6 border-b border-hairline">
                <h2 className="font-serif text-xl font-semibold text-ink">
                  Obras cadastradas ({books.length})
                </h2>
              </div>
              {books.length === 0 ? (
                <p className="p-8 text-sm text-ink-muted text-center">Nenhum livro encontrado no banco.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-paper border-b border-hairline text-xs text-ink-muted">
                        <th className="py-3 px-5">Título</th>
                        <th className="py-3 px-4">Autor</th>
                        <th className="py-3 px-4">Categoria</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-5 text-right">Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {books.map((bk) => (
                        <tr key={bk.id}>
                          <td className="py-3 px-5 font-medium text-ink">{bk.title}</td>
                          <td className="py-3 px-4 text-xs text-ink-muted">{bk.authorName}</td>
                          <td className="py-3 px-4 text-xs text-ink-muted">{bk.category}</td>
                          <td className="py-3 px-4 text-xs font-medium">
                            {bk.status === 'publicado' ? 'Publicado' : 'Rascunho'}
                          </td>
                          <td className="py-3 px-5 text-right">
                            <button
                              type="button"
                              onClick={() => void handleToggleBookStatus(bk)}
                              className="px-2.5 py-1 text-xs border border-hairline rounded-md hover:bg-paper cursor-pointer"
                            >
                              {bk.status === 'publicado' ? 'Despublicar' : 'Publicar'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="bg-surface border border-hairline rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-serif text-xl font-semibold text-ink">Categorias do catálogo</h2>
                {categories.length === 0 && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      void (async () => {
                        setSaving(true);
                        try {
                          const created: CategoryItem[] = [];
                          for (const name of BOOK_CATEGORIES) {
                            const saved = await saveCategory(name, '', true);
                            created.push(saved);
                          }
                          setCategories(created);
                          onNotify('Categorias padrão carregadas.');
                        } catch {
                          onNotify('Erro ao carregar categorias padrão.');
                        } finally {
                          setSaving(false);
                        }
                      })();
                    }}
                    className="px-3.5 py-2 text-xs font-medium bg-paper border border-hairline text-ink rounded-lg hover:bg-subtle disabled:opacity-60 cursor-pointer"
                  >
                    Carregar categorias padrão
                  </button>
                )}
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="Nome da categoria"
                  className="px-3 py-2 text-sm bg-paper border border-hairline rounded-lg flex-1"
                />
                <input
                  type="text"
                  value={newCatDesc}
                  onChange={(e) => setNewCatDesc(e.target.value)}
                  placeholder="Descrição curta"
                  className="px-3 py-2 text-sm bg-paper border border-hairline rounded-lg flex-1"
                />
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleAddCategory()}
                  className="px-4 py-2 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
                >
                  Adicionar
                </button>
              </div>
              {categories.length === 0 ? (
                <div className="py-6 text-center space-y-3 border border-dashed border-hairline rounded-xl">
                  <p className="text-sm text-ink-muted">
                    Nenhuma categoria cadastrada ainda no banco de dados.
                  </p>
                  {onOpenStudio && (
                    <button
                      type="button"
                      onClick={onOpenStudio}
                      className="px-4 py-2 text-xs font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
                    >
                      Ir para o Estúdio e criar livro
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-hairline">
                  {categories.map((cat) => (
                    <div key={cat.id} className="py-3 flex items-center justify-between gap-4 text-sm">
                      <div>
                        <p className="font-medium text-ink">{cat.name}</p>
                        {cat.description && <p className="text-xs text-ink-muted">{cat.description}</p>}
                      </div>
                      <span className="text-xs text-ink-muted">
                        {cat.active ? 'Ativa' : 'Inativa'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 5: SUPORTE */}
        {tab === 'suporte' && (
          <section className="bg-surface border border-hairline rounded-xl p-6 space-y-5">
            <h2 className="font-serif text-xl font-semibold text-ink">
              Suporte, reclamações e solicitações ({tickets.length})
            </h2>
            {tickets.length === 0 ? (
              <p className="text-sm text-ink-muted text-center py-8">
                Nenhuma solicitação de suporte aberta até o momento.
              </p>
            ) : (
              <div className="space-y-4">
                {tickets.map((tk) => (
                  <div key={tk.id} className="p-4 rounded-xl bg-paper border border-hairline space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-ink text-sm">{tk.subject}</p>
                        <p className="text-xs text-ink-muted">
                          {tk.userName} ({tk.userEmail}){tk.orderId ? ` · Pedido ${tk.orderId}` : ''}
                        </p>
                      </div>
                      <span className="text-xs font-medium text-accent">
                        {TICKET_STATUS_LABEL[tk.status]}
                      </span>
                    </div>
                    <p className="text-sm text-ink/85 whitespace-pre-line">{tk.message}</p>
                    <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-hairline">
                      <input
                        type="text"
                        value={ticketNotes[tk.id] ?? tk.adminNote}
                        onChange={(e) =>
                          setTicketNotes((prev) => ({ ...prev, [tk.id]: e.target.value }))
                        }
                        placeholder="Nota ou resposta administrativa"
                        className="flex-1 px-3 py-1.5 text-xs bg-surface border border-hairline rounded-lg"
                      />
                      <select
                        value={tk.status}
                        onChange={(e) => {
                          const st = e.target.value as TicketStatus;
                          const note = ticketNotes[tk.id] ?? tk.adminNote;
                          void updateSupportTicket(tk.id, st, note)
                            .then(() => {
                              setTickets((prev) =>
                                prev.map((x) => (x.id === tk.id ? { ...x, status: st, adminNote: note } : x))
                              );
                              void appendAudit(
                                'atualizar_suporte',
                                'supportTicket',
                                tk.id,
                                `Chamado atualizado para ${TICKET_STATUS_LABEL[st]}.`
                              );
                              onNotify('Solicitação atualizada.');
                            })
                            .catch(() => onNotify('Erro ao atualizar solicitação de suporte.'));
                        }}
                        className="px-3 py-1.5 text-xs bg-surface border border-hairline rounded-lg"
                      >
                        <option value="aberto">Aberto</option>
                        <option value="em_analise">Em análise</option>
                        <option value="resolvido">Resolvido</option>
                        <option value="cancelado">Cancelado</option>
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 6: ADMINISTRADORES */}
        {tab === 'admins' && adminProfile.role === 'super_admin' && (
          <section className="bg-surface border border-hairline rounded-xl p-6 space-y-6">
            <div>
              <h2 className="font-serif text-xl font-semibold text-ink">Gerenciar administradores</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Informe o UID real do Firebase Authentication do novo administrador.
              </p>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 bg-paper p-4 rounded-xl border border-hairline">
              <input
                type="text"
                value={newAdminForm.uid}
                onChange={(e) => setNewAdminForm({ ...newAdminForm, uid: e.target.value })}
                placeholder="UID Firebase"
                className="px-3 py-2 text-xs font-mono bg-surface border border-hairline rounded-lg"
              />
              <input
                type="email"
                value={newAdminForm.email}
                onChange={(e) => setNewAdminForm({ ...newAdminForm, email: e.target.value })}
                placeholder="E-mail Google"
                className="px-3 py-2 text-xs bg-surface border border-hairline rounded-lg"
              />
              <input
                type="text"
                value={newAdminForm.displayName}
                onChange={(e) => setNewAdminForm({ ...newAdminForm, displayName: e.target.value })}
                placeholder="Nome"
                className="px-3 py-2 text-xs bg-surface border border-hairline rounded-lg"
              />
              <select
                value={newAdminForm.role}
                onChange={(e) =>
                  setNewAdminForm({ ...newAdminForm, role: e.target.value as AdminRole })
                }
                className="px-3 py-2 text-xs bg-surface border border-hairline rounded-lg"
              >
                <option value="operacoes">Operações</option>
                <option value="financeiro">Financeiro</option>
                <option value="super_admin">Administrador geral</option>
              </select>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleAddAdmin()}
                className="px-4 py-2 text-xs font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
              >
                Adicionar
              </button>
            </div>
            <div className="divide-y divide-hairline">
              {adminsList.map((adm) => (
                <div key={adm.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm">
                  <div>
                    <p className="font-medium text-ink">
                      {adm.displayName} · <span className="text-xs font-normal text-ink-muted">{adm.email}</span>
                    </p>
                    <p className="text-xs text-ink-muted font-mono">
                      {ROLE_LABEL[adm.role]} · UID {adm.id}
                    </p>
                  </div>
                  {adm.id !== user.uid && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextActive = !adm.active;
                        void saveAdminUser(
                          adm.id,
                          {
                            email: adm.email,
                            displayName: adm.displayName,
                            role: adm.role,
                            active: nextActive,
                          },
                          false
                        )
                          .then(() => {
                            setAdminsList((prev) =>
                              prev.map((a) => (a.id === adm.id ? { ...a, active: nextActive } : a))
                            );
                            void appendAudit(
                              nextActive ? 'reativar_admin' : 'bloquear_admin',
                              'admin',
                              adm.id,
                              `Conta ${adm.email} ${nextActive ? 'reativada' : 'bloqueada'}.`
                            );
                            onNotify(nextActive ? 'Administrador reativado.' : 'Administrador bloqueado.');
                          })
                          .catch(() => onNotify('Erro ao atualizar status do administrador.'));
                      }}
                      className="px-3 py-1 text-xs border border-hairline rounded-md hover:bg-paper cursor-pointer"
                    >
                      {adm.active ? 'Bloquear' : 'Reativar'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* TAB 7: LOGS */}
        {tab === 'logs' && (
          <section className="bg-surface border border-hairline rounded-xl overflow-hidden">
            <div className="p-6 border-b border-hairline">
              <h2 className="font-serif text-xl font-semibold text-ink">
                Registro de atividades administrativas ({logs.length})
              </h2>
            </div>
            {logs.length === 0 ? (
              <p className="p-8 text-sm text-ink-muted text-center">
                Nenhuma atividade registrada ainda.
              </p>
            ) : (
              <div className="divide-y divide-hairline">
                {logs.map((entry) => (
                  <div key={entry.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-semibold text-ink">
                        {entry.action} · <span className="font-normal text-ink-muted">{entry.targetType}</span>
                      </p>
                      <p className="text-ink-muted mt-0.5">{entry.details}</p>
                    </div>
                    <p className="font-mono text-ink-muted shrink-0">{entry.adminEmail}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
