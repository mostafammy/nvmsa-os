import type { ReactElement } from 'react';
import { Building2, Scale, User, X } from 'lucide-react';
import { getOrgUnitBadgeClass } from '@shared/constants';
import type { AssistantContextItem, AssistantContextKind } from '@shared/types';
import { Badge } from '../../../ui/Badge';

export interface AttachedContextBarProps {
  items: readonly AssistantContextItem[];
  onRemove: (kind: AssistantContextKind, id: string) => void;
  onInspectMember?: (memberId: string) => void;
  onOpenUnit?: (orgUnitCode: string) => void;
  activeInspectorMemberId?: string | null;
}

function getRuleBadgeClass(item: AssistantContextItem): string {
  const pts = item.meta?.pointsX100;
  if (pts !== undefined && pts < 0) {
    return 'border-red-400/35 bg-surface/85 text-red-300';
  }
  return 'border-brand-glow/30 bg-brand-soft text-brand-text';
}

function buildChipTooltip(item: AssistantContextItem): string {
  const parts = [item.label];
  if (item.subtitle) parts.push(item.subtitle);
  if (item.kind === 'rule' && item.meta?.ruleCode) parts.push(item.meta.ruleCode);
  if (item.kind === 'rule' && item.badge) parts.push(`${item.badge} pts`);
  return parts.join(' · ');
}

export function AttachedContextBar({
  items,
  onRemove,
  onInspectMember,
  onOpenUnit,
  activeInspectorMemberId,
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
        const tooltip = buildChipTooltip(item);

        if (item.kind === 'member') {
          const orgUnitId = item.meta?.orgUnitId ?? item.badge;
          const isTethered =
            Boolean(activeInspectorMemberId) && activeInspectorMemberId === item.id;
          return (
            <span
              key={key}
              role="listitem"
              title={tooltip}
              className="inline-flex min-w-0 items-center gap-1 rounded-full border border-brand-glow/30 bg-brand-soft text-brand-text transition-colors"
              style={{
                maxWidth: '100%',
                minHeight: '32px',
                padding: '2px 4px 2px 10px',
                boxShadow: isTethered
                  ? '0 0 0 1.5px rgb(246 196 83 / 0.88), 0 0 16px -2px rgb(229 162 36 / 0.55)'
                  : undefined,
                transition: 'box-shadow 220ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              <button
                type="button"
                onClick={() => onInspectMember?.(item.id)}
                title={
                  onInspectMember
                    ? `Inspect ${item.label} (${item.subtitle ?? item.id})`
                    : tooltip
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
                  width: '26px',
                  height: '26px',
                  color: 'rgb(246 196 83 / 0.85)',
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
        const unitCode = item.meta?.orgUnitId ?? item.badge ?? item.id;
        const canOpenUnit = !isRule && Boolean(onOpenUnit);

        return (
          <span
            key={key}
            role="listitem"
            title={tooltip}
            className="inline-flex min-w-0 items-center gap-1 rounded-full border border-line-strong bg-elevated text-ink"
            style={{
              maxWidth: '100%',
              minHeight: '32px',
              padding: '2px 4px 2px 10px',
            }}
          >
            {canOpenUnit ? (
              <button
                type="button"
                onClick={() => onOpenUnit?.(unitCode)}
                title={`View ${unitCode} on Leaderboard`}
                className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-full text-start transition-colors hover:bg-white/[0.08]"
                style={{
                  background: 'transparent',
                  border: 0,
                  padding: '2px 4px 2px 0',
                  color: 'inherit',
                }}
              >
                <Building2
                  className="h-3.5 w-3.5 shrink-0 text-ink-soft"
                  aria-hidden="true"
                />
                <span
                  dir="auto"
                  className="truncate text-[12px] font-medium leading-none"
                  style={{ maxWidth: '150px' }}
                >
                  {item.label}
                </span>
                {item.badge ? (
                  <Badge className={getOrgUnitBadgeClass(unitCode)}>
                    {item.badge}
                  </Badge>
                ) : null}
              </button>
            ) : (
              <>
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
                        : getOrgUnitBadgeClass(unitCode)
                    }
                  >
                    {item.badge}
                  </Badge>
                ) : null}
              </>
            )}
            <button
              type="button"
              onClick={() => onRemove(item.kind, item.id)}
              aria-label={`Remove ${item.label}`}
              className="press inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full text-muted transition-colors hover:bg-white/[0.08] hover:text-ink"
              style={{
                width: '26px',
                height: '26px',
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
