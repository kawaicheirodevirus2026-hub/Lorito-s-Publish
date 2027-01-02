import { useEffect, useMemo, useRef, useState } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import {
  Book,
  BookReview,
  CartItem,
  Chapter,
  CLUB_SUBSCRIPTION_PRICE_BRL,
  ClubSubscriptionBank,
  ClubSubscriptionRecord,
  DEFAULT_PLATFORM_FINANCE,
  Entitlement,
  OWNER_EMAILS,
  Order,
  OrderFormat,
  OrderStatus,
  PlatformFinanceConfig,
  PlatformReview,
  ReadingLog,
  StorePrivate,
  StorePublic,
  countWords,
  createDefaultBook,
  createSafeId,
  extractAuthorDefaultsFromBook,
  isOwnerEmail,
  resolveAuthorDefaults,
  saveAuthorDefaults,
} from './types/publishing';
import {
  auth,
  completeRedirectSignIn,
  getAuthErrorMessage,
  signInWithGoogle,
  signOutUser,
} from './lib/firebase';
import { clearLocalDocumentBlobsForBook } from './lib/documentDb';
import { getLocalCoverImage } from './lib/coverDb';
import {
  deleteBookFileFromCloudinary,
  fetchFilesStorageStatus,
  uploadBookFileToCloudinary,
} from './lib/filesApi';
import {
  createBook,
  deleteBookReview,
  deleteBookWithChapters,
  deletePlatformReview,
  fetchAllBooksAdmin,
  fetchAllClubSubscriptionsAdmin,
  fetchAuthorReadingLogs,
  fetchBookReviews,
  fetchBuyerEntitlements,
  fetchBuyerOrders,
  fetchChaptersForBuyer,
  fetchChaptersForOwner,
  fetchMyBooks,
  fetchMyClubSubscription,
  fetchPlatformFinanceConfig,
  fetchPlatformReviews,
  fetchPublishedBooks,
  fetchSampleChapters,
  fetchSellerOrders,
  fetchStorePrivate,
  fetchStorePublic,
  importChaptersBatch,
  markOrderPaidAndGrantAccess,
  recordReadingLog,
  removeChapter,
  requestClubSubscription,
  saveBookReview,
  saveBookUpdate,
  saveChapter,
  savePlatformReview,
  saveStorePrivate,
  saveStorePublic,
  setBookStatus,
  updateOrderStatus,
} from './lib/firestoreService';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header } from './components/Header';
import { StorefrontView, SubscriptionStatusSnapshot } from './components/StorefrontView';
import { StudioView } from './components/StudioView';
import { CatalogView } from './components/CatalogView';
import { PaymentsView } from './components/PaymentsView';
import { AdminView } from './components/AdminView';
import { SupportModal } from './components/SupportModal';
import { DigitalReaderModal } from './components/DigitalReaderModal';
import { AudiobookPlayerModal } from './components/AudiobookPlayerModal';
import { AudiobookStudioView } from './components/AudiobookStudioView';
import { CartDrawer } from './components/CartDrawer';
import { PaletteSwitcher } from './components/PaletteSwitcher';
import {
  AuthView,
  AuthorsInfoView,
  HelpView,
  HomeView,
  HowToPublishView,
  PricingRoyaltiesView,
} from './components/PublicPages';
import { AuthorDashboardView, StripeSummarySnapshot } from './components/AuthorDashboardView';
import {
  applyPalette,
  getStoredPalette,
  isDarkPalette,
  PaletteId,
  SITE_PALETTES,
} from './lib/palettes';
import {
  BRAND_ICON_SRC,
  BRAND_NAME,
  BRAND_SIGNATURE,
  BRAND_SLOGAN,
} from './lib/assets';
import {
  AppRouteId,
  isAuthorRoute,
  navigateToRoute,
  parseRouteFromHash,
} from './lib/router';

function defaultStorePublic(ownerId: string): StorePublic {
  return {
    ownerId,
    storeName: "Minha Livraria Lorito's Publish",
    tagline: BRAND_SLOGAN,
    showPublicCheckout: false,
    paymentConfigured: false,
    pixEnabled: false,
    pixKey: '',
    pixReceiverName: '',
    pixCity: '',
    externalProvider: 'nenhum',
    externalCheckoutUrl: '',
    externalInstructions: '',
    printShippingNote: 'Envio sob demanda em 7 a 12 dias úteis.',
    printShippingFlatFee: 18,
  };
}

function defaultStorePrivate(ownerId: string, email = ''): StorePrivate {
  return {
    ownerId,
    contactEmail: email,
    gatewayNotes: '',
    royaltyPercent: 100,
    kenpRateBrl: 0.02,
    audioRatePerMinBrl: 0.03,
  };
}

function AppContent() {
  const [route, setRouteState] = useState<AppRouteId>(() => {
    const initial = parseRouteFromHash();
    return initial === 'admin' ? 'inicio' : initial;
  });
  const [adminMode, setAdminMode] = useState<boolean>(
    () => typeof window !== 'undefined' && parseRouteFromHash() === 'admin'
  );
  const [supportOpen, setSupportOpen] = useState(false);
  const [platformFinance, setPlatformFinance] = useState<PlatformFinanceConfig>(
    DEFAULT_PLATFORM_FINANCE
  );
  const [palette, setPalette] = useState<PaletteId>(() => getStoredPalette());
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const go = (next: AppRouteId) => {
    if (next === 'admin') {
      setAdminMode(true);
      navigateToRoute('admin');
      return;
    }
    setAdminMode(false);
    setRouteState(next);
    navigateToRoute(next);
  };

  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseRouteFromHash();
      if (parsed === 'admin') {
        setAdminMode(true);
      } else {
        setAdminMode(false);
        setRouteState(parsed);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    void fetchPlatformFinanceConfig()
      .then((cfg) => {
        if (cfg) {
          setPlatformFinance({
            ...DEFAULT_PLATFORM_FINANCE,
            ...cfg,
            supportContactEmail:
              cfg.supportContactEmail || DEFAULT_PLATFORM_FINANCE.supportContactEmail,
          });
        }
      })
      .catch(() => {
        // Usa configuração padrão oficial até o admin salvar customizações
      });
  }, []);

  useEffect(() => {
    applyPalette(palette);
  }, [palette]);

  const handleSelectPalette = (next: PaletteId) => {
    setPalette(next);
    applyPalette(next);
    const info = SITE_PALETTES.find((p) => p.id === next);
    if (info) notify(`Tema alterado para ${info.name}.`);
  };

  const handleToggleDarkLight = () => {
    handleSelectPalette(isDarkPalette(palette) ? 'lorito-claro' : 'lorito');
  };

  const [publishedBooks, setPublishedBooks] = useState<Book[]>([]);
  const [myBooks, setMyBooks] = useState<Book[]>([]);
  const coverAutoSyncDoneRef = useRef<Set<string>>(new Set());
  const [coverSyncBusy, setCoverSyncBusy] = useState(false);
  const [coverSyncMessage, setCoverSyncMessage] = useState<string>('');
  const [loadingPublic, setLoadingPublic] = useState(true);
  const [loadingMine, setLoadingMine] = useState(false);
  const [bookReviews, setBookReviews] = useState<BookReview[]>([]);
  const [platformReviews, setPlatformReviews] = useState<PlatformReview[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(true);

  const [activeBook, setActiveBook] = useState<Book | null>(null);
  const [activeChapters, setActiveChapters] = useState<Chapter[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  const [storePublic, setStorePublic] = useState<StorePublic | null>(null);
  const [storePrivate, setStorePrivate] = useState<StorePrivate | null>(null);
  const [sellerOrders, setSellerOrders] = useState<Order[]>([]);
  const [buyerOrders, setBuyerOrders] = useState<Order[]>([]);
  const [entitlements, setEntitlements] = useState<Entitlement[]>([]);
  const [stripePurchases, setStripePurchases] = useState<
    Array<{ bookId: string; hasEbook: boolean; hasAudiobook: boolean; hasPrint: boolean; orderId: string; paidAt: number }>
  >([]);
  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [subscriptionStatus, setSubscriptionStatus] = useState<SubscriptionStatusSnapshot | null>(null);
  const [clubSubscription, setClubSubscription] = useState<ClubSubscriptionRecord | null>(null);
  const [subscriptionCheckoutUrl, setSubscriptionCheckoutUrl] = useState('');
  const [subscriptionBusy, setSubscriptionBusy] = useState(false);
  const [stripeSummary, setStripeSummary] = useState<StripeSummarySnapshot | null>(null);
  const [activeClubSummary, setActiveClubSummary] = useState<{ count: number; revenueBrl: number }>({
    count: 0,
    revenueBrl: 0,
  });
  const [readingLogs, setReadingLogs] = useState<ReadingLog[]>([]);
  const [authorDefaultsVersion, setAuthorDefaultsVersion] = useState(0);
  const [storeConfigCache, setStoreConfigCache] = useState<Record<string, StorePublic | null>>({});

  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);

  const [readerState, setReaderState] = useState<{
    book: Book;
    chapters: Chapter[];
    initialChapterId?: string;
    isPreviewOnly?: boolean;
    canDownload?: boolean;
    canDownloadEbook?: boolean;
    canListenFullAudio?: boolean;
  } | null>(null);

  const [audioState, setAudioState] = useState<{
    book: Book;
    chapters: Chapter[];
    initialChapterId?: string;
    isPreviewOnly?: boolean;
    canDownload?: boolean;
    canDownloadEbook?: boolean;
    canListenFullAudio?: boolean;
  } | null>(null);

  const [ebookDownloadBusy, setEbookDownloadBusy] = useState(false);

  const [toast, setToast] = useState<string | null>(null);

  const notify = (msg: string, durationMs = 5000) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, durationMs);
  };

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Load public catalog and reader reviews
  const refreshPublished = async () => {
    setLoadingPublic(true);
    setLoadingReviews(true);
    try {
      const [list, bReviews, pReviews] = await Promise.allSettled([
        fetchPublishedBooks(),
        fetchBookReviews(200),
        fetchPlatformReviews(120),
      ]);
      if (list.status === 'fulfilled') {
        setPublishedBooks(list.value);
      } else {
        notify('Não foi possível carregar os livros publicados agora.');
      }
      if (bReviews.status === 'fulfilled') setBookReviews(bReviews.value);
      if (pReviews.status === 'fulfilled') setPlatformReviews(pReviews.value);
    } finally {
      setLoadingPublic(false);
      setLoadingReviews(false);
    }
  };

  useEffect(() => {
    void refreshPublished();
    void completeRedirectSignIn().then((res) => {
      if (res.signedIn) {
        notify('Sessão iniciada com sucesso.');
      } else if (res.error) {
        console.error('[auth-redirect]', res.error);
        notify(getAuthErrorMessage(res.error), 9000);
      }
    });
    if (
      window.location.pathname.replace(/\/+$/, '') === '/avaliar' ||
      window.location.hash === '#avaliar-plataforma'
    ) {
      window.setTimeout(() => {
        document
          .getElementById('avaliar-plataforma')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 350);
    }
  }, []);

  const currentUserDisplayName = useMemo(() => {
    if (!user) return 'Leitor';
    if (user.displayName?.trim()) return user.displayName.trim();
    if (user.email) return user.email.split('@')[0];
    return 'Leitor';
  }, [user]);

  const handleSaveBookReview = async (input: {
    bookId: string;
    bookTitle: string;
    rating: number;
    comment: string;
  }) => {
    if (!user) {
      await handleSignIn();
      return;
    }
    const saved = await saveBookReview({
      userId: user.uid,
      userName: currentUserDisplayName,
      bookId: input.bookId,
      bookTitle: input.bookTitle,
      rating: input.rating,
      comment: input.comment,
    });
    setBookReviews((prev) => {
      const without = prev.filter((r) => r.id !== saved.id);
      return [saved, ...without];
    });
    notify('Avaliação do livro salva com sucesso!');
  };

  const handleDeleteBookReview = async (reviewId: string) => {
    if (!user) return;
    await deleteBookReview(reviewId);
    setBookReviews((prev) => prev.filter((r) => r.id !== reviewId));
    notify('Avaliação removida.');
  };

  const handleSavePlatformReview = async (input: { rating: number; comment: string }) => {
    if (!user) {
      await handleSignIn();
      return;
    }
    const saved = await savePlatformReview({
      userId: user.uid,
      userName: currentUserDisplayName,
      rating: input.rating,
      comment: input.comment,
    });
    setPlatformReviews((prev) => {
      const without = prev.filter((r) => r.id !== saved.id);
      return [saved, ...without];
    });
    notify('Obrigado por avaliar a plataforma!');
  };

  const handleDeletePlatformReview = async (targetUserId: string) => {
    if (!user) return;
    await deletePlatformReview(targetUserId);
    setPlatformReviews((prev) => prev.filter((r) => r.userId !== targetUserId));
    notify('Avaliação removida.');
  };

  const isCreator = Boolean(user && isOwnerEmail(user.email));

  const mergedEntitlements = useMemo<Entitlement[]>(() => {
    const map = new Map<string, Entitlement>();
    for (const e of entitlements) {
      map.set(e.bookId, e);
    }
    if (user) {
      for (const sp of stripePurchases) {
        const prev = map.get(sp.bookId);
        map.set(sp.bookId, {
          id: prev?.id || `stripe_${user.uid}_${sp.bookId}`,
          buyerId: user.uid,
          sellerId: prev?.sellerId || '',
          bookId: sp.bookId,
          bookTitle: prev?.bookTitle || '',
          orderId: sp.orderId || prev?.orderId || '',
          hasEbook: Boolean(prev?.hasEbook || sp.hasEbook),
          hasAudiobook: Boolean(prev?.hasAudiobook || sp.hasAudiobook),
          hasPrint: Boolean(prev?.hasPrint || sp.hasPrint),
        });
      }
      if (subscriptionStatus?.active) {
        for (const pubBook of publishedBooks) {
          const prev = map.get(pubBook.id);
          map.set(pubBook.id, {
            id: prev?.id || `sub_${user.uid}_${pubBook.id}`,
            buyerId: user.uid,
            sellerId: prev?.sellerId || pubBook.ownerId,
            bookId: pubBook.id,
            bookTitle: prev?.bookTitle || pubBook.title,
            orderId: prev?.orderId || subscriptionStatus.subscriptionId || 'club_monthly',
            hasEbook: true,
            hasAudiobook: true,
            hasPrint: Boolean(prev?.hasPrint),
          });
        }
      }
    }
    return Array.from(map.values());
  }, [entitlements, stripePurchases, subscriptionStatus, publishedBooks, user?.uid]);

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/payments/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { stripeConfigured?: boolean; subscriptionPriceBrl?: number } | null) => {
        if (cancelled || !data) return;
        setStripeConfigured(Boolean(data.stripeConfigured));
        if (typeof data.subscriptionPriceBrl === 'number' && data.subscriptionPriceBrl > 0) {
          setSubscriptionStatus((prev) =>
            prev
              ? { ...prev, planPriceBrl: data.subscriptionPriceBrl || prev.planPriceBrl }
              : {
                  active: false,
                  status: 'none',
                  currentPeriodEnd: 0,
                  planPriceBrl: data.subscriptionPriceBrl || 10.4,
                  subscriptionId: '',
                }
          );
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setStripePurchases([]);
      setClubSubscription(null);
      setSubscriptionStatus((prev) =>
        prev ? { ...prev, active: false, status: 'none', currentPeriodEnd: 0, subscriptionId: '' } : null
      );
      setSubscriptionCheckoutUrl('');
      setStripeSummary(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const token = await user.getIdToken();
        const params = new URLSearchParams(window.location.search);
        const checkoutStatus = params.get('checkout');
        const sessionId = params.get('session_id');

        if ((checkoutStatus === 'sucesso' || checkoutStatus === 'assinatura') && sessionId) {
          const verifyResp = await fetch(
            `/api/payments/stripe/verify?sessionId=${encodeURIComponent(sessionId)}`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          const verifyData = (await verifyResp.json().catch(() => ({}))) as {
            paid?: boolean;
            status?: string;
          };
          if (!cancelled) {
            window.history.replaceState({}, '', window.location.pathname);
            if (verifyResp.ok && (verifyData.paid || verifyData.status === 'complete')) {
              notify(
                checkoutStatus === 'assinatura'
                  ? 'Assinatura ativada pela Stripe! Todo o catálogo digital foi liberado.'
                  : 'Pagamento confirmado pela Stripe! Seu acesso foi liberado.'
              );
            }
          }
        } else if (checkoutStatus === 'cancelado' && !cancelled) {
          window.history.replaceState({}, '', window.location.pathname);
          notify('Checkout cancelado. Seu pedido continua disponível.');
        }

        const [listResp, subResp, manualSub] = await Promise.all([
          fetch('/api/payments/stripe/my-purchases', {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch('/api/payments/subscription/status', {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetchMyClubSubscription(user.uid).catch(() => null),
        ]);
        if (!cancelled && listResp.ok) {
          const data = (await listResp.json().catch(() => ({}))) as {
            purchases?: typeof stripePurchases;
          };
          setStripePurchases(Array.isArray(data.purchases) ? data.purchases : []);
        }
        if (!cancelled) {
          setClubSubscription(manualSub);
        }
        const manualActive = Boolean(
          manualSub &&
            manualSub.status === 'ativo' &&
            Number(manualSub.expiresAtMs) > Date.now()
        );
        if (!cancelled && subResp.ok) {
          const subData = (await subResp.json().catch(() => null)) as SubscriptionStatusSnapshot | null;
          if (manualActive && manualSub) {
            setSubscriptionStatus({
              active: true,
              status: 'active',
              currentPeriodEnd: Number(manualSub.expiresAtMs) || 0,
              planPriceBrl: CLUB_SUBSCRIPTION_PRICE_BRL,
              subscriptionId: `club_${user.uid}`,
            });
          } else if (subData) {
            setSubscriptionStatus(subData);
          }
        } else if (!cancelled && manualActive && manualSub) {
          setSubscriptionStatus({
            active: true,
            status: 'active',
            currentPeriodEnd: Number(manualSub.expiresAtMs) || 0,
            planPriceBrl: CLUB_SUBSCRIPTION_PRICE_BRL,
            subscriptionId: `club_${user.uid}`,
          });
        }
        if (!cancelled && isOwnerEmail(user.email)) {
          const [sumResp, allClubSubs] = await Promise.all([
            fetch('/api/payments/stripe/summary', {
              headers: { Authorization: `Bearer ${token}` },
            }).catch(() => null),
            fetchAllClubSubscriptionsAdmin().catch(() => []),
          ]);
          if (!cancelled && sumResp && sumResp.ok) {
            const sumData = (await sumResp.json().catch(() => null)) as StripeSummarySnapshot | null;
            if (sumData) setStripeSummary(sumData);
          }
          if (!cancelled) {
            const activeList = allClubSubs.filter(
              (s) => s.status === 'ativo' && Number(s.expiresAtMs) > Date.now()
            );
            setActiveClubSummary({
              count: activeList.length,
              revenueBrl: activeList.reduce((acc, s) => acc + (Number(s.amountBrl) || 0), 0),
            });
          }
        }
      } catch {
        // ignore transient sync error
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.uid]);

  const handleRequestClubSubscription = async (input: {
    bank: ClubSubscriptionBank;
    note: string;
  }) => {
    if (!user) {
      go('login');
      return;
    }
    try {
      const saved = await requestClubSubscription({
        userId: user.uid,
        userName: user.displayName || (user.email ? user.email.split('@')[0] : 'Leitor'),
        userEmail: user.email || '',
        bank: input.bank,
        note: input.note,
      });
      setClubSubscription(saved);
      notify(
        'Solicitação registrada! Assim que o pagamento for confirmado na Nubank ou Wise, seu acesso será liberado por 30 dias.',
        7000
      );
    } catch {
      notify('Não foi possível registrar o aviso agora. Tente novamente ou use o suporte.');
    }
  };

  const handleStartSubscription = async () => {
    if (!user) {
      go('login');
      return;
    }
    setSubscriptionBusy(true);
    try {
      const token = await user.getIdToken();
      const resp = await fetch('/api/payments/subscription/checkout', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      const data = (await resp.json().catch(() => ({}))) as {
        checkoutUrl?: string;
        error?: string;
      };
      if (!resp.ok || !data.checkoutUrl) {
        notify(data.error || 'Não foi possível iniciar a assinatura agora.');
        return;
      }
      setSubscriptionCheckoutUrl(data.checkoutUrl);
      notify('Link seguro da Stripe pronto! Clique em "Finalizar na Stripe".');
    } catch {
      notify('Falha de conexão ao preparar a assinatura.');
    } finally {
      setSubscriptionBusy(false);
    }
  };

  const handleManageSubscription = async () => {
    if (!user) return;
    setSubscriptionBusy(true);
    try {
      const token = await user.getIdToken();
      const resp = await fetch('/api/payments/subscription/portal', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await resp.json().catch(() => ({}))) as {
        portalUrl?: string;
        error?: string;
      };
      if (!resp.ok || !data.portalUrl) {
        notify(data.error || 'Não foi possível abrir o portal da assinatura.');
        return;
      }
      window.location.href = data.portalUrl;
    } catch {
      notify('Falha ao abrir o portal da assinatura.');
    } finally {
      setSubscriptionBusy(false);
    }
  };

  // Load user-owned books, store settings, orders, entitlements, and reading logs
  const refreshOwnerData = async (uid: string, email: string) => {
    const ownerAccount = isOwnerEmail(email);
    setLoadingMine(true);
    try {
      if (!ownerAccount) {
        const [bOrders, ents] = await Promise.all([
          fetchBuyerOrders(uid).catch(() => []),
          fetchBuyerEntitlements(uid).catch(() => []),
        ]);
        setMyBooks([]);
        setActiveBook(null);
        setActiveChapters([]);
        setStorePublic(null);
        setStorePrivate(null);
        setSellerOrders([]);
        setReadingLogs([]);
        setBuyerOrders(bOrders);
        setEntitlements(ents);
        return;
      }

      const [books, pub, priv, sOrders, bOrders, ents, logs] = await Promise.all([
        fetchAllBooksAdmin().catch(() => fetchMyBooks(uid)),
        fetchStorePublic(uid).catch(() => null),
        fetchStorePrivate(uid).catch(() => null),
        fetchSellerOrders(uid).catch(() => []),
        fetchBuyerOrders(uid).catch(() => []),
        fetchBuyerEntitlements(uid).catch(() => []),
        fetchAuthorReadingLogs(uid).catch(() => []),
      ]);
      setMyBooks(books);
      const publishedFromAll = books.filter((b) => b.status === 'publicado');
      if (publishedFromAll.length > 0) {
        setPublishedBooks((prev) => {
          const map = new Map<string, Book>();
          for (const item of prev) map.set(item.id, item);
          for (const item of publishedFromAll) map.set(item.id, item);
          return Array.from(map.values());
        });
      }
      setStorePublic(pub ?? defaultStorePublic(uid));
      setStorePrivate(
        priv
          ? {
              ...priv,
              kenpRateBrl: priv.kenpRateBrl ?? 0.02,
              audioRatePerMinBrl: priv.audioRatePerMinBrl ?? 0.03,
            }
          : defaultStorePrivate(uid, email)
      );
      setSellerOrders(sOrders);
      setBuyerOrders(bOrders);
      setEntitlements(ents);
      setReadingLogs(logs);
      if (pub) {
        setStoreConfigCache((prev) => ({ ...prev, [uid]: pub }));
      }

      // Migrate any covers still stored only in this browser's IndexedDB to Cloudinary + Firestore
      void syncLocalCoversToCloud(books, uid, email, false);
    } catch {
      notify('Não foi possível carregar todos os seus dados do Firebase.');
    } finally {
      setLoadingMine(false);
    }
  };

  const syncLocalCoversToCloud = async (
    booksList: Book[],
    uid: string,
    email: string,
    manual: boolean
  ) => {
    setCoverSyncBusy(true);
    try {
      const storage = await fetchFilesStorageStatus();
      if (!storage.cloudinaryConfigured) {
        if (manual) {
          setCoverSyncMessage(
            'Cloudinary não está configurado neste servidor. Adicione CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY e CLOUDINARY_API_SECRET.'
          );
        }
        return;
      }
      const isOwner = isOwnerEmail(email);
      let foundLocal = 0;
      let syncedCount = 0;
      let failedCount = 0;
      let lastError = '';

      for (const book of booksList) {
        if (!isOwner && book.ownerId !== uid) continue;
        const slots: Array<{
          slot: 'front' | 'back' | 'digital';
          key: 'imageUrl' | 'backImageUrl' | 'digitalImageUrl';
        }> = [
          { slot: 'front', key: 'imageUrl' },
          { slot: 'back', key: 'backImageUrl' },
          { slot: 'digital', key: 'digitalImageUrl' },
        ];
        let nextBook: Book | null = null;

        for (const { slot, key } of slots) {
          if ((book.cover[key] || '').trim()) continue;
          const syncId = `${book.id}__${slot}`;
          if (!manual && coverAutoSyncDoneRef.current.has(syncId)) continue;
          coverAutoSyncDoneRef.current.add(syncId);

          const rec = await getLocalCoverImage(book.id, slot).catch(() => null);
          if (!rec?.blob) continue;
          foundLocal += 1;

          const rawMime = (rec.mimeType || rec.blob.type || 'image/png').toLowerCase().split(';')[0];
          const mime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
          if (mime !== 'image/jpeg' && mime !== 'image/png' && mime !== 'image/webp') {
            failedCount += 1;
            lastError = `Formato não suportado (${mime}). Use PNG, JPG ou WEBP.`;
            continue;
          }

          try {
            const uploaded = await uploadBookFileToCloudinary({
              bookId: book.id,
              bookOwnerId: book.ownerId,
              docId: `cover_${slot}`,
              fileName: rec.fileName || `${slot}.png`,
              mimeType: mime,
              kind: 'cover',
              blob: rec.blob,
            });
            if (!uploaded.uploaded?.secureUrl) {
              failedCount += 1;
              lastError = 'Upload não retornou URL pública.';
              continue;
            }

            const base: Book = nextBook ?? book;
            nextBook = {
              ...base,
              cover: {
                ...base.cover,
                [key]: uploaded.uploaded.secureUrl,
              },
            };
            syncedCount += 1;
          } catch (err) {
            failedCount += 1;
            lastError = err instanceof Error ? err.message : 'Falha no envio para o Cloudinary.';
          }
        }

        if (nextBook) {
          const saved = nextBook;
          try {
            await saveBookUpdate(saved);
            setMyBooks((prev) => prev.map((b) => (b.id === saved.id ? saved : b)));
            if (saved.status === 'publicado') {
              setPublishedBooks((prev) => prev.map((b) => (b.id === saved.id ? saved : b)));
            }
            setActiveBook((prev) => (prev && prev.id === saved.id ? saved : prev));
          } catch (err) {
            failedCount += 1;
            lastError = err instanceof Error ? err.message : 'Erro ao salvar URL da capa no banco.';
          }
        }
      }

      if (syncedCount > 0 && failedCount === 0) {
        const msg = `${syncedCount} capa${syncedCount > 1 ? 's' : ''} enviada${syncedCount > 1 ? 's' : ''} para a nuvem — agora aparecem em loritosdigital.online.`;
        setCoverSyncMessage('');
        notify(msg, 7000);
      } else if (failedCount > 0) {
        const msg = `Erro ao enviar ${failedCount} capa(s): ${lastError}`;
        setCoverSyncMessage(msg);
        notify(msg, 9000);
      } else if (manual && foundLocal === 0) {
        setCoverSyncMessage(
          'Nenhuma capa local foi encontrada neste navegador. Abra o livro em Estúdio → 5. Capa e Editora e envie a imagem novamente.'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro desconhecido.';
      setCoverSyncMessage(`Erro ao sincronizar capas: ${msg}`);
      if (manual) notify(`Erro ao sincronizar capas: ${msg}`, 8000);
    } finally {
      setCoverSyncBusy(false);
    }
  };

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setMyBooks([]);
      setActiveBook(null);
      setActiveChapters([]);
      setStorePublic(null);
      setStorePrivate(null);
      setSellerOrders([]);
      setBuyerOrders([]);
      setEntitlements([]);
      setReadingLogs([]);
      return;
    }
    void refreshOwnerData(user.uid, user.email || '');
  }, [authReady, user?.uid]);

  const storefrontBooks = useMemo(() => publishedBooks, [publishedBooks]);

  const handleSignIn = async () => {
    try {
      const res = await signInWithGoogle();
      if (res.redirected) {
        return;
      }
      notify('Sessão iniciada com sucesso.');
      if (route === 'login' || route === 'cadastro') {
        go('inicio');
      }
    } catch (err) {
      console.error('[auth-signin]', err);
      notify(getAuthErrorMessage(err), 9000);
    }
  };

  const handleCreateNewBook = async () => {
    if (!user) {
      await handleSignIn();
      return;
    }
    if (!isCreator) {
      notify('Apenas o proprietário da plataforma pode criar novos livros.');
      return;
    }
    const authorDefaults = resolveAuthorDefaults(user.uid, user.displayName || '', myBooks);
    const newBook = createDefaultBook(user.uid, authorDefaults);
    const firstChapter: Chapter = {
      id: createSafeId('ch'),
      bookId: newBook.id,
      ownerId: user.uid,
      title: 'Capítulo 1 — Abertura',
      type: 'capitulo',
      orderIndex: 0,
      content:
        'Comece a escrever seu livro aqui.\n\nVocê pode dividir o texto em parágrafos, adicionar citações com "> " e depois exportar o miolo pronto para gráfica ou publicar como eBook e audiolivro.',
      wordCount: 34,
      isSample: true,
      audioUrl: '',
      audioDurationSec: 0,
      audioSourceType: 'sintese',
    };
    newBook.wordCount = firstChapter.wordCount;
    newBook.chapterCount = 1;

    setIsSaving(true);
    try {
      try {
        await createBook(newBook, [firstChapter]);
      } catch (firstErr) {
        const firstRaw = firstErr instanceof Error ? firstErr.message : '';
        if (firstRaw.includes('permission-denied') || firstRaw.includes('Missing or insufficient permissions')) {
          await user.getIdToken(true);
          await createBook(newBook, [firstChapter]);
        } else {
          throw firstErr;
        }
      }
      setMyBooks((prev) => [newBook, ...prev]);
      setActiveBook(newBook);
      setActiveChapters([firstChapter]);
      setRouteState('autor-editor');
      navigateToRoute('autor-editor');
      notify('Novo livro criado no Estúdio.');
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      let stage = 'livro';
      let accountInfo = '';
      if (raw.includes('/chapters')) stage = 'capítulos';
      try {
        const parsed = JSON.parse(raw) as {
          error?: string;
          path?: string;
          authInfo?: { userId?: string; email?: string; emailVerified?: boolean };
        };
        if (parsed.authInfo?.email) {
          const errDetail = parsed.error ? `, erro: ${parsed.error.slice(0, 80)}` : '';
          accountInfo = ` (${parsed.authInfo.email}, verificado: ${parsed.authInfo.emailVerified ? 'sim' : 'não'}, local: ${parsed.path || stage}${errDetail})`;
        }
      } catch {
        // non-JSON error
      }
      if (raw.includes('Quota exceeded')) {
        notify('Limite diário gratuito do banco de dados atingido. Tente novamente amanhã.', 9000);
      } else if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
        notify(`Permissão negada ao salvar ${stage}${accountInfo}. Saia e entre novamente ou verifique o e-mail autorizado.`, 10000);
      } else {
        notify('Erro ao criar novo livro. Verifique sua conexão.', 7000);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleEditBook = async (book: Book) => {
    if (!user) return;
    try {
      const chs = await fetchChaptersForOwner(book.id, book.ownerId);
      setActiveBook(book);
      setActiveChapters(chs);
      setRouteState('autor-editor');
      navigateToRoute('autor-editor');
    } catch {
      notify('Não foi possível abrir os capítulos deste livro.');
    }
  };

  const handleSaveBook = async (nextBook: Book, nextChapters: Chapter[]): Promise<boolean> => {
    setIsSaving(true);
    try {
      const normalizedChapters = nextChapters.map((ch) => ({
        ...ch,
        wordCount: countWords(ch.content),
      }));
      const syncedBook: Book = {
        ...nextBook,
        chapterCount: normalizedChapters.length,
        wordCount: normalizedChapters.reduce((sum, ch) => sum + ch.wordCount, 0),
      };
      await saveBookUpdate(syncedBook);
      const prevById = new Map<string, Chapter>();
      if (activeBook?.id === syncedBook.id) {
        for (const prev of activeChapters) prevById.set(prev.id, prev);
      }
      const changedChapters = normalizedChapters.filter((ch) => {
        const prev = prevById.get(ch.id);
        if (!prev) return true;
        return (
          prev.title !== ch.title ||
          prev.type !== ch.type ||
          prev.orderIndex !== ch.orderIndex ||
          prev.content !== ch.content ||
          Boolean(prev.isSample) !== Boolean(ch.isSample) ||
          (prev.audioUrl || '') !== (ch.audioUrl || '') ||
          (prev.audioDurationSec || 0) !== (ch.audioDurationSec || 0) ||
          (prev.audioSourceType || 'nenhum') !== (ch.audioSourceType || 'nenhum') ||
          (prev.titleColor || '') !== (ch.titleColor || '') ||
          (prev.headingKind || '') !== (ch.headingKind || '')
        );
      });
      const BATCH_SIZE = 6;
      for (let i = 0; i < changedChapters.length; i += BATCH_SIZE) {
        const chunk = changedChapters.slice(i, i + BATCH_SIZE);
        await Promise.all(
          chunk.map(async (ch) => {
            try {
              await saveChapter(ch, false);
            } catch (err) {
              const msg = err instanceof Error ? err.message : '';
              if (/not-found|no document to update/i.test(msg)) {
                await saveChapter(ch, true);
              } else {
                throw err;
              }
            }
          })
        );
      }
      setActiveBook(syncedBook);
      setActiveChapters(normalizedChapters);
      setMyBooks((prev) => prev.map((b) => (b.id === syncedBook.id ? syncedBook : b)));
      if (syncedBook.status === 'publicado') {
        setPublishedBooks((prev) => prev.map((b) => (b.id === syncedBook.id ? syncedBook : b)));
      }
      if (user) {
        const extracted = extractAuthorDefaultsFromBook(syncedBook);
        if (extracted.authorName && extracted.authorName.toLowerCase() !== 'autor independente') {
          saveAuthorDefaults(user.uid, extracted);
          setAuthorDefaultsVersion((v) => v + 1);
        }
      }
      const now = new Date();
      setLastSavedAt(
        `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
      );
      notify('Alterações salvas com sucesso.');
      return true;
    } catch (err) {
      const detail = err instanceof Error ? err.message : '';
      notify(detail ? `Erro ao salvar alterações: ${detail}` : 'Erro ao salvar alterações no banco.');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddChapter = async (ch: Chapter) => {
    try {
      const normalized = { ...ch, wordCount: countWords(ch.content) };
      await saveChapter(normalized, true);
      const nextList = [...activeChapters, normalized].sort((a, b) => a.orderIndex - b.orderIndex);
      setActiveChapters(nextList);
      if (activeBook) {
        const updated: Book = {
          ...activeBook,
          chapterCount: nextList.length,
          wordCount: nextList.reduce((sum, item) => sum + countWords(item.content), 0),
        };
        setActiveBook(updated);
        setMyBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
        if (updated.status === 'publicado') {
          setPublishedBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
        }
        await saveBookUpdate(updated);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : '';
      notify(
        detail
          ? `Erro ao adicionar capítulo: ${detail}`
          : 'Erro ao adicionar capítulo. Verifique sua conexão e permissões.'
      );
    }
  };

  const handleUpdateChapter = async (ch: Chapter) => {
    try {
      const normalized = { ...ch, wordCount: countWords(ch.content) };
      await saveChapter(normalized, false);
      const nextList = activeChapters
        .map((c) => (c.id === normalized.id ? normalized : c))
        .sort((a, b) => a.orderIndex - b.orderIndex);
      setActiveChapters(nextList);
      if (activeBook) {
        const updated: Book = {
          ...activeBook,
          chapterCount: nextList.length,
          wordCount: nextList.reduce((sum, item) => sum + countWords(item.content), 0),
        };
        setActiveBook(updated);
        setMyBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
        if (updated.status === 'publicado') {
          setPublishedBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
        }
        await saveBookUpdate(updated);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : '';
      notify(detail ? `Erro ao salvar capítulo: ${detail}` : 'Erro ao salvar capítulo. Tente novamente.');
    }
  };

  const handleDeleteChapter = async (chapterId: string) => {
    if (!activeBook) return;
    try {
      await removeChapter(activeBook.id, chapterId);
      const remaining = activeChapters.filter((c) => c.id !== chapterId);
      setActiveChapters(remaining);

      // Remove dangling chapter audio metadata reference if present
      const prevAudioMeta = activeBook.audiobookInfo?.chapterAudioMeta || {};
      const nextAudioMeta = { ...prevAudioMeta };
      const hadAudioMeta = Boolean(nextAudioMeta[chapterId]);
      if (hadAudioMeta) {
        const deletedMeta = nextAudioMeta[chapterId];
        delete nextAudioMeta[chapterId];
        if (deletedMeta?.publicId) {
          void deleteBookFileFromCloudinary({
            publicId: deletedMeta.publicId,
            resourceType: 'video',
            bookOwnerId: activeBook.ownerId,
          }).catch(() => {});
        }
      }

      const updated: Book = {
        ...activeBook,
        chapterCount: remaining.length,
        wordCount: remaining.reduce((sum, c) => sum + countWords(c.content), 0),
        ...(hadAudioMeta
          ? {
              audiobookInfo: {
                ...activeBook.audiobookInfo,
                chapterAudioMeta: nextAudioMeta,
                chaptersCompleted: Object.keys(nextAudioMeta).length,
                hasUploadedAudio:
                  Object.keys(nextAudioMeta).length > 0 ||
                  remaining.some((c) => Boolean(c.audioUrl)),
              },
            }
          : {}),
      };
      setActiveBook(updated);
      setMyBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      if (updated.status === 'publicado') {
        setPublishedBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      }
      await saveBookUpdate(updated);
      notify(
        remaining.length === 0
          ? 'Último capítulo excluído. Você já pode criar um novo capítulo ou importar outro arquivo.'
          : 'Capítulo excluído com sucesso.'
      );
    } catch (err) {
      notify(
        err instanceof Error
          ? `Erro ao remover capítulo: ${err.message}`
          : 'Erro ao remover capítulo. Tente novamente.'
      );
    }
  };

  const handleImportChapters = async (
    importedChapters: Chapter[],
    mode: 'replace' | 'append',
    updatedBook?: Book
  ): Promise<boolean> => {
    if (!activeBook) return false;
    setIsSaving(true);
    try {
      const baseIndex = mode === 'append' ? activeChapters.length : 0;
      const prepared = importedChapters.map((ch, idx) => ({
        ...ch,
        bookId: activeBook.id,
        ownerId: activeBook.ownerId,
        orderIndex: baseIndex + idx,
        wordCount: countWords(ch.content),
      }));
      const nextChapters =
        mode === 'replace'
          ? prepared
          : [...activeChapters, ...prepared].sort((a, b) => a.orderIndex - b.orderIndex);
      const nextBook: Book = {
        ...(updatedBook || activeBook),
        chapterCount: nextChapters.length,
        wordCount: nextChapters.reduce((sum, c) => sum + countWords(c.content), 0),
      };
      const idsToDelete = mode === 'replace' ? activeChapters.map((c) => c.id) : [];

      await importChaptersBatch(nextBook, prepared, idsToDelete);

      setActiveChapters(nextChapters);
      setActiveBook(nextBook);
      setMyBooks((prev) => prev.map((b) => (b.id === nextBook.id ? nextBook : b)));
      if (nextBook.status === 'publicado') {
        setPublishedBooks((prev) => prev.map((b) => (b.id === nextBook.id ? nextBook : b)));
      }
      const now = new Date();
      setLastSavedAt(
        `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
      );
      return true;
    } catch (err) {
      const detail = err instanceof Error ? err.message : '';
      notify(
        detail
          ? `Erro ao salvar capítulos do arquivo: ${detail}`
          : 'Erro ao importar os capítulos do arquivo. Tente novamente.'
      );
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleTogglePublishBook = async (book: Book, nextStatus: 'rascunho' | 'publicado') => {
    try {
      await setBookStatus(book.id, nextStatus);
      const updated: Book = { ...book, status: nextStatus, updatedAt: new Date().toISOString() };
      setMyBooks((prev) => [updated, ...prev.filter((b) => b.id !== book.id)]);
      if (activeBook?.id === book.id) setActiveBook(updated);
      setPublishedBooks((prev) => {
        if (nextStatus === 'publicado') {
          return [updated, ...prev.filter((b) => b.id !== book.id)];
        }
        return prev.filter((b) => b.id !== book.id);
      });
      await refreshPublished();
      notify(
        nextStatus === 'publicado'
          ? `"${book.title}" publicado na Loja online.`
          : `"${book.title}" voltou para rascunho.`
      );
    } catch {
      notify('Não foi possível alterar o status de publicação.');
    }
  };

  const handlePersistBookOnly = async (nextBook: Book): Promise<boolean> => {
    setIsSaving(true);
    try {
      await saveBookUpdate(nextBook);
      setActiveBook(nextBook);
      setMyBooks((prev) => prev.map((b) => (b.id === nextBook.id ? nextBook : b)));
      if (nextBook.status === 'publicado') {
        setPublishedBooks((prev) => prev.map((b) => (b.id === nextBook.id ? nextBook : b)));
      }
      if (user) {
        const extracted = extractAuthorDefaultsFromBook(nextBook);
        if (extracted.authorName && extracted.authorName.toLowerCase() !== 'autor independente') {
          saveAuthorDefaults(user.uid, extracted);
          setAuthorDefaultsVersion((v) => v + 1);
        }
      }
      const now = new Date();
      setLastSavedAt(
        `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
      );
      return true;
    } catch {
      notify('Erro ao salvar alterações no Firebase Firestore.');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteBook = async (book: Book) => {
    if (!user) return;
    if (book.ownerId !== user.uid && !isOwnerEmail(user.email)) {
      notify('Sem permissão para excluir livros de outro autor.');
      return;
    }
    try {
      // Clean up Cloudinary documents & generated PDFs (best-effort)
      const docs = Array.isArray(book.printSpec?.documents) ? book.printSpec.documents : [];
      for (const docItem of docs) {
        if (docItem.storage === 'cloudinary' && docItem.cloudinaryPublicId) {
          await deleteBookFileFromCloudinary({
            publicId: docItem.cloudinaryPublicId,
            resourceType: docItem.cloudinaryResourceType || 'raw',
            bookOwnerId: book.ownerId,
          }).catch(() => {});
        }
      }
      // Clean up Cloudinary audiobook MP3s (best-effort)
      const audioMeta = book.audiobookInfo?.chapterAudioMeta || {};
      for (const meta of Object.values(audioMeta)) {
        if (meta?.publicId) {
          await deleteBookFileFromCloudinary({
            publicId: meta.publicId,
            resourceType: 'video',
            bookOwnerId: book.ownerId,
          }).catch(() => {});
        }
      }
      // Clean up local IndexedDB copies for this book
      await clearLocalDocumentBlobsForBook(book.id).catch(() => {});

      const chs = await fetchChaptersForOwner(book.id, book.ownerId);
      await deleteBookWithChapters(book.id, chs);
      setMyBooks((prev) => prev.filter((b) => b.id !== book.id));
      if (activeBook?.id === book.id) {
        setActiveBook(null);
        setActiveChapters([]);
      }
      await refreshPublished();
      notify(`Livro "${book.title}" e seus arquivos associados foram excluídos.`);
    } catch {
      notify('Erro ao excluir livro. Verifique sua conexão e permissões.');
    }
  };

  const loadChaptersForModal = async (
    book: Book
  ): Promise<{
    chapters: Chapter[];
    previewOnly: boolean;
    canDownload: boolean;
    canDownloadEbook: boolean;
    canListenFullAudio: boolean;
  }> => {
    if (user && (user.uid === book.ownerId || isCreator)) {
      const chs = await fetchChaptersForOwner(book.id, book.ownerId);
      return {
        chapters: chs,
        previewOnly: false,
        canDownload: true,
        canDownloadEbook: true,
        canListenFullAudio: true,
      };
    }
    const ent = user ? mergedEntitlements.find((e) => e.bookId === book.id) : undefined;
    const hasEbook = Boolean(ent?.hasEbook);
    const hasAudio = Boolean(ent?.hasAudiobook);
    if (hasEbook || hasAudio) {
      const chs = await fetchChaptersForBuyer(book.id);
      return {
        chapters: chs,
        previewOnly: !hasEbook,
        canDownload: hasEbook,
        canDownloadEbook: hasEbook,
        canListenFullAudio: hasAudio,
      };
    }
    if (!book.allowSampleRead) {
      return {
        chapters: [],
        previewOnly: true,
        canDownload: false,
        canDownloadEbook: false,
        canListenFullAudio: false,
      };
    }
    const sampleChs = await fetchSampleChapters(book.id);
    return {
      chapters: sampleChs,
      previewOnly: true,
      canDownload: false,
      canDownloadEbook: false,
      canListenFullAudio: false,
    };
  };

  const handleOpenReader = async (book: Book, initialChapterId?: string) => {
    try {
      if (activeBook?.id === book.id && activeChapters.length > 0 && (user?.uid === book.ownerId || isCreator)) {
        setReaderState({
          book,
          chapters: activeChapters,
          initialChapterId,
          isPreviewOnly: false,
          canDownload: true,
          canDownloadEbook: true,
          canListenFullAudio: true,
        });
        return;
      }
      const { chapters, previewOnly, canDownload, canDownloadEbook, canListenFullAudio } =
        await loadChaptersForModal(book);
      if (previewOnly && !book.allowSampleRead) {
        notify('A prévia gratuita não está habilitada para este livro. Adquira a obra para ler.');
        return;
      }
      setReaderState({
        book,
        chapters,
        initialChapterId,
        isPreviewOnly: previewOnly,
        canDownload,
        canDownloadEbook,
        canListenFullAudio,
      });
    } catch {
      notify('Não foi possível carregar os capítulos para leitura.');
    }
  };

  const handleOpenAudioPlayer = async (book: Book, initialChapterId?: string) => {
    try {
      if (activeBook?.id === book.id && activeChapters.length > 0 && (user?.uid === book.ownerId || isCreator)) {
        setAudioState({
          book,
          chapters: activeChapters,
          initialChapterId,
          isPreviewOnly: false,
          canDownload: true,
          canDownloadEbook: true,
          canListenFullAudio: true,
        });
        return;
      }
      const { chapters, previewOnly, canDownload, canDownloadEbook, canListenFullAudio } =
        await loadChaptersForModal(book);
      if (!canListenFullAudio && !book.allowSampleRead) {
        notify('A prévia gratuita em áudio não está habilitada para este livro. Adquira a obra para ouvir.');
        return;
      }
      setAudioState({
        book,
        chapters,
        initialChapterId,
        isPreviewOnly: previewOnly,
        canDownload,
        canDownloadEbook,
        canListenFullAudio,
      });
    } catch {
      notify('Não foi possível carregar os capítulos para reprodução.');
    }
  };

  const handleDownloadPurchased = async (book: Book) => {
    if (!user) {
      await handleSignIn();
      return;
    }
    if (ebookDownloadBusy) return;
    setEbookDownloadBusy(true);
    try {
      const token = await user.getIdToken();
      const resp = await fetch(`/api/books/${encodeURIComponent(book.id)}/ebook`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) {
        let errMsg = 'Acesso não liberado para download deste eBook.';
        try {
          const data = (await resp.json()) as { error?: string };
          if (data?.error) errMsg = data.error;
        } catch {
          // keep default message
        }
        notify(errMsg);
        return;
      }
      const blob = await resp.blob();
      const disp = resp.headers.get('Content-Disposition') || '';
      const match = disp.match(/filename="([^"]+)"/i);
      const fallbackSlug =
        book.title
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-zA-Z0-9_-]+/g, '_')
          .replace(/^_+|_+$/g, '') || 'ebook';
      const filename = match?.[1] || `${fallbackSlug}.html`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify(`Download de "${book.title}" iniciado.`);
    } catch {
      notify('Erro ao baixar o eBook. Verifique sua conexão e tente novamente.');
    } finally {
      setEbookDownloadBusy(false);
    }
  };

  const handleLogReading = (
    book: Book,
    mode: 'leitura' | 'audio',
    pagesRead: number,
    minutesListened: number,
    isSample: boolean
  ) => {
    if (!user) return;
    if (pagesRead <= 0 && minutesListened <= 0) return;

    const payload = {
      readerId: user.uid,
      authorId: book.ownerId,
      bookId: book.id,
      bookTitle: book.title,
      mode,
      pagesRead,
      minutesListened,
      isSample,
    };

    void recordReadingLog(payload)
      .then(() => {
        if (book.ownerId === user.uid) {
          setReadingLogs((prev) => [
            {
              ...payload,
              id: createSafeId('rl'),
            },
            ...prev,
          ]);
        }
      })
      .catch(() => {
        // Telemetria não bloqueante para não interromper a leitura
      });
  };

  const handleAddToCart = async (book: Book, format: OrderFormat) => {
    const unitPrice =
      format === 'ebook'
        ? book.pricing.ebook
        : format === 'audiobook'
          ? book.pricing.audiobook
          : book.pricing.print;

    setCart((prev) => {
      const idx = prev.findIndex((i) => i.book.id === book.id && i.format === format);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [...prev, { book, format, quantity: 1, unitPrice }];
    });
    setCartOpen(true);

    if (!(book.ownerId in storeConfigCache)) {
      try {
        const cfg = await fetchStorePublic(book.ownerId);
        setStoreConfigCache((prev) => ({ ...prev, [book.ownerId]: cfg }));
      } catch {
        setStoreConfigCache((prev) => ({ ...prev, [book.ownerId]: null }));
      }
    }
  };

  const handleSaveStore = async (pub: StorePublic, priv: StorePrivate) => {
    setIsSaving(true);
    try {
      await Promise.all([saveStorePublic(pub), saveStorePrivate(priv)]);
      setStorePublic(pub);
      setStorePrivate(priv);
      setStoreConfigCache((prev) => ({ ...prev, [pub.ownerId]: pub }));
      notify('Configurações de pagamento salvas com sucesso.');
    } catch {
      notify('Erro ao salvar configurações de pagamento.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmPaidAndUnlock = async (order: Order) => {
    try {
      await markOrderPaidAndGrantAccess(order);
      setSellerOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, status: 'pago' } : o))
      );
      if (user && order.buyerId === user.uid) {
        const [ents, bOrders] = await Promise.all([
          fetchBuyerEntitlements(user.uid).catch(() => entitlements),
          fetchBuyerOrders(user.uid).catch(() => buyerOrders),
        ]);
        setEntitlements(ents);
        setBuyerOrders(bOrders);
      }
      notify(`Pagamento confirmado e acesso liberado para "${order.bookTitle}".`);
    } catch {
      notify('Erro ao confirmar pagamento e liberar o livro.');
    }
  };

  const handleUpdateOrder = async (orderId: string, status: OrderStatus) => {
    try {
      await updateOrderStatus(orderId, status);
      setSellerOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status } : o)));
      notify('Status do pedido atualizado.');
    } catch {
      notify('Erro ao atualizar pedido.');
    }
  };

  const totalCartItems = cart.reduce((sum, i) => sum + i.quantity, 0);

  if (adminMode) {
    return (
      <>
        <AdminView
          user={user}
          authReady={authReady}
          onRequestSignIn={handleSignIn}
          onSignOut={async () => {
            await signOutUser();
            notify('Sessão administrativa encerrada.');
          }}
          onExitAdmin={() => {
            go('inicio');
          }}
          onOpenStudio={() => {
            go('autor-livros');
          }}
          onFinanceConfigUpdated={(cfg) => setPlatformFinance(cfg)}
          onNotify={notify}
        />
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-5 z-50 px-4 py-3 text-sm font-medium bg-ink text-paper rounded-lg shadow-lg max-w-sm"
          >
            {toast}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-paper text-ink">
      <Header
        route={route}
        onNavigate={(next) => {
          if (isAuthorRoute(next) && user && !isCreator) {
            notify('Apenas o proprietário pode acessar o Painel do Autor e o Estúdio.');
            return;
          }
          go(next);
        }}
        user={user}
        isCreator={isCreator}
        isDarkTheme={isDarkPalette(palette)}
        onToggleTheme={handleToggleDarkLight}
        cartCount={totalCartItems}
        onOpenCart={() => setCartOpen(true)}
        onOpenReviews={() => {
          if (route !== 'inicio' && route !== 'livros' && route !== 'biblioteca') {
            go('inicio');
            window.setTimeout(() => {
              document
                .getElementById('avaliar-plataforma')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 120);
          } else {
            document
              .getElementById('avaliar-plataforma')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }}
        onPrimaryAction={() => {
          if (!user) {
            go('login');
          } else if (isCreator) {
            if (isAuthorRoute(route)) {
              void handleCreateNewBook();
            } else {
              go('autor-dashboard');
            }
          } else {
            go('biblioteca');
          }
        }}
      />

      <main className="flex-1">
        {isCreator && user && myBooks.some((b) => b.status === 'publicado' && !(b.cover.imageUrl || '').trim()) && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-3 text-amber-950">
            <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs sm:text-sm space-y-0.5">
                <p className="font-semibold">
                  {myBooks.filter((b) => b.status === 'publicado' && !(b.cover.imageUrl || '').trim()).length}{' '}
                  livro(s) publicado(s) ainda estão com a capa salva só neste navegador.
                </p>
                <p className="text-amber-800">
                  {coverSyncMessage ||
                    'Clique no botão ao lado para enviar as capas para a nuvem e exibi-las em loritosdigital.online.'}
                </p>
              </div>
              <button
                type="button"
                disabled={coverSyncBusy}
                onClick={() => void syncLocalCoversToCloud(myBooks, user.uid, user.email || '', true)}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-60 cursor-pointer shrink-0"
              >
                {coverSyncBusy ? 'Enviando capas...' : 'Sincronizar capas para a nuvem'}
              </button>
            </div>
          </div>
        )}
        {route === 'inicio' && (
          <HomeView
            publishedBooks={storefrontBooks}
            isLoadingBooks={loadingPublic}
            isSignedIn={Boolean(user)}
            isCreator={isCreator}
            bookReviews={bookReviews}
            platformReviews={platformReviews}
            isLoadingReviews={loadingReviews}
            currentUserId={user?.uid || null}
            currentUserName={currentUserDisplayName}
            onRequestSignIn={handleSignIn}
            onSavePlatformReview={handleSavePlatformReview}
            onDeletePlatformReview={handleDeletePlatformReview}
            onNavigate={go}
            onReadBook={(b) => void handleOpenReader(b)}
            onOpenSupport={() => setSupportOpen(true)}
          />
        )}

        {(route === 'livros' || route === 'biblioteca') && (
          <StorefrontView
            books={storefrontBooks}
            isLoading={loadingPublic}
            entitlements={mergedEntitlements}
            buyerOrders={buyerOrders}
            isSignedIn={Boolean(user)}
            isCreator={isCreator}
            initialTab={route === 'biblioteca' ? 'biblioteca' : 'vitrine'}
            stripeConfigured={stripeConfigured}
            subscriptionStatus={subscriptionStatus}
            subscriptionCheckoutUrl={subscriptionCheckoutUrl}
            subscriptionBusy={subscriptionBusy}
            platformFinance={platformFinance}
            clubSubscription={clubSubscription}
            bookReviews={bookReviews}
            platformReviews={platformReviews}
            isLoadingReviews={loadingReviews}
            currentUserId={user?.uid || null}
            currentUserName={currentUserDisplayName}
            onSaveBookReview={handleSaveBookReview}
            onDeleteBookReview={handleDeleteBookReview}
            onSavePlatformReview={handleSavePlatformReview}
            onDeletePlatformReview={handleDeletePlatformReview}
            onRequestSignIn={handleSignIn}
            onRequestClubSubscription={handleRequestClubSubscription}
            onStartSubscription={handleStartSubscription}
            onManageSubscription={handleManageSubscription}
            onOpenSupport={() => setSupportOpen(true)}
            onStartPublishing={() => {
              if (!user) {
                go('login');
                return;
              }
              if (!isCreator) return;
              go(activeBook ? 'autor-editor' : 'autor-dashboard');
            }}
            onReadSample={(b) => void handleOpenReader(b)}
            onListenSample={(b) => void handleOpenAudioPlayer(b)}
            onDownloadPurchased={(b) => void handleDownloadPurchased(b)}
            onAddToCart={(b, fmt) => void handleAddToCart(b, fmt)}
          />
        )}

        {route === 'autores' && <AuthorsInfoView onNavigate={go} />}
        {route === 'como-publicar' && <HowToPublishView onNavigate={go} />}
        {route === 'precos' && <PricingRoyaltiesView onNavigate={go} />}
        {route === 'ajuda' && (
          <HelpView onOpenSupport={() => setSupportOpen(true)} onNavigate={go} />
        )}

        {(route === 'login' || route === 'cadastro') && (
          <AuthView
            mode={route}
            onSwitchMode={(next) => go(next)}
            onGoogleSignIn={handleSignIn}
            onNavigate={go}
          />
        )}

        {isAuthorRoute(route) && !authReady && (
          <div className="max-w-3xl mx-auto px-6 py-24 text-center text-sm text-ink-muted">
            Carregando sua conta...
          </div>
        )}

        {isAuthorRoute(route) && authReady && !user && (
          <section className="max-w-xl mx-auto px-6 py-24 text-center space-y-5">
            <div className="w-24 h-24 rounded-2xl overflow-hidden mx-auto bg-[#0A0F1C] ring-1 ring-accent/30 shadow-lg">
              <img
                src={BRAND_ICON_SRC}
                alt={BRAND_NAME}
                className="w-full h-full object-cover"
              />
            </div>
            <p className="text-xs font-medium text-accent">Área do autor</p>
            <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-ink">
              Entre para criar e publicar seus livros
            </h1>
            <p className="text-sm sm:text-base text-ink-muted leading-relaxed">
              Conecte sua conta Google para salvar manuscritos na nuvem, exportar arquivos para editora física, publicar eBooks e audiolivros e acompanhar suas vendas.
            </p>
            <button
              type="button"
              onClick={() => void handleSignIn()}
              className="px-6 py-3 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
            >
              Entrar com Google
            </button>
          </section>
        )}

        {isAuthorRoute(route) && authReady && user && !isCreator && (
          <section className="max-w-xl mx-auto px-6 py-24 text-center space-y-5">
            <p className="text-xs font-medium text-accent">Acesso restrito</p>
            <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-ink">
              Área exclusiva do proprietário
            </h1>
            <p className="text-sm sm:text-base text-ink-muted leading-relaxed">
              Você está conectado como{' '}
              <strong className="text-ink font-semibold">{user.email || 'outra conta'}</strong>.
              Somente as contas autorizadas do proprietário ({OWNER_EMAILS.join(' ou ')}) podem criar, editar e publicar livros em {BRAND_NAME}.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  void signOutUser().then(() => handleSignIn());
                }}
                className="px-6 py-3 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover cursor-pointer"
              >
                Trocar de conta Google
              </button>
              <button
                type="button"
                onClick={() => go('livros')}
                className="px-6 py-3 text-sm font-medium bg-surface border border-hairline text-ink rounded-lg hover:bg-subtle cursor-pointer"
              >
                Voltar para a Loja
              </button>
            </div>
          </section>
        )}

        {route === 'autor-dashboard' && user && isCreator && (
          <AuthorDashboardView
            userName={user.displayName || 'Autor'}
            userEmail={user.email || ''}
            books={myBooks}
            orders={sellerOrders}
            readingLogs={readingLogs}
            storePrivate={storePrivate}
            stripeSummary={stripeSummary}
            activeClubSubsCount={activeClubSummary.count}
            activeClubRevenueBrl={activeClubSummary.revenueBrl}
            onNavigate={go}
            onCreateNewBook={() => void handleCreateNewBook()}
            onEditBook={(b) => void handleEditBook(b)}
            onReadBook={(b) => void handleOpenReader(b)}
            onToggleStatus={(b) =>
              void handleTogglePublishBook(b, b.status === 'publicado' ? 'rascunho' : 'publicado')
            }
            onOpenAdmin={() => go('admin')}
          />
        )}

        {route === 'autor-editor' && user && isCreator && activeBook && (
          <StudioView
            key={activeBook.id}
            book={activeBook}
            chapters={activeChapters}
            isSaving={isSaving}
            lastSavedAt={lastSavedAt}
            onChangeBook={setActiveBook}
            onSaveBook={handleSaveBook}
            onPersistBookOnly={handlePersistBookOnly}
            onAddChapter={handleAddChapter}
            onUpdateChapter={handleUpdateChapter}
            onDeleteChapter={handleDeleteChapter}
            onImportChapters={handleImportChapters}
            onTogglePublish={(st) => handleTogglePublishBook(activeBook, st)}
            onOpenReader={() => void handleOpenReader(activeBook)}
            onOpenAudioPlayer={(chId) => void handleOpenAudioPlayer(activeBook, chId)}
            onOpenAudiobookStudio={() => go('autor-audiolivros')}
            savedAuthorDefaults={
              authorDefaultsVersion >= 0
                ? resolveAuthorDefaults(user.uid, user.displayName || '', myBooks)
                : undefined
            }
            onSaveAuthorDefaults={(defaults) => {
              saveAuthorDefaults(user.uid, defaults);
              setAuthorDefaultsVersion((v) => v + 1);
            }}
            onNotify={notify}
          />
        )}

        {route === 'autor-editor' && user && isCreator && !activeBook && (
          <CatalogView
            books={myBooks}
            isLoading={loadingMine}
            onCreateNew={() => void handleCreateNewBook()}
            onEditBook={(b) => void handleEditBook(b)}
            onReadBook={(b) => void handleOpenReader(b)}
            onListenBook={(b) => void handleOpenAudioPlayer(b)}
            onToggleStatus={(b) =>
              handleTogglePublishBook(b, b.status === 'publicado' ? 'rascunho' : 'publicado')
            }
            onDeleteBook={handleDeleteBook}
          />
        )}

        {route === 'autor-livros' && user && isCreator && (
          <CatalogView
            books={myBooks}
            isLoading={loadingMine}
            onCreateNew={() => void handleCreateNewBook()}
            onEditBook={(b) => void handleEditBook(b)}
            onReadBook={(b) => void handleOpenReader(b)}
            onListenBook={(b) => void handleOpenAudioPlayer(b)}
            onToggleStatus={(b) =>
              handleTogglePublishBook(b, b.status === 'publicado' ? 'rascunho' : 'publicado')
            }
            onDeleteBook={handleDeleteBook}
          />
        )}

        {route === 'autor-audiolivros' && user && isCreator && (
          <AudiobookStudioView
            books={myBooks}
            initialBookId={activeBook?.id}
            onBookUpdated={(updated) => {
              setMyBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
              if (activeBook?.id === updated.id) setActiveBook(updated);
              setPublishedBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
            }}
            onPlayBook={(b, chId) => void handleOpenAudioPlayer(b, chId)}
            onNotify={notify}
          />
        )}

        {route === 'autor-pagamentos' && user && isCreator && storePublic && storePrivate && (
          <PaymentsView
            storePublic={storePublic}
            storePrivate={storePrivate}
            orders={sellerOrders}
            readingLogs={readingLogs}
            userEmail={user.email || ''}
            isSaving={isSaving}
            onSaveStore={handleSaveStore}
            onConfirmPaidAndUnlock={handleConfirmPaidAndUnlock}
            onUpdateOrderStatus={handleUpdateOrder}
            onSignOut={async () => {
              await signOutUser();
              go('inicio');
              notify('Você saiu da sua conta.');
            }}
          />
        )}
      </main>

      <footer className="border-t border-hairline bg-surface">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-12 space-y-10">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-8">
            <div className="space-y-3 sm:col-span-2 lg:col-span-1">
              <div className="inline-flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-lg overflow-hidden bg-[#0A0F1C] ring-1 ring-accent/30 shrink-0">
                  <img
                    src={BRAND_ICON_SRC}
                    alt={BRAND_NAME}
                    className="w-full h-full object-cover"
                  />
                </span>
                <p className="font-serif text-lg font-semibold text-ink whitespace-nowrap">
                  {BRAND_NAME}
                </p>
              </div>
              <p className="text-xs font-medium text-accent">{BRAND_SLOGAN}</p>
              <p className="text-xs text-ink-muted leading-relaxed">{BRAND_SIGNATURE}</p>
            </div>

            <div className="space-y-2.5 text-xs">
              <p className="font-semibold text-ink">Plataforma</p>
              <div className="flex flex-col items-start gap-2 text-ink-muted">
                <button type="button" onClick={() => go('inicio')} className="hover:text-ink cursor-pointer">Início</button>
                <button type="button" onClick={() => go('livros')} className="hover:text-ink cursor-pointer">Descobrir livros</button>
                <button type="button" onClick={() => go('autores')} className="hover:text-ink cursor-pointer">Para autores</button>
                <button type="button" onClick={() => go('como-publicar')} className="hover:text-ink cursor-pointer">Como publicar</button>
                <button type="button" onClick={() => go('precos')} className="hover:text-ink cursor-pointer">Preços e royalties</button>
                <button
                  type="button"
                  onClick={() => {
                    if (route !== 'inicio' && route !== 'livros' && route !== 'biblioteca') {
                      go('inicio');
                      window.setTimeout(() => {
                        document
                          .getElementById('avaliar-plataforma')
                          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }, 120);
                    } else {
                      document
                        .getElementById('avaliar-plataforma')
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }
                  }}
                  className="hover:text-ink cursor-pointer"
                >
                  Avaliar plataforma
                </button>
              </div>
            </div>

            <div className="space-y-2.5 text-xs">
              <p className="font-semibold text-ink">Ambientes</p>
              <div className="flex flex-col items-start gap-2 text-ink-muted">
                <button type="button" onClick={() => go('autor-dashboard')} className="hover:text-ink cursor-pointer">Painel do autor</button>
                <button type="button" onClick={() => go('biblioteca')} className="hover:text-ink cursor-pointer">Minha biblioteca</button>
                <button type="button" onClick={() => setCartOpen(true)} className="hover:text-ink cursor-pointer">Sacola ({totalCartItems})</button>
                <button type="button" onClick={() => go('admin')} className="hover:text-ink cursor-pointer">Administração</button>
              </div>
            </div>

            <div className="space-y-2.5 text-xs">
              <p className="font-semibold text-ink">Suporte e legal</p>
              <div className="flex flex-col items-start gap-2 text-ink-muted">
                <button type="button" onClick={() => go('ajuda')} className="hover:text-ink cursor-pointer">Central de ajuda</button>
                <button type="button" onClick={() => setSupportOpen(true)} className="hover:text-ink cursor-pointer">Falar com o suporte</button>
                <span className="text-ink-muted/80">LGPD · Privacidade e dados protegidos</span>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-hairline flex flex-col lg:flex-row items-center justify-between gap-4 text-xs text-ink-muted">
            <p>© {new Date().getFullYear()} {BRAND_NAME}. Todos os direitos reservados.</p>
            <PaletteSwitcher value={palette} onChange={handleSelectPalette} compact />
          </div>
        </div>
      </footer>

      <SupportModal
        open={supportOpen}
        user={user}
        contactEmail={platformFinance.supportContactEmail}
        contactWhatsapp={platformFinance.supportContactWhatsapp}
        onClose={() => setSupportOpen(false)}
        onRequestSignIn={handleSignIn}
        onNotify={notify}
      />

      <CartDrawer
        open={cartOpen}
        items={cart}
        user={user}
        storeConfigMap={storeConfigCache}
        platformFinance={platformFinance}
        onClose={() => setCartOpen(false)}
        onUpdateQty={(bookId, fmt, delta) => {
          setCart((prev) =>
            prev
              .map((item) =>
                item.book.id === bookId && item.format === fmt
                  ? { ...item, quantity: item.quantity + delta }
                  : item
              )
              .filter((item) => item.quantity > 0)
          );
        }}
        onRemoveItem={(bookId, fmt) =>
          setCart((prev) => prev.filter((i) => !(i.book.id === bookId && i.format === fmt)))
        }
        onClearCart={() => setCart([])}
        onRequestSignIn={handleSignIn}
        onOpenSupport={() => {
          setCartOpen(false);
          setSupportOpen(true);
        }}
        onNotify={notify}
      />

      {readerState && (
        <DigitalReaderModal
          book={readerState.book}
          chapters={readerState.chapters}
          initialChapterId={readerState.initialChapterId}
          isPreviewOnly={readerState.isPreviewOnly}
          canDownload={readerState.canDownload}
          canDownloadEbook={readerState.canDownloadEbook}
          canListenFullAudio={readerState.canListenFullAudio}
          onDownloadEbook={() => void handleDownloadPurchased(readerState.book)}
          onOpenReviews={() => {
            setReaderState(null);
            if (route !== 'inicio' && route !== 'livros' && route !== 'biblioteca') {
              go('inicio');
            }
            window.setTimeout(() => {
              document
                .getElementById('avaliar-plataforma')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 180);
          }}
          downloadBusy={ebookDownloadBusy}
          onClose={() => setReaderState(null)}
          onBuyFullBook={() => {
            const b = readerState.book;
            const preferredFormat: OrderFormat = b.formats.ebook
              ? 'ebook'
              : b.formats.audiobook
                ? 'audiobook'
                : 'fisico';
            setReaderState(null);
            void handleAddToCart(b, preferredFormat);
          }}
          onLogPagesRead={(pagesRead, isSample) => {
            handleLogReading(readerState.book, 'leitura', pagesRead, 0, isSample);
          }}
          onSwitchToAudio={(chId) => {
            const { book, chapters, isPreviewOnly, canDownload, canDownloadEbook, canListenFullAudio } = readerState;
            setReaderState(null);
            setAudioState({
              book,
              chapters,
              initialChapterId: chId,
              isPreviewOnly,
              canDownload,
              canDownloadEbook,
              canListenFullAudio,
            });
          }}
        />
      )}

      {audioState && (
        <AudiobookPlayerModal
          book={audioState.book}
          chapters={audioState.chapters}
          initialChapterId={audioState.initialChapterId}
          isPreviewOnly={audioState.isPreviewOnly}
          canDownload={audioState.canDownload}
          canListenFullAudio={audioState.canListenFullAudio}
          canDownloadAudio={audioState.canListenFullAudio}
          getIdToken={async () => (user ? user.getIdToken() : null)}
          onBuyFullBook={() => {
            const b = audioState.book;
            const preferredFormat: OrderFormat = b.formats.audiobook
              ? 'audiobook'
              : b.formats.ebook
                ? 'ebook'
                : 'fisico';
            setAudioState(null);
            void handleAddToCart(b, preferredFormat);
          }}
          onOpenReviews={() => {
            setAudioState(null);
            if (route !== 'inicio' && route !== 'livros' && route !== 'biblioteca') {
              go('inicio');
            }
            window.setTimeout(() => {
              document
                .getElementById('avaliar-plataforma')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 180);
          }}
          onClose={() => setAudioState(null)}
          onLogAudioMinutes={(minutesListened, isSample) => {
            handleLogReading(audioState.book, 'audio', 0, minutesListened, isSample);
          }}
          onSwitchToReader={(chId) => {
            const { book, chapters, isPreviewOnly, canDownload, canDownloadEbook, canListenFullAudio } = audioState;
            setAudioState(null);
            setReaderState({
              book,
              chapters,
              initialChapterId: chId,
              isPreviewOnly,
              canDownload,
              canDownloadEbook,
              canListenFullAudio,
            });
          }}
        />
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 px-4 py-3 text-sm font-medium bg-ink text-paper rounded-lg shadow-lg max-w-sm"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
