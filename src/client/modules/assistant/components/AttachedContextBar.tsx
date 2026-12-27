import type { ReactElement } from 'react';
import { Building2, Scale, User, X } from 'lucide-react';
import { getOrgUnitBadgeClass } from '@shared/constants';
import type { AssistantContextItem, AssistantContextKind } from '@shared/types';
import { Badge } from '../../../ui/Badge';

export interface AttachedContextBarProps {
  items: readonly AssistantContextItem[];
  onRemove: (kind: AssistantContextKind, id: string) => void;
  onInspectMember?: (memberId: string) => void;
}

function getRuleBadgeClass(item: AssistantContextItem): string {
  const pts = item.meta?.pointsX100;
  if (pts !== undefined && pts < 0) {
    return 'border-red-400/35 bg-surface/85 text-red-300';
  }
  return 'border-brand-glow/30 bg-brand-soft text-brand-text';
}

export function AttachedContextBar({
  items,
  onRemove,
  onInspectMember,
}: AttachedContextBarProps): ReactElement | null {
  if (items.length === 0) {
    return null;
  }

  return (
    <div
      role="list"
      aria-label="Attached context items"
      className="flex flex-wrap items-center gap-1.5"
      style={{ paddingBottom: '0.5rem' }}
    >
      {items.map((item) => {
        const key = `${item.kind}:${item.id}`;

        if (item.kind === 'member') {
          const orgUnitId = item.meta?.orgUnitId ?? item.badge;
          return (
            <span
              key={key}
              role="listitem"
              className="inline-flex min-w-0 items-center gap-1 rounded-full border border-brand-glow/30 bg-brand-soft text-brand-text"
              style={{
                maxWidth: '100%',
                minHeight: '30px',
                padding: '2px 4px 2px 10px',
              }}
            >
              <button
                type="button"
                onClick={() => onInspectMember?.(item.id)}
                title={
                  onInspectMember ? `Inspect ${item.label}` : item.label
                }
                aria-label={
                  onInspectMember ? `Inspect ${item.label}` : item.label
                }
                className="inline-flex min-w-0 items-center gap-1.5 rounded-full text-start transition-colors hover:bg-white/[0.08]"
                style={{
                  background: 'transparent',
                  border: 0,
                  padding: '2px 4px 2px 0',
                  color: 'inherit',
                  cursor: onInspectMember ? 'pointer' : 'default',
                }}
              >
                <User className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span
                  dir="auto"
                  className="truncate text-[12px] font-medium leading-none"
                  style={{ maxWidth: '140px' }}
                >
                  {item.label}
                </span>
                {orgUnitId ? (
                  <Badge className={getOrgUnitBadgeClass(orgUnitId)}>
                    {orgUnitId}
                  </Badge>
                ) : null}
              </button>
              <button
                type="button"
                onClick={() => onRemove(item.kind, item.id)}
                aria-label={`Remove ${item.label}`}
                className="press inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-white/[0.08]"
                style={{
                  width: '22px',
                  height: '22px',
                  color: 'rgb(246 196 83 / 0.8)',
                }}
              >
                <X style={{ width: '12px', height: '12px' }} aria-hidden="true" />
              </button>
            </span>
          );
        }

        const isRule = item.kind === 'rule';
        const isNegativeRule =
          isRule && item.meta?.pointsX100 !== undefined && item.meta.pointsX100 < 0;

        return (
          <span
            key={key}
            role="listitem"
            className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-line-strong bg-elevated text-ink"
            style={{
              maxWidth: '100%',
              minHeight: '30px',
              padding: '2px 4px 2px 10px',
            }}
          >
            {isRule ? (
              <Scale
                className={`h-3.5 w-3.5 shrink-0 ${
                  isNegativeRule ? 'text-red-300' : 'text-brand-text'
                }`}
                aria-hidden="true"
              />
            ) : (
              <Building2
                className="h-3.5 w-3.5 shrink-0 text-ink-soft"
                aria-hidden="true"
              />
            )}
            <span
              dir="auto"
              className="truncate text-[12px] font-medium leading-none"
              style={{ maxWidth: '150px' }}
            >
              {item.label}
            </span>
            {item.badge ? (
              <Badge
                className={
                  isRule
                    ? getRuleBadgeClass(item)
                    : getOrgUnitBadgeClass(
                        item.meta?.orgUnitId ?? item.badge ?? item.id,
                      )
                }
              >
                {item.badge}
              </Badge>
            ) : null}
            <button
              type="button"
              onClick={() => onRemove(item.kind, item.id)}
              aria-label={`Remove ${item.label}`}
              className="press inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full text-muted transition-colors hover:bg-white/[0.08] hover:text-ink"
              style={{
                width: '22px',
                height: '22px',
              }}
            >
              <X style={{ width: '12px', height: '12px' }} aria-hidden="true" />
            </button>
          </span>
        );
      })}
    </div>
  );
}
