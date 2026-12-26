import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { ChevronDown } from 'lucide-react';
import type { AssistantToolCallRecord } from '@shared/types';
import {
  getToolCategoryIcon,
  getToolCategoryStyle,
} from '../../../components/ui/tool-calls-section-utils/tool-icons';

const OPEN_EASE = [0.22, 1, 0.36, 1] as const;
const OPEN_CURVE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const CLOSE_CURVE = 'cubic-bezier(0.4, 0, 0.2, 1)';

interface NourToolCallsSectionProps {
  toolCalls: readonly AssistantToolCallRecord[];
  /** True while this assistant turn is actively streaming and has zero output tokens yet. */
  isWaitingForFirstToken?: boolean;
  /** True once at least one output text token has arrived for this turn. */
  hasStartedOutput?: boolean;
  maxIconsToShow?: number;
  defaultExpanded?: boolean;
}

export function formatDurationMs(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`;
  const seconds = ms / 1000;
  return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)}s`;
}

interface GroupedToolCall {
  key: string;
  item: AssistantToolCallRecord;
  count: number;
  totalDurationMs?: number;
}

/**
 * Coalesces adjacent identical finished steps so bursts of repeated lookups
 * stay readable in exact chronological order without losing any sequence detail.
 */
function groupConsecutiveToolCalls(
  toolCalls: readonly AssistantToolCallRecord[],
): GroupedToolCall[] {
  const groups: GroupedToolCall[] = [];
  for (const tc of toolCalls) {
    const prev = groups[groups.length - 1];
    const canCoalesce =
      prev &&
      prev.item.status !== 'running' &&
      tc.status !== 'running' &&
      prev.item.category === tc.category &&
      prev.item.label === tc.label &&
      prev.item.status === tc.status &&
      (prev.item.summary ?? '') === (tc.summary ?? '');

    if (canCoalesce) {
      prev.count += 1;
      if (typeof tc.durationMs === 'number') {
        prev.totalDurationMs = (prev.totalDurationMs ?? 0) + tc.durationMs;
      }
    } else {
      groups.push({
        key: tc.id,
        item: tc,
        count: 1,
        totalDurationMs: typeof tc.durationMs === 'number' ? tc.durationMs : undefined,
      });
    }
  }
  return groups;
}

function ToolBadge({
  category,
  size = 15,
  boxSize = 30,
  rotateDeg = 0,
  zIndex,
  isRunning = false,
}: {
  category: string;
  size?: number;
  boxSize?: number;
  rotateDeg?: number;
  zIndex?: number;
  isRunning?: boolean;
}) {
  const style = getToolCategoryStyle(category);
  return (
    <div
      style={{
        width: `${boxSize}px`,
        height: `${boxSize}px`,
        minWidth: `${boxSize}px`,
        minHeight: `${boxSize}px`,
        borderRadius: '0.625rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: style.color,
        backgroundColor: style.bg,
        border: `1px solid ${isRunning ? style.color : style.border}`,
        boxShadow: isRunning
          ? `0 0 0 3px ${style.bg}, 0 4px 12px -4px rgba(0, 0, 0, 0.7)`
          : '0 4px 12px -4px rgba(0, 0, 0, 0.7)',
        transform: rotateDeg !== 0 ? `rotate(${rotateDeg}deg)` : undefined,
        position: 'relative',
        zIndex,
        backdropFilter: 'blur(8px)',
        transition: 'border-color 220ms ease, box-shadow 220ms ease',
      }}
    >
      {getToolCategoryIcon(category, { width: size, height: size })}
    </div>
  );
}

/**
 * NVMSA-styled collapsible tool-call trace that fluidly unfurls in order
 * before the first output token arrives, then gracefully collapses to clear
 * the stage once Nour starts streaming the answer.
 */
export function NourToolCallsSection({
  toolCalls,
  isWaitingForFirstToken = false,
  hasStartedOutput = false,
  maxIconsToShow = 8,
  defaultExpanded = false,
}: NourToolCallsSectionProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [justSettled, setJustSettled] = useState(false);
  const [hasScrolledTop, setHasScrolledTop] = useState(false);
  const userOverrodeRef = useRef(false);
  const prevHasOutputRef = useRef(hasStartedOutput);
  const scrollListRef = useRef<HTMLDivElement | null>(null);
  const settleTimerRef = useRef<number | null>(null);

  // Auto-open seamlessly on the frame after mount while waiting for the first token.
  useEffect(() => {
    if (userOverrodeRef.current) return;
    if (!isWaitingForFirstToken || hasStartedOutput) return;

    const raf = window.requestAnimationFrame(() => {
      if (!userOverrodeRef.current) {
        setExpanded(true);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isWaitingForFirstToken, hasStartedOutput]);

  // Gracefully collapse once the first output token arrives (or stream stops).
  useEffect(() => {
    const firstTokenArrived = !prevHasOutputRef.current && hasStartedOutput;
    prevHasOutputRef.current = hasStartedOutput;

    if (firstTokenArrived) {
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
      const raf = window.requestAnimationFrame(() => {
        setJustSettled(true);
        if (!userOverrodeRef.current) {
          setExpanded(false);
        }
      });
      settleTimerRef.current = window.setTimeout(() => {
        setJustSettled(false);
        settleTimerRef.current = null;
      }, 950);
      return () => window.cancelAnimationFrame(raf);
    }

    if (!isWaitingForFirstToken && !userOverrodeRef.current && !defaultExpanded) {
      const raf = window.requestAnimationFrame(() => {
        setExpanded(false);
      });
      return () => window.cancelAnimationFrame(raf);
    }
    return undefined;
  }, [hasStartedOutput, isWaitingForFirstToken, defaultExpanded]);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
    };
  }, []);

  const groupedCalls = useMemo(() => groupConsecutiveToolCalls(toolCalls), [toolCalls]);

  // Smoothly keep the latest live step in view while waiting for first token.
  useEffect(() => {
    if (!expanded || !isWaitingForFirstToken) return;
    const node = scrollListRef.current;
    if (!node) return;
    node.scrollTo({
      top: node.scrollHeight,
      behavior: 'smooth',
    });
  }, [expanded, isWaitingForFirstToken, toolCalls.length, groupedCalls.length]);

  if (toolCalls.length === 0) return null;

  const isRunning = toolCalls.some((tc) => tc.status === 'running');
  const hasAnyDuration = toolCalls.some((tc) => typeof tc.durationMs === 'number');
  const totalToolDurationMs = toolCalls.reduce((sum, tc) => sum + (tc.durationMs ?? 0), 0);
  const seen = new Set<string>();
  const uniqueCategories = toolCalls.filter((tc) => {
    if (seen.has(tc.category)) return false;
    seen.add(tc.category);
    return true;
  });
  const displayBadges = uniqueCategories.slice(0, maxIconsToShow);

  const summaryLabel = isWaitingForFirstToken
    ? isRunning
      ? `Checking live records · ${toolCalls.length}`
      : `Synthesizing answer · ${toolCalls.length} checked`
    : isRunning
      ? 'Checking live records…'
      : `Used ${toolCalls.length} tool${toolCalls.length > 1 ? 's' : ''}${
          hasAnyDuration ? ` · ${formatDurationMs(totalToolDurationMs)}` : ''
        }`;

  const handleToggle = () => {
    userOverrodeRef.current = true;
    setExpanded((prev) => !prev);
  };

  const handleListScroll = () => {
    const node = scrollListRef.current;
    if (!node) return;
    setHasScrolledTop(node.scrollTop > 6);
  };

  return (
    <div style={{ width: expanded ? '100%' : 'fit-content', maxWidth: '100%', transition: `width 320ms ${OPEN_CURVE}` }}>
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={expanded}
        className="press cursor-pointer"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.6rem',
          padding: '0.3rem 0.65rem 0.3rem 0.4rem',
          borderRadius: '9999px',
          border: `1px solid ${
            justSettled
              ? 'rgba(246, 196, 83, 0.5)'
              : isWaitingForFirstToken
                ? 'rgba(246, 196, 83, 0.28)'
                : 'rgba(255, 241, 214, 0.12)'
          }`,
          background: justSettled
            ? 'rgba(229, 162, 36, 0.12)'
            : 'rgba(28, 23, 19, 0.82)',
          boxShadow: justSettled ? '0 0 22px -8px rgba(229, 162, 36, 0.55)' : 'none',
          transition: 'border-color 320ms ease, background-color 320ms ease, box-shadow 420ms ease',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            minHeight: '30px',
          }}
        >
          {displayBadges.map((tc, idx) => (
            <div
              key={`${tc.category}-${idx}`}
              style={{
                marginInlineStart: idx === 0 ? 0 : '-8px',
                display: 'flex',
              }}
            >
              <ToolBadge
                category={tc.category}
                size={14}
                boxSize={28}
                isRunning={isRunning && tc.status === 'running'}
                rotateDeg={
                  displayBadges.length > 1 ? (idx % 2 === 0 ? 7 : -7) : 0
                }
                zIndex={idx + 1}
              />
            </div>
          ))}
          {uniqueCategories.length > maxIconsToShow && (
            <div
              className="text-ink-soft font-mono"
              style={{
                marginInlineStart: '-6px',
                width: '26px',
                height: '26px',
                borderRadius: '0.625rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '11px',
                background: 'rgba(28, 23, 19, 0.96)',
                border: '1px solid rgba(255, 241, 214, 0.16)',
                position: 'relative',
                zIndex: maxIconsToShow + 1,
              }}
            >
              +{uniqueCategories.length - maxIconsToShow}
            </div>
          )}
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <m.span
            key={isWaitingForFirstToken ? (isRunning ? 'waiting-run' : 'waiting-synth') : isRunning ? 'run' : 'done'}
            initial={{ opacity: 0, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -3 }}
            transition={{ duration: 0.16, ease: OPEN_EASE }}
            className="text-[12px] font-medium text-ink-soft"
            style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}
          >
            {summaryLabel}
          </m.span>
        </AnimatePresence>

        {isWaitingForFirstToken && (
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-brand-glow animate-[var(--animate-pulse-dot)]"
            style={{ flexShrink: 0 }}
          />
        )}

        <ChevronDown
          width={14}
          height={14}
          className="text-muted"
          aria-hidden="true"
          style={{
            transition: `transform 280ms ${expanded ? OPEN_CURVE : CLOSE_CURVE}`,
            transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)',
          }}
        />
      </button>

      {/* Smooth fluid grid-row shell: glides open before token 1 and settles shut when output starts */}
      <div
        aria-hidden={!expanded}
        style={{
          display: 'grid',
          gridTemplateRows: expanded ? '1fr' : '0fr',
          opacity: expanded ? 1 : 0,
          marginTop: expanded ? '0.5rem' : 0,
          transform: expanded ? 'translate3d(0, 0, 0)' : 'translate3d(0, -5px, 0)',
          transition: expanded
            ? `grid-template-rows 340ms ${OPEN_CURVE}, opacity 240ms ease, margin-top 280ms ${OPEN_CURVE}, transform 320ms ${OPEN_CURVE}`
            : `grid-template-rows 440ms ${CLOSE_CURVE}, opacity 280ms ease, margin-top 380ms ${CLOSE_CURVE}, transform 380ms ${CLOSE_CURVE}`,
          pointerEvents: expanded ? 'auto' : 'none',
          willChange: 'grid-template-rows, opacity, transform',
        }}
      >
        <div style={{ overflow: 'hidden' }}>
          <div
            ref={scrollListRef}
            onScroll={handleListScroll}
            style={{
              maxHeight: '15.5rem',
              overflowY: 'auto',
              overscrollBehavior: 'contain',
              padding: '0.65rem 0.75rem',
              borderRadius: '0.875rem',
              border: '1px solid rgba(255, 241, 214, 0.12)',
              background: 'rgba(19, 16, 13, 0.92)',
              display: 'flex',
              flexDirection: 'column',
              maskImage: hasScrolledTop
                ? 'linear-gradient(to bottom, transparent 0px, black 20px, black 100%)'
                : undefined,
              WebkitMaskImage: hasScrolledTop
                ? 'linear-gradient(to bottom, transparent 0px, black 20px, black 100%)'
                : undefined,
            }}
          >
            <AnimatePresence initial={false}>
              {groupedCalls.map(({ key, item: tc, count, totalDurationMs }, idx) => {
                const catStyle = getToolCategoryStyle(tc.category);
                const isLast = idx === groupedCalls.length - 1;
                const stepRunning = tc.status === 'running';
                return (
                  <m.div
                    key={key}
                    initial={{ opacity: 0, y: 8, scale: 0.985 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{
                      duration: 0.24,
                      ease: OPEN_EASE,
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'stretch',
                      gap: '0.65rem',
                      willChange: 'transform, opacity',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                      }}
                    >
                      <ToolBadge
                        category={tc.category}
                        size={14}
                        boxSize={28}
                        isRunning={stepRunning}
                      />
                      {!isLast && (
                        <div
                          style={{
                            width: '1px',
                            flex: 1,
                            minHeight: '14px',
                            margin: '3px 0',
                            background: 'rgba(255, 241, 214, 0.12)',
                          }}
                        />
                      )}
                    </div>

                    <div
                      style={{
                        flex: 1,
                        minWidth: 0,
                        paddingBottom: isLast ? 0 : '0.65rem',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.45rem',
                          flexWrap: 'wrap',
                        }}
                      >
                        <span className="text-[12px] font-medium text-ink">
                          {tc.label}
                        </span>
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 600,
                            letterSpacing: '0.02em',
                            color: catStyle.color,
                            backgroundColor: catStyle.bg,
                            border: `1px solid ${catStyle.border}`,
                            borderRadius: '9999px',
                            padding: '0.05rem 0.4rem',
                            lineHeight: 1.5,
                          }}
                        >
                          {catStyle.label}
                        </span>
                        {count > 1 && (
                          <m.span
                            key={count}
                            initial={{ scale: 0.72, opacity: 0.55 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ duration: 0.18, ease: OPEN_EASE }}
                            className="font-mono text-ink-soft"
                            style={{
                              fontSize: '10px',
                              fontWeight: 600,
                              fontVariantNumeric: 'tabular-nums',
                              borderRadius: '9999px',
                              padding: '0.05rem 0.4rem',
                              lineHeight: 1.5,
                              backgroundColor: 'rgba(255, 241, 214, 0.08)',
                              border: '1px solid rgba(255, 241, 214, 0.14)',
                            }}
                          >
                            ×{count}
                          </m.span>
                        )}
                        {typeof totalDurationMs === 'number' && !stepRunning && (
                          <span
                            className="font-mono text-muted"
                            style={{ fontSize: '11px', lineHeight: 1 }}
                          >
                            {formatDurationMs(totalDurationMs)}
                          </span>
                        )}
                      </div>
                      {(tc.summary || stepRunning) && (
                        <p
                          className="text-[11px] text-muted"
                          style={{
                            margin: '0.15rem 0 0',
                            lineHeight: 1.4,
                            color: tc.status === 'error' ? '#fca5a5' : undefined,
                          }}
                        >
                          {stepRunning ? 'Running…' : tc.summary}
                        </p>
                      )}
                    </div>
                  </m.div>
                );
              })}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}
