import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const ORG_UNIT_ALIASES = {
  CBSDD: 'CBSD',
  CBDD: 'CBSD',
  CB: 'CBSD',
  PNSDD: 'PNSD',
  PUBS: 'PNSD',
  PSDD: 'PSD',
  RSDD: 'RSD',
  'SCOPE/SCORE': 'SCOPE',
  'SCORE/SCOPE': 'SCOPE',
};

const VALID_ORG_UNITS = new Set([
  'SCOPH',
  'SCORP',
  'SCOME',
  'SCORA',
  'SCOPE',
  'SCORE',
  'CBSD',
  'PSD',
  'PNSD',
  'RSD',
  'EB',
]);

const VALID_STATUSES = new Set(['ACTIVE', 'EB', 'TO', 'ALUMNI', 'SUPCO']);
const INELIGIBLE_STATUSES = new Set(['TO', 'ALUMNI', 'SUPCO']);

function resolveCanonicalOrgUnitId(raw) {
  const normalized = String(raw ?? '').trim().toUpperCase();
  return ORG_UNIT_ALIASES[normalized] ?? normalized;
}

function normalizeArabicEnglishName(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ');
}

function sqlLiteral(val) {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return String(val);
  return `'${String(val).replace(/'/g, "''")}'`;
}

function csvCell(val) {
  const s = String(val ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

function splitDelimitedLine(line, delimiter) {
  if (delimiter === '\t') {
    return line.split('\t').map((cell) => cell.trim().replace(/^"|"$/g, '').trim());
  }
  const cells = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function readXlsxMembersDirectory(filePath) {
  const pyScript = `
import json, sys, zipfile, xml.etree.ElementTree as ET
xlsx_path = sys.argv[1]
ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships"}
with zipfile.ZipFile(xlsx_path) as z:
    sst = []
    if "xl/sharedStrings.xml" in z.namelist():
        root = ET.fromstring(z.read("xl/sharedStrings.xml"))
        for si in root.findall("s:si", ns):
            sst.append("".join(t.text or "" for t in si.findall(".//s:t", ns)))
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
    rel_map = {el.attrib["Id"]: el.attrib["Target"] for el in rels}
    target = None
    for sheet in wb.findall(".//s:sheet", ns):
        if sheet.attrib.get("name", "").strip().lower() == "members directory":
            rid = sheet.attrib.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")
            t = rel_map.get(rid, "")
            target = t if t.startswith("xl/") else "xl/" + t.lstrip("/")
            break
    if not target:
        raise SystemExit("Could not find 'Members Directory' sheet in workbook")
    def col_idx(ref):
        col = "".join(ch for ch in ref if ch.isalpha())
        n = 0
        for ch in col:
            n = n * 26 + (ord(ch.upper()) - 64)
        return n - 1
    root = ET.fromstring(z.read(target))
    out = []
    for row in root.findall(".//s:sheetData/s:row", ns):
        cells = {}
        max_idx = 0
        for c in row.findall("s:c", ns):
            idx = col_idx(c.attrib["r"])
            if idx > max_idx:
                max_idx = idx
            t = c.attrib.get("t")
            v = c.find("s:v", ns)
            if t == "inlineStr":
                cells[idx] = "".join(el.text or "" for el in c.findall(".//s:t", ns))
            elif v is not None and v.text is not None:
                cells[idx] = sst[int(v.text)] if t == "s" else v.text
            else:
                cells[idx] = ""
        arr = [cells.get(i, "") for i in range(max_idx + 1)]
        if any(str(x).strip() for x in arr):
            out.append(arr)
    print(json.dumps(out))
`;
  const stdout = execFileSync('python3', ['-c', pyScript, filePath], {
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}

function readDelimitedRows(filePath) {
  const raw = readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const tabs = (lines[0].match(/\t/g) ?? []).length;
  const commas = (lines[0].match(/,/g) ?? []).length;
  const delimiter = tabs >= commas ? '\t' : ',';
  return lines.map((line) => splitDelimitedLine(line, delimiter));
}

function normalizeStatus(rawTier, rawStatus = '') {
  const tier = String(rawTier ?? '').trim().toUpperCase();
  if (VALID_STATUSES.has(tier)) return tier;
  const status = String(rawStatus ?? '').trim().toUpperCase();
  if (VALID_STATUSES.has(status)) return status;
  return 'ACTIVE';
}

function parseArgs(argv) {
  const args = { filePath: null, remote: false, dryRun: false, exportCsv: null, enrichAi: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--remote') args.remote = true;
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--enrich-ai') args.enrichAi = true;
    else if (a === '--export-csv') {
      args.exportCsv = argv[i + 1] ?? null;
      i += 1;
    } else if (!a.startsWith('-')) {
      args.filePath = a;
    }
  }
  return args;
}

const AR_TO_LATIN = {
  ا: 'a', ب: 'b', ت: 't', ث: 'th', ج: 'g', ح: 'h', خ: 'kh', د: 'd', ذ: 'z',
  ر: 'r', ز: 'z', س: 's', ش: 'sh', ص: 's', ض: 'd', ط: 't', ظ: 'z', ع: 'a',
  غ: 'gh', ف: 'f', ق: 'q', ك: 'k', ل: 'l', م: 'm', ن: 'n', ه: 'h', و: 'w', ي: 'y',
};

function generateSeedAliases(fullName) {
  const aliases = [];
  const seen = new Set([normalizeArabicEnglishName(fullName)]);
  const add = (val) => {
    const cleaned = String(val ?? '').trim().replace(/\s+/g, ' ');
    if (!cleaned || aliases.length >= 8) return;
    const key = normalizeArabicEnglishName(cleaned);
    if (!key || seen.has(key)) return;
    seen.add(key);
    aliases.push(cleaned);
  };
  for (const m of String(fullName).matchAll(/\(([^)]+)\)/g)) {
    if (m[1]) add(m[1]);
  }
  const base = normalizeArabicEnglishName(String(fullName).replace(/\([^)]*\)/g, ' '));
  if (/[\u0600-\u06FF]/.test(base)) {
    const latin = base
      .split(' ')
      .filter(Boolean)
      .map((w) => {
        let idx = 0;
        let out = '';
        if (w.startsWith('ال') && w.length > 3) {
          out = 'el';
          idx = 2;
        }
        for (; idx < w.length; idx += 1) {
          const ch = w[idx];
          out += idx === w.length - 1 && ch === 'ه' && w.length > 2 ? 'a' : (AR_TO_LATIN[ch] ?? ch);
        }
        return out;
      })
      .join(' ');
    add(latin);
  }
  return aliases;
}

async function enrichAliasesWithGemini(members) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.warn('GEMINI_API_KEY not set — skipping --enrich-ai, using deterministic aliases.');
    return;
  }
  const model = process.env.GEMINI_FAST_MODEL_ID?.trim() || 'gemini-3.5-flash-lite';
  const batchSize = 40;
  for (let i = 0; i < members.length; i += batchSize) {
    const batch = members.slice(i, i + batchSize);
    const prompt = [
      'Return strict JSON: {"items":[{"id":"...","aliases":["..."]}]}',
      'For each Egyptian student name below, provide 2-4 accurate bilingual search aliases:',
      '- If Arabic: common Egyptian Latin spellings (g for ج, a/e variants).',
      '- If English: Arabic spelling + common spelling variants.',
      'Names:',
      JSON.stringify(batch.map((m) => ({ id: m.id, fullName: m.fullName }))),
    ].join('\n');
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0, responseMimeType: 'application/json' },
          }),
        },
      );
      if (!res.ok) {
        console.warn(`AI alias batch ${i / batchSize + 1} failed (${res.status}); keeping deterministic aliases.`);
        continue;
      }
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
      const parsed = JSON.parse(text);
      const byId = new Map(batch.map((m) => [m.id, m]));
      for (const item of parsed?.items ?? []) {
        const target = byId.get(item?.id);
        if (!target || !Array.isArray(item?.aliases)) continue;
        const merged = [...target.searchAliases];
        const seen = new Set([normalizeArabicEnglishName(target.fullName), ...merged.map(normalizeArabicEnglishName)]);
        for (const a of item.aliases) {
          if (typeof a !== 'string') continue;
          const cleaned = a.trim().replace(/\s+/g, ' ');
          const key = normalizeArabicEnglishName(cleaned);
          if (cleaned && !seen.has(key) && merged.length < 8) {
            seen.add(key);
            merged.push(cleaned);
          }
        }
        target.searchAliases = merged;
      }
    } catch (err) {
      console.warn(`AI alias batch ${i / batchSize + 1} error; keeping deterministic aliases:`, err?.message ?? err);
    }
  }
}

const args = parseArgs(process.argv.slice(2));
if (!args.filePath) {
  console.error(
    'Usage: node scripts/seed-scoring-members.mjs <path-to-registry.xlsx|csv|tsv> [--dry-run] [--remote] [--export-csv <out.csv>]',
  );
  process.exit(1);
}

const absPath = resolve(args.filePath);
const rawRows = absPath.toLowerCase().endsWith('.xlsx')
  ? readXlsxMembersDirectory(absPath)
  : readDelimitedRows(absPath);

if (rawRows.length === 0) {
  console.error('No rows found in input file.');
  process.exit(1);
}

const firstJoined = rawRows[0].join(' ').toLowerCase();
const hasHeader =
  (firstJoined.includes('member id') && firstJoined.includes('email')) ||
  (firstJoined.includes('fullname') && firstJoined.includes('email'));
const isFullDirectory = hasHeader
  ? rawRows[0].some((c) => String(c).toLowerCase().includes('personal email'))
  : rawRows[0].length >= 11;

const members = [];
const warnings = [];
const dualAffiliation = [];
const statusCounts = {};
const unitCounts = {};
const paymentCounts = {};
const seenIds = new Set();
const seenEmails = new Set();
const nowIso = new Date().toISOString();

for (let i = hasHeader ? 1 : 0; i < rawRows.length; i += 1) {
  const row = rawRows[i];
  let id, fullName, email, orgUnitId, membershipStatus, notes = '';
  if (isFullDirectory || row.length >= 11) {
    id = String(row[0] ?? '').trim();
    fullName = String(row[1] ?? '').trim();
    email = String(row[3] ?? '').trim().toLowerCase();
    const statusCol = String(row[5] ?? '').trim();
    const sc = String(row[6] ?? '').trim();
    const sd = String(row[7] ?? '').trim();
    const tierCol = String(row[10] ?? '').trim();
    const paymentCol = String(row[11] ?? '').trim();
    notes = String(row[13] ?? '').trim();
    if (!id) continue;
    if (sc && sd) dualAffiliation.push(`${id} (${sc} + ${sd} -> ${resolveCanonicalOrgUnitId(sc)})`);
    orgUnitId = resolveCanonicalOrgUnitId(sc || sd);
    membershipStatus = normalizeStatus(tierCol, statusCol);
    if (paymentCol) paymentCounts[paymentCol] = (paymentCounts[paymentCol] ?? 0) + 1;
  } else {
    id = String(row[0] ?? '').trim();
    fullName = String(row[1] ?? '').trim();
    email = String(row[2] ?? '').trim().toLowerCase();
    orgUnitId = resolveCanonicalOrgUnitId(row[3] ?? '');
    membershipStatus = normalizeStatus(row[4] ?? '');
    if (!id) continue;
  }

  if (!fullName || !email || !orgUnitId) {
    warnings.push(`Row ${i + 1} (${id}): missing required name, email, or org unit`);
    continue;
  }
  if (!VALID_ORG_UNITS.has(orgUnitId)) {
    warnings.push(`Row ${i + 1} (${id}): unknown canonical org_unit_id "${orgUnitId}"`);
    continue;
  }
  if (seenIds.has(id)) {
    warnings.push(`Row ${i + 1} (${id}): duplicate member ID skipped`);
    continue;
  }
  if (seenEmails.has(email)) {
    warnings.push(`Row ${i + 1} (${id}): duplicate email skipped`);
    continue;
  }
  if (/@gamil\.com$/i.test(email) || notes.toLowerCase().includes('typo')) {
    warnings.push(`Data hygiene: ${id} has flagged email typo (${email})`);
  }

  seenIds.add(id);
  seenEmails.add(email);
  const scoringEligible = !INELIGIBLE_STATUSES.has(membershipStatus);
  statusCounts[membershipStatus] = (statusCounts[membershipStatus] ?? 0) + 1;
  unitCounts[orgUnitId] = (unitCounts[orgUnitId] ?? 0) + 1;

  members.push({
    id,
    fullName,
    normalizedName: normalizeArabicEnglishName(fullName),
    searchAliases: generateSeedAliases(fullName),
    email,
    orgUnitId,
    membershipStatus,
    scoringEligible: scoringEligible ? 1 : 0,
    isActive: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
}

console.log(`Parsed ${members.length} unique members from ${absPath}`);
console.log('By membership_status:', statusCounts);
console.log('By canonical org_unit_id:', unitCounts);
if (Object.keys(paymentCounts).length > 0) {
  console.log('By sheet payment status (informational):', paymentCounts);
}
if (dualAffiliation.length > 0) {
  console.log(`Dual affiliation (${dualAffiliation.length}):`, dualAffiliation.join(', '));
}
if (warnings.length > 0) {
  console.log('Warnings:');
  for (const w of warnings) console.log(`  - ${w}`);
}

if (members.length === 0) {
  console.error('No valid members to seed.');
  process.exit(1);
}

if (args.exportCsv) {
  const csvOut = resolve(args.exportCsv);
  mkdirSync(dirname(csvOut), { recursive: true });
  const header = 'id,fullName,email,orgUnitId,status';
  const lines = members.map((m) =>
    [m.id, m.fullName, m.email, m.orgUnitId, m.membershipStatus].map(csvCell).join(','),
  );
  writeFileSync(csvOut, [header, ...lines].join('\n') + '\n', 'utf8');
  console.log(`Exported compact CSV to ${csvOut}`);
}

if (args.enrichAi) {
  await enrichAliasesWithGemini(members);
}

const sqlOut = join(process.cwd(), '.wrangler', 'tmp', 'seed-scoring-members.local.sql');
mkdirSync(dirname(sqlOut), { recursive: true });

const sqlLines = members.map(
  (m) =>
    `INSERT INTO scoring_members (id, full_name, normalized_name, search_aliases_json, email, org_unit_id, membership_status, scoring_eligible, is_active, created_at, updated_at) VALUES (${sqlLiteral(m.id)}, ${sqlLiteral(m.fullName)}, ${sqlLiteral(m.normalizedName)}, ${sqlLiteral(JSON.stringify(m.searchAliases))}, ${sqlLiteral(m.email)}, ${sqlLiteral(m.orgUnitId)}, ${sqlLiteral(m.membershipStatus)}, ${m.scoringEligible}, ${m.isActive}, ${sqlLiteral(m.createdAt)}, ${sqlLiteral(m.updatedAt)}) ON CONFLICT(id) DO UPDATE SET full_name = excluded.full_name, normalized_name = excluded.normalized_name, search_aliases_json = excluded.search_aliases_json, email = excluded.email, org_unit_id = excluded.org_unit_id, membership_status = excluded.membership_status, scoring_eligible = excluded.scoring_eligible, is_active = excluded.is_active, updated_at = excluded.updated_at;`,
);
writeFileSync(sqlOut, sqlLines.join('\n') + '\n', 'utf8');
console.log(`Wrote gitignored SQL seed (${sqlLines.length} statements) to ${sqlOut}`);

if (args.dryRun) {
  console.log('Dry run complete — D1 was not modified.');
  process.exit(0);
}

const modeFlag = args.remote ? '--remote' : '--local';
console.log(`Executing wrangler d1 execute nvmsa-os-db ${modeFlag} ...`);
execFileSync('npx', ['wrangler', 'd1', 'execute', 'nvmsa-os-db', modeFlag, `--file=${sqlOut}`], {
  stdio: 'inherit',
});
console.log(`Successfully synced ${members.length} members to D1 (${modeFlag}).`);
