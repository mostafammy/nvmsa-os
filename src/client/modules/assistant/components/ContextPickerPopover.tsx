import {
  useEffect,
  useId,
  useMemo,
  useRef,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Building2, Check, Scale, Search, User } from 'lucide-react';
import { getOrgUnitBadgeClass, MAX_ATTACHED_CONTEXTS } from '@shared/constants';
import { formatPoints } from '@shared/domain/scoring';
import type { AssistantContextItem, AssistantContextKind } from '@shared/types';
import { Badge } from '../../../ui/Badge';
import { useContextSearch } from '../hooks/useContextSearch';

const POPOVER_SHADOW = '0 18px 48px -12px rgb(0 0 0 / 0.92)';
const UI_EASE: [number, number, number, number] = [0.2, 0.8, 0.2, 1];

const KIND_SECTION_LABELS: Record<AssistantContextKind, string> = {
  member: 'MEMBERS',
  rule: 'RULES',
  unit: 'UNITS',
};

const KIND_FILTERS: readonly {
  id: 'all' | AssistantContextKind;
  label: string;
}[] = [
  { id: 'all', label: 'All' },
  { id: 'member', label: 'Members' },
  { id: 'rule', label: 'Rules' },
  { id: 'unit', label: 'Units' },
];

export interface ContextPickerPopoverProps {
  open: boolean;
  mode: 'inline' | 'button';
  query: string;
  onQueryChange: (q: string) => void;
  activeKind: 'all' | AssistantContextKind;
  onKindChange: (kind: 'all' | AssistantContextKind) => void;
  attachedKeys: ReadonlySet<string>;
  atCapacity: boolean;
  onSelect: (item: AssistantContextItem) => void;
  onClose: () => void;
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onItemsChange?: (items: readonly AssistantContextItem[]) => void;
  id?: string;
}

function getContextKey(kind: AssistantContextKind, id: string): string {
  return `${kind}:${id}`;
}

function renderHighlightedText(text: string, rawQuery: string): ReactNode {
  const needle = rawQuery.trim();
  if (!needle) return text;

  const lowerText = text.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const parts: ReactNode[] = [];
  let cursor = 0;
  let matchIndex = lowerText.indexOf(lowerNeedle, cursor);

  if (matchIndex === -1) return text;

  while (matchIndex !== -1) {
    if (matchIndex > cursor) {
      parts.push(text.slice(cursor, matchIndex));
    }
    const end = matchIndex + needle.length;
    parts.push(
      <mark
        key={`${matchIndex}-${end}`}
        style={{
          backgroundColor: 'rgb(246 196 83 / 0.26)',
          color: '#faf6ee',
          borderRadius: '3px',
          padding: '0 2px',
        }}
      >
        {text.slice(matchIndex, end)}
      </mark>,
    );
    cursor = end;
    matchIndex = lowerText.indexOf(lowerNeedle, cursor);
  }

  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }

  return parts;
}

function getItemBadgeClass(item: AssistantContextItem): string {
  if (item.kind === 'unit') {
    return getOrgUnitBadgeClass(item.meta?.orgUnitId ?? item.badge ?? item.id);
  }
  if (item.kind === 'member') {
    return getOrgUnitBadgeClass(item.meta?.orgUnitId ?? item.badge);
  }
  const pts = item.meta?.pointsX100;
  if (pts !== undefined && pts < 0) {
    return 'border-red-400/35 bg-surface/85 text-red-300';
  }
  return 'border-brand-glow/30 bg-brand-soft text-brand-text';
}

function renderKindIconWell(item: AssistantContextItem): ReactElement {
  if (item.kind === 'member') {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center rounded-xl border text-brand-text"
        style={{
          width: '30px',
          height: '30px',
          backgroundColor: 'rgb(229 162 36 / 0.14)',
          borderColor: 'rgb(246 196 83 / 0.3)',
        }}
        aria-hidden="true"
      >
        <User className="h-3.5 w-3.5" />
      </span>
    );
  }

  if (item.kind === 'rule') {
    const isNegative =
      item.meta?.pointsX100 !== undefined && item.meta.pointsX100 < 0;
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-xl border ${
          isNegative ? 'text-red-300' : 'text-ink-soft'
        }`}
        style={{
          width: '30px',
          height: '30px',
          backgroundColor: isNegative
            ? 'rgb(239 68 68 / 0.15)'
            : 'rgb(255 241 214 / 0.07)',
          borderColor: isNegative
            ? 'rgb(248 113 113 / 0.35)'
            : 'rgb(255 241 214 / 0.14)',
        }}
        aria-hidden="true"
      >
        <Scale className="h-3.5 w-3.5" />
      </span>
    );
  }

  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-xl border text-ink-soft"
      style={{
        width: '30px',
        height: '30px',
        backgroundColor: 'rgb(255 241 214 / 0.07)',
        borderColor: 'rgb(255 241 214 / 0.14)',
      }}
      aria-hidden="true"
    >
      <Building2 className="h-3.5 w-3.5" />
    </span>
  );
}

export function ContextPickerPopover({
  open,
  mode,
  query,
  onQueryChange,
  activeKind,
  onKindChange,
  attachedKeys,
  atCapacity,
  onSelect,
  onClose,
  activeIndex,
  onActiveIndexChange,
  onItemsChange,
  id,
}: ContextPickerPopoverProps): ReactElement {
  const reactId = useId();
  const baseId = id ?? `context-picker-${reactId}`;
  const listboxId = `${baseId}-listbox`;
  const searchInputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const kinds = useMemo(
    () => (activeKind === 'all' ? undefined : ([activeKind] as const)),
    [activeKind],
  );

  const searchQuery = useContextSearch({
    enabled: open,
    query,
    kinds,
    limit: 12,
  });

  const items = useMemo(
    () => (searchQuery.data?.items ?? []).map((hit) => hit.item),
    [searchQuery.data?.items],
  );

  const visibleItems = useMemo(
    () => (searchQuery.isError ? [] : items),
    [searchQuery.isError, items],
  );

  const listboxVisible =
    !searchQuery.isError &&
    !(searchQuery.isPending && items.length === 0) &&
    visibleItems.length > 0;

  const countsByKind = searchQuery.data?.countsByKind;

  useEffect(() => {
    onItemsChange?.(open ? visibleItems : []);
  }, [open, visibleItems, onItemsChange]);

  useEffect(() => {
    if (!open || mode !== 'button') return;
    const raf = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, mode]);

  const safeActiveIndex =
    visibleItems.length === 0
      ? -1
      : Math.max(0, Math.min(activeIndex, visibleItems.length - 1));

  useEffect(() => {
    if (!open) return;
    if (visibleItems.length > 0 && activeIndex >= visibleItems.length) {
      onActiveIndexChange(0);
    }
  }, [open, visibleItems.length, activeIndex, onActiveIndexChange]);

  useEffect(() => {
    if (!open || safeActiveIndex < 0) return;
    const el = optionRefs.current[safeActiveIndex];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [open, safeActiveIndex]);

  const activeOptionId =
    listboxVisible && safeActiveIndex >= 0
      ? `${baseId}-option-${safeActiveIndex}`
      : undefined;

  const handleSelectItem = (item: AssistantContextItem) => {
    const isAttached = attachedKeys.has(getContextKey(item.kind, item.id));
    if (atCapacity && !isAttached) return;
    onSelect(item);
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (visibleItems.length === 0) return;
      onActiveIndexChange(
        safeActiveIndex < visibleItems.length - 1 ? safeActiveIndex + 1 : 0,
      );
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (visibleItems.length === 0) return;
      onActiveIndexChange(
        safeActiveIndex > 0 ? safeActiveIndex - 1 : visibleItems.length - 1,
      );
      return;
    }

    if (event.key === 'Enter') {
      const selected =
        safeActiveIndex >= 0 ? visibleItems[safeActiveIndex] : undefined;
      if (!selected) return;
      event.preventDefault();
      handleSelectItem(selected);
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  };

  const listboxRef = useRef<HTMLDivElement>(null);

  const handleListScroll = () => {
    const el = listboxRef.current;
    if (!el || !searchQuery.hasNextPage || searchQuery.isFetchingNextPage) return;
    const remaining = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (remaining < 80) {
      void searchQuery.fetchNextPage();
    }
  };

  useEffect(() => {
    if (!open || !listboxRef.current) return;
    listboxRef.current.scrollTop = 0;
  }, [open, activeKind, query]);

  const totalCount = countsByKind
    ? countsByKind.member + countsByKind.rule + countsByKind.unit
    : undefined;

  const getFilterCount = (filterId: 'all' | AssistantContextKind): number | undefined => {
    if (!countsByKind || searchQuery.isPlaceholderData) return undefined;
    if (activeKind !== 'all') {
      return activeKind === filterId ? totalCount : undefined;
    }
    if (filterId === 'all') return totalCount;
    return countsByKind[filterId];
  };

  return (
    <AnimatePresence>
      {open && (
        <m.div
          key="context-picker-popover"
          id={baseId}
          role="dialog"
          aria-label="Attach context"
          initial={{ opacity: 0, y: 6, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.98 }}
          transition={{ duration: 0.16, ease: UI_EASE }}
          className="absolute start-0 z-50 rounded-2xl border"
          style={{
            bottom: '100%',
            width: 'min(22rem, calc(100vw - 2rem))',
            marginBottom: '0.5rem',
            padding: '0.5rem',
            transformOrigin: 'bottom left',
            backgroundColor: 'rgb(20 16 12 / 0.88)',
            backdropFilter: 'blur(18px) saturate(150%)',
            WebkitBackdropFilter: 'blur(18px) saturate(150%)',
            borderColor: 'rgb(255 241 214 / 0.18)',
            boxShadow: POPOVER_SHADOW,
          }}
        >
          {mode === 'button' ? (
            <div
              className="flex items-center gap-2 rounded-xl border border-line-strong"
              style={{
                padding: '0.45rem 0.65rem',
                marginBottom: '0.5rem',
                backgroundColor: 'rgb(14 11 9 / 0.72)',
              }}
            >
              <Search
                className="h-3.5 w-3.5 shrink-0 text-muted"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                dir="auto"
                value={query}
                onChange={(e) => {
                  onQueryChange(e.target.value);
                  onActiveIndexChange(0);
                }}
                onKeyDown={handleSearchKeyDown}
                role="combobox"
                aria-expanded={open}
                aria-controls={listboxVisible ? listboxId : undefined}
                aria-activedescendant={activeOptionId}
                aria-autocomplete="list"
                aria-label="Search members, rules, or units"
                placeholder="Search members, rules, or units…"
                className="prompt-input min-w-0 flex-1 text-[13px] text-ink"
                style={{
                  background: 'transparent',
                  border: 0,
                  padding: 0,
                }}
              />
            </div>
          ) : (
            <div
              className="flex items-center justify-between gap-2"
              style={{
                padding: '0.2rem 0.35rem 0.45rem',
              }}
            >
              <span
                className="font-mono text-[12px] font-medium text-muted"
                style={{ fontSize: '11px', letterSpacing: '0.04em' }}
              >
                MATCHING CONTEXT
              </span>
              <span
                className="font-mono text-[12px] text-muted"
                style={{ fontSize: '11px' }}
              >
                {searchQuery.isFetching && !searchQuery.isFetchingNextPage
                  ? 'Updating…'
                  : totalCount !== undefined && visibleItems.length < totalCount
                    ? `${visibleItems.length} of ${totalCount}`
                    : `${visibleItems.length} shown`}
              </span>
            </div>
          )}

          {/* Filter pills */}
          <div
            className="no-scrollbar flex items-center gap-1"
            style={{
              overflowX: 'auto',
              paddingBottom: '0.45rem',
              marginBottom: '0.35rem',
              borderBottom: '1px solid rgb(255 241 214 / 0.1)',
            }}
          >
            {KIND_FILTERS.map((filter) => {
              const isSelected = activeKind === filter.id;
              const count = getFilterCount(filter.id);
              return (
                <button
                  key={filter.id}
                  type="button"
                  aria-pressed={isSelected}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onKindChange(filter.id);
                    onActiveIndexChange(0);
                  }}
                  className={`press inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
                    isSelected
                      ? 'border-brand-glow/30 bg-brand-soft text-brand-text'
                      : 'border-line bg-surface/85 text-ink-soft hover:bg-white/[0.08] hover:text-ink'
                  }`}
                >
                  <span>{filter.label}</span>
                  {count !== undefined ? (
                    <span
                      className="font-mono text-[12px]"
                      style={{
                        fontSize: '11px',
                        opacity: isSelected ? 0.9 : 0.65,
                      }}
                    >
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {atCapacity ? (
            <div
              role="status"
              className="rounded-xl border border-brand-glow/30 bg-brand-soft px-3 py-2 text-[12px] font-medium text-brand-text"
              style={{ marginBottom: '0.35rem' }}
            >
              {MAX_ATTACHED_CONTEXTS}/{MAX_ATTACHED_CONTEXTS} context items attached
            </div>
          ) : null}

          {searchQuery.isPending && items.length === 0 ? (
            <div
              role="status"
              aria-label="Searching context items"
              aria-busy="true"
              className="space-y-1"
              style={{ padding: '0.25rem 0' }}
            >
              <div className="skeleton" style={{ height: '46px' }} />
              <div className="skeleton" style={{ height: '46px' }} />
              <div className="skeleton" style={{ height: '46px' }} />
            </div>
          ) : searchQuery.isError ? (
            <div
              role="alert"
              className="rounded-xl border border-red-400/35 px-3 py-2"
              style={{
                margin: '0.25rem 0',
                backgroundColor: 'rgb(239 68 68 / 0.15)',
              }}
            >
              <p className="text-[12px] text-red-300">
                {searchQuery.error instanceof Error
                  ? searchQuery.error.message
                  : 'Could not search context items'}
              </p>
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => void searchQuery.refetch()}
                className="press cursor-pointer rounded-full border border-red-400/35 px-2.5 py-0.5 text-[12px] font-medium text-red-300 transition-colors hover:bg-white/[0.08]"
                style={{ marginTop: '0.45rem' }}
              >
                Retry
              </button>
            </div>
          ) : visibleItems.length === 0 ? (
            <p
              role="status"
              dir="auto"
              className="px-3 text-[12px] text-muted"
              style={{ textAlign: 'center', paddingBlock: '1rem' }}
            >
              {query.trim()
                ? `No matches for “${query.trim()}”`
                : 'No context items available'}
            </p>
          ) : (
            <div
              ref={listboxRef}
              id={listboxId}
              role="listbox"
              aria-label="Matching context items"
              aria-busy={searchQuery.isFetching}
              onScroll={handleListScroll}
              className="space-y-1"
              style={{
                maxHeight: '264px',
                overflowY: 'auto',
                paddingBlock: '2px',
                maskImage:
                  visibleItems.length > 5
                    ? 'linear-gradient(to bottom, transparent 0, #000 8px, #000 calc(100% - 14px), transparent 100%)'
                    : undefined,
                WebkitMaskImage:
                  visibleItems.length > 5
                    ? 'linear-gradient(to bottom, transparent 0, #000 8px, #000 calc(100% - 14px), transparent 100%)'
                    : undefined,
              }}
            >
              {visibleItems.map((item, index) => {
                const key = getContextKey(item.kind, item.id);
                const isAttached = attachedKeys.has(key);
                const isActive = index === safeActiveIndex;
                const isDisabled = atCapacity && !isAttached;
                const optionId = `${baseId}-option-${index}`;
                const badgeText = item.badge ?? item.meta?.orgUnitId;
                const prevKind = index > 0 ? visibleItems[index - 1]?.kind : undefined;
                const showSectionHeader = activeKind === 'all' && item.kind !== prevKind;
                const memberRank = item.kind === 'member' ? item.meta?.rank : undefined;
                const memberPointsX100 =
                  item.kind === 'member' ? item.meta?.pointsX100 : undefined;

                return (
                  <div key={key}>
                    {showSectionHeader && (
                      <div
                        role="presentation"
                        className="px-2 font-mono text-[12px] font-medium text-muted"
                        style={{
                          position: 'sticky',
                          top: 0,
                          zIndex: 1,
                          fontSize: '10px',
                          letterSpacing: '0.06em',
                          paddingTop: index === 0 ? '2px' : '8px',
                          paddingBottom: '4px',
                          backgroundColor: 'rgb(20 16 12 / 0.92)',
                        }}
                      >
                        {KIND_SECTION_LABELS[item.kind]}
                      </div>
                    )}
                    <button
                      ref={(node) => {
                        optionRefs.current[index] = node;
                      }}
                      id={optionId}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      aria-disabled={isDisabled}
                      onMouseEnter={() => onActiveIndexChange(index)}
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={() => handleSelectItem(item)}
                      className={`press flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-start transition-colors ${
                        isActive
                          ? 'border-brand-glow/30 bg-brand-soft'
                          : 'hover:bg-white/[0.08]'
                      }`}
                      style={{
                        borderColor: isActive
                          ? 'rgb(246 196 83 / 0.32)'
                          : 'transparent',
                        opacity: isDisabled ? 0.48 : 1,
                        cursor: isDisabled ? 'not-allowed' : 'pointer',
                      }}
                    >
                      <span
                        className="flex min-w-0 items-center"
                        style={{ gap: '0.625rem' }}
                      >
                        {renderKindIconWell(item)}
                        <span className="min-w-0">
                          <span
                            dir="auto"
                            className="truncate text-[13px] font-medium leading-snug text-ink"
                            style={{ display: 'block' }}
                          >
                            {renderHighlightedText(item.label, query)}
                          </span>
                          {item.subtitle ? (
                            <span
                              dir="auto"
                              className="truncate text-[12px] leading-snug text-muted"
                              style={{ display: 'block' }}
                            >
                              {renderHighlightedText(item.subtitle, query)}
                            </span>
                          ) : null}
                        </span>
                      </span>

                      <span className="flex shrink-0 items-center gap-1.5">
                        {memberPointsX100 !== undefined && (
                          <span
                            className="font-mono text-[12px] text-ink-soft tabular-nums"
                            style={{ fontSize: '11px' }}
                          >
                            {memberRank ? `#${memberRank} · ` : ''}
                            {formatPoints(memberPointsX100)}
                          </span>
                        )}
                        {badgeText ? (
                          <Badge className={getItemBadgeClass(item)}>
                            {badgeText}
                          </Badge>
                        ) : null}
                        {isAttached ? (
                          <Check
                            className="h-3.5 w-3.5 shrink-0 text-brand-text"
                            aria-label="Attached"
                          />
                        ) : null}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {searchQuery.isFetchingNextPage && (
            <p
              role="status"
              className="text-[12px] text-muted"
              style={{ textAlign: 'center', fontSize: '11px', paddingTop: '0.35rem' }}
            >
              Loading more…
            </p>
          )}

          <div
            className="flex items-center justify-between gap-2 font-mono text-[12px] text-muted"
            style={{
              fontSize: '11px',
              marginTop: '0.4rem',
              paddingTop: '0.4rem',
              paddingInline: '0.35rem',
              borderTop: '1px solid rgb(255 241 214 / 0.08)',
            }}
          >
            <span>↑↓ navigate · Enter attach</span>
            <span>Esc close</span>
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
