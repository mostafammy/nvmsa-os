import type { SVGProps } from 'react';

import {
  ChevronDown as ArrowDown01Icon,
  Mail,
  Calendar,
  Code,
  ArrowRight,
  Settings as ToolsIcon,
} from 'lucide-react';

type LucideIcon = React.ComponentType<SVGProps<SVGSVGElement> & { size?: number | string }>;

export interface HugeiconsIconProps {
  icon: LucideIcon;
  size?: number;
  className?: string;
}

export function HugeiconsIcon({
  icon: Icon,
  size = 20,
  className = '',
}: HugeiconsIconProps) {
  return <Icon size={size} className={className} />;
}

export { ArrowDown01Icon, ToolsIcon };

export { Mail, Calendar, Code, ArrowRight };
