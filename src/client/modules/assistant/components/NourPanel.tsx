import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, LazyMotion, MotionConfig, m } from 'motion/react';
import {
  Check,
  ChevronRight,
  Copy,
  History,
  Maximize2,
  Minimize2,
  RotateCcw,
  Sparkles,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react';
import { MAX_ATTACHED_CONTEXTS } from '@shared/constants';
import { useToast } from '../../../app/providers';
import { useSession } from '../../../core/auth/useSession';
import { Button } from '../../../ui/Button';
import { ingestionDraftStorage } from '../../scoring/components/ingestion/handoff-storage';
import { useMemberInspector } from '../../scoring/context/MemberInspectorContext';
import {
  deleteAssistantThread,
  fetchAssistantThreads,
  type AssistantThreadSummary,
} from '../api/assistant.api';
import { useNourController } from '../context/NourControllerContext';
import { useNourChat } from '../hooks/useNourChat';
import { bindDockRow } from '../utils/dock-magnify';
import {
  computeNourMorphGeometry,
  getCloseDropOffset,
  shiftMorphRect,
  type MorphRect,
} from '../utils/nour-morph';
import {
  getContextScopedQuickPrompts,
  NOUR_GEMINI_ENGINE,
  type NourQuickPrompt,
} from '../utils/nour-prompts';
import { AttachedContextBar } from './AttachedContextBar';
import { MemberDisambiguationCard } from './MemberDisambiguationCard';
import { NourMarkdown } from './NourMarkdown';
import { formatDurationMs, NourToolCallsSection } from './NourToolCallsSection';
import { PromptInput } from './PromptInput';
import { ProposalReviewCard } from './ProposalReviewCard';

const loadDomAnimation = () =>
  import('../../../core/motion/domAnimation').then((mod) => mod.default);

const DISMISS_THRESHOLD_PX = 110;
const AUTO_SCROLL_THRESHOLD_PX = 96;
const ENTER_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const GENIE_DURATION = 0.56;
const GENIE_OPEN_EASE: [number, number, number, number] = [0.32, 0.02, 0.16, 1];
const GENIE_CLOSE_EASE: [number, number, number, number] = [0.42, 0, 0.18, 1];
const EXIT_EASE: [number, number, number, number] = [0.2, 0.8, 0.2, 1];
const PANEL_SHADOW =
  '0 28px 80px -20px rgb(0 0 0 / 0.88), inset 0 1px 0 rgb(255 241 214 / 0.16), inset 0 0 0 1px rgb(246 196 83 / 0.06)';
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface NourPanelProps {
  open: boolean;
  originRect?: MorphRect | null;
  onClose: (reason?: 'drag' | 'default') => void;
}

export function NourPanel({ open, originRect = null, onClose }: NourPanelProps) {
  const { user } = useSession();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const {
    attachedContexts,
    pinnedMember,
    initialDraft,
    isWide: wide,
    toggleWide,
    attachContext,
    removeContext,
    clearContexts,
    consumeInitialDraft,
  } = useNourController();
  const {
    isOpen: isInspectorOpen,
    activeMemberId: activeInspectorMemberId,
    openMemberInspector,
  } = useMemberInspector();
  const uiContext = useMemo(
    () => ({
      activeRoute: location.pathname,
      viewingMemberId: pinnedMember?.memberId ?? searchParams.get('memberId') ?? undefined,
      attachedContexts: attachedContexts.length > 0 ? [...attachedContexts] : undefined,
    }),
    [attachedContexts, location.pathname, pinnedMember?.memberId, searchParams],
  );
  const chat = useNourChat(user?.id ?? null, uiContext);

  const [threadsOpen, setThreadsOpen] = useState(false);
  const [threadsLoading, setThreadsLoading] = useState(false);
  const [threads, setThreads] = useState<AssistantThreadSummary[]>([]);

  const hasScoreAuthority = Boolean(
    user?.capabilities.canApproveScores || user?.capabilities.canLogPrivateScores,
  );
  const quickPrompts = useMemo(
    () => getContextScopedQuickPrompts(attachedContexts, hasScoreAuthority),
    [attachedContexts, hasScoreAuthority],
  );
  const firstName = user?.name?.trim().split(/\s+/)[0] ?? '';

  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (open && initialDraft) {
      setDraft(initialDraft);
      consumeInitialDraft();
    }
  }, [open, initialDraft, consumeInitialDraft]);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 640px)').matches : false,
  );
  const [isWideDesktop, setIsWideDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : false,
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );
  const [viewport, setViewport] = useState(() =>
    typeof window !== 'undefined'
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 1280, height: 800 },
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [keyboardOffsetPx, setKeyboardOffsetPx] = useState(0);
  const navigate = useNavigate();

  const isSideBySide = isWideDesktop && open && isInspectorOpen;

  const handleInspectMember = (memberId: string) => {
    if (!isWideDesktop) {
      onClose('default');
    }
    const attached = attachedContexts.find(
      (item) => item.kind === 'member' && item.id === memberId,
    );
    openMemberInspector({
      memberId,
      ...(attached
        ? {
            seed: {
              fullName: attached.label,
              orgUnitId: attached.meta?.orgUnitId ?? attached.badge ?? '',
              rank: attached.meta?.rank,
              activeTotalX100: attached.meta?.pointsX100,
            },
          }
        : {}),
    });
  };

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)');
    const wideMq = window.matchMedia('(min-width: 1024px)');
    const motionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = () => setIsDesktop(mq.matches);
    const handleWideChange = () => setIsWideDesktop(wideMq.matches);
    const handleMotionChange = () => setPrefersReducedMotion(motionMq.matches);
    const handleResize = () =>
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    mq.addEventListener('change', handleChange);
    wideMq.addEventListener('change', handleWideChange);
    motionMq.addEventListener('change', handleMotionChange);
    window.addEventListener('resize', handleResize);
    return () => {
      mq.removeEventListener('change', handleChange);
      wideMq.removeEventListener('change', handleWideChange);
      motionMq.removeEventListener('change', handleMotionChange);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  const morph = useMemo(
    () => computeNourMorphGeometry(originRect, viewport, isDesktop, wide),
    [originRect, viewport, isDesktop, wide],
  );
  const closeMorph = useMemo(() => {
    const offset = getCloseDropOffset(isDesktop);
    const shifted = originRect ? shiftMorphRect(originRect, offset) : null;
    return computeNourMorphGeometry(shifted, viewport, isDesktop, wide);
  }, [originRect, viewport, isDesktop, wide]);

  const panelRef = useRef<HTMLDivElement>(null);
  const headerDockRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef(true);
  const dragStartY = useRef<number | null>(null);
  const dismissedByDragRef = useRef(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const copyTimerRef = useRef<number | null>(null);

  // Bind macOS Dock neighbor magnification onto header action buttons while open
  useEffect(() => {
    if (!open || !headerDockRef.current) return;
    return bindDockRow(headerDockRef.current, {
      radius: 96,
      maxBoost: 0.16,
      maxLiftPx: 3,
    });
  }, [open, chat.messages.length]);

  // Focus restore (only on true -> false), mobile scroll lock, keyboard offset & Escape
  useEffect(() => {
    if (!open) {
      setDragOffsetY(0);
      setKeyboardOffsetPx(0);
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        previousFocusRef.current?.focus?.();
      }
      return;
    }

    dismissedByDragRef.current = false;
    wasOpenRef.current = true;
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const isMobile = window.innerWidth < 640;
    const previousOverflow = document.body.style.overflow;
    if (isMobile) {
      document.body.style.overflow = 'hidden';
    }

    const focusTimer = window.setTimeout(
      () => {
        const firstInput = panelRef.current?.querySelector<HTMLElement>('textarea');
        if (firstInput) {
          firstInput.focus({ preventScroll: true });
        } else {
          panelRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus();
        }
      },
      prefersReducedMotion ? 40 : 580,
    );

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        onClose();
      }
    };

    const handleViewportResize = () => {
      const vv = window.visualViewport;
      if (!vv) return;
      const offset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKeyboardOffsetPx(offset);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.visualViewport?.addEventListener('resize', handleViewportResize);
    window.visualViewport?.addEventListener('scroll', handleViewportResize);

    return () => {
      window.clearTimeout(focusTimer);
      if (isMobile) {
        document.body.style.overflow = previousOverflow;
      }
      window.removeEventListener('keydown', handleKeyDown);
      window.visualViewport?.removeEventListener('resize', handleViewportResize);
      window.visualViewport?.removeEventListener('scroll', handleViewportResize);
    };
  }, [open, onClose, prefersReducedMotion]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Auto-scroll to bottom only when user is already near the bottom
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !shouldAutoScrollRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [chat.messages, chat.statusText]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distanceFromBottom <= AUTO_SCROLL_THRESHOLD_PX;
  };

  const handleNewChat = () => {
    chat.clear();
    setDraft('');
    setThreadsOpen(false);
    shouldAutoScrollRef.current = true;
    window.requestAnimationFrame(() => {
      panelRef.current?.querySelector<HTMLTextAreaElement>('textarea')?.focus();
    });
  };

  const handleToggleThreads = async () => {
    const next = !threadsOpen;
    setThreadsOpen(next);
    if (!next || !user) return;
    setThreadsLoading(true);
    try {
      const res = await fetchAssistantThreads();
      setThreads(res.threads);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not load recent chats', 'error');
    } finally {
      setThreadsLoading(false);
    }
  };

  const handleSelectThread = async (threadId: string) => {
    setThreadsOpen(false);
    try {
      await chat.loadThread(threadId);
      shouldAutoScrollRef.current = true;
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not open conversation', 'error');
    }
  };

  const handleDeleteThread = async (threadId: string) => {
    try {
      await deleteAssistantThread(threadId);
      setThreads((prev) => prev.filter((t) => t.id !== threadId));
      if (chat.activeThreadId === threadId) {
        chat.clear();
      }
      pushToast('Conversation deleted', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not delete conversation', 'error');
    }
  };

  const handleConfirm = async (id: string) => {
    await chat.confirmProposal(id);
    pushToast('Change committed and audited', 'success');
    if (user) {
      void queryClient.invalidateQueries({ queryKey: ['scoring', user.id] });
    }
  };

  const handleCancel = async (id: string) => {
    await chat.cancelProposal(id);
    pushToast('Proposal cancelled', 'success');
  };

  const handleQuickPromptClick = (item: NourQuickPrompt) => {
    if (item.prompt.endsWith(' ')) {
      setDraft(item.prompt);
      window.requestAnimationFrame(() => {
        const textarea = panelRef.current?.querySelector<HTMLTextAreaElement>('textarea');
        if (!textarea) return;
        textarea.focus();
        const len = textarea.value.length;
        textarea.setSelectionRange(len, len);
      });
      return;
    }
    shouldAutoScrollRef.current = true;
    void chat.sendMessage(item.prompt);
  };

  const handleCopy = async (id: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      pushToast('Could not copy message', 'error');
    }
  };

  const handleRetry = (msgIndex: number) => {
    for (let i = msgIndex - 1; i >= 0; i--) {
      const candidate = chat.messages[i];
      if (candidate?.role === 'user' && candidate.content.trim()) {
        shouldAutoScrollRef.current = true;
        void chat.sendMessage(candidate.content);
        return;
      }
    }
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragStartY.current = event.clientY;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStartY.current === null) return;
    setDragOffsetY(Math.max(0, event.clientY - dragStartY.current));
  };

  const handlePointerUp = () => {
    if (dragStartY.current === null) return;
    const shouldDismiss = dragOffsetY >= DISMISS_THRESHOLD_PX;
    dragStartY.current = null;
    setDragOffsetY(0);
    if (shouldDismiss) {
      dismissedByDragRef.current = true;
      onClose('drag');
    }
  };

  const panelBorderRadius = isDesktop ? '28px' : '28px 28px 0 0';
  const lastMessageId = chat.messages[chat.messages.length - 1]?.id;

  return createPortal(
    <LazyMotion features={loadDomAnimation} strict>
      <MotionConfig reducedMotion="user">
        <AnimatePresence>
          {open && (
            <div
              key="nour-dialog-root"
              className="fixed inset-0 z-50"
              role="dialog"
              aria-modal={isSideBySide ? undefined : 'true'}
              aria-label="Nour NVMSA Assistant"
              style={isSideBySide ? { pointerEvents: 'none' } : undefined}
            >
              {/* Backdrop: symmetric gentle fade; transparent & pass-through in desktop side-by-side mode */}
              <m.div
                key="nour-backdrop"
                initial={{ opacity: 0 }}
                animate={{
                  opacity: isSideBySide ? 0 : 1,
                  transition: { duration: prefersReducedMotion ? 0.14 : 0.42, ease: GENIE_OPEN_EASE },
                }}
                exit={{
                  opacity: 0,
                  transition: { duration: prefersReducedMotion ? 0.14 : 0.36, ease: GENIE_CLOSE_EASE },
                }}
                onClick={() => onClose('default')}
                className="fixed inset-0"
                style={{
                  backgroundColor: isDesktop ? 'rgb(0 0 0 / 0.28)' : 'rgb(0 0 0 / 0.62)',
                  pointerEvents: isSideBySide ? 'none' : 'auto',
                  willChange: 'opacity',
                }}
                aria-hidden="true"
              />

              {/* Outer fixed frame: hosts elevation + morphing shell without clipping */}
              <m.div
                key="nour-panel"
                ref={panelRef}
                animate={
                  !isDesktop ? { y: dragOffsetY } : { y: 0 }
                }
                exit={
                  !isDesktop && dismissedByDragRef.current
                    ? { y: 120, opacity: 0, transition: { duration: 0.22, ease: EXIT_EASE } }
                    : undefined
                }
                transition={
                  !isDesktop && dragOffsetY > 0
                    ? { duration: 0 }
                    : { duration: 0.24, ease: ENTER_EASE }
                }
                className="fixed z-50"
                style={
                  isDesktop
                    ? {
                        top: '0.75rem',
                        right: '0.75rem',
                        bottom: '0.75rem',
                        pointerEvents: 'auto',
                        width: wide
                          ? 'min(560px, calc(100vw - 1.5rem))'
                          : 'min(448px, calc(100vw - 1.5rem))',
                        transition: prefersReducedMotion
                          ? 'none'
                          : 'width 440ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }
                    : {
                        left: 0,
                        right: 0,
                        bottom: 0,
                        height: '90dvh',
                        pointerEvents: 'auto',
                        ...(keyboardOffsetPx > 0 ? { paddingBottom: `${keyboardOffsetPx}px` } : {}),
                      }
                }
              >
                {/* Dedicated outer elevation layer matches open & close cadence */}
                <m.div
                  aria-hidden="true"
                  initial={{ opacity: 0 }}
                  animate={{
                    opacity: 1,
                    transition: {
                      delay: prefersReducedMotion ? 0 : 0.12,
                      duration: prefersReducedMotion ? 0.14 : 0.44,
                      ease: ENTER_EASE,
                    },
                  }}
                  exit={{
                    opacity: 0,
                    transition: { duration: prefersReducedMotion ? 0.12 : 0.36, ease: GENIE_CLOSE_EASE },
                  }}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    pointerEvents: 'none',
                    borderRadius: panelBorderRadius,
                    boxShadow: PANEL_SHADOW,
                    willChange: 'opacity',
                  }}
                />

                {/* Morphing Frosted Glass Shell — pure GPU glide in split mode, macOS Dock genie standalone */}
                <m.div
                  initial={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : isSideBySide
                        ? { opacity: 0, x: 32, scale: 0.965 }
                        : {
                            clipPath: morph.collapsedClipPath,
                            opacity: 0.98,
                          }
                  }
                  animate={
                    prefersReducedMotion
                      ? { opacity: 1, transition: { duration: 0.16 } }
                      : isSideBySide
                        ? {
                            opacity: 1,
                            x: 0,
                            scale: 1,
                            transition: { duration: 0.44, ease: ENTER_EASE },
                          }
                        : {
                            clipPath: morph.expandedClipPath,
                            opacity: 1,
                            transition: {
                              clipPath: { duration: GENIE_DURATION, ease: GENIE_OPEN_EASE },
                              opacity: { duration: 0.2, ease: 'easeOut' },
                            },
                          }
                  }
                  exit={
                    prefersReducedMotion
                      ? { opacity: 0, transition: { duration: 0.16 } }
                      : dismissedByDragRef.current
                        ? { opacity: 0, transition: { duration: 0.18 } }
                        : isSideBySide
                          ? {
                              opacity: 0,
                              x: 32,
                              scale: 0.965,
                              transition: { duration: 0.32, ease: EXIT_EASE },
                            }
                          : {
                              clipPath: closeMorph.collapsedClipPath,
                              opacity: 0,
                              transition: {
                                clipPath: { duration: 0.42, ease: GENIE_CLOSE_EASE },
                                opacity: { duration: 0.12, delay: 0.34 },
                              },
                            }
                  }
                  className="relative flex h-full w-full flex-col border"
                  style={{
                    borderRadius: panelBorderRadius,
                    borderColor: 'rgb(255 241 214 / 0.18)',
                    backgroundColor: 'rgb(20 16 12 / 0.80)',
                    backdropFilter: 'blur(18px) saturate(150%)',
                    WebkitBackdropFilter: 'blur(18px) saturate(150%)',
                    backgroundImage:
                      'linear-gradient(160deg, rgb(255 241 214 / 0.055), transparent 36%), radial-gradient(24rem 11rem at 18% 0%, rgb(229 162 36 / 0.16), transparent 72%)',
                    overflow: 'hidden',
                    willChange: prefersReducedMotion
                      ? 'opacity'
                      : isSideBySide
                        ? 'transform, opacity'
                        : 'clip-path, opacity',
                  }}
                >
                  {/* Hibis Solar Gold genie glow + rim mirrors cleanly on open & close */}
                  <m.div
                    aria-hidden="true"
                    initial={{ opacity: prefersReducedMotion || isSideBySide ? 0 : 0.95 }}
                    animate={{
                      opacity: 0,
                      transition: { duration: 0.62, ease: ENTER_EASE },
                    }}
                    exit={{
                      opacity:
                        prefersReducedMotion || dismissedByDragRef.current || isSideBySide
                          ? 0
                          : 0.92,
                      transition: { duration: 0.36, ease: GENIE_CLOSE_EASE },
                    }}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      pointerEvents: 'none',
                      borderRadius: panelBorderRadius,
                      boxShadow: 'inset 0 0 0 1.5px rgb(246 196 83 / 0.72)',
                      backgroundImage: `radial-gradient(24rem 24rem at ${closeMorph.originCenterX}px ${closeMorph.originCenterY}px, rgb(229 162 36 / 0.48), rgb(246 196 83 / 0.16) 42%, transparent 72%)`,
                      willChange: 'opacity',
                    }}
                  />

                  {/* Genie-scaled interior: magnifies out of button center on open and pulls into the elevated landing spot on close */}
                  <m.div
                    initial={
                      prefersReducedMotion || isSideBySide
                        ? { opacity: isSideBySide ? 1 : 0 }
                        : { opacity: 0, scale: 0.84 }
                    }
                    animate={{
                      opacity: 1,
                      scale: 1,
                      transition: {
                        delay: prefersReducedMotion || isSideBySide ? 0 : 0.06,
                        duration: prefersReducedMotion ? 0.14 : isSideBySide ? 0.24 : 0.46,
                        ease: isSideBySide ? ENTER_EASE : GENIE_OPEN_EASE,
                      },
                    }}
                    exit={
                      prefersReducedMotion || isSideBySide
                        ? { opacity: 0, transition: { duration: 0.14 } }
                        : {
                            opacity: 0,
                            scale: 0.84,
                            y: -14,
                            transition: { duration: 0.3, ease: GENIE_CLOSE_EASE },
                          }
                    }
                    className="relative flex h-full w-full flex-col"
                    style={{
                      transformOrigin: `${morph.originCenterX}px ${morph.originCenterY}px`,
                      willChange: 'opacity, transform',
                    }}
                  >
                {/* Mobile drag handle */}
                {!isDesktop && (
                  <div
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    className="flex cursor-grab touch-none justify-center pt-3 pb-1 active:cursor-grabbing"
                  >
                    <div className="h-1.5 w-11 rounded-full bg-white/20" />
                  </div>
                )}

                {/* Executive Header */}
                <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-3.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-brand-glow/35 bg-brand-soft text-brand-text"
                      style={{ boxShadow: '0 0 22px -6px rgb(229 162 36 / 0.55)' }}
                    >
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 className="font-display text-[17px] leading-tight font-medium text-ink">
                          Nour
                        </h2>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-glow/30 bg-brand-soft px-2 py-0.5 font-mono text-[12px] leading-none text-brand-text">
                          <img
                            src={NOUR_GEMINI_ENGINE.icon}
                            alt=""
                            aria-hidden="true"
                            width={13}
                            height={13}
                            decoding="async"
                            style={{ width: '13px', height: '13px', objectFit: 'contain' }}
                          />
                          <span>{NOUR_GEMINI_ENGINE.shortLabel}</span>
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[12px] text-muted">
                        {hasScoreAuthority
                          ? 'NVMSA Assistant · Proposal Review'
                          : 'NVMSA Assistant · Read-only'}
                      </p>
                    </div>
                  </div>

                  <div ref={headerDockRef} className="flex shrink-0 items-center gap-1.5">
                    {user && (
                      <button
                        type="button"
                        data-dock-item
                        onClick={() => void handleToggleThreads()}
                        aria-label="Recent chats"
                        aria-expanded={threadsOpen}
                        title="Recent chats"
                        className={`press inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-white/[0.08] hover:text-ink ${
                          threadsOpen ? 'bg-brand-soft text-brand-text' : 'text-ink-soft'
                        }`}
                        style={{ willChange: 'transform', transformOrigin: 'center bottom' }}
                      >
                        <History className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}

                    {chat.messages.length > 0 && (
                      <button
                        type="button"
                        data-dock-item
                        onClick={handleNewChat}
                        aria-label="Start new chat"
                        title="Start a new chat"
                        className="press inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-line-strong bg-white/[0.08] px-3 text-[12px] font-medium text-ink transition-colors hover:border-brand-glow/45 hover:bg-white/[0.15]"
                        style={{ willChange: 'transform', transformOrigin: 'center bottom' }}
                      >
                        <SquarePen className="h-3.5 w-3.5 text-brand-text" aria-hidden="true" />
                        <span>New chat</span>
                      </button>
                    )}

                    {isDesktop && (
                      <button
                        type="button"
                        data-dock-item
                        onClick={toggleWide}
                        aria-label={wide ? 'Use compact width' : 'Expand panel width'}
                        title={wide ? 'Use compact width' : 'Expand panel width'}
                        className="press inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-white/[0.08] hover:text-ink"
                        style={{ willChange: 'transform', transformOrigin: 'center bottom' }}
                      >
                        {wide ? (
                          <Minimize2 className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Maximize2 className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      data-dock-item
                      onClick={() => onClose('default')}
                      aria-label="Close Nour assistant"
                      className="press inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-white/[0.08] text-ink-soft transition-colors hover:bg-white/[0.15] hover:text-ink"
                      style={{ willChange: 'transform', transformOrigin: 'center bottom' }}
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </header>

                {/* Inline Recent Chats Switcher */}
                {threadsOpen && (
                  <div className="shrink-0 border-b border-line bg-surface/95 px-4 py-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-[12px] font-medium text-ink-soft">Recent chats</span>
                      <button
                        type="button"
                        onClick={() => setThreadsOpen(false)}
                        className="cursor-pointer text-[12px] text-muted hover:text-ink"
                      >
                        Close
                      </button>
                    </div>
                    {threadsLoading ? (
                      <p className="py-2 text-[12px] text-muted">Loading…</p>
                    ) : threads.length === 0 ? (
                      <p className="py-2 text-[12px] text-muted">No saved chats yet.</p>
                    ) : (
                      <div className="space-y-1.5 overflow-y-auto" style={{ maxHeight: '12rem' }}>
                        {threads.map((t) => (
                          <div
                            key={t.id}
                            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[12px] ${
                              chat.activeThreadId === t.id
                                ? 'border-brand-glow/45 bg-brand-soft text-ink'
                                : 'border-line bg-elevated text-ink-soft'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => void handleSelectThread(t.id)}
                              className="min-w-0 flex-1 cursor-pointer truncate text-start hover:text-ink"
                              dir="auto"
                            >
                              {t.title}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteThread(t.id)}
                              aria-label="Delete conversation"
                              className="shrink-0 cursor-pointer rounded-full p-1 text-muted hover:bg-white/[0.08] hover:text-red-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Full-Height Auto-Scrolling Chat Stream */}
                <div
                  ref={scrollContainerRef}
                  onScroll={handleScroll}
                  className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4"
                >
                  {chat.messages.length === 0 ? (
                    <div className="space-y-5 py-4">
                      <div className="text-center">
                        <div
                          className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-brand-glow/35 bg-brand-soft text-brand-text"
                          style={{ boxShadow: '0 0 36px -6px rgb(229 162 36 / 0.55)' }}
                        >
                          <Sparkles className="h-6 w-6" aria-hidden="true" />
                        </div>
                        <h3 className="font-display text-[20px] font-medium text-ink">
                          {firstName ? `Salam, ${firstName}` : 'Ask Nour'}
                        </h3>
                        <p className="mx-auto mt-1.5 max-w-xs text-[13px] leading-relaxed text-muted">
                          Powered by {NOUR_GEMINI_ENGINE.label} · Grounded in live NVMSA records.
                          Score changes always require your confirmation.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 gap-2">
                        {quickPrompts.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleQuickPromptClick(item)}
                            className="lift press flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-line bg-surface/85 px-4 py-3 text-start hover:border-brand-glow/45 hover:bg-white/[0.08]"
                          >
                            <div className="min-w-0">
                              <p
                                dir={item.dir ?? 'auto'}
                                className="text-[14px] font-medium text-ink"
                              >
                                {item.label}
                              </p>
                              <p
                                dir={item.dir ?? 'auto'}
                                className="mt-0.5 text-[12px] text-muted"
                              >
                                {item.description}
                              </p>
                            </div>
                            <ChevronRight
                              className="h-4 w-4 shrink-0 text-muted"
                              aria-hidden="true"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    chat.messages.map((msg, msgIndex) => {
                      if (msg.role === 'user') {
                        return (
                          <m.div
                            key={msg.id}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.2, ease: ENTER_EASE }}
                            className="flex flex-col items-end gap-1"
                          >
                            <div
                              dir="auto"
                              className="rounded-2xl border border-brand-glow/25 bg-brand-soft px-3.5 py-2.5 text-[14px] leading-relaxed text-ink"
                              style={{ maxWidth: '85%', borderBottomRightRadius: '6px' }}
                            >
                              {msg.content}
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleCopy(msg.id, msg.content)}
                              aria-label="Copy message"
                              className="press inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-muted transition-colors hover:bg-white/[0.08] hover:text-ink"
                            >
                              {copiedId === msg.id ? (
                                <>
                                  <Check className="h-3 w-3 text-brand-text" aria-hidden="true" />
                                  <span className="text-brand-text">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" aria-hidden="true" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </m.div>
                        );
                      }

                      if (msg.isError) {
                        return (
                          <m.div
                            key={msg.id}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.2, ease: ENTER_EASE }}
                            role="alert"
                            className="space-y-3 rounded-2xl border border-red-400/35 bg-surface/90 p-3.5 text-[13px] text-red-300"
                          >
                            <p dir="auto">{msg.content}</p>
                            <button
                              type="button"
                              disabled={chat.isStreaming}
                              onClick={() => handleRetry(msgIndex)}
                              className="press inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-red-400/35 bg-elevated px-3 py-2 text-[12px] font-medium text-ink transition-colors hover:border-brand-glow/45 disabled:opacity-45"
                            >
                              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Retry</span>
                            </button>
                          </m.div>
                        );
                      }

                      const isComplete =
                        Boolean(msg.content) && !(chat.isStreaming && msg.id === lastMessageId);
                      const allArtifacts = msg.artifacts ?? [];
                      const toolCalls = allArtifacts
                        .filter((a) => a.type === 'tool_call')
                        .map((a) => a.toolCall);
                      const otherArtifacts = allArtifacts.filter(
                        (a) => a.type !== 'tool_call' && a.type !== 'meta',
                      );

                      return (
                        <m.div
                          key={msg.id}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.2, ease: ENTER_EASE }}
                          className="space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <Sparkles className="h-3.5 w-3.5 text-brand-text" aria-hidden="true" />
                              <span className="text-[12px] font-medium text-ink-soft">Nour</span>
                              {typeof msg.durationMs === 'number' && isComplete && (
                                <span
                                  className="font-mono text-muted"
                                  style={{ fontSize: '11px', lineHeight: 1 }}
                                  title="Total response time"
                                >
                                  · {formatDurationMs(msg.durationMs)}
                                </span>
                              )}
                            </div>
                            {isComplete && (
                              <button
                                type="button"
                                onClick={() => void handleCopy(msg.id, msg.content)}
                                aria-label="Copy response"
                                className="press inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-[12px] font-medium text-muted transition-colors hover:bg-white/[0.08] hover:text-ink"
                              >
                                <AnimatePresence mode="wait" initial={false}>
                                  {copiedId === msg.id ? (
                                    <m.span
                                      key="copied"
                                      initial={{ opacity: 0, scale: 0.86 }}
                                      animate={{ opacity: 1, scale: 1 }}
                                      exit={{ opacity: 0, scale: 0.86 }}
                                      transition={{ duration: 0.13, ease: ENTER_EASE }}
                                      className="inline-flex items-center gap-1"
                                    >
                                      <Check className="h-3 w-3 text-brand-text" aria-hidden="true" />
                                      <span className="text-brand-text">Copied</span>
                                    </m.span>
                                  ) : (
                                    <m.span
                                      key="copy"
                                      initial={{ opacity: 0, scale: 0.86 }}
                                      animate={{ opacity: 1, scale: 1 }}
                                      exit={{ opacity: 0, scale: 0.86 }}
                                      transition={{ duration: 0.13, ease: ENTER_EASE }}
                                      className="inline-flex items-center gap-1"
                                    >
                                      <Copy className="h-3 w-3" aria-hidden="true" />
                                      <span>Copy</span>
                                    </m.span>
                                  )}
                                </AnimatePresence>
                              </button>
                            )}
                          </div>

                          {toolCalls.length > 0 && (
                            <NourToolCallsSection
                              toolCalls={toolCalls}
                              isWaitingForFirstToken={
                                chat.isStreaming && msg.id === lastMessageId && !msg.content
                              }
                              hasStartedOutput={Boolean(msg.content)}
                            />
                          )}

                          <div dir="auto" className="text-[14px] leading-relaxed text-ink-soft">
                            {msg.content ? (
                              <m.div
                                key="assistant-output"
                                initial={{ opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ duration: 0.28, ease: ENTER_EASE }}
                              >
                                <NourMarkdown
                                  content={msg.content}
                                  onNavigate={() => onClose('default')}
                                />
                              </m.div>
                            ) : chat.isStreaming ? (
                              <div className="space-y-2 py-1" role="status" aria-label="Nour is thinking">
                                <span className="sr-only">Thinking…</span>
                                <div
                                  className="skeleton h-3.5"
                                  style={{
                                    width: toolCalls.length > 0 ? '54%' : '72%',
                                    borderRadius: '9999px',
                                    backgroundImage:
                                      'linear-gradient(90deg, rgb(229 162 36 / 0.1), rgb(246 196 83 / 0.24), rgb(229 162 36 / 0.1))',
                                  }}
                                />
                                {toolCalls.length === 0 && (
                                  <div
                                    className="skeleton h-3.5"
                                    style={{
                                      width: '48%',
                                      borderRadius: '9999px',
                                      backgroundImage:
                                        'linear-gradient(90deg, rgb(229 162 36 / 0.08), rgb(246 196 83 / 0.2), rgb(229 162 36 / 0.08))',
                                    }}
                                  />
                                )}
                              </div>
                            ) : null}
                          </div>

                          {(() => {
                            const proposalArtifacts = otherArtifacts.filter(
                              (a) => a.type === 'proposal',
                            );
                            const disambiguationArtifacts = otherArtifacts.filter(
                              (a) => a.type === 'disambiguation',
                            );
                            const handoffArtifacts = otherArtifacts.filter(
                              (a) => a.type === 'ingestion_handoff',
                            );
                            const proposalMemberIds = new Set<string>();
                            for (const pa of proposalArtifacts) {
                              if (pa.proposal.preview.memberId) {
                                proposalMemberIds.add(pa.proposal.preview.memberId);
                              }
                              for (const item of pa.proposal.preview.items ?? []) {
                                proposalMemberIds.add(item.memberId);
                              }
                              for (const item of pa.proposal.commitResults ?? []) {
                                proposalMemberIds.add(item.memberId);
                              }
                            }

                            const seenCitations = new Set<string>();
                            const visibleCitations = otherArtifacts
                              .filter((a) => a.type === 'citation')
                              .map((a) => a.citation)
                              .filter((c) => {
                                const dedupeKey = `${c.kind}:${c.id}`;
                                if (seenCitations.has(dedupeKey)) return false;
                                if (c.kind === 'member' && proposalMemberIds.has(c.id)) {
                                  return false;
                                }
                                seenCitations.add(dedupeKey);
                                return true;
                              });

                            const pendingDirectProposal = proposalArtifacts.find(
                              (a) =>
                                a.proposal.status === 'PENDING' &&
                                a.proposal.preview.operation === 'DIRECT_ENTRY',
                            )?.proposal;

                            const filteredDisambiguations = disambiguationArtifacts
                              .map((artifact) => ({
                                ...artifact,
                                disambiguation: {
                                  ...artifact.disambiguation,
                                  groups: artifact.disambiguation.groups.filter(
                                    (group) =>
                                      !group.candidates.some((c) =>
                                        proposalMemberIds.has(c.memberId),
                                      ),
                                  ),
                                },
                              }))
                              .filter((artifact) => artifact.disambiguation.groups.length > 0);

                            return (
                              <>
                                {filteredDisambiguations.map((artifact) => (
                                  <MemberDisambiguationCard
                                    key={artifact.disambiguation.id}
                                    disambiguation={artifact.disambiguation}
                                    disabled={chat.isStreaming}
                                    onResolveMembers={
                                      pendingDirectProposal
                                        ? async (memberIds) => {
                                            await chat.appendProposalMembers(
                                              pendingDirectProposal.id,
                                              memberIds,
                                            );
                                          }
                                        : undefined
                                    }
                                    onSubmitSelection={
                                      pendingDirectProposal
                                        ? undefined
                                        : (msgText) => void chat.sendMessage(msgText)
                                    }
                                  />
                                ))}

                                {proposalArtifacts.map((artifact) => (
                                  <ProposalReviewCard
                                    key={artifact.proposal.id}
                                    proposal={artifact.proposal}
                                    onConfirm={handleConfirm}
                                    onCancel={handleCancel}
                                    onInspectMember={handleInspectMember}
                                  />
                                ))}

                                {handoffArtifacts.map((artifact, handoffIdx) => {
                                  const { summary, source } = artifact.handoff;
                                  return (
                                    <div
                                      key={`handoff-${msg.id}-${handoffIdx}`}
                                      className="panel-glow space-y-3 p-3.5 text-[13px]"
                                      dir="auto"
                                    >
                                      <div className="flex flex-wrap items-start justify-between gap-2">
                                        <div className="min-w-0 space-y-1">
                                          <span
                                            className="font-display font-medium text-ink"
                                            style={{ display: 'block' }}
                                          >
                                            Smart Ingest Review
                                          </span>
                                          <span
                                            className="text-[12px] text-muted"
                                            style={{ display: 'block' }}
                                          >
                                            Source: {source}
                                          </span>
                                        </div>
                                        <span className="inline-flex items-center rounded-full border border-brand-glow/30 bg-brand-soft px-2 py-0.5 font-mono text-[12px] leading-none text-brand-text">
                                          {summary.total} row{summary.total === 1 ? '' : 's'}
                                        </span>
                                      </div>

                                      <div className="flex flex-wrap items-center gap-2 font-mono text-[12px] tabular-nums">
                                        {summary.needsDecision > 0 && (
                                          <span className="font-semibold text-red-300">
                                            {summary.needsDecision} Needs Decision
                                          </span>
                                        )}
                                        {summary.createNew > 0 && (
                                          <span className="font-semibold text-brand-text">
                                            {summary.createNew} New
                                          </span>
                                        )}
                                        {summary.enrichExisting > 0 && (
                                          <span className="font-semibold text-ink">
                                            {summary.enrichExisting} Enrich
                                          </span>
                                        )}
                                        {summary.noChange > 0 && (
                                          <span className="text-muted">
                                            {summary.noChange} Unchanged
                                          </span>
                                        )}
                                      </div>

                                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                        <Button
                                          size="sm"
                                          onClick={() => {
                                            const saved = ingestionDraftStorage.saveHandoff(
                                              artifact.handoff,
                                            );
                                            if (!saved) {
                                              pushToast(
                                                'Could not save handoff draft in session storage',
                                                'error',
                                              );
                                              return;
                                            }
                                            onClose('default');
                                            navigate('/scoring?tab=registry');
                                          }}
                                        >
                                          <span>Review &amp; Resolve in Smart Ingest</span>
                                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                                        </Button>
                                      </div>
                                    </div>
                                  );
                                })}

                                {visibleCitations.length > 0 && (
                                  <div className="space-y-1.5 pt-1">
                                    <p className="text-[12px] font-medium text-muted">
                                      Members &amp; Records
                                    </p>
                                    <div
                                      style={{
                                        display: 'flex',
                                        flexWrap: 'wrap',
                                        gap: '0.375rem',
                                      }}
                                    >
                                      {visibleCitations.map((citation) =>
                                        citation.kind === 'member' ? (
                                          <button
                                            key={`${citation.kind}-${citation.id}`}
                                            type="button"
                                            onClick={() => handleInspectMember(citation.id)}
                                            className="press inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line-strong bg-surface/85 px-3 py-1 text-[12px] text-brand-text transition-colors hover:border-brand-glow/45 hover:text-ink"
                                          >
                                            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                                            <span dir="auto">{citation.label}</span>
                                          </button>
                                        ) : (
                                          <Link
                                            key={`${citation.kind}-${citation.id}`}
                                            to={citation.href}
                                            onClick={() => onClose('default')}
                                            className="press inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-surface/85 px-3 py-1 text-[12px] text-brand-text transition-colors hover:border-brand-glow/45 hover:text-ink"
                                          >
                                            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                                            <span dir="auto">{citation.label}</span>
                                          </Link>
                                        ),
                                      )}
                                    </div>
                                  </div>
                                )}
                              </>
                            );
                          })()}
                        </m.div>
                      );
                    })
                  )}

                  {chat.statusText && (
                    <div
                      className="flex items-center justify-between gap-2 rounded-full border border-line bg-surface/85 px-3 py-2 text-[12px] text-brand-text"
                      role="status"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 shrink-0 rounded-full bg-brand-glow animate-[var(--animate-pulse-dot)]"
                        />
                        <span className="truncate">{chat.statusText}</span>
                      </div>
                      <button
                        type="button"
                        onClick={chat.stop}
                        className="press shrink-0 cursor-pointer font-medium text-muted transition-colors hover:text-ink"
                      >
                        Stop
                      </button>
                    </div>
                  )}
                </div>

                {/* Docked Footer Composer */}
                <footer className="safe-bottom shrink-0 border-t border-line bg-surface/85 px-4 py-3">
                  <AttachedContextBar
                    items={attachedContexts}
                    onRemove={removeContext}
                    onInspectMember={handleInspectMember}
                    onOpenUnit={(code) => {
                      if (!isWideDesktop) {
                        onClose('default');
                      }
                      navigate(`/leaderboard?unit=${encodeURIComponent(code)}`);
                    }}
                    activeInspectorMemberId={
                      isInspectorOpen ? activeInspectorMemberId : null
                    }
                  />
                  <PromptInput
                    value={draft}
                    onChange={setDraft}
                    isStreaming={chat.isStreaming}
                    onStop={chat.stop}
                    canPrepareChanges={hasScoreAuthority}
                    quickPrompts={quickPrompts}
                    attachedItems={attachedContexts}
                    onAttachContext={attachContext}
                    onRemoveContext={removeContext}
                    onClearContexts={clearContexts}
                    maxContexts={MAX_ATTACHED_CONTEXTS}
                    onSubmit={(text) => {
                      shouldAutoScrollRef.current = true;
                      void chat.sendMessage(text);
                    }}
                  />
                </footer>
                  </m.div>
                </m.div>
              </m.div>
            </div>
          )}
        </AnimatePresence>
      </MotionConfig>
    </LazyMotion>,
    document.body,
  );
}
