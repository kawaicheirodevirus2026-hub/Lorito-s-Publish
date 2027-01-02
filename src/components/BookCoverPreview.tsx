import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type SyntheticEvent } from 'react';
import { BookCover } from '../types/publishing';
import { CoverSlot, getLocalCoverImage } from '../lib/coverDb';
import {
  BRAND_STAMP_LOCKUP_SRC,
  BRAND_STAMP_MARK_SRC,
  resolveAssetUrl,
} from '../lib/assets';
import { encodeEan13Barcode, formatIsbnLabel } from '../lib/barcode';
import { cleanSynopsisText, formatCurrencyBRL } from '../types/publishing';

interface BookCoverPreviewProps {
  bookId?: string;
  title: string;
  subtitle?: string;
  authorName: string;
  publisher?: string;
  synopsis?: string;
  isbn?: string;
  category?: string;
  cover: BookCover;
  variant?: 'front' | 'back' | 'digital';
  size?: 'sm' | 'md' | 'lg' | 'fill';
  className?: string;
  localRefreshKey?: number;
  onImageDimensions?: (width: number, height: number) => void;
  interactiveBrandLogo?: boolean;
  onBrandLogoPositionChange?: (x: number, y: number) => void;
  interactiveBarcode?: boolean;
  onBarcodePositionChange?: (x: number, y: number) => void;
  printPriceBrl?: number;
}

export function BookCoverPreview({
  bookId,
  title,
  subtitle,
  authorName,
  publisher,
  synopsis,
  isbn,
  category,
  cover,
  variant = 'front',
  size = 'md',
  className = '',
  localRefreshKey = 0,
  onImageDimensions,
  interactiveBrandLogo = false,
  onBrandLogoPositionChange,
  interactiveBarcode = false,
  onBarcodePositionChange,
  printPriceBrl,
}: BookCoverPreviewProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [localUrl, setLocalUrl] = useState<string>('');
  const [detectedRatio, setDetectedRatio] = useState<number | null>(null);
  const [draggingTarget, setDraggingTarget] = useState<'logo' | 'barcode' | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Load locally uploaded custom image from IndexedDB for the requested variant
  useEffect(() => {
    let cancelled = false;
    let createdObjectUrl = '';

    const loadLocal = async () => {
      if (!bookId) {
        setLocalUrl('');
        return;
      }
      const primarySlot: CoverSlot =
        variant === 'back' ? 'back' : variant === 'digital' ? 'digital' : 'front';
      let rec = await getLocalCoverImage(bookId, primarySlot).catch(() => null);
      if (!rec && variant === 'digital') {
        rec = await getLocalCoverImage(bookId, 'front').catch(() => null);
      }
      if (cancelled) return;
      if (rec?.blob) {
        createdObjectUrl = URL.createObjectURL(rec.blob);
        setLocalUrl(createdObjectUrl);
      } else {
        setLocalUrl('');
      }
    };

    void loadLocal();

    return () => {
      cancelled = true;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [bookId, variant, localRefreshKey]);

  const resolvedImageUrl =
    localUrl ||
    resolveAssetUrl(
      variant === 'back'
        ? cover.backImageUrl || ''
        : variant === 'digital'
          ? cover.digitalImageUrl || cover.imageUrl || ''
          : cover.imageUrl || ''
    );

  useEffect(() => {
    setImgFailed(false);
    setDetectedRatio(null);
  }, [resolvedImageUrl]);

  const handleImageLoad = (e: SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      const ratio = Math.max(0.35, Math.min(3.0, img.naturalWidth / img.naturalHeight));
      setDetectedRatio(ratio);
      if (onImageDimensions) {
        onImageDimensions(img.naturalWidth, img.naturalHeight);
      }
    }
  };

  const hasImage = Boolean(resolvedImageUrl) && !imgFailed;
  const showPhoto = hasImage;
  const pureCustomArtwork = hasImage && Boolean(cover.customArtworkMode);

  const aspectMode = cover.aspectRatioMode || 'auto';
  const storedRatio =
    cover.naturalRatio && Number.isFinite(cover.naturalRatio) && cover.naturalRatio > 0
      ? Math.max(0.35, Math.min(3.0, cover.naturalRatio))
      : null;

  const computedAspectRatio = (() => {
    if (aspectMode === '2:3') return '2 / 3';
    if (aspectMode === '3:4') return '3 / 4';
    if (aspectMode === '16:23') return '16 / 23';
    if (aspectMode === '1:1') return '1 / 1';
    if (hasImage && detectedRatio) return `${detectedRatio.toFixed(4)} / 1`;
    if (hasImage && storedRatio) return `${storedRatio.toFixed(4)} / 1`;
    return '2 / 3';
  })();

  const effectiveFit =
    cover.imageFit === 'cover'
      ? 'cover'
      : cover.imageFit === 'contain'
        ? pureCustomArtwork || aspectMode === 'auto'
          ? 'contain'
          : 'cover'
        : pureCustomArtwork
          ? 'contain'
          : 'cover';

  const scalePct =
    typeof cover.imageScale === 'number' && Number.isFinite(cover.imageScale)
      ? Math.max(50, Math.min(180, cover.imageScale))
      : 100;
  const offsetX =
    typeof cover.imageOffsetX === 'number' && Number.isFinite(cover.imageOffsetX)
      ? Math.max(0, Math.min(100, cover.imageOffsetX))
      : 50;
  const offsetY =
    typeof cover.imageOffsetY === 'number' && Number.isFinite(cover.imageOffsetY)
      ? Math.max(0, Math.min(100, cover.imageOffsetY))
      : 50;

  const imageStyle = {
    objectPosition: `${offsetX}% ${offsetY}%`,
    transform: scalePct !== 100 ? `scale(${scalePct / 100})` : undefined,
    transformOrigin: `${offsetX}% ${offsetY}%`,
  };

  const titleClass =
    size === 'sm'
      ? 'text-sm leading-tight'
      : size === 'md'
        ? 'text-lg leading-tight'
        : 'text-2xl sm:text-3xl leading-[1.1]';

  const paddingClass =
    size === 'sm' ? 'p-3' : size === 'md' ? 'p-5' : 'p-7';

  // Brand logo overlay logic
  const logoTarget = cover.brandLogoTarget || 'front';
  const showBrandLogo =
    Boolean(cover.brandLogoEnabled) &&
    (logoTarget === 'both' ||
      (logoTarget === 'back' && variant === 'back') ||
      (logoTarget === 'front' && (variant === 'front' || variant === 'digital')));
  const logoVariant = cover.brandLogoVariant || 'lockup';
  const logoSizePct =
    typeof cover.brandLogoSize === 'number' && Number.isFinite(cover.brandLogoSize)
      ? Math.max(8, Math.min(70, cover.brandLogoSize))
      : 30;
  const logoX =
    typeof cover.brandLogoX === 'number' && Number.isFinite(cover.brandLogoX)
      ? Math.max(0, Math.min(100, cover.brandLogoX))
      : 50;
  const logoY =
    typeof cover.brandLogoY === 'number' && Number.isFinite(cover.brandLogoY)
      ? Math.max(0, Math.min(100, cover.brandLogoY))
      : 88;
  const logoOpacity =
    typeof cover.brandLogoOpacity === 'number' && Number.isFinite(cover.brandLogoOpacity)
      ? Math.max(0.2, Math.min(1, cover.brandLogoOpacity / 100))
      : 1;

  const isDraggingLogo = draggingTarget === 'logo';
  const isDraggingBarcode = draggingTarget === 'barcode';

  const updatePointerCoords = (
    clientX: number,
    clientY: number,
    cb?: (x: number, y: number) => void
  ) => {
    if (!containerRef.current || !cb) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(0, Math.min(100, Math.round(((clientX - rect.left) / rect.width) * 100)));
    const ny = Math.max(0, Math.min(100, Math.round(((clientY - rect.top) / rect.height) * 100)));
    cb(nx, ny);
  };

  const handleLogoPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!interactiveBrandLogo || !onBrandLogoPositionChange) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingTarget('logo');
    updatePointerCoords(e.clientX, e.clientY, onBrandLogoPositionChange);
  };

  const handleLogoPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDraggingLogo) return;
    e.preventDefault();
    updatePointerCoords(e.clientX, e.clientY, onBrandLogoPositionChange);
  };

  const handleLogoPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDraggingLogo) return;
    e.preventDefault();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDraggingTarget(null);
  };

  const handleBarcodePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!interactiveBarcode || !onBarcodePositionChange) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingTarget('barcode');
    updatePointerCoords(e.clientX, e.clientY, onBarcodePositionChange);
  };

  const handleBarcodePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDraggingBarcode) return;
    e.preventDefault();
    updatePointerCoords(e.clientX, e.clientY, onBarcodePositionChange);
  };

  const handleBarcodePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDraggingBarcode) return;
    e.preventDefault();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDraggingTarget(null);
  };

  const renderBarcodeOverlay = () => {
    if (variant !== 'back' || !cover.barcodeEnabled) return null;
    const barcodeData = encodeEan13Barcode(isbn);
    const barcodeSizePct =
      typeof cover.barcodeSize === 'number' && Number.isFinite(cover.barcodeSize)
        ? Math.max(15, Math.min(68, cover.barcodeSize))
        : 38;
    const barcodeX =
      typeof cover.barcodeX === 'number' && Number.isFinite(cover.barcodeX)
        ? Math.max(0, Math.min(100, cover.barcodeX))
        : 72;
    const barcodeY =
      typeof cover.barcodeY === 'number' && Number.isFinite(cover.barcodeY)
        ? Math.max(0, Math.min(100, cover.barcodeY))
        : 86;

    const interactiveClasses = interactiveBarcode
      ? `cursor-grab active:cursor-grabbing touch-none ${
          isDraggingBarcode
            ? 'ring-2 ring-[#F1D98A]'
            : 'hover:ring-1 hover:ring-[#D6AD45]/80'
        }`
      : 'pointer-events-none';

    return (
      <div
        onPointerDown={handleBarcodePointerDown}
        onPointerMove={handleBarcodePointerMove}
        onPointerUp={handleBarcodePointerUp}
        onPointerCancel={handleBarcodePointerUp}
        title={interactiveBarcode ? 'Arraste para posicionar o código de barras' : undefined}
        className={`absolute z-20 select-none bg-white text-[#111111] rounded-sm shadow-[0_3px_10px_rgba(0,0,0,0.4)] p-[2.2%] ${interactiveClasses}`}
        style={{
          left: `${barcodeX}%`,
          top: `${barcodeY}%`,
          width: `${barcodeSizePct}%`,
          transform: 'translate(-50%, -50%)',
          containerType: 'inline-size',
        }}
      >
        <div className="flex items-center justify-between gap-[4%] leading-none mb-[4%]">
          <span
            className="font-mono font-semibold text-[#111111] truncate"
            style={{ fontSize: '6.8cqw' }}
          >
            {formatIsbnLabel(isbn)}
          </span>
          {cover.barcodeShowPrice && typeof printPriceBrl === 'number' && printPriceBrl > 0 && (
            <span
              className="font-mono font-bold text-[#111111] shrink-0"
              style={{ fontSize: '6.4cqw' }}
            >
              {formatCurrencyBRL(printPriceBrl)}
            </span>
          )}
        </div>
        {barcodeData ? (
          <svg
            viewBox={`-9 0 ${barcodeData.totalModules + 14} 58`}
            className="w-full h-auto block"
            role="img"
            aria-label={`Código de barras EAN-13 ${barcodeData.digits}`}
          >
            {barcodeData.bars.map((bar, idx) => (
              <rect
                key={idx}
                x={bar.x}
                y={0}
                width={bar.width}
                height={bar.tall ? 50 : 43}
                fill="#111111"
              />
            ))}
            <text
              x={-6}
              y={55}
              fontSize="10"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              fill="#111111"
            >
              {barcodeData.firstDigit}
            </text>
            <text
              x={24}
              y={55}
              fontSize="10"
              textAnchor="middle"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              fill="#111111"
            >
              {barcodeData.leftGroup}
            </text>
            <text
              x={70}
              y={55}
              fontSize="10"
              textAnchor="middle"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              fill="#111111"
            >
              {barcodeData.rightGroup}
            </text>
          </svg>
        ) : (
          <div
            className="py-[10%] px-[4%] text-center border border-dashed border-[#999] text-[#444] font-mono leading-tight"
            style={{ fontSize: '7.5cqw' }}
          >
            Gere um ISBN-13 na Etapa 1 para gerar as barras
          </div>
        )}
      </div>
    );
  };

  const renderBrandLogoOverlay = () => {
    if (!showBrandLogo) return null;
    const interactiveClasses = interactiveBrandLogo
      ? `cursor-grab active:cursor-grabbing touch-none ${
          isDraggingLogo ? 'ring-2 ring-[#F1D98A] rounded-lg' : 'hover:ring-1 hover:ring-[#D6AD45]/80 rounded-lg'
        }`
      : 'pointer-events-none';

    return (
      <div
        onPointerDown={handleLogoPointerDown}
        onPointerMove={handleLogoPointerMove}
        onPointerUp={handleLogoPointerUp}
        onPointerCancel={handleLogoPointerUp}
        title={interactiveBrandLogo ? 'Arraste para posicionar o logotipo na capa' : undefined}
        className={`absolute z-20 select-none ${interactiveClasses}`}
        style={{
          left: `${logoX}%`,
          top: `${logoY}%`,
          width: `${logoSizePct}%`,
          transform: 'translate(-50%, -50%)',
          opacity: logoOpacity,
        }}
      >
        {logoVariant === 'lockup' && (
          <img
            src={BRAND_STAMP_LOCKUP_SRC}
            alt="Lorito's Publish"
            draggable={false}
            className="w-full h-auto block drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]"
          />
        )}

        {logoVariant === 'symbol' && (
          <img
            src={BRAND_STAMP_MARK_SRC}
            alt="Símbolo Lorito's Publish"
            draggable={false}
            className="w-full h-auto block drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]"
          />
        )}

        {logoVariant === 'medal' && (
          <div
            className="w-full aspect-square rounded-full bg-[#101625]/92 border-2 border-[#D6AD45] p-[10%] flex flex-col items-center justify-center shadow-[0_4px_14px_rgba(0,0,0,0.55)]"
            style={{ containerType: 'inline-size' }}
          >
            <div className="w-full h-full rounded-full border border-[#F1D98A]/45 flex flex-col items-center justify-center px-[6%] gap-[5%]">
              <img
                src={BRAND_STAMP_MARK_SRC}
                alt="Selo Lorito's Publish"
                draggable={false}
                className="w-[68%] h-auto block"
              />
              <span
                className="font-serif font-semibold uppercase tracking-[0.08em] text-[#F1D98A] leading-none text-center whitespace-nowrap"
                style={{ fontSize: '13cqw' }}
              >
                Lorito&apos;s
              </span>
              <span
                className="font-sans uppercase tracking-[0.18em] text-white/90 leading-none text-center whitespace-nowrap"
                style={{ fontSize: '8.5cqw' }}
              >
                Publish
              </span>
            </div>
          </div>
        )}

        {logoVariant === 'badge' && (
          <div
            className="w-full rounded-md bg-[#101625]/92 border border-[#D6AD45] px-[7%] py-[5%] flex items-center justify-center gap-[6%] shadow-[0_4px_12px_rgba(0,0,0,0.55)]"
            style={{ containerType: 'inline-size' }}
          >
            <img
              src={BRAND_STAMP_MARK_SRC}
              alt="Lorito's Publish"
              draggable={false}
              className="w-[30%] h-auto shrink-0 block"
            />
            <div className="min-w-0 flex flex-col justify-center leading-[1.08]">
              <span
                className="font-serif font-semibold uppercase tracking-[0.05em] text-[#F1D98A] whitespace-nowrap"
                style={{ fontSize: '11.5cqw' }}
              >
                Lorito&apos;s
              </span>
              <span
                className="font-sans uppercase tracking-[0.18em] text-white/90 whitespace-nowrap"
                style={{ fontSize: '7.5cqw' }}
              >
                Publish
              </span>
            </div>
          </div>
        )}
      </div>
    );
  };

  if (variant === 'back') {
    const showBackText = cover.backSynopsisEnabled !== false;
    return (
      <div
        ref={containerRef}
        className={`relative w-full overflow-hidden rounded-lg select-none shadow-sm ${className}`}
        style={{
          aspectRatio: computedAspectRatio,
          backgroundColor: pureCustomArtwork ? '#0A0F1C' : cover.backgroundColor || '#141D2E',
          color: cover.textColor || '#FFFFFF',
          containerType: 'inline-size',
        }}
      >
        {hasImage ? (
          <>
            <img
              src={resolvedImageUrl}
              alt={`Contracapa do livro ${title}`}
              referrerPolicy="no-referrer"
              onLoad={handleImageLoad}
              onError={() => setImgFailed(true)}
              style={imageStyle}
              className={`absolute inset-0 w-full h-full transition-transform duration-150 ${
                effectiveFit === 'contain' ? 'object-contain' : 'object-cover'
              }`}
            />
            {showBackText && !pureCustomArtwork && (
              <div className="absolute inset-0 bg-black/55" />
            )}
          </>
        ) : (
          <div
            className="absolute inset-0 opacity-20"
            style={{
              backgroundImage: `radial-gradient(circle at 80% 80%, ${cover.accentColor || '#93C5FD'} 0%, transparent 55%)`,
            }}
          />
        )}

        {showBackText && !pureCustomArtwork && (
          <div className={`relative z-10 h-full flex flex-col justify-between ${paddingClass}`}>
            <div className="space-y-2 overflow-hidden">
              <p
                className="font-sans text-[10px] tracking-[0.14em] uppercase opacity-80"
                style={{ color: cover.accentColor || '#DBEAFE' }}
              >
                Contracapa · {category || 'Edição Independente'}
              </p>
              <p className="font-serif text-xs sm:text-[13px] leading-relaxed opacity-90 line-clamp-[10] whitespace-pre-line">
                {cleanSynopsisText(synopsis || '') ||
                  'Adicione a sinopse na Etapa 1 do Estúdio para exibi-la na contracapa do livro físico.'}
              </p>
            </div>

            <div className="flex items-end justify-between gap-2 pt-3 border-t border-white/15">
              <span className="font-sans text-[9px] uppercase tracking-[0.12em] opacity-75 truncate">
                {publisher || "Lorito's Publish"}
              </span>
              <span className="px-2 py-1 rounded bg-white text-[#14181F] font-mono text-[9px] shrink-0">
                ISBN {isbn || '000-00-00000'}
              </span>
            </div>
          </div>
        )}

        {renderBrandLogoOverlay()}
        {renderBarcodeOverlay()}

        {/* Subtle spine crease lighting on right side for back cover */}
        <div className="absolute inset-y-0 right-0 w-2.5 bg-gradient-to-l from-black/25 to-transparent pointer-events-none" />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`relative w-full overflow-hidden rounded-lg select-none shadow-sm ${className}`}
      style={{
        aspectRatio: computedAspectRatio,
        backgroundColor: pureCustomArtwork ? '#0A0F1C' : cover.backgroundColor || '#141D2E',
        color: cover.textColor || '#FFFFFF',
        containerType: 'inline-size',
      }}
    >
      {showPhoto ? (
        <>
          <img
            src={resolvedImageUrl}
            alt={`Capa do livro ${title}`}
            referrerPolicy="no-referrer"
            onLoad={handleImageLoad}
            onError={() => setImgFailed(true)}
            style={imageStyle}
            className={`absolute inset-0 w-full h-full transition-transform duration-150 ${
              effectiveFit === 'contain' ? 'object-contain' : 'object-cover'
            }`}
          />
          {!pureCustomArtwork && (
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/35" />
          )}
        </>
      ) : (
        <div
          className="absolute inset-0 opacity-20"
          style={{
            backgroundImage: `radial-gradient(circle at 20% 20%, ${cover.accentColor || '#93C5FD'} 0%, transparent 55%)`,
          }}
        />
      )}

      {!pureCustomArtwork && (
        <>
          {cover.template === 'moldura' && (
            <div
              className="absolute inset-3 border pointer-events-none"
              style={{ borderColor: cover.accentColor || 'rgba(255,255,255,0.45)' }}
            />
          )}

          {cover.template === 'editorial' && (
            <div
              className="absolute top-0 left-0 right-0 h-2"
              style={{ backgroundColor: cover.accentColor || '#93C5FD' }}
            />
          )}

          <div className={`relative z-10 h-full flex flex-col justify-between ${paddingClass}`}>
            <div className="flex items-start justify-between gap-2">
              <span
                className={`font-sans tracking-[0.14em] uppercase truncate ${
                  size === 'sm' ? 'text-[9px]' : 'text-[11px]'
                } font-medium`}
                style={{ color: cover.accentColor || '#DBEAFE' }}
              >
                {authorName || 'Autor'}
              </span>
            </div>

            <div className={cover.template === 'classico' ? 'text-center' : 'text-left'}>
              {cover.tagline && size !== 'sm' && (
                <p className="text-[11px] font-sans opacity-80 mb-2 truncate">
                  {cover.tagline}
                </p>
              )}
              <h3 className={`font-serif font-semibold tracking-tight ${titleClass}`}>
                {title || 'Sem Título'}
              </h3>
              {subtitle && size !== 'sm' && (
                <p className="font-serif italic text-xs sm:text-sm opacity-85 mt-2 line-clamp-2">
                  {subtitle}
                </p>
              )}
            </div>

            <div
              className={`flex items-center ${
                cover.template === 'classico' ? 'justify-center' : 'justify-between'
              } gap-2 pt-2 border-t border-white/15`}
            >
              <span
                className={`font-sans tracking-[0.12em] uppercase opacity-75 truncate ${
                  size === 'sm' ? 'text-[8px]' : 'text-[10px]'
                }`}
              >
                {publisher || 'Edição do Autor'}
              </span>
            </div>
          </div>
        </>
      )}

      {renderBrandLogoOverlay()}

      {/* Subtle spine crease lighting */}
      <div className="absolute inset-y-0 left-0 w-2.5 bg-gradient-to-r from-black/25 to-transparent pointer-events-none" />
    </div>
  );
}
