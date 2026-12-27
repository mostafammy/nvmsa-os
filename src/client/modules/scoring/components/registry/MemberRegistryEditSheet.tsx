import type { ScoringMemberView } from '@shared/types';
import { BottomSheet } from '../../../../ui/BottomSheet';
import { MemberProfileForm } from './MemberProfileForm';

interface MemberRegistryEditSheetProps {
  member: ScoringMemberView | null;
  originElement?: HTMLElement | null;
  onClose: () => void;
}

export function MemberRegistryEditSheet({
  member,
  originElement,
  onClose,
}: MemberRegistryEditSheetProps) {
  return (
    <BottomSheet
      open={Boolean(member)}
      title={member?.fullName ?? 'Edit Member'}
      subtitle={member ? `${member.id} · Registry Member` : undefined}
      originElement={originElement}
      onClose={onClose}
    >
      {member && (
        <MemberProfileForm
          member={member}
          idPrefix="reg-edit"
          onSaved={onClose}
          onCancel={onClose}
        />
      )}
    </BottomSheet>
  );
}
