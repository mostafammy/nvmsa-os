import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Send } from 'lucide-react';
import {
  CANONICAL_ORG_UNITS,
  PARTICIPATION_LEVELS,
  type ParticipationLevel,
} from '@shared/constants';
import { isPrivatePillar } from '@shared/domain/scoring';
import type { ScoringRuleView } from '@shared/types';
import { getTodayCairoDate } from '@shared/utils';
import { useToast } from '../../../app/providers';
import { useSession } from '../../../core/auth/useSession';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';
import {
  fetchMySubmittedEvents,
  scoringKeys,
  searchScoringMembers,
  submitEventBatch,
} from '../api/scoring.queries';
import {
  MemberChecklistPicker,
  type SelectedAttendee,
} from '../components/MemberChecklistPicker';

export function OfficerBatchSubmitView({ rules }: { rules: readonly ScoringRuleView[] }) {
  const { user } = useSession();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const userId = user?.id ?? 'anon';

  const publicRules = useMemo(
    () => rules.filter((r) => !r.isPrivateDefault && !isPrivatePillar(r.pillar)),
    [rules],
  );
  const categories = useMemo(
    () => [...new Set(publicRules.map((r) => r.category))].sort(),
    [publicRules],
  );
  const allowedUnits = useMemo(() => {
    if (!user) return [];
    if (user.capabilities.canBookAnyUnit || user.capabilities.canApproveScores) {
      return CANONICAL_ORG_UNITS.map((u) => u.code);
    }
    return user.allowedOrgUnits;
  }, [user]);

  const [title, setTitle] = useState('');
  const [orgUnitId, setOrgUnitId] = useState(allowedUnits[0] ?? user?.defaultOrgUnitId ?? 'EB');
  const [eventDate, setEventDate] = useState(() => getTodayCairoDate());
  const [category, setCategory] = useState(() => categories[0] ?? 'Meetings');
  const [level, setLevel] = useState<ParticipationLevel>('LOCAL');
  const [hasPhysicalPair, setHasPhysicalPair] = useState(false);
  const [proofUrl, setProofUrl] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterUnit, setFilterUnit] = useState('');
  const [selectedMap, setSelectedMap] = useState<Map<string, SelectedAttendee>>(new Map());

  const availableRules = useMemo(() => {
    const exact = publicRules.filter((r) => r.category === category && r.level === level);
    return exact.length > 0 ? exact : publicRules.filter((r) => r.category === category);
  }, [publicRules, category, level]);

  const defaultRuleId = useMemo(() => {
    const attendee = availableRules.find((r) => r.roleName.toLowerCase().includes('attendee'));
    return attendee?.id ?? availableRules[0]?.id ?? publicRules[0]?.id ?? '';
  }, [availableRules, publicRules]);

  const membersQuery = useQuery({
    queryKey: scoringKeys.members(userId, searchQuery, filterUnit || undefined),
    queryFn: () => searchScoringMembers({ q: searchQuery, orgUnitId: filterUnit || undefined, limit: 80 }),
    enabled: Boolean(user),
  });

  const myEventsQuery = useQuery({
    queryKey: scoringKeys.myEvents(userId),
    queryFn: fetchMySubmittedEvents,
    enabled: Boolean(user),
  });

  const submitMutation = useMutation({
    mutationFn: submitEventBatch,
    onSuccess: (res) => {
      pushToast(`Submitted "${res.event.title}" (${res.event.entryCount} members)`, 'success');
      setTitle('');
      setProofUrl('');
      setSelectedMap(new Map());
      void queryClient.invalidateQueries({ queryKey: scoringKeys.myEvents(userId) });
    },
    onError: (err) => pushToast(err.message, 'error'),
  });

  const toggleMember = (memberId: string) => {
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(memberId)) next.delete(memberId);
      else next.set(memberId, { memberId, ruleId: defaultRuleId, modifier: 'NONE' });
      return next;
    });
  };

  const changeMemberRule = (memberId: string, ruleId: string) => {
    setSelectedMap((prev) => {
      const next = new Map(prev);
      const cur = next.get(memberId);
      if (cur) next.set(memberId, { ...cur, ruleId });
      return next;
    });
  };

  const isOnlineCategory = category.toLowerCase().includes('online');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (selectedMap.size === 0) {
      pushToast('Select at least one attendee', 'error');
      return;
    }
    submitMutation.mutate({
      title: title.trim(),
      orgUnitId,
      eventDate,
      category,
      level,
      hasPhysicalPair,
      proofUrl: proofUrl.trim(),
      entries: [...selectedMap.values()],
    });
  };

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <form onSubmit={handleSubmit} className="panel space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-[18px] font-medium text-ink">Submit Batch Event</h3>
            <p className="text-[13px] text-muted">
              Server computes all multipliers & modifiers deterministically on submit.
            </p>
          </div>
          <Badge className="border-brand-glow/40 bg-brand-soft text-brand-text">
            {selectedMap.size} selected
          </Badge>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="field-label" htmlFor="ev-title">
              Event Title
            </label>
            <input
              id="ev-title"
              className="field"
              placeholder="e.g., SCOME Monthly Meeting #4"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>

          <div>
            <label className="field-label" htmlFor="ev-unit">
              Committee / Division
            </label>
            <select
              id="ev-unit"
              className="field"
              value={orgUnitId}
              onChange={(e) => setOrgUnitId(e.target.value)}
            >
              {allowedUnits.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="field-label" htmlFor="ev-date">
              Event Date (Cairo)
            </label>
            <input
              id="ev-date"
              type="date"
              className="field"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              required
            />
          </div>

          <div>
            <label className="field-label" htmlFor="ev-cat">
              Category
            </label>
            <select
              id="ev-cat"
              className="field"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setSelectedMap(new Map());
              }}
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="field-label" htmlFor="ev-level">
              Level
            </label>
            <select
              id="ev-level"
              className="field"
              value={level}
              onChange={(e) => {
                setLevel(e.target.value as ParticipationLevel);
                setSelectedMap(new Map());
              }}
            >
              {PARTICIPATION_LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="field-label" htmlFor="ev-proof">
              Proof URL (https:// Drive Folder / Attendance Sheet)
            </label>
            <input
              id="ev-proof"
              type="url"
              className="field"
              placeholder="https://drive.google.com/..."
              value={proofUrl}
              onChange={(e) => setProofUrl(e.target.value)}
              required
            />
          </div>
        </div>

        {isOnlineCategory && (
          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-brand-glow/30 bg-brand-soft px-3.5 py-2.5 text-[13px] text-ink">
            <input
              type="checkbox"
              checked={hasPhysicalPair}
              onChange={(e) => setHasPhysicalPair(e.target.checked)}
              className="h-4 w-4"
              style={{ accentColor: 'var(--color-brand)' }}
            />
            <span>Paired with a physical campaign (automatically applies -1/3 rule)</span>
          </label>
        )}

        <div className="space-y-2 border-t border-line pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-ink-soft">Select Attendees & Roles</span>
            <input
              className="field max-w-xs py-1 text-[13px]"
              placeholder="Filter unit (e.g. SCOME)"
              value={filterUnit}
              onChange={(e) => setFilterUnit(e.target.value.toUpperCase())}
            />
          </div>

          <MemberChecklistPicker
            members={membersQuery.data?.members ?? []}
            availableRules={availableRules}
            defaultRuleId={defaultRuleId}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            selectedMap={selectedMap}
            onToggleMember={toggleMember}
            onChangeMemberRule={changeMemberRule}
            hasPhysicalPair={hasPhysicalPair}
            isOnlineCategory={isOnlineCategory}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] text-muted">{selectedMap.size} selected</span>
          <Button type="submit" disabled={submitMutation.isPending || selectedMap.size === 0}>
            <Send className="h-4 w-4" />
            <span>
              {submitMutation.isPending ? 'Submitting…' : `Submit Event (${selectedMap.size})`}
            </span>
          </Button>
        </div>
      </form>

      <aside className="panel space-y-3 p-5">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-brand-text" />
          <h3 className="font-display text-[16px] font-medium text-ink">My Recent Submissions</h3>
        </div>
        {(myEventsQuery.data?.events ?? []).length === 0 ? (
          <p className="text-[13px] text-muted">No batch events submitted yet.</p>
        ) : (
          <div className="space-y-2">
            {(myEventsQuery.data?.events ?? []).map((ev) => (
              <div key={ev.id} className="rounded-xl bg-elevated p-3.5 text-[13px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-ink" dir="auto">
                    {ev.title}
                  </span>
                  <Badge
                    className={
                      ev.status === 'APPROVED'
                        ? 'border-brand-glow/30 bg-brand-soft text-brand-text'
                        : ev.status === 'REJECTED'
                          ? 'border-red-400/35 bg-surface/85 text-red-300'
                          : 'border-line-strong bg-surface/85 text-ink-soft'
                    }
                  >
                    {ev.status}
                  </Badge>
                </div>
                <p className="mt-1 font-mono text-[12px] text-muted">
                  {ev.eventDate} · {ev.entryCount} members
                </p>
              </div>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}
