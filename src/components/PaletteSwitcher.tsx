import { Palette } from 'lucide-react';
import { PaletteId, SITE_PALETTES } from '../lib/palettes';

interface PaletteSwitcherProps {
  value: PaletteId;
  onChange: (next: PaletteId) => void;
  compact?: boolean;
}

export function PaletteSwitcher({ value, onChange, compact = false }: PaletteSwitcherProps) {
  return (
    <div
      role="group"
      aria-label="Escolher paleta de cores do site"
      className={`flex items-center gap-2 ${compact ? 'flex-wrap justify-center' : 'overflow-x-auto'}`}
    >
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted whitespace-nowrap shrink-0 mr-1">
        <Palette className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Paleta:</span>
      </span>

      <div className="flex items-center gap-1.5">
        {SITE_PALETTES.map((palette) => {
          const active = value === palette.id;
          return (
            <button
              key={palette.id}
              type="button"
              aria-pressed={active}
              title={`${palette.name} — ${palette.description}`}
              onClick={() => onChange(palette.id)}
              className={`inline-flex items-center gap-2 px-2.5 py-1.5 text-xs rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                active
                  ? 'bg-surface border-accent text-ink font-semibold shadow-sm'
                  : 'bg-subtle/70 border-hairline text-ink-muted hover:text-ink hover:bg-surface font-medium'
              }`}
            >
              <span
                aria-hidden="true"
                className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                style={{
                  background: `linear-gradient(135deg, ${palette.preview.paper} 0%, ${palette.preview.paper} 48%, ${palette.preview.accent} 48%, ${palette.preview.accent} 100%)`,
                }}
              />
              <span>{compact ? palette.shortName : palette.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
