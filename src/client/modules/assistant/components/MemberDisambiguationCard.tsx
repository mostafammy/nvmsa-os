import { useState } from 'react';
import { Check, HelpCircle, SkipForward } from 'lucide-react';
import type { MemberDisambiguationArtifact } from '@shared/types';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';

interface MemberDisambiguationCardProps {
  disambiguation: MemberDisambiguationArtifact;
  /** In-place merge into the PENDING DIRECT_ENTRY proposal in the same message (no new chat prompt). */
  onResolveMembers?: (memberIds: string[]) => Promise<void>;
  /** Fallback when there is no pending proposal card in the same message. */
  onSubmitSelection?: (followUpMessage: string) => void;
  disabled?: boolean;
}

const SKIP_VALUE = 'SKIP';

export function MemberDisambiguationCard({
  disambiguation,
  onResolveMembers,
  onSubmitSelection,
  disabled = false,
}: MemberDisambiguationCardProps) {
  const [selections, setSelections] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const { groups } = disambiguation;
  const totalGroups = groups.length;
  const answeredCount = groups.filter((_, idx) => Boolean(selections[idx])).length;
  const allAnswered = answeredCount === totalGroups;
  const selectedMembersCount = groups.filter(
    (_, idx) => selections[idx] && selections[idx] !== SKIP_VALUE,
  ).length;

  const handleSelect = (groupIdx: number, value: string) => {
    if (submitted || disabled) return;
    setSelections((prev) => ({ ...prev, [groupIdx]: value }));
  };

  const handleSubmit = async () => {
    if (!allAnswered || submitted || busy || disabled) return;

    const chosenIds: string[] = [];
    const chosenParts: string[] = [];
    const skippedQueries: string[] = [];

    groups.forEach((group, idx) => {
      const choice = selections[idx];
      if (!choice || choice === SKIP_VALUE) {
        skippedQueries.push(group.query);
        return;
      }
      chosenIds.push(choice);
      const candidate = group.candidates.find((c) => c.memberId === choice);
      if (candidate) {
        chosenParts.push(`"${group.query}" → ${candidate.fullName} (${candidate.memberId})`);
      }
    });

    if (onResolveMembers) {
      if (chosenIds.length === 0) {
        setSubmitted(true);
        return;
      }
      setBusy(true);
      setErrorMsg(null);
      try {
        await onResolveMembers(chosenIds);
        setSubmitted(true);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Could not add selected members to the review card',
        );
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!onSubmitSelection) return;
    const message =
      chosenParts.length === 0
        ? 'Skip all ambiguous names — none of those candidates attended.'
        : `For the ambiguous names: ${chosenParts.join('; ')}.${
            skippedQueries.length > 0 ? ` Skip: ${skippedQueries.join(', ')}.` : ''
          } Please prepare the score change for these selected members.`;

    setSubmitted(true);
    onSubmitSelection(message);
  };

  return (
    <div className="panel-glow p-3" dir="auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <HelpCircle
            className="h-4 w-4 text-brand-text"
            style={{ flexShrink: 0 }}
            aria-hidden="true"
          />
          <span className="font-display font-medium text-ink">
            {totalGroups === 1
              ? 'Clarify ambiguous member'
              : `Clarify ${totalGroups} ambiguous members`}
          </span>
        </div>
        <Badge
          className={
            submitted
              ? 'border-brand-glow/30 bg-brand-soft text-brand-text'
              : 'border-line-strong bg-surface/85 text-ink-soft'
          }
        >
          {submitted ? 'RESOLVED' : `${answeredCount}/${totalGroups} picked`}
        </Badge>
      </div>

      <div>
        {groups.map((group, groupIdx) => {
          const currentChoice = selections[groupIdx];
          return (
            <div
              key={`${group.query}-${groupIdx}`}
              className="space-y-1.5"
              role="radiogroup"
              aria-label={`Matches for ${group.query}`}
            >
              <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                <span className="font-medium text-ink">&ldquo;{group.query}&rdquo;</span>
                {group.orgUnitHint && <Badge>{group.orgUnitHint}</Badge>}
                <span className="text-muted">
                  · {group.candidates.length} match{group.candidates.length === 1 ? '' : 'es'} — pick one
                </span>
              </div>

              <div className="overflow-hidden rounded-xl border border-line bg-surface/85">
                {group.candidates.map((candidate, candIdx) => {
                  const isSelected = currentChoice === candidate.memberId;
                  return (
                    <button
                      key={candidate.memberId}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      disabled={submitted || disabled}
                      onClick={() => handleSelect(groupIdx, candidate.memberId)}
                      className={`press cursor-pointer transition-colors ${
                        isSelected ? 'bg-brand-soft' : 'hover:bg-white/[0.06]'
                      } ${submitted || disabled ? 'cursor-default opacity-80' : ''}`}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        padding: '0.55rem 0.75rem',
                        borderTop: candIdx > 0 ? '1px solid var(--color-line)' : undefined,
                        textAlign: 'start',
                      }}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={`inline-flex h-4 w-4 items-center justify-center rounded-full border ${
                            isSelected
                              ? 'border-brand-glow bg-brand-soft text-brand-text'
                              : 'border-line-strong bg-transparent'
                          }`}
                          style={{ flexShrink: 0 }}
                        >
                          {isSelected && <Check className="h-2.5 w-2.5" />}
                        </span>
                        <span className="truncate font-medium text-ink" dir="auto">
                          {candidate.fullName}
                        </span>
                        <Badge>{candidate.orgUnitId}</Badge>
                      </div>
                      <span
                        className="font-mono text-[11px] tabular-nums text-muted"
                        style={{ flexShrink: 0 }}
                      >
                        {candidate.memberId}
                      </span>
                    </button>
                  );
                })}

                <button
                  type="button"
                  role="radio"
                  aria-checked={currentChoice === SKIP_VALUE}
                  disabled={submitted || disabled}
                  onClick={() => handleSelect(groupIdx, SKIP_VALUE)}
                  className={`press cursor-pointer transition-colors ${
                    currentChoice === SKIP_VALUE ? 'bg-white/[0.08]' : 'hover:bg-white/[0.06]'
                  } ${submitted || disabled ? 'cursor-default opacity-80' : ''}`}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.45rem 0.75rem',
                    borderTop: '1px solid var(--color-line)',
                    textAlign: 'start',
                  }}
                >
                  <SkipForward className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                  <span className="text-[12px] text-muted">
                    Skip / Neither attended
                  </span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {errorMsg && <p className="text-[12px] text-red-300">{errorMsg}</p>}

      {!submitted && (
        <div className="flex justify-end pt-1">
          <Button
            size="sm"
            disabled={!allAnswered || busy || disabled}
            onClick={() => void handleSubmit()}
          >
            <Check className="h-4 w-4" />
            {busy
              ? 'Adding to list…'
              : selectedMembersCount === 0
                ? 'Skip ambiguous names'
                : onResolveMembers
                  ? `Add ${selectedMembersCount} to review list`
                  : `Continue with ${selectedMembersCount} selected`}
          </Button>
        </div>
      )}
    </div>
  );
}
