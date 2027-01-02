import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  AdminLog,
  AdminRole,
  AdminUser,
  Book,
  BookReview,
  CategoryItem,
  Chapter,
  CLUB_SUBSCRIPTION_PRICE_BRL,
  ClubSubscriptionBank,
  ClubSubscriptionRecord,
  ClubSubscriptionStatus,
  Entitlement,
  FIELD_LIMITS,
  Order,
  PayoutRecord,
  PayoutStatus,
  PlatformFinanceConfig,
  PlatformReview,
  ReadingLog,
  StorePrivate,
  StorePublic,
  SupportTicket,
  TicketStatus,
  clampString,
  cleanSynopsisText,
  countWords,
  createSafeId,
  DEFAULT_CHAPTER_HEADING_STYLE,
  normalizeHexColor,
} from '../types/publishing';

function sanitizeHeadingStyle(raw: unknown) {
  if (!raw || typeof raw !== 'object') return undefined;
  const s = raw as Record<string, unknown>;
  return {
    color: normalizeHexColor(s.color, DEFAULT_CHAPTER_HEADING_STYLE.color),
    detectedFromPdf: Boolean(s.detectedFromPdf),
    align: (s.align === 'left' || s.align === 'right' ? s.align : 'center') as 'center' | 'left' | 'right',
    uppercase: Boolean(s.uppercase),
    fontFamily: (['serif', 'garamond', 'sans', 'mono'].includes(String(s.fontFamily || ''))
      ? s.fontFamily
      : 'serif') as 'serif' | 'garamond' | 'sans' | 'mono',
    bold: s.bold !== false,
    fontSizePt: Math.max(10, Math.min(32, Math.round(safeFiniteNum(s.fontSizePt, 16) * 2) / 2)),
    spaceBeforePt: Math.max(0, Math.min(96, Math.round(safeFiniteNum(s.spaceBeforePt, 24)))),
    spaceAfterPt: Math.max(0, Math.min(72, Math.round(safeFiniteNum(s.spaceAfterPt, 18)))),
    showDivider: s.showDivider !== false,
    showKicker: s.showKicker !== false,
    applyToAll: s.applyToAll !== false,
    bodyTextColor: normalizeHexColor(s.bodyTextColor, '#14181F'),
  };
}

function safeFiniteNum(val: unknown, fallback: number): number {
  if (val === '' || val === null || val === undefined) return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function safeCoverUrl(url: string | undefined): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  return /^(https?:\/\/|\/src\/assets\/|\/assets\/)/i.test(trimmed)
    ? clampString(trimmed, 1000)
    : '';
}

function sanitizeBookPayload(book: Book, isCreate: boolean) {
  const payload = {
    ownerId: book.ownerId,
    title: clampString(book.title.trim() || 'Sem Título', FIELD_LIMITS.title),
    subtitle: clampString(book.subtitle || '', FIELD_LIMITS.subtitle),
    authorName: clampString(book.authorName.trim() || 'Autor Independente', FIELD_LIMITS.authorName),
    coAuthors: clampString(book.coAuthors || '', FIELD_LIMITS.coAuthors),
    category: clampString(book.category || 'Não Ficção', FIELD_LIMITS.category),
    language: clampString(book.language || 'pt-BR', FIELD_LIMITS.language),
    synopsis: clampString(cleanSynopsisText(book.synopsis || ''), FIELD_LIMITS.synopsis),
    keywords: clampString(book.keywords || '', FIELD_LIMITS.keywords),
    isbn: clampString(book.isbn || '', FIELD_LIMITS.isbn),
    publisher: clampString(book.publisher || '', FIELD_LIMITS.publisher),
    ageRating: book.ageRating || 'Livre',
    year: Math.min(2100, Math.max(1900, Math.round(safeFiniteNum(book.year, new Date().getFullYear())))),
    copyrightHolder: clampString(book.copyrightHolder || '', FIELD_LIMITS.copyrightHolder),
    status: book.status === 'publicado' ? 'publicado' : 'rascunho',
    allowSampleRead: Boolean(book.allowSampleRead),
    wordCount: Math.max(0, Math.min(2000000, Math.round(safeFiniteNum(book.wordCount, 0)))),
    chapterCount: Math.max(0, Math.min(500, Math.round(safeFiniteNum(book.chapterCount, 0)))),
    formats: {
      print: Boolean(book.formats.print),
      ebook: Boolean(book.formats.ebook),
      audiobook: Boolean(book.formats.audiobook),
    },
    pricing: {
      ebook: Math.max(0, Math.min(100000, safeFiniteNum(book.pricing.ebook, 0))),
      audiobook: Math.max(0, Math.min(100000, safeFiniteNum(book.pricing.audiobook, 0))),
      print: Math.max(0, Math.min(100000, safeFiniteNum(book.pricing.print, 0))),
    },
    cover: {
      template: book.cover.template || 'fotografico',
      backgroundColor: clampString(
        (book.cover.backgroundColor || '').trim().length >= 4 ? book.cover.backgroundColor.trim() : '#141D2E',
        24
      ),
      accentColor: clampString(
        (book.cover.accentColor || '').trim().length >= 4 ? book.cover.accentColor.trim() : '#93C5FD',
        24
      ),
      textColor: clampString(
        (book.cover.textColor || '').trim().length >= 4 ? book.cover.textColor.trim() : '#FFFFFF',
        24
      ),
      imageUrl: safeCoverUrl(book.cover.imageUrl),
      backImageUrl: safeCoverUrl(book.cover.backImageUrl),
      digitalImageUrl: safeCoverUrl(book.cover.digitalImageUrl),
      customArtworkMode: Boolean(book.cover.customArtworkMode),
      backSynopsisEnabled: book.cover.backSynopsisEnabled !== false,
      aspectRatioMode: (
        ['auto', '2:3', '3:4', '16:23', '1:1'] as const
      ).includes(book.cover.aspectRatioMode as 'auto' | '2:3' | '3:4' | '16:23' | '1:1')
        ? book.cover.aspectRatioMode
        : 'auto',
      imageFit: book.cover.imageFit === 'cover' ? 'cover' : 'contain',
      imageScale: Math.max(50, Math.min(180, Math.round(safeFiniteNum(book.cover.imageScale, 100)))),
      imageOffsetX: Math.max(0, Math.min(100, Math.round(safeFiniteNum(book.cover.imageOffsetX, 50)))),
      imageOffsetY: Math.max(0, Math.min(100, Math.round(safeFiniteNum(book.cover.imageOffsetY, 50)))),
      ...(book.cover.naturalRatio && Number.isFinite(book.cover.naturalRatio) && book.cover.naturalRatio > 0
        ? {
            naturalRatio: Math.max(0.35, Math.min(3.0, Number(book.cover.naturalRatio.toFixed(4)))),
          }
        : {}),
      ...(book.cover.naturalWidth && Number.isFinite(book.cover.naturalWidth) && book.cover.naturalWidth > 0
        ? { naturalWidth: Math.max(1, Math.min(20000, Math.round(book.cover.naturalWidth))) }
        : {}),
      ...(book.cover.naturalHeight && Number.isFinite(book.cover.naturalHeight) && book.cover.naturalHeight > 0
        ? { naturalHeight: Math.max(1, Math.min(20000, Math.round(book.cover.naturalHeight))) }
        : {}),
      brandLogoEnabled: Boolean(book.cover.brandLogoEnabled),
      brandLogoVariant: (
        ['lockup', 'symbol', 'medal', 'badge'] as const
      ).includes(book.cover.brandLogoVariant as 'lockup' | 'symbol' | 'medal' | 'badge')
        ? book.cover.brandLogoVariant
        : 'lockup',
      brandLogoTarget: (
        ['front', 'back', 'both'] as const
      ).includes(book.cover.brandLogoTarget as 'front' | 'back' | 'both')
        ? book.cover.brandLogoTarget
        : 'front',
      brandLogoSize: Math.max(8, Math.min(70, Math.round(safeFiniteNum(book.cover.brandLogoSize, 30)))),
      brandLogoX: Math.max(0, Math.min(100, Math.round(safeFiniteNum(book.cover.brandLogoX, 50)))),
      brandLogoY: Math.max(0, Math.min(100, Math.round(safeFiniteNum(book.cover.brandLogoY, 88)))),
      brandLogoOpacity: Math.max(20, Math.min(100, Math.round(safeFiniteNum(book.cover.brandLogoOpacity, 100)))),
      barcodeEnabled: Boolean(book.cover.barcodeEnabled),
      barcodeSize: Math.max(15, Math.min(68, Math.round(safeFiniteNum(book.cover.barcodeSize, 38)))),
      barcodeX: Math.max(0, Math.min(100, Math.round(safeFiniteNum(book.cover.barcodeX, 72)))),
      barcodeY: Math.max(0, Math.min(100, Math.round(safeFiniteNum(book.cover.barcodeY, 86)))),
      barcodeShowPrice: Boolean(book.cover.barcodeShowPrice),
      tagline: clampString(book.cover.tagline || '', FIELD_LIMITS.tagline),
    },
    printSpec: {
      trimSize: book.printSpec.trimSize || '14x21',
      paperType: book.printSpec.paperType || 'polen_soft_80',
      bleedMm: Math.max(0, Math.min(15, safeFiniteNum(book.printSpec.bleedMm, 3))),
      marginInsideMm: Math.max(0, Math.min(45, safeFiniteNum(book.printSpec.marginInsideMm, 22))),
      marginOutsideMm: Math.max(0, Math.min(45, safeFiniteNum(book.printSpec.marginOutsideMm, 16))),
      marginTopMm: Math.max(0, Math.min(45, safeFiniteNum(book.printSpec.marginTopMm, 20))),
      marginBottomMm: Math.max(0, Math.min(45, safeFiniteNum(book.printSpec.marginBottomMm, 20))),
      fontSizePt: Math.max(8, Math.min(16, safeFiniteNum(book.printSpec.fontSizePt, 11))),
      lineHeight: Math.max(1.1, Math.min(2.2, safeFiniteNum(book.printSpec.lineHeight, 1.5))),
      fontFamily: (['serif', 'garamond', 'sans', 'mono'].includes(book.printSpec.fontFamily || '')
        ? book.printSpec.fontFamily
        : 'serif') as 'serif' | 'garamond' | 'sans' | 'mono',
      textAlign: book.printSpec.textAlign === 'left' ? 'left' : 'justify',
      firstLineIndentEm: Math.max(0, Math.min(3, safeFiniteNum(book.printSpec.firstLineIndentEm, 1.2))),
      paragraphSpacingPt: Math.max(0, Math.min(24, safeFiniteNum(book.printSpec.paragraphSpacingPt, 6))),
      dropCap: book.printSpec.dropCap !== false,
      showRunningHeader: book.printSpec.showRunningHeader !== false,
      showPageNumbers: book.printSpec.showPageNumbers !== false,
      chapterStartOdd: book.printSpec.chapterStartOdd !== false,
      pageBgTone: (['white', 'cream', 'sepia'].includes(book.printSpec.pageBgTone || '')
        ? book.printSpec.pageBgTone
        : 'cream') as 'white' | 'cream' | 'sepia',
      ...(sanitizeHeadingStyle(book.printSpec.chapterHeadingStyle)
        ? { chapterHeadingStyle: sanitizeHeadingStyle(book.printSpec.chapterHeadingStyle) }
        : {}),
      ...(typeof book.printSpec.drmEnabled === 'boolean'
        ? { drmEnabled: book.printSpec.drmEnabled }
        : {}),
      ...(book.printSpec.aiGeneratedContent === 'sim' || book.printSpec.aiGeneratedContent === 'nao'
        ? { aiGeneratedContent: book.printSpec.aiGeneratedContent }
        : {}),
      ...(typeof book.printSpec.aiContentNotes === 'string' && book.printSpec.aiContentNotes.trim()
        ? { aiContentNotes: clampString(book.printSpec.aiContentNotes.trim(), 300) }
        : {}),
      ...(book.printSpec.accessibilityImages === 'unknown' ||
      book.printSpec.accessibilityImages === 'not_readable' ||
      book.printSpec.accessibilityImages === 'partially_readable' ||
      book.printSpec.accessibilityImages === 'readable'
        ? { accessibilityImages: book.printSpec.accessibilityImages }
        : {}),
      ...(Array.isArray(book.printSpec.documents)
        ? {
            documents: book.printSpec.documents
              .slice(0, 40)
              .filter((d) => d && typeof d.id === 'string' && typeof d.name === 'string')
              .map((d) => ({
                id: clampString(d.id, 80),
                kind: (d.kind === 'pdf_gerado' || d.kind === 'diagramacao' ? d.kind : 'importado') as
                  | 'importado'
                  | 'pdf_gerado'
                  | 'diagramacao',
                name: clampString(d.name, 160),
                format: clampString(d.format || '', 24),
                mimeType: clampString(d.mimeType || 'application/octet-stream', 100),
                sizeBytes: Math.max(0, Math.min(500_000_000, Math.round(safeFiniteNum(d.sizeBytes, 0)))),
                storage: (d.storage === 'cloudinary' || d.storage === 'firestore' ? d.storage : 'local') as
                  | 'cloudinary'
                  | 'local'
                  | 'firestore',
                ...(d.url && /^https:\/\//i.test(d.url) ? { url: clampString(d.url, 1200) } : {}),
                ...(d.cloudinaryPublicId
                  ? { cloudinaryPublicId: clampString(d.cloudinaryPublicId, 260) }
                  : {}),
                ...(d.cloudinaryResourceType && ['raw', 'image', 'video'].includes(d.cloudinaryResourceType)
                  ? { cloudinaryResourceType: d.cloudinaryResourceType }
                  : {}),
                ...(typeof d.pageCount === 'number'
                  ? { pageCount: Math.max(0, Math.round(safeFiniteNum(d.pageCount, 0))) }
                  : {}),
                ...(typeof d.wordCount === 'number'
                  ? { wordCount: Math.max(0, Math.round(safeFiniteNum(d.wordCount, 0))) }
                  : {}),
                ...(typeof d.chapterCount === 'number'
                  ? { chapterCount: Math.max(0, Math.round(safeFiniteNum(d.chapterCount, 0))) }
                  : {}),
                createdAt: clampString(d.createdAt || new Date().toISOString(), 40),
                ...(d.layoutSnapshot && typeof d.layoutSnapshot === 'object'
                  ? {
                      layoutSnapshot: {
                        trimSize: d.layoutSnapshot.trimSize || '14x21',
                        paperType: d.layoutSnapshot.paperType || 'polen_soft_80',
                        bleedMm: Math.max(0, Math.min(15, safeFiniteNum(d.layoutSnapshot.bleedMm, 3))),
                        marginInsideMm: Math.max(0, Math.min(45, safeFiniteNum(d.layoutSnapshot.marginInsideMm, 22))),
                        marginOutsideMm: Math.max(0, Math.min(45, safeFiniteNum(d.layoutSnapshot.marginOutsideMm, 16))),
                        marginTopMm: Math.max(0, Math.min(45, safeFiniteNum(d.layoutSnapshot.marginTopMm, 20))),
                        marginBottomMm: Math.max(0, Math.min(45, safeFiniteNum(d.layoutSnapshot.marginBottomMm, 20))),
                        fontSizePt: Math.max(8, Math.min(16, safeFiniteNum(d.layoutSnapshot.fontSizePt, 11))),
                        lineHeight: Math.max(1.1, Math.min(2.2, safeFiniteNum(d.layoutSnapshot.lineHeight, 1.5))),
                        fontFamily: (['serif', 'garamond', 'sans', 'mono'].includes(d.layoutSnapshot.fontFamily || '')
                          ? d.layoutSnapshot.fontFamily
                          : 'serif') as 'serif' | 'garamond' | 'sans' | 'mono',
                        textAlign: d.layoutSnapshot.textAlign === 'left' ? 'left' : 'justify',
                        firstLineIndentEm: Math.max(0, Math.min(3, safeFiniteNum(d.layoutSnapshot.firstLineIndentEm, 1.2))),
                        paragraphSpacingPt: Math.max(0, Math.min(24, safeFiniteNum(d.layoutSnapshot.paragraphSpacingPt, 6))),
                        dropCap: d.layoutSnapshot.dropCap !== false,
                        showRunningHeader: d.layoutSnapshot.showRunningHeader !== false,
                        showPageNumbers: d.layoutSnapshot.showPageNumbers !== false,
                        chapterStartOdd: d.layoutSnapshot.chapterStartOdd !== false,
                        pageBgTone: (['white', 'cream', 'sepia'].includes(d.layoutSnapshot.pageBgTone || '')
                          ? d.layoutSnapshot.pageBgTone
                          : 'cream') as 'white' | 'cream' | 'sepia',
                        ...(sanitizeHeadingStyle(d.layoutSnapshot.chapterHeadingStyle)
                          ? { chapterHeadingStyle: sanitizeHeadingStyle(d.layoutSnapshot.chapterHeadingStyle) }
                          : {}),
                      },
                    }
                  : {}),
                ...(d.extractionAudit && typeof d.extractionAudit === 'object'
                  ? {
                      extractionAudit: {
                        originalPageCount: Math.max(0, Math.round(safeFiniteNum(d.extractionAudit.originalPageCount, 0))),
                        processedPageCount: Math.max(0, Math.round(safeFiniteNum(d.extractionAudit.processedPageCount, 0))),
                        pagesWithText: Math.max(0, Math.round(safeFiniteNum(d.extractionAudit.pagesWithText, 0))),
                        emptyOrImageOnlyCount: Math.max(0, Math.round(safeFiniteNum(d.extractionAudit.emptyOrImageOnlyCount, 0))),
                        lowTextPageCount: Math.max(0, Math.round(safeFiniteNum(d.extractionAudit.lowTextPageCount, 0))),
                        imagePagesDetected: Math.max(0, Math.round(safeFiniteNum(d.extractionAudit.imagePagesDetected, 0))),
                        failedPageCount: Math.max(0, Math.round(safeFiniteNum(d.extractionAudit.failedPageCount, 0))),
                        extractedChars: Math.max(0, Math.round(safeFiniteNum(d.extractionAudit.extractedChars, 0))),
                        extractedWords: Math.max(0, Math.round(safeFiniteNum(d.extractionAudit.extractedWords, 0))),
                        ...(Array.isArray(d.extractionAudit.sampleEmptyPages)
                          ? {
                              sampleEmptyPages: d.extractionAudit.sampleEmptyPages
                                .slice(0, 20)
                                .map((n) => Math.max(1, Math.round(safeFiniteNum(n, 1)))),
                            }
                          : {}),
                      },
                    }
                  : {}),
              })),
          }
        : {}),
    },
    audiobookInfo: {
      narrator: clampString(book.audiobookInfo.narrator || '', FIELD_LIMITS.narrator),
      voiceHint: clampString(book.audiobookInfo.voiceHint || 'pt-BR', FIELD_LIMITS.voiceHint),
      estimatedMinutes: Math.max(0, Math.min(20000, Math.round(safeFiniteNum(book.audiobookInfo.estimatedMinutes, 0)))),
      hasUploadedAudio: Boolean(book.audiobookInfo.hasUploadedAudio),
      ...(book.audiobookInfo.voiceId
        ? { voiceId: clampString(book.audiobookInfo.voiceId, 80) }
        : {}),
      ...(book.audiobookInfo.voiceName
        ? { voiceName: clampString(book.audiobookInfo.voiceName, 120) }
        : {}),
      ...(book.audiobookInfo.modelId
        ? { modelId: clampString(book.audiobookInfo.modelId, 80) }
        : {}),
      ...(book.audiobookInfo.language
        ? { language: clampString(book.audiobookInfo.language, 16) }
        : {}),
      ...(typeof book.audiobookInfo.stability === 'number'
        ? { stability: Math.max(0, Math.min(1, Number(book.audiobookInfo.stability.toFixed(2)))) }
        : {}),
      ...(typeof book.audiobookInfo.similarityBoost === 'number'
        ? { similarityBoost: Math.max(0, Math.min(1, Number(book.audiobookInfo.similarityBoost.toFixed(2)))) }
        : {}),
      ...(typeof book.audiobookInfo.style === 'number'
        ? { style: Math.max(0, Math.min(1, Number(book.audiobookInfo.style.toFixed(2)))) }
        : {}),
      ...(typeof book.audiobookInfo.speed === 'number'
        ? { speed: Math.max(0.7, Math.min(1.2, Number(book.audiobookInfo.speed.toFixed(2)))) }
        : {}),
      ...(typeof book.audiobookInfo.speakerBoost === 'boolean'
        ? { speakerBoost: book.audiobookInfo.speakerBoost }
        : {}),
      ...(typeof book.audiobookInfo.paragraphPauseMs === 'number'
        ? { paragraphPauseMs: Math.max(200, Math.min(2000, Math.round(book.audiobookInfo.paragraphPauseMs))) }
        : {}),
      ...(typeof book.audiobookInfo.allowDownload === 'boolean'
        ? { allowDownload: book.audiobookInfo.allowDownload }
        : {}),
      ...(book.audiobookInfo.productionStatus
        ? { productionStatus: book.audiobookInfo.productionStatus }
        : {}),
      ...(typeof book.audiobookInfo.totalDurationSec === 'number'
        ? { totalDurationSec: Math.max(0, Math.round(book.audiobookInfo.totalDurationSec)) }
        : {}),
      ...(typeof book.audiobookInfo.totalCharsUsed === 'number'
        ? { totalCharsUsed: Math.max(0, Math.round(book.audiobookInfo.totalCharsUsed)) }
        : {}),
      ...(typeof book.audiobookInfo.estimatedCostUsd === 'number'
        ? { estimatedCostUsd: Math.max(0, Number(book.audiobookInfo.estimatedCostUsd.toFixed(4))) }
        : {}),
      ...(typeof book.audiobookInfo.chaptersCompleted === 'number'
        ? { chaptersCompleted: Math.max(0, Math.round(book.audiobookInfo.chaptersCompleted)) }
        : {}),
      ...(book.audiobookInfo.lastProducedAt
        ? { lastProducedAt: clampString(book.audiobookInfo.lastProducedAt, 40) }
        : {}),
      ...(book.audiobookInfo.chapterAudioMeta && typeof book.audiobookInfo.chapterAudioMeta === 'object'
        ? {
            chapterAudioMeta: Object.fromEntries(
              Object.entries(book.audiobookInfo.chapterAudioMeta)
                .slice(0, 120)
                .filter(([, meta]) => meta && typeof meta.url === 'string' && /^https?:\/\//i.test(meta.url))
                .map(([chId, meta]) => [
                  chId,
                  {
                    publicId: clampString(meta.publicId || '', 260),
                    url: clampString(meta.url || '', 1200),
                    durationSec: Math.max(0, Math.round(safeFiniteNum(meta.durationSec, 0))),
                    bytes: Math.max(0, Math.round(safeFiniteNum(meta.bytes, 0))),
                    charsUsed: Math.max(0, Math.round(safeFiniteNum(meta.charsUsed, 0))),
                    voiceId: clampString(meta.voiceId || '', 80),
                    modelId: clampString(meta.modelId || '', 80),
                    generatedAt: clampString(meta.generatedAt || '', 40),
                  },
                ])
            ),
          }
        : {}),
      ...(Array.isArray(book.audiobookInfo.operationLogs)
        ? {
            operationLogs: book.audiobookInfo.operationLogs.slice(0, 25).map((entry) => ({
              id: clampString(entry.id || '', 64),
              timestamp: clampString(entry.timestamp || '', 40),
              ...(entry.chapterId ? { chapterId: clampString(entry.chapterId, 80) } : {}),
              ...(entry.chapterTitle ? { chapterTitle: clampString(entry.chapterTitle, 120) } : {}),
              action: clampString(entry.action || '', 80),
              status: entry.status === 'erro' ? 'erro' : entry.status === 'info' ? 'info' : 'ok',
              details: clampString(entry.details || '', 280),
              ...(typeof entry.charsUsed === 'number'
                ? { charsUsed: Math.max(0, Math.round(entry.charsUsed)) }
                : {}),
            })),
          }
        : {}),
    },
    prepress: {
      isbnChecked: Boolean(book.prepress.isbnChecked),
      reviewChecked: Boolean(book.prepress.reviewChecked),
      coverBleedChecked: Boolean(book.prepress.coverBleedChecked),
      catalogCardChecked: Boolean(book.prepress.catalogCardChecked),
      copyrightChecked: Boolean(book.prepress.copyrightChecked),
      audioTestedChecked: Boolean(book.prepress.audioTestedChecked),
      pricingChecked: Boolean(book.prepress.pricingChecked),
      termsChecked: Boolean(book.prepress.termsChecked),
    },
    updatedAt: serverTimestamp(),
  };

  if (isCreate) {
    return { ...payload, createdAt: serverTimestamp() };
  }
  return payload;
}

function sanitizeChapterPayload(chapter: Chapter, isCreate: boolean) {
  const safeUrl = (chapter.audioUrl || '').trim();
  const validAudioUrl = /^https?:\/\//i.test(safeUrl)
    ? clampString(safeUrl, FIELD_LIMITS.audioUrl)
    : '';
  const payload = {
    bookId: chapter.bookId,
    ownerId: chapter.ownerId,
    title: clampString(chapter.title.trim() || 'Capítulo sem título', FIELD_LIMITS.chapterTitle),
    type: chapter.type || 'capitulo',
    orderIndex: Math.max(0, Math.min(1000, Math.round(Number(chapter.orderIndex) || 0))),
    content: clampString(chapter.content || '', FIELD_LIMITS.chapterContent),
    wordCount: countWords(chapter.content || ''),
    isSample: Boolean(chapter.isSample),
    audioUrl: validAudioUrl,
    audioDurationSec: Math.max(0, Math.min(86400, Math.round(Number(chapter.audioDurationSec) || 0))),
    audioSourceType: chapter.audioSourceType || 'nenhum',
    ...(chapter.titleColor ? { titleColor: normalizeHexColor(chapter.titleColor, '#1E3A8A') } : {}),
    ...(chapter.headingKind && ['capitulo', 'parte', 'subtitulo', 'cabecalho', 'texto'].includes(chapter.headingKind)
      ? { headingKind: chapter.headingKind }
      : {}),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    return { ...payload, createdAt: serverTimestamp() };
  }
  return payload;
}

function toSortMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof value === 'object') {
    const obj = value as { toMillis?: () => number; seconds?: number; nanoseconds?: number };
    if (typeof obj.toMillis === 'function') {
      try {
        return obj.toMillis();
      } catch {
        return 0;
      }
    }
    if (typeof obj.seconds === 'number') {
      return obj.seconds * 1000 + Math.floor((obj.nanoseconds || 0) / 1e6);
    }
  }
  return 0;
}

function sortBooksNewestFirst(list: Book[]): Book[] {
  return [...list].sort((a, b) => {
    const diff =
      (toSortMs(b.updatedAt) || toSortMs(b.createdAt)) -
      (toSortMs(a.updatedAt) || toSortMs(a.createdAt));
    if (diff !== 0) return diff;
    return b.id.localeCompare(a.id);
  });
}

export async function fetchPublishedBooks(): Promise<Book[]> {
  const path = 'books';
  try {
    const q = query(collection(db, path), where('status', '==', 'publicado'), limit(50));
    const snap = await getDocs(q);
    return sortBooksNewestFirst(
      snap.docs.map((d) => ({ ...(d.data() as Omit<Book, 'id'>), id: d.id }))
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchMyBooks(ownerId: string): Promise<Book[]> {
  const path = 'books';
  try {
    const q = query(collection(db, path), where('ownerId', '==', ownerId), limit(50));
    const snap = await getDocs(q);
    return sortBooksNewestFirst(
      snap.docs.map((d) => ({ ...(d.data() as Omit<Book, 'id'>), id: d.id }))
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createBook(book: Book, initialChapters: Chapter[] = []): Promise<void> {
  const bookPath = `books/${book.id}`;
  const bookRef = doc(db, 'books', book.id);
  let bookCreated = false;
  try {
    await setDoc(bookRef, sanitizeBookPayload(book, true));
    bookCreated = true;

    if (initialChapters.length > 0) {
      const batch = writeBatch(db);
      for (const ch of initialChapters) {
        batch.set(
          doc(db, 'books', book.id, 'chapters', ch.id),
          sanitizeChapterPayload({ ...ch, bookId: book.id, ownerId: book.ownerId }, true)
        );
      }
      await batch.commit();
    }
  } catch (error) {
    if (bookCreated) {
      try {
        await deleteDoc(bookRef);
      } catch {
        // Ignore rollback failure and surface the original chapter error
      }
      handleFirestoreError(error, OperationType.CREATE, `${bookPath}/chapters`);
    }
    handleFirestoreError(error, OperationType.CREATE, bookPath);
  }
}

export async function saveBookUpdate(book: Book): Promise<void> {
  const path = `books/${book.id}`;
  try {
    const { status: _ignoredStatus, ownerId: _ignoredOwner, ...updatable } = sanitizeBookPayload(book, false);
    await updateDoc(doc(db, 'books', book.id), updatable);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setBookStatus(bookId: string, status: 'rascunho' | 'publicado'): Promise<void> {
  const path = `books/${bookId}`;
  try {
    await updateDoc(doc(db, 'books', bookId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteBookWithChapters(bookId: string, chapters: Chapter[]): Promise<void> {
  const path = `books/${bookId}`;
  try {
    const batch = writeBatch(db);
    for (const ch of chapters) {
      batch.delete(doc(db, 'books', bookId, 'chapters', ch.id));
    }
    batch.delete(doc(db, 'books', bookId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchChaptersForOwner(bookId: string, ownerId: string): Promise<Chapter[]> {
  const path = `books/${bookId}/chapters`;
  try {
    const q = query(
      collection(db, 'books', bookId, 'chapters'),
      where('ownerId', '==', ownerId),
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as Omit<Chapter, 'id'>), id: d.id }))
      .sort((a, b) => a.orderIndex - b.orderIndex);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchSampleChapters(bookId: string): Promise<Chapter[]> {
  const path = `books/${bookId}/chapters`;
  try {
    const q = query(
      collection(db, 'books', bookId, 'chapters'),
      where('isSample', '==', true),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as Omit<Chapter, 'id'>), id: d.id }))
      .sort((a, b) => a.orderIndex - b.orderIndex);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveChapter(chapter: Chapter, isCreate: boolean): Promise<void> {
  const path = `books/${chapter.bookId}/chapters/${chapter.id}`;
  try {
    const ref = doc(db, 'books', chapter.bookId, 'chapters', chapter.id);
    if (isCreate) {
      await setDoc(ref, sanitizeChapterPayload(chapter, true));
    } else {
      const { bookId: _b, ownerId: _o, ...updatable } = sanitizeChapterPayload(chapter, false);
      await updateDoc(ref, updatable);
    }
  } catch (error) {
    handleFirestoreError(error, isCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function removeChapter(bookId: string, chapterId: string): Promise<void> {
  const path = `books/${bookId}/chapters/${chapterId}`;
  try {
    await deleteDoc(doc(db, 'books', bookId, 'chapters', chapterId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function importChaptersBatch(
  nextBook: Book,
  chaptersToCreate: Chapter[],
  chapterIdsToDelete: string[] = []
): Promise<void> {
  const bookPath = `books/${nextBook.id}`;
  const CHUNK_SIZE = 350;
  try {
    // 1. Write all new chapters first in chunked batches (safe against partial replace loss)
    for (let i = 0; i < chaptersToCreate.length; i += CHUNK_SIZE) {
      const slice = chaptersToCreate.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const ch of slice) {
        batch.set(
          doc(db, 'books', nextBook.id, 'chapters', ch.id),
          sanitizeChapterPayload({ ...ch, bookId: nextBook.id, ownerId: nextBook.ownerId }, true)
        );
      }
      await batch.commit();
    }

    // 2. Delete replaced chapters (only after new chapters are safely persisted) + update book metadata
    const uniqueDeleteIds = Array.from(
      new Set(chapterIdsToDelete.filter((id) => Boolean(id)))
    );
    const { status: _ignoredStatus, ownerId: _ignoredOwner, ...updatableBook } = sanitizeBookPayload(
      nextBook,
      false
    );

    if (uniqueDeleteIds.length === 0) {
      await updateDoc(doc(db, 'books', nextBook.id), updatableBook);
      return;
    }

    for (let i = 0; i < uniqueDeleteIds.length; i += CHUNK_SIZE) {
      const slice = uniqueDeleteIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const oldId of slice) {
        batch.delete(doc(db, 'books', nextBook.id, 'chapters', oldId));
      }
      if (i === 0) {
        batch.update(doc(db, 'books', nextBook.id), updatableBook);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, bookPath);
  }
}

export async function fetchStorePublic(ownerId: string): Promise<StorePublic | null> {
  const path = `stores/${ownerId}`;
  try {
    const snap = await getDoc(doc(db, 'stores', ownerId));
    if (!snap.exists()) return null;
    return snap.data() as StorePublic;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveStorePublic(store: StorePublic): Promise<void> {
  const path = `stores/${store.ownerId}`;
  const ref = doc(db, 'stores', store.ownerId);
  const safeCheckoutUrl = (store.externalCheckoutUrl || '').trim();
  const validCheckoutUrl = /^https?:\/\//i.test(safeCheckoutUrl)
    ? clampString(safeCheckoutUrl, FIELD_LIMITS.externalCheckoutUrl)
    : '';
  const data = {
    ownerId: store.ownerId,
    storeName: clampString(store.storeName || '', FIELD_LIMITS.storeName),
    tagline: clampString(store.tagline || '', FIELD_LIMITS.storeTagline),
    showPublicCheckout: Boolean(store.showPublicCheckout),
    paymentConfigured: Boolean(store.paymentConfigured),
    pixEnabled: Boolean(store.pixEnabled),
    pixKey: clampString(store.pixKey || '', FIELD_LIMITS.pixKey),
    pixReceiverName: clampString(store.pixReceiverName || '', FIELD_LIMITS.pixReceiverName),
    pixCity: clampString(store.pixCity || '', FIELD_LIMITS.pixCity),
    externalProvider: store.externalProvider || 'nenhum',
    externalCheckoutUrl: validCheckoutUrl,
    externalInstructions: clampString(store.externalInstructions || '', FIELD_LIMITS.externalInstructions),
    printShippingNote: clampString(store.printShippingNote || '', FIELD_LIMITS.printShippingNote),
    printShippingFlatFee: Math.max(0, Math.min(5000, Number(store.printShippingFlatFee) || 0)),
    updatedAt: serverTimestamp(),
  };
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const { ownerId: _ignore, ...updatable } = data;
      await updateDoc(ref, updatable);
    } else {
      await setDoc(ref, data);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchStorePrivate(ownerId: string): Promise<StorePrivate | null> {
  const path = `stores/${ownerId}/private/config`;
  try {
    const snap = await getDoc(doc(db, 'stores', ownerId, 'private', 'config'));
    if (!snap.exists()) return null;
    return snap.data() as StorePrivate;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveStorePrivate(data: StorePrivate): Promise<void> {
  const path = `stores/${data.ownerId}/private/config`;
  const ref = doc(db, 'stores', data.ownerId, 'private', 'config');
  const payload = {
    ownerId: data.ownerId,
    contactEmail: clampString(data.contactEmail || '', FIELD_LIMITS.contactEmail),
    gatewayNotes: clampString(data.gatewayNotes || '', FIELD_LIMITS.gatewayNotes),
    royaltyPercent: Math.max(0, Math.min(100, Number(data.royaltyPercent) || 0)),
    kenpRateBrl: Math.max(0, Math.min(50, Number(data.kenpRateBrl) || 0)),
    audioRatePerMinBrl: Math.max(0, Math.min(50, Number(data.audioRatePerMinBrl) || 0)),
    updatedAt: serverTimestamp(),
  };
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const { ownerId: _ignore, ...updatable } = payload;
      await updateDoc(ref, updatable);
    } else {
      await setDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createOrderRecord(order: Omit<Order, 'createdAt' | 'updatedAt'>): Promise<void> {
  const path = `orders/${order.id}`;
  try {
    await setDoc(doc(db, 'orders', order.id), {
      buyerId: order.buyerId,
      sellerId: order.sellerId,
      bookId: order.bookId,
      bookTitle: clampString(order.bookTitle, FIELD_LIMITS.title),
      format: order.format,
      quantity: Math.max(1, Math.min(100, Math.round(order.quantity))),
      unitPrice: Math.round(Math.max(0, Math.min(100000, Number(order.unitPrice))) * 100) / 100,
      shippingFee: Math.round(Math.max(0, Math.min(5000, Number(order.shippingFee))) * 100) / 100,
      totalAmount: Math.round(Math.max(0, Math.min(10000000, Number(order.totalAmount))) * 100) / 100,
      status: 'aguardando_pagamento',
      paymentMethod: order.paymentMethod,
      buyerName: clampString(order.buyerName.trim(), FIELD_LIMITS.buyerName),
      buyerContact: clampString(order.buyerContact.trim(), FIELD_LIMITS.buyerContact),
      shippingAddress: clampString(order.shippingAddress.trim(), FIELD_LIMITS.shippingAddress),
      notes: clampString(order.notes.trim(), FIELD_LIMITS.orderNotes),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchSellerOrders(sellerId: string): Promise<Order[]> {
  const path = 'orders';
  try {
    const q = query(collection(db, path), where('sellerId', '==', sellerId), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<Order, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateOrderStatus(
  orderId: string,
  status: Order['status'],
  notes?: string
): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    const payload: Record<string, unknown> = {
      status,
      updatedAt: serverTimestamp(),
    };
    if (notes !== undefined) {
      payload.notes = clampString(notes, FIELD_LIMITS.orderNotes);
    }
    await updateDoc(doc(db, 'orders', orderId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchChaptersForBuyer(bookId: string): Promise<Chapter[]> {
  const path = `books/${bookId}/chapters`;
  try {
    const q = query(collection(db, path), limit(500));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as Omit<Chapter, 'id'>), id: d.id }))
      .sort((a, b) => a.orderIndex - b.orderIndex);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchBuyerOrders(buyerId: string): Promise<Order[]> {
  const path = 'orders';
  try {
    const q = query(collection(db, path), where('buyerId', '==', buyerId), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<Order, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchBuyerEntitlements(buyerId: string): Promise<Entitlement[]> {
  const path = 'entitlements';
  try {
    const q = query(collection(db, path), where('buyerId', '==', buyerId), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<Entitlement, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function markOrderPaidAndGrantAccess(order: Order): Promise<void> {
  const entitlementId = `${order.buyerId}_${order.bookId}`;
  const path = `orders/${order.id}`;
  try {
    const entRef = doc(db, 'entitlements', entitlementId);
    const existingSnap = await getDoc(entRef);
    const batch = writeBatch(db);

    batch.update(doc(db, 'orders', order.id), {
      status: 'pago',
      updatedAt: serverTimestamp(),
    });

    if (existingSnap.exists()) {
      const prev = existingSnap.data() as Omit<Entitlement, 'id'>;
      batch.update(entRef, {
        hasEbook: Boolean(prev.hasEbook || order.format === 'ebook'),
        hasAudiobook: Boolean(prev.hasAudiobook || order.format === 'audiobook'),
        hasPrint: Boolean(prev.hasPrint || order.format === 'fisico'),
        orderId: order.id,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(entRef, {
        buyerId: order.buyerId,
        sellerId: order.sellerId,
        bookId: order.bookId,
        bookTitle: clampString(order.bookTitle, FIELD_LIMITS.title),
        orderId: order.id,
        hasEbook: order.format === 'ebook',
        hasAudiobook: order.format === 'audiobook',
        hasPrint: order.format === 'fisico',
        grantedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordReadingLog(
  log: Omit<ReadingLog, 'id' | 'createdAt'>
): Promise<void> {
  const id = createSafeId('rl');
  const path = `readingLogs/${id}`;
  try {
    await setDoc(doc(db, 'readingLogs', id), {
      readerId: log.readerId,
      authorId: log.authorId,
      bookId: log.bookId,
      bookTitle: clampString(log.bookTitle, FIELD_LIMITS.title),
      mode: log.mode,
      pagesRead: Math.max(0, Math.min(500, Math.round(log.pagesRead))),
      minutesListened: Math.max(0, Math.min(600, Math.round(log.minutesListened))),
      isSample: Boolean(log.isSample),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchAuthorReadingLogs(authorId: string): Promise<ReadingLog[]> {
  const path = 'readingLogs';
  try {
    const q = query(collection(db, path), where('authorId', '==', authorId), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<ReadingLog, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// --- Platform Finance Config (Public Read / Admin Write) ---
export async function fetchPlatformFinanceConfig(): Promise<PlatformFinanceConfig | null> {
  const path = 'platformConfig/finance';
  try {
    const snap = await getDoc(doc(db, 'platformConfig', 'finance'));
    if (!snap.exists()) return null;
    return { ...(snap.data() as Omit<PlatformFinanceConfig, 'id'>), id: snap.id };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function savePlatformFinanceConfig(cfg: PlatformFinanceConfig): Promise<void> {
  const path = 'platformConfig/finance';
  const safeUrl = (v: string) => {
    const trimmed = (v || '').trim();
    return /^https?:\/\//i.test(trimmed) || /^\/assets\//.test(trimmed)
      ? clampString(trimmed, 1000)
      : '';
  };
  try {
    await setDoc(doc(db, 'platformConfig', 'finance'), {
      pixOfficialLink: safeUrl(cfg.pixOfficialLink).slice(0, 500),
      pixKey: clampString((cfg.pixKey || '').trim(), 160),
      pixKeyValidated: Boolean(cfg.pixKeyValidated),
      pixQrCodeUrl: safeUrl(cfg.pixQrCodeUrl),
      pixReceiverName: clampString((cfg.pixReceiverName || '').trim(), 140),
      pixInstructions: clampString((cfg.pixInstructions || '').trim(), 1000),
      nubankInstitution: clampString((cfg.nubankInstitution || '').trim(), 120),
      nubankBankCode: clampString((cfg.nubankBankCode || '').trim(), 16),
      nubankAgency: clampString((cfg.nubankAgency || '').trim(), 16),
      nubankAccount: clampString((cfg.nubankAccount || '').trim(), 32),
      wiseReceiverName: clampString((cfg.wiseReceiverName || '').trim(), 140),
      wiseNotes: clampString((cfg.wiseNotes || '').trim(), 600),
      commissionPercent: Math.max(0, Math.min(100, Number(cfg.commissionPercent) || 0)),
      supportContactEmail: clampString((cfg.supportContactEmail || '').trim(), 160),
      supportContactWhatsapp: clampString((cfg.supportContactWhatsapp || '').trim(), 40),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// --- Admin Auth & Management ---
export async function fetchAdminProfile(uid: string): Promise<AdminUser | null> {
  const path = `admins/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    if (!snap.exists()) return null;
    return { ...(snap.data() as Omit<AdminUser, 'id'>), id: snap.id };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function bootstrapFirstAdmin(uid: string, email: string, displayName: string): Promise<AdminUser> {
  const path = `admins/${uid}`;
  try {
    const payload = {
      email: clampString(email, 160),
      displayName: clampString(displayName || 'Administrador', 120),
      role: 'super_admin' as AdminRole,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'admins', uid), payload);
    return { id: uid, email: payload.email, displayName: payload.displayName, role: 'super_admin', active: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchAllAdmins(): Promise<AdminUser[]> {
  const path = 'admins';
  try {
    const snap = await getDocs(query(collection(db, path), limit(50)));
    return snap.docs.map((d) => ({ ...(d.data() as Omit<AdminUser, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveAdminUser(
  uid: string,
  data: { email: string; displayName: string; role: AdminRole; active: boolean },
  isCreate: boolean
): Promise<void> {
  const path = `admins/${uid}`;
  try {
    if (isCreate) {
      await setDoc(doc(db, 'admins', uid), {
        email: clampString(data.email.trim(), 160),
        displayName: clampString(data.displayName.trim() || 'Administrador', 120),
        role: data.role,
        active: Boolean(data.active),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'admins', uid), {
        displayName: clampString(data.displayName.trim() || 'Administrador', 120),
        role: data.role,
        active: Boolean(data.active),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function fetchAllBooksAdmin(): Promise<Book[]> {
  const path = 'books';
  try {
    const snap = await getDocs(query(collection(db, path), limit(150)));
    return sortBooksNewestFirst(
      snap.docs.map((d) => ({ ...(d.data() as Omit<Book, 'id'>), id: d.id }))
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllOrdersAdmin(): Promise<Order[]> {
  const path = 'orders';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    return snap.docs.map((d) => ({ ...(d.data() as Omit<Order, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllReadingLogsAdmin(): Promise<ReadingLog[]> {
  const path = 'readingLogs';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    return snap.docs.map((d) => ({ ...(d.data() as Omit<ReadingLog, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// --- Payouts / Refunds / Chargebacks ---
export async function fetchAllPayoutsAdmin(): Promise<PayoutRecord[]> {
  const path = 'payouts';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    return snap.docs.map((d) => ({ ...(d.data() as Omit<PayoutRecord, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createPayoutRecord(
  record: Omit<PayoutRecord, 'id' | 'createdAt' | 'updatedAt'>
): Promise<PayoutRecord> {
  const id = createSafeId('pay');
  const path = `payouts/${id}`;
  try {
    const payload = {
      type: record.type,
      status: record.status,
      recipientId: clampString(record.recipientId || '', 128),
      recipientName: clampString(record.recipientName.trim() || 'Destinatário', 140),
      orderId: clampString(record.orderId || '', 128),
      amount: Math.max(0, Math.min(10000000, Number(record.amount) || 0)),
      method: clampString(record.method || 'Pix', 80),
      reference: clampString(record.reference || '', 200),
      notes: clampString(record.notes || '', 600),
      createdBy: record.createdBy,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'payouts', id), payload);
    return { ...record, id };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePayoutStatus(
  id: string,
  status: PayoutStatus,
  reference?: string,
  notes?: string
): Promise<void> {
  const path = `payouts/${id}`;
  try {
    const updates: Record<string, unknown> = { status, updatedAt: serverTimestamp() };
    if (reference !== undefined) updates.reference = clampString(reference, 200);
    if (notes !== undefined) updates.notes = clampString(notes, 600);
    await updateDoc(doc(db, 'payouts', id), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- Categories ---
export async function fetchCategories(includeInactive = false): Promise<CategoryItem[]> {
  const path = 'categories';
  try {
    const q = includeInactive
      ? query(collection(db, path), limit(100))
      : query(collection(db, path), where('active', '==', true), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<CategoryItem, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCategory(
  name: string,
  description: string,
  active: boolean,
  existingId?: string
): Promise<CategoryItem> {
  const id = existingId || createSafeId('cat');
  const path = `categories/${id}`;
  try {
    await setDoc(doc(db, 'categories', id), {
      name: clampString(name.trim(), 80),
      description: clampString(description.trim(), 240),
      active: Boolean(active),
      createdAt: serverTimestamp(),
    });
    return { id, name: name.trim(), description: description.trim(), active };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// --- Support Tickets ---
export async function createSupportTicket(
  data: Omit<SupportTicket, 'id' | 'status' | 'adminNote' | 'createdAt' | 'updatedAt'>
): Promise<SupportTicket> {
  const id = createSafeId('sup');
  const path = `supportTickets/${id}`;
  try {
    await setDoc(doc(db, 'supportTickets', id), {
      userId: data.userId,
      userName: clampString(data.userName.trim(), 120),
      userEmail: clampString(data.userEmail.trim(), 160),
      subject: clampString(data.subject.trim(), 140),
      message: clampString(data.message.trim(), 2000),
      orderId: clampString(data.orderId.trim(), 128),
      status: 'aberto',
      adminNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ...data, id, status: 'aberto', adminNote: '' };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchAllSupportTickets(): Promise<SupportTicket[]> {
  const path = 'supportTickets';
  try {
    const snap = await getDocs(query(collection(db, path), limit(150)));
    return snap.docs.map((d) => ({ ...(d.data() as Omit<SupportTicket, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateSupportTicket(
  id: string,
  status: TicketStatus,
  adminNote: string
): Promise<void> {
  const path = `supportTickets/${id}`;
  try {
    await updateDoc(doc(db, 'supportTickets', id), {
      status,
      adminNote: clampString(adminNote, 1000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- Audit Logs (Immutable) ---
export async function recordAdminLog(
  log: Omit<AdminLog, 'id' | 'createdAt'>
): Promise<AdminLog> {
  const id = createSafeId('log');
  const path = `adminLogs/${id}`;
  try {
    await setDoc(doc(db, 'adminLogs', id), {
      adminId: log.adminId,
      adminEmail: clampString(log.adminEmail, 160),
      action: clampString(log.action, 100),
      targetType: clampString(log.targetType, 60),
      targetId: clampString(log.targetId || '', 128),
      details: clampString(log.details || '', 600),
      createdAt: serverTimestamp(),
    });
    return { ...log, id };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchAdminLogs(): Promise<AdminLog[]> {
  const path = 'adminLogs';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    return snap.docs.map((d) => ({ ...(d.data() as Omit<AdminLog, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// --- Reader Reviews: Books & Platform ---
export async function fetchBookReviews(maxCount = 200): Promise<BookReview[]> {
  const path = 'bookReviews';
  try {
    const q = query(
      collection(db, path),
      where('rating', '>=', 1),
      where('rating', '<=', 5),
      limit(maxCount)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<BookReview, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveBookReview(input: {
  userId: string;
  userName: string;
  bookId: string;
  bookTitle: string;
  rating: number;
  comment: string;
}): Promise<BookReview> {
  const reviewId = `${input.userId}_${input.bookId}`;
  const path = `bookReviews/${reviewId}`;
  const ref = doc(db, 'bookReviews', reviewId);
  const safeRating = Math.max(1, Math.min(5, Math.round(Number(input.rating) || 5)));
  const safeName = clampString((input.userName || 'Leitor').trim() || 'Leitor', FIELD_LIMITS.reviewUserName);
  const safeTitle = clampString((input.bookTitle || 'Livro').trim() || 'Livro', FIELD_LIMITS.title);
  const safeComment = clampString((input.comment || '').trim(), FIELD_LIMITS.reviewComment);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        userName: safeName,
        bookTitle: safeTitle,
        rating: safeRating,
        comment: safeComment,
        updatedAt: serverTimestamp(),
      });
      const prev = existingSnap.data() as Omit<BookReview, 'id'>;
      return {
        ...prev,
        id: reviewId,
        userName: safeName,
        bookTitle: safeTitle,
        rating: safeRating,
        comment: safeComment,
        updatedAt: new Date(),
      };
    }
    await setDoc(ref, {
      userId: input.userId,
      userName: safeName,
      bookId: input.bookId,
      bookTitle: safeTitle,
      rating: safeRating,
      comment: safeComment,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = new Date();
    return {
      id: reviewId,
      userId: input.userId,
      userName: safeName,
      bookId: input.bookId,
      bookTitle: safeTitle,
      rating: safeRating,
      comment: safeComment,
      createdAt: now,
      updatedAt: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteBookReview(reviewId: string): Promise<void> {
  const path = `bookReviews/${reviewId}`;
  try {
    await deleteDoc(doc(db, 'bookReviews', reviewId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchPlatformReviews(maxCount = 120): Promise<PlatformReview[]> {
  const path = 'platformReviews';
  try {
    const q = query(
      collection(db, path),
      where('rating', '>=', 1),
      where('rating', '<=', 5),
      limit(maxCount)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<PlatformReview, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function savePlatformReview(input: {
  userId: string;
  userName: string;
  rating: number;
  comment: string;
}): Promise<PlatformReview> {
  const path = `platformReviews/${input.userId}`;
  const ref = doc(db, 'platformReviews', input.userId);
  const safeRating = Math.max(1, Math.min(5, Math.round(Number(input.rating) || 5)));
  const safeName = clampString((input.userName || 'Leitor').trim() || 'Leitor', FIELD_LIMITS.reviewUserName);
  const safeComment = clampString((input.comment || '').trim(), FIELD_LIMITS.reviewComment);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        userName: safeName,
        rating: safeRating,
        comment: safeComment,
        updatedAt: serverTimestamp(),
      });
      const prev = existingSnap.data() as Omit<PlatformReview, 'id'>;
      return {
        ...prev,
        id: input.userId,
        userName: safeName,
        rating: safeRating,
        comment: safeComment,
        updatedAt: new Date(),
      };
    }
    await setDoc(ref, {
      userId: input.userId,
      userName: safeName,
      rating: safeRating,
      comment: safeComment,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = new Date();
    return {
      id: input.userId,
      userId: input.userId,
      userName: safeName,
      rating: safeRating,
      comment: safeComment,
      createdAt: now,
      updatedAt: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePlatformReview(userId: string): Promise<void> {
  const path = `platformReviews/${userId}`;
  try {
    await deleteDoc(doc(db, 'platformReviews', userId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Manual Club Subscriptions (Nubank / Wise Brasil) ---
export async function fetchMyClubSubscription(
  userId: string
): Promise<ClubSubscriptionRecord | null> {
  const path = `clubSubscriptions/${userId}`;
  try {
    const snap = await getDoc(doc(db, 'clubSubscriptions', userId));
    if (!snap.exists()) return null;
    return { ...(snap.data() as Omit<ClubSubscriptionRecord, 'id'>), id: snap.id };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function requestClubSubscription(input: {
  userId: string;
  userName: string;
  userEmail: string;
  bank: ClubSubscriptionBank;
  note: string;
}): Promise<ClubSubscriptionRecord> {
  const path = `clubSubscriptions/${input.userId}`;
  const ref = doc(db, 'clubSubscriptions', input.userId);
  const safeName = clampString((input.userName || 'Leitor').trim() || 'Leitor', 120);
  const safeEmail = clampString((input.userEmail || '').trim(), 160);
  const safeNote = clampString((input.note || '').trim(), 300);
  const safeBank: ClubSubscriptionBank = input.bank === 'wise' ? 'wise' : 'nubank';
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        userName: safeName,
        userEmail: safeEmail,
        bank: safeBank,
        amountBrl: CLUB_SUBSCRIPTION_PRICE_BRL,
        note: safeNote,
        status: 'aguardando_pagamento',
        expiresAtMs: 0,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        userId: input.userId,
        userName: safeName,
        userEmail: safeEmail,
        bank: safeBank,
        amountBrl: CLUB_SUBSCRIPTION_PRICE_BRL,
        note: safeNote,
        status: 'aguardando_pagamento',
        expiresAtMs: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      id: input.userId,
      userId: input.userId,
      userName: safeName,
      userEmail: safeEmail,
      bank: safeBank,
      amountBrl: CLUB_SUBSCRIPTION_PRICE_BRL,
      note: safeNote,
      status: 'aguardando_pagamento',
      expiresAtMs: 0,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAllClubSubscriptionsAdmin(): Promise<ClubSubscriptionRecord[]> {
  const path = 'clubSubscriptions';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<ClubSubscriptionRecord, 'id'>),
      id: d.id,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateClubSubscriptionAdmin(
  userId: string,
  status: ClubSubscriptionStatus,
  expiresAtMs: number
): Promise<void> {
  const path = `clubSubscriptions/${userId}`;
  try {
    await updateDoc(doc(db, 'clubSubscriptions', userId), {
      status,
      expiresAtMs: Math.max(0, Math.round(expiresAtMs)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}


