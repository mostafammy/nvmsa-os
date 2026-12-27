import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const baseline = readFileSync(join(process.cwd(), 'drizzle', '0000_baseline.sql'), 'utf8');
const seed = readFileSync(join(process.cwd(), 'drizzle', '0001_seed_nvmsa.sql'), 'utf8');
const scoringSchema = readFileSync(join(process.cwd(), 'drizzle', '0003_scoring_engine.sql'), 'utf8');
const scoringSeed = readFileSync(join(process.cwd(), 'drizzle', '0004_seed_scoring_rules_2627.sql'), 'utf8');
const assistantSchema = readFileSync(join(process.cwd(), 'drizzle', '0005_scoring_audit_and_assistant.sql'), 'utf8');
const memberAliasesSchema = readFileSync(join(process.cwd(), 'drizzle', '0006_member_search_aliases.sql'), 'utf8');
const committeeColorsMigration = readFileSync(join(process.cwd(), 'drizzle', '0007_official_committee_colors.sql'), 'utf8');
const renameDivisionsMigration = readFileSync(join(process.cwd(), 'drizzle', '0008_rename_support_division_units.sql'), 'utf8');
const authorityMigrationPath = join(process.cwd(), 'drizzle', '0009_authority_hierarchy_and_member_rbac.sql');
let authorityMigration = '';
try {
  authorityMigration = readFileSync(authorityMigrationPath, 'utf8');
} catch {
  // Handled below in verification checks
}

const EXPECTED_UNITS = [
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
];

const EXPECTED_SEATS = [
  'PRES',
  'VP',
  'SecGen',
  'TREAS',
  'LPO',
  'LORP',
  'LOME',
  'LORA',
  'LEO & LORE',
  'CBSDD',
  'PSDD',
  'PNSDD',
  'RSDD',
];

const FORBIDDEN_LEGACY = ['calendar_slots', 'calendar_slot_audit_logs', 'FSDD', "'CBDD'"];

const errors = [];

if (!baseline.includes('uq_active_post_date')) {
  errors.push('Missing uq_active_post_date partial unique index in 0000_baseline.sql');
}
if (!baseline.includes('last_mutation_id')) {
  errors.push('Missing last_mutation_id nonce column in post_slots');
}
if (!seed.includes('lpoo.nvmsa@gmail.com')) {
  errors.push('Missing canonical lpoo.nvmsa@gmail.com email for LPO seat');
}

for (const unit of EXPECTED_UNITS) {
  if (!seed.includes(`'${unit}'`)) {
    errors.push(`Missing seeded org_unit: ${unit}`);
  }
}

for (const seat of EXPECTED_SEATS) {
  if (!seed.includes(`'${seat}'`)) {
    errors.push(`Missing seeded office_seat: ${seat}`);
  }
}

for (const legacy of FORBIDDEN_LEGACY) {
  if (baseline.includes(legacy) || seed.includes(legacy)) {
    errors.push(`Forbidden legacy reference found in migrations: ${legacy}`);
  }
}

for (const marker of [
  'uq_ledger_event_member_rule',
  'uq_ledger_streak_milestone',
  'uq_ledger_single_reversal',
  'member_score_summaries',
  "'SecGen'",
]) {
  if (!scoringSchema.includes(marker)) {
    errors.push(`Missing scoring schema invariant in 0003_scoring_engine.sql: ${marker}`);
  }
}

for (const ruleCode of [
  'P4_MISSING_DEADLINE',
  'P4_PARTICIPATION_STREAK_5',
  'P4_PARTICIPATION_STREAK_10',
  'P4_DEADLINE_STREAK_2',
  'P4_DEADLINE_STREAK_5',
  'P5_TEAM_VALUES_RECOGNITION',
]) {
  if (!scoringSeed.includes(ruleCode)) {
    errors.push(`Missing seeded rule code in 0004_seed_scoring_rules_2627.sql: ${ruleCode}`);
  }
}

for (const marker of [
  'score_change_events',
  'idx_sce_member_time',
  'assistant_proposals',
  'assistant_threads',
  'assistant_messages',
]) {
  if (!assistantSchema.includes(marker)) {
    errors.push(`Missing RFC 003 invariant in 0005_scoring_audit_and_assistant.sql: ${marker}`);
  }
}

if (!memberAliasesSchema.includes('search_aliases_json')) {
  errors.push('Missing search_aliases_json column in 0006_member_search_aliases.sql');
}

for (const [unit, token] of [
  ['SCOPH', 'orange'],
  ['SCORP', 'green'],
  ['SCOME', 'slate'],
  ['SCORA', 'red'],
  ['SCOPE', 'sky'],
  ['SCORE', 'blue'],
]) {
  if (!committeeColorsMigration.includes(`accent_token = '${token}'`) || !committeeColorsMigration.includes(`WHERE id = '${unit}'`)) {
    errors.push(`Missing official IFMSA color mapping in 0007_official_committee_colors.sql: ${unit} -> ${token}`);
  }
}

for (const marker of [
  'INTO org_units',
  'INTO seat_allowed_units',
  'UPDATE post_slots',
  'UPDATE scoring_members',
  'UPDATE scoring_events',
  "DELETE FROM org_units WHERE id IN ('CBSDD', 'PSDD', 'PNSDD', 'RSDD')",
]) {
  if (!renameDivisionsMigration.includes(marker)) {
    errors.push(`Missing division rename step in 0008_rename_support_division_units.sql: ${marker}`);
  }
}

if (!authorityMigration) {
  errors.push('Missing migration file: drizzle/0009_authority_hierarchy_and_member_rbac.sql');
} else {
  const dropOfficeSeatsIdx = authorityMigration.indexOf('DROP TABLE office_seats');
  const stageUnitsIdx = authorityMigration.indexOf('_mig_seat_allowed_units');
  const stageOverridesIdx = authorityMigration.indexOf('_mig_seat_capability_overrides');

  if (stageUnitsIdx === -1 || stageOverridesIdx === -1) {
    errors.push('Missing _mig_seat_allowed_units or _mig_seat_capability_overrides staging in 0009');
  } else if (dropOfficeSeatsIdx === -1 || stageUnitsIdx > dropOfficeSeatsIdx || stageOverridesIdx > dropOfficeSeatsIdx) {
    errors.push('Staging tables _mig_seat_allowed_units and _mig_seat_capability_overrides must be populated before DROP TABLE office_seats in 0009');
  }

  for (const marker of [
    "'eb_vp'",
    "'eb_secgen'",
    "'eb_treasurer'",
    "'general_assistant'",
    "'coordinator'",
    "'member'",
    'can_manage_permissions',
    'role_tier',
    'scoring_members',
    'member_capability_overrides',
    "'MEMBER_ROLE'",
    "'MEMBER_OVERRIDE'",
    'seat_audit_log',
  ]) {
    if (!authorityMigration.includes(marker)) {
      errors.push(`Missing authority hierarchy / member RBAC invariant in 0009: ${marker}`);
    }
  }
}

if (errors.length > 0) {
  console.error('Migration verification failed:\n' + errors.map((e) => `- ${e}`).join('\n'));
  process.exit(1);
}

console.log('Migration check passed (11 org_units, 13 office_seats, uq_active_post_date, scoring engine, and 0009 authority hierarchy verified).');
