import { useState } from 'react';
import { User } from 'firebase/auth';
import { Menu, Moon, Star, Sun, X } from 'lucide-react';
import { BRAND_ICON_SRC, BRAND_NAME } from '../lib/assets';
import { AppRouteId, isAuthorRoute } from '../lib/router';

interface HeaderProps {
  route: AppRouteId;
  onNavigate: (next: AppRouteId) => void;
  user: User | null;
  isCreator: boolean;
  isDarkTheme: boolean;
  onToggleTheme: () => void;
  cartCount: number;
  onOpenCart: () => void;
  onPrimaryAction: () => void;
  onOpenReviews?: () => void;
}

export function Header({
  route,
  onNavigate,
  user,
  isCreator,
  isDarkTheme,
  onToggleTheme,
  cartCount,
  onOpenCart,
  onPrimaryAction,
  onOpenReviews,
}: HeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const inAuthor = isAuthorRoute(route);

  const navLinks: Array<{ id: AppRouteId; label: string }> = inAuthor && isCreator
    ? [
        { id: 'autor-dashboard', label: 'Painel' },
        { id: 'autor-livros', label: 'Meus livros' },
        { id: 'autor-editor', label: 'Estúdio' },
        { id: 'autor-audiolivros', label: 'Audiolivros' },
        { id: 'autor-pagamentos', label: 'Financeiro' },
        { id: 'livros', label: 'Ver loja' },
      ]
    : [
        { id: 'inicio', label: 'Início' },
        { id: 'livros', label: cartCount > 0 ? `Livros (${cartCount})` : 'Livros' },
        { id: 'autores', label: 'Para autores' },
        { id: 'como-publicar', label: 'Como publicar' },
        { id: 'precos', label: 'Preços' },
      ];

  const primaryLabel = !user
    ? 'Entrar'
    : isCreator
      ? inAuthor
        ? 'Novo livro'
        : 'Painel do autor'
      : 'Biblioteca';

  const handleNavClick = (id: AppRouteId) => {
    setMobileOpen(false);
    if (id === 'livros' && route === 'livros' && cartCount > 0) {
      onOpenCart();
      return;
    }
    onNavigate(id);
  };

  return (
    <header className="sticky top-0 z-40 bg-paper/95 backdrop-blur-md border-b border-hairline">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-6 lg:gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => handleNavClick('inicio')}
          className="inline-flex items-center gap-2.5 font-serif text-xl sm:text-2xl font-semibold tracking-tight text-ink whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
        >
          <span className="w-9 h-9 rounded-lg overflow-hidden shrink-0 ring-1 ring-accent/30 bg-[#0A0F1C]">
            <img
              src={BRAND_ICON_SRC}
              alt={BRAND_NAME}
              className="w-full h-full object-cover"
            />
          </span>
          <span>{BRAND_NAME}</span>
        </button>

        {/* Zone 2: Clean single-line text nav links (Desktop) */}
        <nav
          aria-label="Navegação principal"
          className="hidden md:flex items-center gap-6 lg:gap-7"
        >
          {navLinks.map((item) => {
            const active = route === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`text-sm whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-t ${
                  active
                    ? 'text-ink font-semibold border-accent'
                    : 'text-ink-muted font-medium border-transparent hover:text-ink'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Primary action + compact mobile menu trigger */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDarkTheme ? 'Ativar tema claro' : 'Ativar tema escuro'}
            title={isDarkTheme ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
            className="hidden sm:inline-flex items-center justify-center w-9 h-9 rounded-lg border border-hairline bg-surface/60 text-ink-muted hover:text-ink hover:border-accent/50 transition-colors cursor-pointer shrink-0"
          >
            {isDarkTheme ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onPrimaryAction();
            }}
            className="px-4 py-2 text-sm font-semibold bg-accent text-on-accent rounded-lg hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-accent"
          >
            {primaryLabel}
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={mobileOpen ? 'Fechar menu' : 'Abrir menu'}
            className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-hairline text-ink hover:bg-surface cursor-pointer shrink-0"
          >
            {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Responsive Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="md:hidden border-t border-hairline bg-surface px-5 py-4 space-y-2">
          {navLinks.map((item) => {
            const active = route === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`block w-full text-left px-3 py-2.5 text-sm rounded-lg transition-colors cursor-pointer ${
                  active
                    ? 'bg-accent-soft text-accent font-semibold'
                    : 'text-ink-muted hover:text-ink hover:bg-paper'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          {onOpenReviews && (
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onOpenReviews();
              }}
              className="flex items-center gap-2 w-full text-left px-3 py-2.5 text-sm font-medium text-ink hover:bg-paper rounded-lg cursor-pointer"
            >
              <Star className="w-4 h-4 text-amber-500 fill-amber-400" />
              Avaliar plataforma
            </button>
          )}
          <button
            type="button"
            onClick={() => handleNavClick('ajuda')}
            className="block w-full text-left px-3 py-2.5 text-sm text-ink-muted hover:text-ink hover:bg-paper rounded-lg cursor-pointer"
          >
            Ajuda e suporte
          </button>
          <div className="pt-2 border-t border-hairline flex items-center justify-between">
            <span className="text-xs text-ink-muted">Aparência</span>
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-hairline rounded-lg text-ink hover:bg-paper cursor-pointer"
            >
              {isDarkTheme ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {isDarkTheme ? 'Tema claro' : 'Tema escuro'}
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
