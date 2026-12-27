import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  EXPORT_POINTS_SCALE,
  EXPORT_SCHEMA_VERSION,
  serializeFullMigrationExport,
  serializeStandardExport,
  type FullMigrationExportDataset,
  type StandardExportDataset,
} from './export.serializers';

function listZipFilenames(bytes: Uint8Array): string[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8');
  let eocdOffset = -1;
  for (let i = bytes.byteLength - 22; i >= 0; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  const count = view.getUint16(eocdOffset + 10, true);
  let cursor = view.getUint32(eocdOffset + 16, true);
  const names: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    names.push(decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen)));
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

function readZipEntry(bytes: Uint8Array, targetName: string): string {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8', { fatal: false, ignoreBOM: true });
  let eocdOffset = -1;
  for (let i = bytes.byteLength - 22; i >= 0; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  const count = view.getUint16(eocdOffset + 10, true);
  let cursor = view.getUint32(eocdOffset + 16, true);
  for (let i = 0; i < count; i += 1) {
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const lfhOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    if (name === targetName) {
      const lfhNameLen = view.getUint16(lfhOffset + 26, true);
      const lfhExtraLen = view.getUint16(lfhOffset + 28, true);
      const start = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
      const slice = bytes.subarray(start, start + compressedSize);
      const raw = method === 8 ? new Uint8Array(inflateRawSync(slice)) : slice;
      return decoder.decode(raw);
    }
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error(`Entry ${targetName} not found`);
}

const sampleMember = {
  id: 'NVMSA-2627-001',
  fullName: 'أحمد محمد',
  email: 'ahmed@nvmsa.us',
  orgUnitId: 'SCOME',
  membershipStatus: 'ACTIVE' as const,
  scoringEligible: true,
  isActive: true,
  searchAliases: ['Ahmed Mohamed'],
  createdAt: '2026-09-01T00:00:00.000Z',
  updatedAt: '2026-09-02T00:00:00.000Z',
};

const standardDataset: StandardExportDataset = {
  metadata: {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    pointsScale: EXPORT_POINTS_SCALE,
    scope: 'standard',
    period: '2026-2027',
    aggregationMode: 'RAW_ACCUMULATIVE',
    orgUnitFilter: 'SCOME',
    exportedAt: '2026-12-27T06:00:00.000Z',
    exportedBySeat: 'PRESIDENT',
    rowCounts: { leaderboard: 1, members: 1 },
  },
  leaderboard: [
    {
      rank: 1,
      memberId: sampleMember.id,
      fullName: sampleMember.fullName,
      email: sampleMember.email,
      orgUnitId: sampleMember.orgUnitId,
      membershipStatus: sampleMember.membershipStatus,
      scoringEligible: true,
      isActive: true,
      repPointsX100: 1250,
      mgrPointsX100: 600,
      corePointsX100: 300,
      publicTotalX100: 2150,
      activeTotalX100: 2150,
      approvedEntryCount: 3,
    },
  ],
  members: [sampleMember],
};

const fullDataset: FullMigrationExportDataset = {
  metadata: {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    pointsScale: EXPORT_POINTS_SCALE,
    scope: 'full',
    period: '2026-2027',
    aggregationMode: 'RAW_ACCUMULATIVE',
    orgUnitFilter: null,
    exportedAt: '2026-12-27T06:00:00.000Z',
    exportedBySeat: 'SecGen',
    rowCounts: { leaderboard: 1, members: 1, ledger: 1, events: 0, rules: 0, orgUnits: 0 },
  },
  leaderboard: [
    {
      rank: 1,
      period: '2026-2027',
      memberId: sampleMember.id,
      fullName: '=HYPERLINK("http://evil")',
      email: sampleMember.email,
      orgUnitId: sampleMember.orgUnitId,
      membershipStatus: sampleMember.membershipStatus,
      scoringEligible: true,
      isActive: true,
      repPointsX100: 1250,
      mgrPointsX100: 600,
      corePointsX100: 300,
      discPointsX100: -500,
      behavPointsX100: 200,
      publicTotalX100: 2150,
      rawTotalX100: 1850,
      weightedTotalX100: 1900,
      activeTotalX100: 1850,
      approvedEntryCount: 4,
    },
  ],
  members: [sampleMember],
  ledger: [
    {
      id: 'l-1',
      eventId: null,
      eventTitle: null,
      memberId: sampleMember.id,
      memberName: sampleMember.fullName,
      memberOrgUnitId: 'SCOME',
      ruleId: 'r-1',
      ruleCode: 'DISC_LATE',
      category: 'Discipline',
      level: 'LOCAL',
      roleName: 'Late',
      scoringPeriod: '2026-2027',
      pillar: 'DISCIPLINE',
      entryType: 'DIRECT',
      modifier: 'NONE',
      computedPointsX100: -500,
      status: 'APPROVED',
      isPrivate: true,
      proofUrl: null,
      notes: '+formula',
      reversedEntryId: null,
      streakMilestoneKey: null,
      submittedById: 'u-secgen',
      reviewedById: 'u-secgen',
      reviewedAt: '2026-10-01T00:00:00.000Z',
      createdAt: '2026-10-01T00:00:00.000Z',
    },
  ],
  events: [],
  rules: [],
  orgUnits: [],
};

describe('export.serializers', () => {
  it('serializes standard CSV with UTF-8 BOM, Arabic text, and zero private pillars', async () => {
    const artifact = await serializeStandardExport(standardDataset, 'csv');
    expect(artifact.filename).toBe('nvmsa-leaderboard-2026-2027-SCOME.csv');
    expect(artifact.contentType).toBe('text/csv; charset=utf-8');
    const csv = artifact.body as string;
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('أحمد محمد');
    expect(csv).toContain('12.50');
    expect(csv).not.toContain('Discipline');
    expect(csv).not.toContain('Behaviors');
  });

  it('serializes standard JSON with schemaVersion 1.0 and zero private fields', async () => {
    const artifact = await serializeStandardExport(standardDataset, 'json');
    expect(artifact.filename).toBe('nvmsa-leaderboard-2026-2027-SCOME.json');
    const parsed = JSON.parse(artifact.body as string);
    expect(parsed.schemaVersion).toBe('1.0');
    expect(parsed.pointsScale).toBe(100);
    expect(parsed.scope).toBe('standard');
    expect(parsed.leaderboard[0].discPointsX100).toBeUndefined();
    expect(parsed.leaderboard[0].behavPointsX100).toBeUndefined();
    expect(parsed.leaderboard[0].repPointsX100).toBe(1250);
  });

  it('serializes full migration CSV bundle as a ZIP containing all 7 files and formula escaping', async () => {
    const artifact = await serializeFullMigrationExport(fullDataset, 'csv');
    expect(artifact.filename).toBe('nvmsa-scoring-migration-2026-2027-csv.zip');
    expect(artifact.contentType).toBe('application/zip');
    const bytes = artifact.body as Uint8Array;
    expect(listZipFilenames(bytes)).toEqual([
      'leaderboard.csv',
      'members.csv',
      'score-ledger.csv',
      'events.csv',
      'rules.csv',
      'org-units.csv',
      'metadata.json',
    ]);
    const lbCsv = readZipEntry(bytes, 'leaderboard.csv');
    expect(lbCsv.startsWith('\uFEFF')).toBe(true);
    expect(lbCsv).toContain("'=HYPERLINK(");
    const ledgerCsv = readZipEntry(bytes, 'score-ledger.csv');
    expect(ledgerCsv).toContain("'+formula");
  });

  it('serializes full migration ledger-only CSV for legacy type=ledger', async () => {
    const artifact = await serializeFullMigrationExport(fullDataset, 'csv', 'ledger');
    expect(artifact.filename).toBe('nvmsa-score-ledger-2026-2027.csv');
    expect(artifact.contentType).toBe('text/csv; charset=utf-8');
    expect((artifact.body as string).startsWith('\uFEFF')).toBe(true);
  });

  it('serializes full migration XLSX with 7 sheets', async () => {
    const artifact = await serializeFullMigrationExport(fullDataset, 'xlsx');
    expect(artifact.filename).toBe('nvmsa-scoring-migration-2026-2027.xlsx');
    expect(artifact.contentType).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    const workbookXml = readZipEntry(artifact.body as Uint8Array, 'xl/workbook.xml');
    expect(workbookXml).toContain('name="Leaderboard"');
    expect(workbookXml).toContain('name="Members"');
    expect(workbookXml).toContain('name="Score Ledger"');
    expect(workbookXml).toContain('name="Events"');
    expect(workbookXml).toContain('name="Rules"');
    expect(workbookXml).toContain('name="Org Units"');
    expect(workbookXml).toContain('name="Metadata"');
  });
});
