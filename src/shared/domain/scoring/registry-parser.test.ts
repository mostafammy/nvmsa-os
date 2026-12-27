import { describe, expect, it } from 'vitest';
import { resolveCanonicalOrgUnitId } from '../../constants/scoring';
import { parseRegistryImportText } from './registry-parser';

describe('Registry Parser & Org-Unit Alias Resolution', () => {
  it('resolves sheet shorthand and legacy director-code aliases to canonical D1 org_unit IDs', () => {
    expect(resolveCanonicalOrgUnitId('CBSD')).toBe('CBSD');
    expect(resolveCanonicalOrgUnitId('CBSDD')).toBe('CBSD');
    expect(resolveCanonicalOrgUnitId('CBDD')).toBe('CBSD');
    expect(resolveCanonicalOrgUnitId('PNSD')).toBe('PNSD');
    expect(resolveCanonicalOrgUnitId('PNSDD')).toBe('PNSD');
    expect(resolveCanonicalOrgUnitId('PSD')).toBe('PSD');
    expect(resolveCanonicalOrgUnitId('PSDD')).toBe('PSD');
    expect(resolveCanonicalOrgUnitId('RSD')).toBe('RSD');
    expect(resolveCanonicalOrgUnitId('RSDD')).toBe('RSD');
    expect(resolveCanonicalOrgUnitId('SCOPE/SCORE')).toBe('SCOPE');
    expect(resolveCanonicalOrgUnitId('scome')).toBe('SCOME');
  });

  it('parses direct 14-column TSV copy-paste from the Members Directory Google Sheet', () => {
    const tsv = [
      'Member ID\tFull Name\tPhone Number\tPersonal Email\tYear of Study\tMembership Status\tStanding Committee\tSupporting Division\tNew / Returning\tLeadership Position\tPosition Tier\tPayment Status\tVerification Status\tNotes',
      'NVMSA-2627-901\tSample EB\t01000000001\teb@example.org\tFourth year\tFull Member\tSCOME\t\tReturning Member\tPresident (PRES)\tEB\tPaid\tVerified\t',
      'NVMSA-2627-902\tSample TO Dual\t01000000002\tto@example.org\tFifth year\tFull Member\tSCOPE/SCORE\tRSD\tReturning Member\tLEO & LORE\tTO\tPaid\tVerified\tDual',
      'NVMSA-2627-903\tعضو تجريبي\t\tarabic@example.org\tFirst year\tCandidate\t\tCBSD\tNew Member\t\t\tUnpaid\tNeeds Review\t',
      'NVMSA-2627-904\tSample RSD\t\trsd@example.org\tFirst year\tCandidate\t\tRSD\tNew Member\t\t\tUnpaid\tNeeds Review\t',
    ].join('\n');

    const parsed = parseRegistryImportText(tsv);
    expect(parsed).toEqual([
      {
        id: 'NVMSA-2627-901',
        fullName: 'Sample EB',
        email: 'eb@example.org',
        orgUnitId: 'SCOME',
        membershipStatus: 'EB',
      },
      {
        id: 'NVMSA-2627-902',
        fullName: 'Sample TO Dual',
        email: 'to@example.org',
        orgUnitId: 'SCOPE',
        membershipStatus: 'TO',
      },
      {
        id: 'NVMSA-2627-903',
        fullName: 'عضو تجريبي',
        email: 'arabic@example.org',
        orgUnitId: 'CBSD',
        membershipStatus: 'ACTIVE',
      },
      {
        id: 'NVMSA-2627-904',
        fullName: 'Sample RSD',
        email: 'rsd@example.org',
        orgUnitId: 'RSD',
        membershipStatus: 'ACTIVE',
      },
    ]);
  });

  it('parses compact 5-column quoted CSV and normalizes org-unit aliases', () => {
    const csv = [
      'id,fullName,email,orgUnitId,status',
      'NVMSA-2627-910,"Last, First",USER@EXAMPLE.ORG,PNSD,ACTIVE',
      'NVMSA-2627-911,Alumni User,alum@example.org,PSD,ALUMNI',
    ].join('\n');

    expect(parseRegistryImportText(csv)).toEqual([
      {
        id: 'NVMSA-2627-910',
        fullName: 'Last, First',
        email: 'user@example.org',
        orgUnitId: 'PNSD',
        membershipStatus: 'ACTIVE',
      },
      {
        id: 'NVMSA-2627-911',
        fullName: 'Alumni User',
        email: 'alum@example.org',
        orgUnitId: 'PSD',
        membershipStatus: 'ALUMNI',
      },
    ]);
  });
});
