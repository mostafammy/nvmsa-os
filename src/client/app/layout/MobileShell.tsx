import { lazy, Suspense } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { NourControllerProvider } from '../../modules/assistant/context/NourControllerContext';
import { MemberInspectorProvider } from '../../modules/scoring/context/MemberInspectorContext';
import { OS_MODULES } from '../modules.registry';
import { BottomNav } from './BottomNav';
import { SafeAreaHeader } from './SafeAreaHeader';

const LazyNourFab = lazy(() =>
  import('../../modules/assistant/components/NourFab').then((m) => ({ default: m.NourFab })),
);

export function MobileShell() {
  const { pathname } = useLocation();
  const activeModule =
    OS_MODULES.find((mod) => pathname.startsWith(mod.route)) ?? OS_MODULES[0];

  return (
    <NourControllerProvider>
      <MemberInspectorProvider>
        <div className="flex min-h-dvh flex-col bg-transparent">
          <SafeAreaHeader
            title={activeModule?.name ?? 'NVMSA OS'}
            subtitle={activeModule?.description}
          />
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-12 lg:pt-7">
            <div key={activeModule?.id ?? pathname} className="animate-enter">
              <Outlet />
            </div>
          </main>
          <BottomNav />
          <Suspense fallback={null}>
            <LazyNourFab />
          </Suspense>
        </div>
      </MemberInspectorProvider>
    </NourControllerProvider>
  );
}
