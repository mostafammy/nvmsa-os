import { useState, type KeyboardEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { DEFAULT_MAX_SEARCH_ALIASES, normalizeArabic } from '@shared/domain/scoring';

interface AliasChipEditorProps {
  aliases: readonly string[];
  suggestedNewAliases?: readonly string[];
  max?: number;
  disabled?: boolean;
  inputId?: string;
  onChange: (next: string[]) => void;
}

export function AliasChipEditor({
  aliases,
  suggestedNewAliases = [],
  max = DEFAULT_MAX_SEARCH_ALIASES,
  disabled = false,
  inputId,
  onChange,
}: AliasChipEditorProps) {
  const [draft, setDraft] = useState('');

  const suggestedKeys = new Set(suggestedNewAliases.map((alias) => normalizeArabic(alias)));
  const atLimit = aliases.length >= max;

  const commitDraft = () => {
    if (disabled || atLimit) return;
    const cleaned = draft.trim().replace(/\s+/g, ' ');
    if (!cleaned) return;
    const key = normalizeArabic(cleaned);
    if (!key || aliases.some((existing) => normalizeArabic(existing) === key)) {
      setDraft('');
      return;
    }
    onChange([...aliases, cleaned]);
    setDraft('');
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitDraft();
    }
  };

  const handleRemove = (index: number) => {
    if (disabled) return;
    onChange(aliases.filter((_, idx) => idx !== index));
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-[12px] font-medium text-ink-soft">
          Search aliases (Arabic / English)
        </label>
        <span
          className={`font-mono text-[12px] ${atLimit ? 'text-brand-text' : 'text-muted'}`}
          aria-live="polite"
        >
          {aliases.length}/{max} max
        </span>
      </div>

      {aliases.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {aliases.map((alias, index) => {
            const isSuggested = suggestedKeys.has(normalizeArabic(alias));
            return (
              <span
                key={`${alias}-${index}`}
                className={`inline-flex min-h-6 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[12px] ${
                  isSuggested
                    ? 'border-brand-glow/45 bg-brand-soft text-brand-text'
                    : 'border-line-strong bg-elevated text-ink-soft'
                }`}
              >
                <span dir="auto" className="max-w-xs truncate">
                  {alias}
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleRemove(index)}
                  aria-label={`Remove alias ${alias}`}
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted transition-colors hover:bg-white/[0.08] hover:text-ink disabled:opacity-45 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      <div className="flex gap-2">
        <input
          id={inputId}
          type="text"
          dir="auto"
          value={draft}
          maxLength={160}
          disabled={disabled || atLimit}
          placeholder={atLimit ? `Reached limit (${max} aliases)` : 'Add Arabic or English alias…'}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          className="field flex-1 px-3 py-2 text-[13px]"
        />
        <button
          type="button"
          disabled={disabled || atLimit || draft.trim().length === 0}
          onClick={commitDraft}
          className="inline-flex min-h-11 items-center gap-1 rounded-full border border-line-strong bg-elevated px-3 text-[12px] font-medium text-ink transition-colors hover:border-brand-glow/45 hover:bg-white/[0.08] disabled:opacity-45 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Add
        </button>
      </div>
    </div>
  );
}
