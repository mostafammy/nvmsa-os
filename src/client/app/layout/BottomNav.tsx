import { NavLink, useLocation } from 'react-router-dom';
import { useSession } from '../../core/auth/useSession';
import { getVisibleModules } from '../modules.registry';

export function BottomNav() {
  const { user } = useSession();
  const { pathname } = useLocation();
  const visibleModules = getVisibleModules(user);

  if (visibleModules.length <= 1) {
    return null;
  }

  const activeIndex = Math.max(
    0,
    visibleModules.findIndex((mod) => pathname.startsWith(mod.route)),
  );

  const isCompact = visibleModules.length >= 4;

  return (
    <nav
      aria-label="NVMSA OS Modules"
      className="safe-bottom pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pb-3 lg:hidden"
    >
      <div
        className={`pointer-events-auto relative mx-auto grid rounded-full border border-line-strong bg-surface/90 p-1.5 shadow-[0_18px_40px_-14px_rgb(0_0_0/0.85)] backdrop-blur-2xl ${
          isCompact ? 'max-w-[23rem]' : 'max-w-xs'
        }`}
        style={{ gridTemplateColumns: `repeat(${visibleModules.length}, minmax(0, 1fr))` }}
      >
        {/* Sliding pill indicator moved by transform alone */}
        <span
          aria-hidden="true"
          className="absolute inset-y-1.5 start-1.5 rounded-full bg-brand shadow-[0_0_20px_-6px_rgb(229_162_36/0.65)] transition-transform duration-[240ms] ease-[var(--ease-enter)]"
          style={{
            width: `calc((100% - 0.75rem) / ${visibleModules.length})`,
            transform: `translateX(${activeIndex * 100}%)`,
          }}
        />
        {visibleModules.map((mod) => {
          const Icon = mod.icon;
          return (
            <NavLink
              key={mod.id}
              to={mod.route}
              className={({ isActive }) =>
                `relative z-10 flex min-h-11 items-center justify-center rounded-full font-medium transition-colors duration-200 active:scale-[0.97] ${
                  isCompact ? 'gap-1.5 px-1 text-[12px]' : 'gap-2 text-[13px]'
                } ${
                  isActive ? 'text-brand-ink font-semibold' : 'text-ink-soft hover:text-ink'
                }`
              }
            >
              <Icon className="h-[18px] w-[18px] shrink-0" />
              <span className="truncate">{mod.shortLabel}</span>
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}
