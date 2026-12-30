export type AppRouteId =
  | 'inicio'
  | 'livros'
  | 'autores'
  | 'como-publicar'
  | 'precos'
  | 'ajuda'
  | 'login'
  | 'cadastro'
  | 'biblioteca'
  | 'autor-dashboard'
  | 'autor-livros'
  | 'autor-editor'
  | 'autor-audiolivros'
  | 'autor-pagamentos'
  | 'admin';

const HASH_TO_ROUTE: Record<string, AppRouteId> = {
  '': 'inicio',
  '/': 'inicio',
  '/inicio': 'inicio',
  '/livros': 'livros',
  '/loja': 'livros',
  '/autores': 'autores',
  '/como-publicar': 'como-publicar',
  '/precos': 'precos',
  '/ajuda': 'ajuda',
  '/login': 'login',
  '/cadastro': 'cadastro',
  '/biblioteca': 'biblioteca',
  '/autor': 'autor-dashboard',
  '/autor/dashboard': 'autor-dashboard',
  '/autor/livros': 'autor-livros',
  '/autor/editor': 'autor-editor',
  '/autor/audiolivros': 'autor-audiolivros',
  '/autor/pagamentos': 'autor-pagamentos',
  '/admin': 'admin',
  admin: 'admin',
};

const ROUTE_TO_HASH: Record<AppRouteId, string> = {
  inicio: '#/',
  livros: '#/livros',
  autores: '#/autores',
  'como-publicar': '#/como-publicar',
  precos: '#/precos',
  ajuda: '#/ajuda',
  login: '#/login',
  cadastro: '#/cadastro',
  biblioteca: '#/biblioteca',
  'autor-dashboard': '#/autor/dashboard',
  'autor-livros': '#/autor/livros',
  'autor-editor': '#/autor/editor',
  'autor-audiolivros': '#/autor/audiolivros',
  'autor-pagamentos': '#/autor/pagamentos',
  admin: '#admin',
};

export function parseRouteFromHash(): AppRouteId {
  if (typeof window === 'undefined') return 'inicio';
  const raw = window.location.hash.replace(/^#/, '').trim();
  const clean = raw.split('?')[0].replace(/\/+$/, '') || '';
  if (clean === 'admin' || clean === '/admin') return 'admin';
  return HASH_TO_ROUTE[clean] ?? 'inicio';
}

export function getHashForRoute(route: AppRouteId): string {
  return ROUTE_TO_HASH[route] ?? '#/';
}

export function navigateToRoute(route: AppRouteId): void {
  if (typeof window === 'undefined') return;
  const target = getHashForRoute(route);
  if (window.location.hash !== target) {
    window.location.hash = target;
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

export function isAuthorRoute(route: AppRouteId): boolean {
  return (
    route === 'autor-dashboard' ||
    route === 'autor-livros' ||
    route === 'autor-editor' ||
    route === 'autor-audiolivros' ||
    route === 'autor-pagamentos'
  );
}
