-- NVMSA Members' Scoring System (26-27 Edition) Canonical Rubric Seed
-- Idempotent seed using fixed-point x100 integers (base_unit_points_x100 = 600 => 6.00 pts)

INSERT OR IGNORE INTO scoring_rules (
  id, rule_code, pillar, category, level, role_name,
  level_multiplier_x100, role_multiplier_x100, base_unit_points_x100,
  is_flat_points, flat_points_x100, is_private_default, is_active, created_at, updated_at
) VALUES
  -- Pillar 1: Representation (30%)
  ('rule-p1-ga-local-del',      'P1_GA_LOCAL_DELEGATE',          'REPRESENTATION', 'General Assembly',       'LOCAL',         'Delegate',           100, 150, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p1-ga-local-att',      'P1_GA_LOCAL_ATTENDEE',          'REPRESENTATION', 'General Assembly',       'LOCAL',         'Attendee',           100, 100, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p1-ga-nat-del',        'P1_GA_NATIONAL_DELEGATE',       'REPRESENTATION', 'General Assembly',       'NATIONAL',      'Delegate',           150, 150, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p1-ga-nat-fair',       'P1_GA_NATIONAL_FAIR_PRESENTER', 'REPRESENTATION', 'General Assembly',       'NATIONAL',      'Fair Presenter',     150, 200, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p1-ga-intl-del',       'P1_GA_INTL_DELEGATE',           'REPRESENTATION', 'General Assembly',       'INTERNATIONAL', 'Delegate',           200, 200, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p1-team-nat-mem',      'P1_IFMSA_EGYPT_TEAM_MEMBER',    'REPRESENTATION', 'External Team',          'NATIONAL',      'Team Member',        150, 150, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p1-team-intl-mem',     'P1_IFMSA_INTL_TEAM_MEMBER',     'REPRESENTATION', 'External Team',          'INTERNATIONAL', 'Team Member',        200, 200, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p1-swg-local-att',     'P1_SWG_LOCAL_MEMBER',           'REPRESENTATION', 'SWG / Representation',   'LOCAL',         'SWG Member',         100, 100, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),

  -- Pillar 2: Managerial & Organizational Work (20%)
  ('rule-p2-mtg-loc-mod',       'P2_MEETING_LOCAL_MODERATOR',    'MANAGERIAL',     'Meetings',               'LOCAL',         'Moderator',          100, 200, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p2-mtg-loc-min',       'P2_MEETING_LOCAL_MINUTES',      'MANAGERIAL',     'Meetings',               'LOCAL',         'Minutes Taker',      100, 150, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p2-mtg-loc-att',       'P2_MEETING_LOCAL_ATTENDEE',     'MANAGERIAL',     'Meetings',               'LOCAL',         'Attendee',           100, 100, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p2-mtg-nat-mod',       'P2_MEETING_NAT_MODERATOR',      'MANAGERIAL',     'Meetings',               'NATIONAL',      'Moderator',          150, 200, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p2-mtg-nat-min',       'P2_MEETING_NAT_MINUTES',        'MANAGERIAL',     'Meetings',               'NATIONAL',      'Minutes Taker',      150, 150, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p2-mtg-nat-att',       'P2_MEETING_NAT_ATTENDEE',       'MANAGERIAL',     'Meetings',               'NATIONAL',      'Attendee',           150, 100, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p2-mtg-intl-att',      'P2_MEETING_INTL_ATTENDEE',      'MANAGERIAL',     'Meetings',               'INTERNATIONAL', 'Attendee',           200, 100, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p2-oc-loc-head',       'P2_OC_LOCAL_HEAD',              'MANAGERIAL',     'Organizing Committee',   'LOCAL',         'OC Head',            100, 200, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p2-oc-loc-mem',        'P2_OC_LOCAL_MEMBER',            'MANAGERIAL',     'Organizing Committee',   'LOCAL',         'OC Member',          100, 125, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p2-oc-nat-head',       'P2_OC_NAT_HEAD',                'MANAGERIAL',     'Organizing Committee',   'NATIONAL',      'OC Head',            150, 200, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p2-oc-nat-mem',        'P2_OC_NAT_MEMBER',              'MANAGERIAL',     'Organizing Committee',   'NATIONAL',      'OC Member',          150, 125, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),

  -- Pillar 3: Core Work (40%)
  ('rule-p3-ws-loc-trainer',    'P3_WORKSHOP_LOCAL_TRAINER',     'CORE_WORK',      'Workshops / CM',         'LOCAL',         'Trainer / Speaker',  100, 200, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p3-ws-loc-att',        'P3_WORKSHOP_LOCAL_ATTENDEE',    'CORE_WORK',      'Workshops / CM',         'LOCAL',         'Attendee',           100, 100, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p3-ws-nat-trainer',    'P3_WORKSHOP_NAT_TRAINER',       'CORE_WORK',      'Workshops / CM',         'NATIONAL',      'Trainer / Speaker',  150, 200, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p3-ws-nat-att',        'P3_WORKSHOP_NAT_ATTENDEE',      'CORE_WORK',      'Workshops / CM',         'NATIONAL',      'Attendee',           150, 100, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p3-camp-phys-lead',    'P3_CAMPAIGN_PHYS_LEAD',         'CORE_WORK',      'Campaigns (Physical)',   'LOCAL',         'Coordinator / Lead', 100, 200, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p3-camp-phys-vol',     'P3_CAMPAIGN_PHYS_VOLUNTEER',    'CORE_WORK',      'Campaigns (Physical)',   'LOCAL',         'Volunteer',          100, 125, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p3-camp-onl-lead',     'P3_CAMPAIGN_ONLINE_LEAD',       'CORE_WORK',      'Campaigns (Online)',     'LOCAL',         'Coordinator / Lead', 100, 150, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p3-camp-onl-part',     'P3_CAMPAIGN_ONLINE_PARTICIPANT','CORE_WORK',      'Campaigns (Online)',     'LOCAL',         'Contributor',        100, 100, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p3-pub-design',        'P3_PUBLICATION_DESIGNER',       'CORE_WORK',      'Publications & Design',  'LOCAL',         'Designer',           100, 150, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p3-pub-writer',        'P3_PUBLICATION_WRITER',         'CORE_WORK',      'Publications & Design',  'LOCAL',         'Content Writer',     100, 125, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p3-pub-video',         'P3_PUBLICATION_VIDEO_EDITOR',   'CORE_WORK',      'Publications & Design',  'LOCAL',         'Video Editor',       100, 175, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p3-res-author',        'P3_RESEARCH_CONTRIBUTOR',       'CORE_WORK',      'Research & Projects',    'LOCAL',         'Contributor',        100, 150, 600, 0, NULL, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p3-flat-active-bonus', 'P3_FLAT_ACTIVE_BONUS',          'CORE_WORK',      'Active Participation',   'LOCAL',         'Active Bonus (+2)',  100, 100, 600, 1, 200,  0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),

  -- Pillar 4: Discipline & Accountability (5% — PRIVATE by default)
  ('rule-p4-late-deadline',     'P4_MISSING_DEADLINE',           'DISCIPLINE',     'Deadlines',              'LOCAL',         'Missing a deadline', 100, -100, 600, 1, -600, 1, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p4-unexcused-abs',     'P4_UNEXCUSED_ABSENCE',          'DISCIPLINE',     'Attendance',             'LOCAL',         'Unexcused absence',  100, -100, 600, 1, -600, 1, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p4-coc-violation',     'P4_COC_VIOLATION',              'DISCIPLINE',     'Code of Conduct',        'LOCAL',         'CoC violation',      100, -500, 600, 1, -3000, 1, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p4-streak-part-5',     'P4_PARTICIPATION_STREAK_5',     'DISCIPLINE',     'Streaks',                'LOCAL',         '5-Activity Streak',  100, 100,  600, 1, 600,  1, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p4-streak-part-10',    'P4_PARTICIPATION_STREAK_10',    'DISCIPLINE',     'Streaks',                'LOCAL',         '10-Activity Streak', 100, 200,  600, 1, 1200, 1, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p4-streak-dead-2',     'P4_DEADLINE_STREAK_2',          'DISCIPLINE',     'Streaks',                'LOCAL',         '2-Deadline Streak',  100, 100,  600, 1, 600,  1, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p4-streak-dead-5',     'P4_DEADLINE_STREAK_5',          'DISCIPLINE',     'Streaks',                'LOCAL',         '5-Deadline Streak',  100, 200,  600, 1, 1200, 1, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),

  -- Pillar 5: Behaviors & Team Values (5% — PRIVATE by default)
  ('rule-p5-values-pos',        'P5_TEAM_VALUES_RECOGNITION',    'BEHAVIORS',      'Team Values',            'LOCAL',         'Exemplary teamwork', 100, 100,  600, 1, 600,  1, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('rule-p5-values-neg',        'P5_BEHAVIOR_DEDUCTION',         'BEHAVIORS',      'Team Values',            'LOCAL',         'Conduct concern',    100, -100, 600, 1, -600, 1, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
