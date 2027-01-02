export type BookStatus = 'rascunho' | 'publicado';
export type AgeRating = 'Livre' | '10+' | '12+' | '14+' | '16+' | '18+';
export type ChapterType =
  | 'dedicatoria'
  | 'prefacio'
  | 'capitulo'
  | 'epilogo'
  | 'agradecimentos';
export type AudioSourceType = 'nenhum' | 'url' | 'local' | 'sintese';
export type CoverTemplate = 'classico' | 'editorial' | 'fotografico' | 'moldura';
export type CoverAspectRatioMode = 'auto' | '2:3' | '3:4' | '16:23' | '1:1';
export type CoverImageFit = 'contain' | 'cover';
export type BrandLogoVariant = 'lockup' | 'symbol' | 'medal' | 'badge';
export type BrandLogoTarget = 'front' | 'back' | 'both';
export type TrimSize = '14x21' | '16x23' | '15.24x22.86' | '21x29.7';
export type PaperType = 'polen_soft_80' | 'offset_75' | 'polen_bold_90' | 'couche_115';
export type OrderFormat = 'ebook' | 'audiobook' | 'fisico';
export type OrderStatus = 'aguardando_pagamento' | 'pago' | 'enviado' | 'cancelado';
export type PaymentMethod = 'pix' | 'link_externo' | 'pendente_configuracao';
export type ExternalProvider =
  | 'nenhum'
  | 'mercadopago'
  | 'stripe'
  | 'asaas'
  | 'pagbank'
  | 'outro';

export interface BookFormats {
  print: boolean;
  ebook: boolean;
  audiobook: boolean;
}

export interface BookPricing {
  ebook: number;
  audiobook: number;
  print: number;
}

export interface BookCover {
  template: CoverTemplate;
  backgroundColor: string;
  accentColor: string;
  textColor: string;
  imageUrl: string;
  backImageUrl?: string;
  digitalImageUrl?: string;
  customArtworkMode?: boolean;
  backSynopsisEnabled?: boolean;
  aspectRatioMode?: CoverAspectRatioMode;
  imageFit?: CoverImageFit;
  imageScale?: number;
  imageOffsetX?: number;
  imageOffsetY?: number;
  naturalRatio?: number;
  naturalWidth?: number;
  naturalHeight?: number;
  brandLogoEnabled?: boolean;
  brandLogoVariant?: BrandLogoVariant;
  brandLogoTarget?: BrandLogoTarget;
  brandLogoSize?: number;
  brandLogoX?: number;
  brandLogoY?: number;
  brandLogoOpacity?: number;
  barcodeEnabled?: boolean;
  barcodeSize?: number;
  barcodeX?: number;
  barcodeY?: number;
  barcodeShowPrice?: boolean;
  tagline: string;
}

export type InteriorFontFamily = 'serif' | 'garamond' | 'sans' | 'mono';
export type InteriorTextAlign = 'justify' | 'left';
export type InteriorPageTone = 'white' | 'cream' | 'sepia';
export type HeadingAlign = 'center' | 'left' | 'right';
export type HeadingKind = 'capitulo' | 'parte' | 'subtitulo' | 'cabecalho' | 'texto';

export interface ChapterHeadingStyle {
  color: string;
  detectedFromPdf?: boolean;
  align: HeadingAlign;
  uppercase: boolean;
  fontFamily: InteriorFontFamily;
  bold: boolean;
  fontSizePt: number;
  spaceBeforePt: number;
  spaceAfterPt: number;
  showDivider?: boolean;
  showKicker?: boolean;
  applyToAll?: boolean;
  bodyTextColor?: string;
}

export const DEFAULT_CHAPTER_HEADING_STYLE: ChapterHeadingStyle = {
  color: '#1E3A8A',
  detectedFromPdf: false,
  align: 'center',
  uppercase: false,
  fontFamily: 'serif',
  bold: true,
  fontSizePt: 16,
  spaceBeforePt: 24,
  spaceAfterPt: 18,
  showDivider: true,
  showKicker: true,
  applyToAll: true,
  bodyTextColor: '#14181F',
};

export function normalizeHexColor(raw: unknown, fallback = '#14181F'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function hexToRgb(hex: string): [number, number, number] {
  const safe = normalizeHexColor(hex, '#14181F').slice(1);
  return [
    parseInt(safe.slice(0, 2), 16),
    parseInt(safe.slice(2, 4), 16),
    parseInt(safe.slice(4, 6), 16),
  ];
}

export function resolveChapterHeadingStyle(
  spec?: Pick<BookPrintSpec, 'chapterHeadingStyle'>,
  chapterTitleColor?: string
): Required<ChapterHeadingStyle> {
  const s = spec?.chapterHeadingStyle;
  const applyToAll = s?.applyToAll !== false;
  const baseColor = normalizeHexColor(
    s?.color,
    normalizeHexColor(chapterTitleColor, DEFAULT_CHAPTER_HEADING_STYLE.color)
  );
  const resolvedColor =
    !applyToAll && chapterTitleColor
      ? normalizeHexColor(chapterTitleColor, baseColor)
      : baseColor;
  return {
    color: resolvedColor,
    detectedFromPdf: Boolean(s?.detectedFromPdf),
    align: s?.align === 'left' || s?.align === 'right' ? s.align : 'center',
    uppercase: Boolean(s?.uppercase),
    fontFamily: (['serif', 'garamond', 'sans', 'mono'].includes(s?.fontFamily || '')
      ? s?.fontFamily
      : 'serif') as InteriorFontFamily,
    bold: s?.bold !== false,
    fontSizePt: Math.max(10, Math.min(32, Number(s?.fontSizePt) || 16)),
    spaceBeforePt: Math.max(0, Math.min(96, Number.isFinite(Number(s?.spaceBeforePt)) ? Number(s?.spaceBeforePt) : 24)),
    spaceAfterPt: Math.max(0, Math.min(72, Number.isFinite(Number(s?.spaceAfterPt)) ? Number(s?.spaceAfterPt) : 18)),
    showDivider: s?.showDivider !== false,
    showKicker: s?.showKicker !== false,
    applyToAll,
    bodyTextColor: normalizeHexColor(s?.bodyTextColor, '#14181F'),
  };
}

export type BookDocumentKind = 'importado' | 'pdf_gerado' | 'diagramacao';
export type BookDocumentStorage = 'cloudinary' | 'local' | 'firestore';

export interface BookPrintSpecSnapshot {
  trimSize: TrimSize;
  paperType: PaperType;
  bleedMm: number;
  marginInsideMm: number;
  marginOutsideMm: number;
  marginTopMm: number;
  marginBottomMm: number;
  fontSizePt: number;
  lineHeight: number;
  fontFamily: InteriorFontFamily;
  textAlign: InteriorTextAlign;
  firstLineIndentEm: number;
  paragraphSpacingPt: number;
  dropCap: boolean;
  showRunningHeader: boolean;
  showPageNumbers: boolean;
  chapterStartOdd: boolean;
  pageBgTone: InteriorPageTone;
  chapterHeadingStyle?: ChapterHeadingStyle;
}

export interface PdfExtractionAudit {
  originalPageCount: number;
  processedPageCount: number;
  pagesWithText: number;
  emptyOrImageOnlyCount: number;
  lowTextPageCount: number;
  imagePagesDetected: number;
  failedPageCount: number;
  extractedChars: number;
  extractedWords: number;
  rawExtractedChars?: number;
  rawExtractedWords?: number;
  strippedHeaderLines?: number;
  strippedHeaderWords?: number;
  strippedHeaderChars?: number;
  sampleEmptyPages?: number[];
}

export interface BookDocumentRecord {
  id: string;
  kind: BookDocumentKind;
  name: string;
  format: string;
  mimeType: string;
  sizeBytes: number;
  storage: BookDocumentStorage;
  url?: string;
  cloudinaryPublicId?: string;
  cloudinaryResourceType?: 'raw' | 'image' | 'video';
  pageCount?: number;
  wordCount?: number;
  chapterCount?: number;
  createdAt: string;
  layoutSnapshot?: BookPrintSpecSnapshot;
  extractionAudit?: PdfExtractionAudit;
}

export interface BookPrintSpec {
  trimSize: TrimSize;
  paperType: PaperType;
  bleedMm: number;
  marginInsideMm: number;
  marginOutsideMm: number;
  marginTopMm: number;
  marginBottomMm: number;
  fontSizePt: number;
  lineHeight: number;
  fontFamily?: InteriorFontFamily;
  textAlign?: InteriorTextAlign;
  firstLineIndentEm?: number;
  paragraphSpacingPt?: number;
  dropCap?: boolean;
  showRunningHeader?: boolean;
  showPageNumbers?: boolean;
  chapterStartOdd?: boolean;
  pageBgTone?: InteriorPageTone;
  chapterHeadingStyle?: ChapterHeadingStyle;
  documents?: BookDocumentRecord[];
  drmEnabled?: boolean;
  aiGeneratedContent?: 'nao' | 'sim';
  aiContentNotes?: string;
  accessibilityImages?: 'unknown' | 'not_readable' | 'partially_readable' | 'readable';
}

export type AudiobookProductionStatus =
  | 'nao_iniciado'
  | 'em_producao'
  | 'pausado'
  | 'concluido'
  | 'erro';

export interface ChapterAudioMeta {
  publicId: string;
  url: string;
  durationSec: number;
  bytes: number;
  charsUsed: number;
  voiceId: string;
  modelId: string;
  generatedAt: string;
}

export interface AudiobookOperationLog {
  id: string;
  timestamp: string;
  chapterId?: string;
  chapterTitle?: string;
  action: string;
  status: 'ok' | 'erro' | 'info';
  details: string;
  charsUsed?: number;
}

export interface AudiobookInfo {
  narrator: string;
  voiceHint: string;
  estimatedMinutes: number;
  hasUploadedAudio: boolean;
  voiceId?: string;
  voiceName?: string;
  modelId?: string;
  language?: string;
  stability?: number;
  similarityBoost?: number;
  style?: number;
  speed?: number;
  speakerBoost?: boolean;
  paragraphPauseMs?: number;
  allowDownload?: boolean;
  productionStatus?: AudiobookProductionStatus;
  totalDurationSec?: number;
  totalCharsUsed?: number;
  estimatedCostUsd?: number;
  chaptersCompleted?: number;
  lastProducedAt?: string;
  chapterAudioMeta?: Record<string, ChapterAudioMeta>;
  operationLogs?: AudiobookOperationLog[];
}

export interface PrepressChecklist {
  isbnChecked: boolean;
  reviewChecked: boolean;
  coverBleedChecked: boolean;
  catalogCardChecked: boolean;
  copyrightChecked: boolean;
  audioTestedChecked: boolean;
  pricingChecked: boolean;
  termsChecked: boolean;
}

export interface Book {
  id: string;
  ownerId: string;
  title: string;
  subtitle: string;
  authorName: string;
  coAuthors: string;
  category: string;
  language: string;
  synopsis: string;
  keywords: string;
  isbn: string;
  publisher: string;
  ageRating: AgeRating;
  year: number;
  copyrightHolder: string;
  status: BookStatus;
  allowSampleRead: boolean;
  wordCount: number;
  chapterCount: number;
  formats: BookFormats;
  pricing: BookPricing;
  cover: BookCover;
  printSpec: BookPrintSpec;
  audiobookInfo: AudiobookInfo;
  prepress: PrepressChecklist;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Chapter {
  id: string;
  bookId: string;
  ownerId: string;
  title: string;
  type: ChapterType;
  orderIndex: number;
  content: string;
  wordCount: number;
  isSample: boolean;
  audioUrl: string;
  audioDurationSec: number;
  audioSourceType: AudioSourceType;
  titleColor?: string;
  headingKind?: HeadingKind;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StorePublic {
  ownerId: string;
  storeName: string;
  tagline: string;
  showPublicCheckout: boolean;
  paymentConfigured: boolean;
  pixEnabled: boolean;
  pixKey: string;
  pixReceiverName: string;
  pixCity: string;
  externalProvider: ExternalProvider;
  externalCheckoutUrl: string;
  externalInstructions: string;
  printShippingNote: string;
  printShippingFlatFee: number;
  updatedAt?: unknown;
}

export interface StorePrivate {
  ownerId: string;
  contactEmail: string;
  gatewayNotes: string;
  royaltyPercent: number;
  kenpRateBrl: number;
  audioRatePerMinBrl: number;
  updatedAt?: unknown;
}

export interface Entitlement {
  id: string;
  buyerId: string;
  sellerId: string;
  bookId: string;
  bookTitle: string;
  orderId: string;
  hasEbook: boolean;
  hasAudiobook: boolean;
  hasPrint: boolean;
  grantedAt?: unknown;
  updatedAt?: unknown;
}

export interface ReadingLog {
  id: string;
  readerId: string;
  authorId: string;
  bookId: string;
  bookTitle: string;
  mode: 'leitura' | 'audio';
  pagesRead: number;
  minutesListened: number;
  isSample: boolean;
  createdAt?: unknown;
}

export interface BookReview {
  id: string;
  userId: string;
  userName: string;
  bookId: string;
  bookTitle: string;
  rating: number;
  comment: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PlatformReview {
  id: string;
  userId: string;
  userName: string;
  rating: number;
  comment: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Order {
  id: string;
  buyerId: string;
  sellerId: string;
  bookId: string;
  bookTitle: string;
  format: OrderFormat;
  quantity: number;
  unitPrice: number;
  shippingFee: number;
  totalAmount: number;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  buyerName: string;
  buyerContact: string;
  shippingAddress: string;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CartItem {
  book: Book;
  format: OrderFormat;
  quantity: number;
  unitPrice: number;
}

export type AdminRole = 'super_admin' | 'financeiro' | 'operacoes';

export interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  role: AdminRole;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PlatformFinanceConfig {
  id: string;
  pixOfficialLink: string;
  pixKey: string;
  pixKeyValidated: boolean;
  pixQrCodeUrl: string;
  pixReceiverName: string;
  pixInstructions: string;
  nubankInstitution: string;
  nubankBankCode: string;
  nubankAgency: string;
  nubankAccount: string;
  wiseReceiverName: string;
  wiseNotes: string;
  commissionPercent: number;
  supportContactEmail: string;
  supportContactWhatsapp: string;
  updatedAt?: unknown;
}

export type PayoutType = 'repasse_autor' | 'saque' | 'reembolso' | 'estorno';
export type PayoutStatus = 'pendente' | 'processando' | 'concluido' | 'cancelado';

export interface PayoutRecord {
  id: string;
  type: PayoutType;
  status: PayoutStatus;
  recipientId: string;
  recipientName: string;
  orderId: string;
  amount: number;
  method: string;
  reference: string;
  notes: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CategoryItem {
  id: string;
  name: string;
  description: string;
  active: boolean;
  createdAt?: unknown;
}

export type TicketStatus = 'aberto' | 'em_analise' | 'resolvido' | 'cancelado';

export interface SupportTicket {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  subject: string;
  message: string;
  orderId: string;
  status: TicketStatus;
  adminNote: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminLog {
  id: string;
  adminId: string;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt?: unknown;
}

export const OWNER_EMAILS = ['estelarion8@gmail.com', 'banco.de.dados2050@gmail.com'] as const;

export function isOwnerEmail(email?: string | null): boolean {
  if (!email) return false;
  return OWNER_EMAILS.includes(email.trim().toLowerCase() as (typeof OWNER_EMAILS)[number]);
}

export const OFFICIAL_PIX_LINK =
  'https://nubank.com.br/cobrar/rq99k/6b035dd7-f6ec-4807-8ccf-38ed2dab3093';

export const DEFAULT_PLATFORM_FINANCE: PlatformFinanceConfig = {
  id: 'finance',
  pixOfficialLink: OFFICIAL_PIX_LINK,
  pixKey: '',
  pixKeyValidated: false,
  pixQrCodeUrl: '',
  pixReceiverName: 'Rodrigo Elias de Brito',
  pixInstructions:
    'Abra o link de cobrança Pix Nubank ou escaneie o QR Code no aplicativo do seu banco. O pedido permanece como "Aguardando confirmação" até que o comprovante seja validado pelo administrador.',
  nubankInstitution: 'Nu Pagamentos S.A.',
  nubankBankCode: '0260',
  nubankAgency: '0001',
  nubankAccount: '46574696-6',
  wiseReceiverName: 'Rodrigo Elias de Brito',
  wiseNotes: 'Conta Wise Brasil para recebimentos e transferências em nome de Rodrigo Elias de Brito.',
  commissionPercent: 10,
  supportContactEmail: '77negocios.online.2050@gmail.com',
  supportContactWhatsapp: '',
};

export const FIELD_LIMITS = {
  title: 160,
  subtitle: 240,
  authorName: 140,
  coAuthors: 240,
  category: 80,
  language: 16,
  synopsis: 4000,
  keywords: 300,
  isbn: 32,
  publisher: 120,
  copyrightHolder: 140,
  chapterTitle: 180,
  chapterContent: 200000,
  audioUrl: 2000,
  tagline: 120,
  narrator: 120,
  voiceHint: 80,
  storeName: 120,
  storeTagline: 220,
  pixKey: 160,
  pixReceiverName: 120,
  pixCity: 80,
  externalCheckoutUrl: 500,
  externalInstructions: 1000,
  printShippingNote: 400,
  contactEmail: 160,
  gatewayNotes: 1500,
  buyerName: 120,
  buyerContact: 160,
  shippingAddress: 400,
  orderNotes: 500,
  reviewUserName: 80,
  reviewComment: 1000,
} as const;

export const BOOK_CATEGORIES = [
  'Romance',
  'Não Ficção',
  'Negócios e Finanças',
  'Desenvolvimento Pessoal',
  'Ficção Científica',
  'Fantasia',
  'Ficção Científica e Fantasia',
  'Infantil / Histórias para Crianças',
  'Infantojuvenil',
  'Contos e Histórias Curtas',
  'Aventura',
  'Suspense e Mistério',
  'Terror',
  'Humor',
  'Biografia e Memórias',
  'Poesia e Crônicas',
  'História e Sociedade',
  'Espiritualidade',
  'Educação e Didático',
  'Quadrinhos e Mangá',
  'Técnico e Acadêmico',
] as const;

export const TRIM_SIZE_META: Record<
  TrimSize,
  { label: string; widthCm: number; heightCm: number; wordsPerPage: number; note: string }
> = {
  '14x21': {
    label: '14 × 21 cm (Padrão BR)',
    widthCm: 14,
    heightCm: 21,
    wordsPerPage: 250,
    note: 'Mais popular em livrarias e gráficas brasileiras.',
  },
  '16x23': {
    label: '16 × 23 cm (Executivo)',
    widthCm: 16,
    heightCm: 23,
    wordsPerPage: 310,
    note: 'Ideal para não ficção, negócios e ensaios.',
  },
  '15.24x22.86': {
    label: '15,24 × 22,86 cm (6 × 9" KDP)',
    widthCm: 15.24,
    heightCm: 22.86,
    wordsPerPage: 290,
    note: 'Formato internacional padrão Kindle Direct Publishing.',
  },
  '21x29.7': {
    label: '21 × 29,7 cm (A4)',
    widthCm: 21,
    heightCm: 29.7,
    wordsPerPage: 470,
    note: 'Recomendado para apostilas, manuais e livros ilustrados.',
  },
};

export const PAPER_META: Record<
  PaperType,
  { label: string; caliperMmPerSheet: number; description: string }
> = {
  polen_soft_80: {
    label: 'Pólen Soft 80g',
    caliperMmPerSheet: 0.115,
    description: 'Levemente amarelado, confortável para leitura longa.',
  },
  offset_75: {
    label: 'Offset Branco 75g',
    caliperMmPerSheet: 0.098,
    description: 'Branco fosco, econômico e ótimo para não ficção.',
  },
  polen_bold_90: {
    label: 'Pólen Bold 90g',
    caliperMmPerSheet: 0.145,
    description: 'Maior encorpamento para romances com menos páginas.',
  },
  couche_115: {
    label: 'Couché Fosco 115g',
    caliperMmPerSheet: 0.105,
    description: 'Acabamento acetinado para imagens e gráficos.',
  },
};

export const CHAPTER_TYPE_LABEL: Record<ChapterType, string> = {
  dedicatoria: 'Dedicatória',
  prefacio: 'Prefácio',
  capitulo: 'Capítulo',
  epilogo: 'Epílogo',
  agradecimentos: 'Agradecimentos',
};

export const FORMAT_LABEL: Record<OrderFormat, string> = {
  ebook: 'eBook Digital',
  audiobook: 'Audiolivro',
  fisico: 'Livro Físico',
};

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  aguardando_pagamento: 'Aguardando pagamento',
  pago: 'Pago',
  enviado: 'Enviado / Liberado',
  cancelado: 'Cancelado',
};

export const PROVIDER_LABEL: Record<ExternalProvider, string> = {
  nenhum: 'Nenhum configurado',
  mercadopago: 'Mercado Pago',
  stripe: 'Stripe',
  asaas: 'Asaas',
  pagbank: 'PagBank',
  outro: 'Outro provedor',
};

export const COVER_PRESET_IMAGES = [
  {
    label: 'Horizonte Marítimo',
    url: '/src/assets/images/cover_ocean_literature_1797807262399.jpg',
  },
  {
    label: 'Arcos e Luz',
    url: '/src/assets/images/cover_architecture_mind_1797807263055.jpg',
  },
  {
    label: 'Botânica Minimalista',
    url: '/src/assets/images/cover_botanical_audio_1797807263587.jpg',
  },
  {
    label: 'Sem imagem (tipográfica)',
    url: '',
  },
];

export function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function estimatePages(wordCount: number, trimSize: TrimSize, chapterCount: number): number {
  const meta = TRIM_SIZE_META[trimSize] ?? TRIM_SIZE_META['14x21'];
  const frontMatterPages = 6;
  const chapterBreakOverhead = Math.max(0, chapterCount) * 0.5;
  const bodyPages = Math.ceil(wordCount / meta.wordsPerPage);
  const total = Math.max(24, Math.ceil(frontMatterPages + bodyPages + chapterBreakOverhead));
  // Round up to multiple of 4 for print signatures
  return Math.ceil(total / 4) * 4;
}

export function estimateSpineMm(pages: number, paperType: PaperType): number {
  const paper = PAPER_META[paperType] ?? PAPER_META.polen_soft_80;
  const sheets = pages / 2;
  const raw = sheets * paper.caliperMmPerSheet + 0.6;
  return Number(Math.max(3, raw).toFixed(1));
}

export function estimateAudiobookMinutes(wordCount: number): number {
  if (wordCount <= 0) return 0;
  // Average calm Portuguese narration speed ~140 words per minute
  return Math.max(1, Math.round(wordCount / 140));
}

export function formatCurrencyBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function createSafeId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function clampString(value: string, maxLen: number): string {
  return (value ?? '').slice(0, maxLen);
}

export function cleanSynopsisText(raw: string): string {
  return (raw ?? '')
    .replace(/\*{2,}/g, '')
    .replace(/_{2,}/g, '')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/`+/g, '')
    .replace(/(^|[\s(«“"'])\*([^*\n]+?)\*(?=$|[\s.,;:!?»”"')])/g, '$1$2');
}

export interface AuthorDefaults {
  authorName: string;
  coAuthors: string;
  publisher: string;
  copyrightHolder: string;
  language: string;
  ageRating: AgeRating;
  narrator: string;
}

const AUTHOR_DEFAULTS_STORAGE_PREFIX = 'loritos_author_defaults_';

function isPlaceholderAuthorName(value: string | undefined): boolean {
  const trimmed = (value || '').trim().toLowerCase();
  return !trimmed || trimmed === 'autor independente';
}

export function extractAuthorDefaultsFromBook(book: Book): AuthorDefaults {
  return {
    authorName: (book.authorName || '').trim(),
    coAuthors: (book.coAuthors || '').trim(),
    publisher: (book.publisher || '').trim(),
    copyrightHolder: (book.copyrightHolder || '').trim(),
    language: (book.language || 'pt-BR').trim() || 'pt-BR',
    ageRating: book.ageRating || 'Livre',
    narrator: (book.audiobookInfo?.narrator || book.authorName || '').trim(),
  };
}

export function loadAuthorDefaults(uid: string): Partial<AuthorDefaults> | null {
  if (!uid || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${AUTHOR_DEFAULTS_STORAGE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthorDefaults>;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveAuthorDefaults(uid: string, defaults: Partial<AuthorDefaults>): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    const current = loadAuthorDefaults(uid) || {};
    const merged: AuthorDefaults = {
      authorName: clampString((defaults.authorName ?? current.authorName ?? '').trim(), 140),
      coAuthors: clampString((defaults.coAuthors ?? current.coAuthors ?? '').trim(), 240),
      publisher: clampString((defaults.publisher ?? current.publisher ?? '').trim(), 120),
      copyrightHolder: clampString(
        (defaults.copyrightHolder ?? current.copyrightHolder ?? '').trim(),
        140
      ),
      language: clampString((defaults.language ?? current.language ?? 'pt-BR').trim() || 'pt-BR', 20),
      ageRating: defaults.ageRating || current.ageRating || 'Livre',
      narrator: clampString((defaults.narrator ?? current.narrator ?? '').trim(), 120),
    };
    window.localStorage.setItem(`${AUTHOR_DEFAULTS_STORAGE_PREFIX}${uid}`, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }
}

export function resolveAuthorDefaults(
  uid: string,
  fallbackDisplayName: string,
  books: Book[]
): AuthorDefaults {
  const stored = loadAuthorDefaults(uid);
  const ownedBooks = books.filter((b) => b.ownerId === uid);
  const latestWithRealAuthor =
    ownedBooks.find((b) => !isPlaceholderAuthorName(b.authorName)) || ownedBooks[0] || null;
  const fromBook = latestWithRealAuthor ? extractAuthorDefaultsFromBook(latestWithRealAuthor) : null;

  const pickAuthor = () => {
    if (stored && !isPlaceholderAuthorName(stored.authorName)) return stored.authorName!.trim();
    if (fromBook && !isPlaceholderAuthorName(fromBook.authorName)) return fromBook.authorName;
    if (!isPlaceholderAuthorName(fallbackDisplayName)) return fallbackDisplayName.trim();
    return 'Autor Independente';
  };

  const resolvedAuthor = pickAuthor();
  const resolvedCopyright =
    (stored?.copyrightHolder && !isPlaceholderAuthorName(stored.copyrightHolder)
      ? stored.copyrightHolder.trim()
      : '') ||
    (fromBook?.copyrightHolder && !isPlaceholderAuthorName(fromBook.copyrightHolder)
      ? fromBook.copyrightHolder
      : '') ||
    resolvedAuthor;
  const resolvedNarrator =
    (stored?.narrator && !isPlaceholderAuthorName(stored.narrator)
      ? stored.narrator.trim()
      : '') ||
    (fromBook?.narrator && !isPlaceholderAuthorName(fromBook.narrator)
      ? fromBook.narrator
      : '') ||
    resolvedAuthor;

  return {
    authorName: resolvedAuthor,
    coAuthors: (stored?.coAuthors ?? fromBook?.coAuthors ?? '').trim(),
    publisher: (stored?.publisher?.trim() || fromBook?.publisher?.trim() || 'Edição do Autor'),
    copyrightHolder: resolvedCopyright,
    language: stored?.language?.trim() || fromBook?.language?.trim() || 'pt-BR',
    ageRating: stored?.ageRating || fromBook?.ageRating || 'Livre',
    narrator: resolvedNarrator,
  };
}

export function createDefaultBook(
  ownerId: string,
  authorOrDefaults: string | Partial<AuthorDefaults> = ''
): Book {
  const defaults: Partial<AuthorDefaults> =
    typeof authorOrDefaults === 'string'
      ? { authorName: authorOrDefaults }
      : authorOrDefaults || {};
  const authorName = (defaults.authorName || '').trim() || 'Autor Independente';
  const copyrightHolder = (defaults.copyrightHolder || '').trim() || authorName;
  const narrator = (defaults.narrator || '').trim() || authorName;
  return {
    id: createSafeId('bk'),
    ownerId,
    title: 'Novo Livro',
    subtitle: '',
    authorName,
    coAuthors: (defaults.coAuthors || '').trim(),
    category: 'Não Ficção',
    language: (defaults.language || '').trim() || 'pt-BR',
    synopsis: '',
    keywords: '',
    isbn: '',
    publisher: (defaults.publisher || '').trim() || 'Edição do Autor',
    ageRating: defaults.ageRating || 'Livre',
    year: new Date().getFullYear(),
    copyrightHolder,
    status: 'rascunho',
    allowSampleRead: true,
    wordCount: 0,
    chapterCount: 1,
    formats: {
      print: true,
      ebook: true,
      audiobook: false,
    },
    pricing: {
      ebook: 24.9,
      audiobook: 34.9,
      print: 54.9,
    },
    cover: {
      template: 'classico',
      backgroundColor: '#141D2E',
      accentColor: '#93C5FD',
      textColor: '#FFFFFF',
      imageUrl: '',
      backImageUrl: '',
      digitalImageUrl: '',
      customArtworkMode: false,
      backSynopsisEnabled: true,
      aspectRatioMode: 'auto',
      imageFit: 'contain',
      imageScale: 100,
      imageOffsetX: 50,
      imageOffsetY: 50,
      brandLogoEnabled: false,
      brandLogoVariant: 'lockup',
      brandLogoTarget: 'front',
      brandLogoSize: 30,
      brandLogoX: 50,
      brandLogoY: 88,
      brandLogoOpacity: 100,
      barcodeEnabled: false,
      barcodeSize: 38,
      barcodeX: 72,
      barcodeY: 86,
      barcodeShowPrice: false,
      tagline: '',
    },
    printSpec: {
      trimSize: '14x21',
      paperType: 'polen_soft_80',
      bleedMm: 3,
      marginInsideMm: 22,
      marginOutsideMm: 16,
      marginTopMm: 20,
      marginBottomMm: 20,
      fontSizePt: 11,
      lineHeight: 1.5,
      fontFamily: 'serif',
      textAlign: 'justify',
      firstLineIndentEm: 1.2,
      paragraphSpacingPt: 6,
      dropCap: true,
      showRunningHeader: true,
      showPageNumbers: true,
      chapterStartOdd: true,
      pageBgTone: 'cream',
      chapterHeadingStyle: { ...DEFAULT_CHAPTER_HEADING_STYLE },
    },
    audiobookInfo: {
      narrator,
      voiceHint: defaults.language || 'pt-BR',
      estimatedMinutes: 0,
      hasUploadedAudio: false,
    },
    prepress: {
      isbnChecked: false,
      reviewChecked: false,
      coverBleedChecked: false,
      catalogCardChecked: false,
      copyrightChecked: false,
      audioTestedChecked: false,
      pricingChecked: false,
      termsChecked: false,
    },
  };
}

export function calculateIsbn13CheckDigit(first12Digits: string): number {
  const digits = first12Digits.replace(/\D/g, '').slice(0, 12);
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(digits[i] || 0);
    sum += d * (i % 2 === 0 ? 1 : 3);
  }
  return (10 - (sum % 10)) % 10;
}

export function generateIsbn13(seed?: string): string {
  // Gera um código estrutural ISBN-13 válido (prefixo 978-65, Brasil) para diagramação e pré-impressão.
  // Usa seed determinística apenas se fornecida; caso contrário usa aleatoriedade segura do navegador.
  const pickDigits = (length: number): string => {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(length);
      crypto.getRandomValues(buf);
      return Array.from(buf, (v) => String(v % 10)).join('');
    }
    let out = '';
    for (let i = 0; i < length; i++) {
      out += String(Math.floor(Math.random() * 10));
    }
    return out;
  };

  let publisherBlock = '';
  let titleBlock = '';

  if (seed) {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    }
    const base = String(hash % 10_000_000).padStart(7, '0');
    publisherBlock = base.slice(0, 5);
    titleBlock = base.slice(5, 7);
  } else {
    publisherBlock = pickDigits(5);
    titleBlock = pickDigits(2);
  }

  const first12 = `97865${publisherBlock}${titleBlock}`;
  const check = calculateIsbn13CheckDigit(first12);
  return `978-65-${publisherBlock}-${titleBlock}-${check}`;
}

export function validateIsbn13(raw: string): {
  empty: boolean;
  valid: boolean;
  digits: string;
  message: string;
} {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.length === 0) {
    return { empty: true, valid: false, digits: '', message: '' };
  }
  if (digits.length !== 13) {
    return {
      empty: false,
      valid: false,
      digits,
      message: `Informe 13 dígitos (atual: ${digits.length}).`,
    };
  }
  if (!digits.startsWith('978') && !digits.startsWith('979')) {
    return {
      empty: false,
      valid: false,
      digits,
      message: 'ISBN-13 deve iniciar com 978 ou 979.',
    };
  }
  const expected = calculateIsbn13CheckDigit(digits.slice(0, 12));
  const actual = Number(digits[12]);
  if (expected !== actual) {
    return {
      empty: false,
      valid: false,
      digits,
      message: `Dígito verificador inválido (esperado: ${expected}).`,
    };
  }
  return {
    empty: false,
    valid: true,
    digits,
    message: 'ISBN-13 válido (dígito verificador conferido).',
  };
}

export type ClubSubscriptionBank = 'nubank' | 'wise';
export type ClubSubscriptionStatus = 'aguardando_pagamento' | 'ativo' | 'suspenso';

export const CLUB_SUBSCRIPTION_PRICE_BRL = 10.4;

export interface ClubSubscriptionRecord {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  bank: ClubSubscriptionBank;
  amountBrl: number;
  note: string;
  status: ClubSubscriptionStatus;
  expiresAtMs: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}


