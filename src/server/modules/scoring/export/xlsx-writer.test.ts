import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { XlsxOoxmlExtractor } from '../ingestion/extractors/xlsx-ooxml.extractor';
import { buildXlsxWorkbook, sanitizeSpreadsheetString } from './xlsx-writer';
import { buildZipArchive, crc32 } from './zip-writer';

function readZipEntries(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8');
  let eocdOffset = -1;
  for (let i = bytes.byteLength - 22; i >= 0; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('EOCD not found');
  }
  const count = view.getUint16(eocdOffset + 10, true);
  let cursor = view.getUint32(eocdOffset + 16, true);
  const out = new Map<string, string>();

  for (let i = 0; i < count; i += 1) {
    expect(view.getUint32(cursor, true)).toBe(0x02014b50);
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const lfhOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));

    expect(view.getUint32(lfhOffset, true)).toBe(0x04034b50);
    const lfhNameLen = view.getUint16(lfhOffset + 26, true);
    const lfhExtraLen = view.getUint16(lfhOffset + 28, true);
    const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compressedSize);
    const uncompressed = method === 8 ? new Uint8Array(inflateRawSync(rawSlice)) : rawSlice;
    out.set(name, decoder.decode(uncompressed));

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return out;
}

describe('zip-writer', () => {
  it('computes standard IEEE CRC-32', () => {
    const data = new TextEncoder().encode('123456789');
    expect(crc32(data)).toBe(0xcbf43926);
  });

  it('builds a valid UTF-8 PKZIP archive readable by a standard parser', async () => {
    const encoder = new TextEncoder();
    const archive = await buildZipArchive([
      { name: 'hello.txt', data: encoder.encode('short') },
      {
        name: 'members.csv',
        data: encoder.encode('\uFEFF' + 'Name,Email\r\nأحمد محمد,ahmed@nvmsa.us\r\n'.repeat(10)),
      },
    ]);

    const entries = readZipEntries(archive);
    expect([...entries.keys()]).toEqual(['hello.txt', 'members.csv']);
    expect(entries.get('hello.txt')).toBe('short');
    expect(entries.get('members.csv')).toContain('أحمد محمد');
  });
});

describe('xlsx-writer', () => {
  it('neutralizes formula injection strings (CWE-1236) while leaving normal text intact', () => {
    expect(sanitizeSpreadsheetString('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(sanitizeSpreadsheetString('+cmd|calc')).toBe("'+cmd|calc");
    expect(sanitizeSpreadsheetString('-1+1')).toBe("'-1+1");
    expect(sanitizeSpreadsheetString('@evil')).toBe("'@evil");
    expect(sanitizeSpreadsheetString('\tformula')).toBe("'\tformula");
    expect(sanitizeSpreadsheetString('\rformula')).toBe("'\rformula");
    expect(sanitizeSpreadsheetString('Sara Ahmed')).toBe('Sara Ahmed');
    expect(sanitizeSpreadsheetString('أحمد محمد')).toBe('أحمد محمد');
  });

  it('keeps genuine negative numeric values numeric and escapes XML + formula strings', async () => {
    const bytes = await buildXlsxWorkbook([
      {
        name: 'Scores:Test/1',
        columns: [
          { header: 'Name & Role' },
          { header: 'Note' },
          { header: 'Points', numFmt: 'decimal2' },
          { header: 'Count', numFmt: 'integer' },
          { header: 'Active' },
        ],
        rows: [
          ['=HYPERLINK("http://evil")', 'A < B & C > D', -5.5, 3, true],
          [null, 'normal', 0, 0, false],
        ],
      },
      {
        name: 'Scores:Test/1', // duplicate after sanitization
        columns: [{ header: 'Empty' }],
        rows: [],
      },
    ]);

    const entries = readZipEntries(bytes);
    expect(entries.has('[Content_Types].xml')).toBe(true);
    expect(entries.has('_rels/.rels')).toBe(true);
    expect(entries.has('xl/workbook.xml')).toBe(true);
    expect(entries.has('xl/_rels/workbook.xml.rels')).toBe(true);
    expect(entries.has('xl/styles.xml')).toBe(true);
    expect(entries.has('xl/worksheets/sheet1.xml')).toBe(true);
    expect(entries.has('xl/worksheets/sheet2.xml')).toBe(true);

    const workbookXml = entries.get('xl/workbook.xml')!;
    expect(workbookXml).toContain('name="Scores Test 1"');
    expect(workbookXml).toContain('name="Scores Test 1 (2)"');

    const sheet1 = entries.get('xl/worksheets/sheet1.xml')!;
    expect(sheet1).toContain('ySplit="1"');
    expect(sheet1).toContain('<autoFilter ref="A1:E3"/>');
    expect(sheet1).toContain('&apos;=HYPERLINK(&quot;http://evil&quot;)');
    expect(sheet1).toContain('A &lt; B &amp; C &gt; D');
    expect(sheet1).toContain('<c r="C2" s="2"><v>-5.5</v></c>');
    expect(sheet1).toContain('<c r="D2" s="3"><v>3</v></c>');
    expect(sheet1).toContain('<c r="E2" t="b"><v>1</v></c>');
    expect(sheet1).toContain('<c r="E3" t="b"><v>0</v></c>');
  });

  it('round-trips cleanly through XlsxOoxmlExtractor with Arabic and English members', async () => {
    const bytes = await buildXlsxWorkbook([
      {
        name: 'Members Directory',
        columns: [
          { header: 'Member ID' },
          { header: 'Full Name' },
          { header: 'Email' },
          { header: 'Org Unit' },
          { header: 'Membership Status' },
        ],
        rows: [
          ['NVMSA-2627-001', 'أحمد محمد علي', 'ahmed@nvmsa.us', 'SCOME', 'ACTIVE'],
          ['NVMSA-2627-002', 'Sara Hassan', 'sara@nvmsa.us', 'SCOPH', 'ACTIVE'],
        ],
      },
    ]);

    const extractor = new XlsxOoxmlExtractor();
    const result = await extractor.extract({
      kind: 'file',
      filename: 'nvmsa-members.xlsx',
      bytes,
    });

    expect(result.source).toBe('xlsx');
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates[0]).toMatchObject({
      id: 'NVMSA-2627-001',
      fullName: 'أحمد محمد علي',
      email: 'ahmed@nvmsa.us',
      orgUnitId: 'SCOME',
      membershipStatus: 'ACTIVE',
    });
    expect(result.candidates[1]).toMatchObject({
      id: 'NVMSA-2627-002',
      fullName: 'Sara Hassan',
      email: 'sara@nvmsa.us',
      orgUnitId: 'SCOPH',
      membershipStatus: 'ACTIVE',
    });
  });
});
