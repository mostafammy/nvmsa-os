import { describe, expect, it } from 'vitest';
import type { ScoringMemberView } from '@shared/types';
import { matchMembersInDirectory } from './member-matcher';

const mk = (
  id: string,
  fullName: string,
  orgUnitId: string,
  searchAliases?: string[],
): ScoringMemberView => ({
  id,
  fullName,
  email: `${id.toLowerCase()}@nvmsa.org`,
  orgUnitId,
  membershipStatus: 'ACTIVE',
  scoringEligible: true,
  isActive: true,
  searchAliases,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

const DIRECTORY: ScoringMemberView[] = [
  mk('NVMSA-2627-028', 'Nourhan Mansour Hamed', 'SCOME'),
  mk('NVMSA-2627-086', 'نور علي منصور سيد', 'RSD'),
  mk('NVMSA-2627-051', 'salma mohamed ahmed', 'RSD'),
  mk('NVMSA-2627-063', 'Basmala Tarek Adel', 'RSD'),
  mk('NVMSA-2627-042', 'عمرو سامح فاروق', 'SCORP'),
  mk('NVMSA-2627-027', 'Mohamed hamdy mohamed', 'SCOPH'),
  mk('NVMSA-2627-040', 'عبدالرحمن سعد محمد', 'CBSD'),
  mk('NVMSA-2627-069', 'Mostafa Elsayed Khedr', 'RSD'),
  mk('NVMSA-2627-047', 'نرمين السيد ابراهيم السيد ندا', 'SCOME'),
  mk('NVMSA-2627-048', 'هناء عمرو خلاف', 'SCORP'),
  mk('NVMSA-2627-065', 'Habiba Ahmed Mohammed', 'SCOME'),
];

describe('matchMembersInDirectory (bilingual Arabic <-> Latin/Franco-Arabic)', () => {
  it('matches Arabic names from English and Franco-Arabic queries accurately', () => {
    const nour = matchMembersInDirectory(DIRECTORY, 'Nour Ali', 'RSD');
    expect(nour.status).toBe('matched');
    expect(nour.matches[0]?.id).toBe('NVMSA-2627-086');

    const nermen = matchMembersInDirectory(DIRECTORY, 'Nermen Elsayed', 'RSD');
    expect(nermen.status).toBe('matched');
    expect(nermen.matches[0]?.id).toBe('NVMSA-2627-047');

    const abdelrahman = matchMembersInDirectory(DIRECTORY, 'Abdelrahman sa3d', 'CBSD');
    expect(abdelrahman.status).toBe('matched');
    expect(abdelrahman.matches[0]?.id).toBe('NVMSA-2627-040');

    const hanaa = matchMembersInDirectory(DIRECTORY, 'Hanaa', 'SCORP');
    expect(hanaa.status).toBe('matched');
    expect(hanaa.matches[0]?.id).toBe('NVMSA-2627-048');

    const amr = matchMembersInDirectory(DIRECTORY, 'Amr Sameh', 'SCORP');
    expect(amr.status).toBe('matched');
    expect(amr.matches[0]?.id).toBe('NVMSA-2627-042');
  });

  it('never auto-resolves partial first-name overlaps to the wrong person', () => {
    const basmala = matchMembersInDirectory(DIRECTORY, 'Basmala Husein', 'SCOPH');
    expect(basmala.status).not.toBe('matched');
    expect(basmala.status).toBe('ambiguous');
    expect(basmala.matches[0]?.id).toBe('NVMSA-2627-063');
  });

  it('matches direct member IDs and English names even with differing unit hint', () => {
    const hamdy = matchMembersInDirectory(DIRECTORY, 'Mohamed Hamdy', 'SCORP');
    expect(hamdy.status).toBe('matched');
    expect(hamdy.matches[0]?.id).toBe('NVMSA-2627-027');

    const byId = matchMembersInDirectory(DIRECTORY, 'NVMSA-2627-065');
    expect(byId.status).toBe('matched');
    expect(byId.matches[0]?.fullName).toBe('Habiba Ahmed Mohammed');
  });

  it('auto-extracts embedded org-unit tokens and never confuses Hanaa with Hani', () => {
    const dirWithHani: ScoringMemberView[] = [
      ...DIRECTORY,
      mk('NVMSA-2627-036', 'بسمله حسين ابراهيم حسين العطار', 'SCOPH'),
      mk('NVMSA-2627-002', 'Hana Mahmoud Hussien', 'SCORP'),
      mk('NVMSA-2627-064', 'Eizz eldeen hani hamada', 'RSD'),
    ];

    expect(matchMembersInDirectory(dirWithHani, 'Nour Ali RSD').status).toBe('matched');
    expect(matchMembersInDirectory(dirWithHani, 'Nour Ali RSDD').status).toBe('matched');
    expect(matchMembersInDirectory(dirWithHani, 'Basmala Husein SCOPH').status).toBe('matched');
    expect(matchMembersInDirectory(dirWithHani, 'Abdelrahman sa3d CBSD').status).toBe('matched');
    expect(matchMembersInDirectory(dirWithHani, 'Habiba Ahmed SCOME').status).toBe('matched');

    const hanaa = matchMembersInDirectory(dirWithHani, 'Hanaa');
    expect(hanaa.matches.some((m) => m.id === 'NVMSA-2627-064')).toBe(false);
    expect(hanaa.matches.map((m) => m.id).sort()).toEqual(['NVMSA-2627-002', 'NVMSA-2627-048']);
  });
});
