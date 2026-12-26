import type { ComponentType, SVGProps } from 'react';
import {
  ArrowRight,
  Award,
  Calendar,
  Code,
  FilePenLine,
  History,
  Inbox,
  Mail,
  ScrollText,
  Settings,
  ShieldCheck,
  Trophy,
  Users,
} from 'lucide-react';

export interface ToolCategoryStyle {
  readonly label: string;
  readonly color: string;
  readonly bg: string;
  readonly border: string;
}

const CATEGORY_ICONS: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  // Demo / external integration icons (preserved)
  gmail: Mail,
  google_calendar: Calendar,
  executor: Code,
  handoff: ArrowRight,
  general: Settings,
  // NVMSA OS scoring & governance tool icons
  members: Users,
  scorecard: Award,
  rules: ScrollText,
  audit: History,
  integrity: ShieldCheck,
  leaderboard: Trophy,
  queue: Inbox,
  proposal: FilePenLine,
};

/**
 * Distinct non-yellow jewel-toned icon styles so stacked tool badges pop
 * cleanly against the Warm Obsidian panel background.
 */
export const TOOL_CATEGORY_STYLES: Record<string, ToolCategoryStyle> = {
  // NVMSA OS categories
  members: {
    label: 'Directory',
    color: '#38bdf8',
    bg: 'rgba(56, 189, 248, 0.16)',
    border: 'rgba(56, 189, 248, 0.36)',
  },
  scorecard: {
    label: 'Scorecard',
    color: '#34d399',
    bg: 'rgba(52, 211, 153, 0.16)',
    border: 'rgba(52, 211, 153, 0.36)',
  },
  rules: {
    label: 'Policy Rubric',
    color: '#a78bfa',
    bg: 'rgba(167, 139, 250, 0.16)',
    border: 'rgba(167, 139, 250, 0.36)',
  },
  audit: {
    label: 'Audit Trail',
    color: '#2dd4bf',
    bg: 'rgba(45, 212, 191, 0.16)',
    border: 'rgba(45, 212, 191, 0.36)',
  },
  integrity: {
    label: 'Integrity Check',
    color: '#4ade80',
    bg: 'rgba(74, 222, 128, 0.16)',
    border: 'rgba(74, 222, 128, 0.36)',
  },
  leaderboard: {
    label: 'Rankings',
    color: '#fb7185',
    bg: 'rgba(251, 113, 133, 0.16)',
    border: 'rgba(251, 113, 133, 0.36)',
  },
  queue: {
    label: 'Approval Queue',
    color: '#818cf8',
    bg: 'rgba(129, 140, 248, 0.16)',
    border: 'rgba(129, 140, 248, 0.36)',
  },
  proposal: {
    label: 'Proposal Draft',
    color: '#fb923c',
    bg: 'rgba(251, 146, 60, 0.16)',
    border: 'rgba(251, 146, 60, 0.36)',
  },
  // Demo / external integration categories (preserved)
  gmail: {
    label: 'Gmail',
    color: '#f87171',
    bg: 'rgba(248, 113, 113, 0.16)',
    border: 'rgba(248, 113, 113, 0.36)',
  },
  google_calendar: {
    label: 'Google Calendar',
    color: '#60a5fa',
    bg: 'rgba(96, 165, 250, 0.16)',
    border: 'rgba(96, 165, 250, 0.36)',
  },
  executor: {
    label: 'Executor',
    color: '#c084fc',
    bg: 'rgba(192, 132, 252, 0.16)',
    border: 'rgba(192, 132, 252, 0.36)',
  },
  handoff: {
    label: 'Handoff',
    color: '#22d3ee',
    bg: 'rgba(34, 211, 238, 0.16)',
    border: 'rgba(34, 211, 238, 0.36)',
  },
  general: {
    label: 'Tool',
    color: '#cbd5e1',
    bg: 'rgba(148, 163, 184, 0.16)',
    border: 'rgba(148, 163, 184, 0.32)',
  },
};

export function getToolCategoryStyle(category: string): ToolCategoryStyle {
  return TOOL_CATEGORY_STYLES[category] ?? TOOL_CATEGORY_STYLES.general!;
}

export function formatToolName(tool_name: string): string {
  return tool_name
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

export function getToolCategoryIcon(
  category: string,
  props: SVGProps<SVGSVGElement>,
) {
  const Icon = (
    CATEGORY_ICONS[category] ?? CATEGORY_ICONS.general
  ) as ComponentType<SVGProps<SVGSVGElement>>;
  return <Icon {...props} />;
}
