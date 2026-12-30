export type PaletteId =
  | 'lorito'
  | 'lorito-claro'
  | 'editorial'
  | 'sepia'
  | 'biblioteca'
  | 'bordo'
  | 'noturno';

export interface SitePalette {
  id: PaletteId;
  name: string;
  shortName: string;
  description: string;
  isDark: boolean;
  preview: {
    paper: string;
    surface: string;
    accent: string;
    ink: string;
  };
}

export const SITE_PALETTES: SitePalette[] = [
  {
    id: 'lorito',
    name: "Lorito's Dourado (Escuro)",
    shortName: 'Escuro',
    description: 'Identidade oficial: azul-marinho profundo e dourado metálico.',
    isDark: true,
    preview: {
      paper: '#101625',
      surface: '#1B2235',
      accent: '#D6AD45',
      ink: '#FFFFFF',
    },
  },
  {
    id: 'lorito-claro',
    name: "Lorito's Editorial (Claro)",
    shortName: 'Claro',
    description: 'Versão clara elegante com papel marfim e dourado clássico.',
    isDark: false,
    preview: {
      paper: '#F7F6F2',
      surface: '#FFFFFF',
      accent: '#9A731B',
      ink: '#101625',
    },
  },
  {
    id: 'sepia',
    name: 'Papel e Sépia',
    shortName: 'Sépia',
    description: 'Pergaminho suave, tinta café e detalhe terracota escuro.',
    isDark: false,
    preview: {
      paper: '#F6F0E4',
      surface: '#FCF9F2',
      accent: '#7C3A16',
      ink: '#2B2118',
    },
  },
  {
    id: 'biblioteca',
    name: 'Verde Biblioteca',
    shortName: 'Verde',
    description: 'Marfim frio com verde-musgo tradicional de acervo.',
    isDark: false,
    preview: {
      paper: '#F3F6F3',
      surface: '#FFFFFF',
      accent: '#1B4D3E',
      ink: '#15201B',
    },
  },
  {
    id: 'bordo',
    name: 'Bordô Clássico',
    shortName: 'Bordô',
    description: 'Linho neutro com capa dura em vinho literário.',
    isDark: false,
    preview: {
      paper: '#F8F4F4',
      surface: '#FFFFFF',
      accent: '#7A1F33',
      ink: '#1F1718',
    },
  },
];

const STORAGE_KEY = 'loritos_publish_palette';

export function isValidPaletteId(value: unknown): value is PaletteId {
  return (
    value === 'lorito' ||
    value === 'lorito-claro' ||
    value === 'editorial' ||
    value === 'sepia' ||
    value === 'biblioteca' ||
    value === 'bordo' ||
    value === 'noturno'
  );
}

export function isDarkPalette(paletteId: PaletteId): boolean {
  return paletteId === 'lorito' || paletteId === 'noturno';
}

export function getStoredPalette(): PaletteId {
  if (typeof window === 'undefined') return 'lorito';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return isValidPaletteId(raw) ? raw : 'lorito';
  } catch {
    return 'lorito';
  }
}

export function applyPalette(paletteId: PaletteId): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-palette', paletteId);
    if (isDarkPalette(paletteId)) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, paletteId);
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }
}
