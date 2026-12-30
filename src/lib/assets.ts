import heroPublishingDesk from '../assets/images/hero_publishing_desk_1797807263834.jpg';
import coverArchitectureMind from '../assets/images/cover_architecture_mind_1797807263055.jpg';
import coverBotanicalAudio from '../assets/images/cover_botanical_audio_1797807263587.jpg';
import coverOceanLiterature from '../assets/images/cover_ocean_literature_1797807262399.jpg';

export const HERO_IMAGE_SRC = heroPublishingDesk;

// Official Lorito's Publish visual identity assets cropped directly from the attached branding sheet.
export const BRAND_LOCKUP_SRC = '/assets/aistudio/loritos_publish_lockup.png';
export const BRAND_MARK_SRC = '/assets/aistudio/loritos_publish_mark.png';
export const BRAND_ICON_SRC = '/assets/aistudio/loritos_publish_icon.png';
export const BRAND_GLOBE_SRC = '/assets/aistudio/loritos_publish_globe.png';
export const BRAND_STAMP_LOCKUP_SRC = '/assets/aistudio/loritos_stamp_lockup_transparent.png';
export const BRAND_STAMP_MARK_SRC = '/assets/aistudio/loritos_stamp_mark_transparent.png';

export const BRAND_NAME = "Lorito's Publish";
export const BRAND_SLOGAN = 'Criar. Publicar. Inspirar.';
export const BRAND_SIGNATURE = 'Sua história. Seu livro. Para o mundo.';

const ASSET_MAP: Record<string, string> = {
  '/src/assets/images/hero_publishing_desk_1797807263834.jpg': heroPublishingDesk,
  '/src/assets/images/cover_architecture_mind_1797807263055.jpg': coverArchitectureMind,
  '/src/assets/images/cover_botanical_audio_1797807263587.jpg': coverBotanicalAudio,
  '/src/assets/images/cover_ocean_literature_1797807262399.jpg': coverOceanLiterature,
};

export function resolveAssetUrl(url: string | undefined | null): string {
  if (!url) return '';
  return ASSET_MAP[url] ?? url;
}
