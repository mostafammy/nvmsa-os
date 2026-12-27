import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { AnimatePresence, m } from 'motion/react';
import {
  ArrowUp,
  Check,
  ChevronDown,
  Mic,
  Plus,
  SlidersHorizontal,
  Square,
} from 'lucide-react';
import { MAX_ATTACHED_CONTEXTS } from '@shared/constants';
import type { AssistantContextItem, AssistantContextKind } from '@shared/types';
import { bindDockRow } from '../utils/dock-magnify';
import {
  detectInlineMention,
  removeInlineMention,
  type InlineMentionMatch,
} from '../utils/mention-trigger';
import {
  detectSpeechLang,
  getNourQuickPrompts,
  NOUR_MODELS,
  type NourQuickPrompt,
} from '../utils/nour-prompts';
import { ContextPickerPopover } from './ContextPickerPopover';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

const POPOVER_SHADOW = '0 18px 48px -12px rgb(0 0 0 / 0.92)';
const UI_EASE: [number, number, number, number] = [0.2, 0.8, 0.2, 1];
const STRUCTURAL_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const BAR_COUNT = 5;
const COMPACT_HEIGHT = 50;
const MIN_TEXTAREA_HEIGHT = 58;
const MAX_TEXTAREA_HEIGHT = 144;
const COMPACT_TOOLBAR_THRESHOLD_PX = 316;
const EMPTY_CONTEXT_ITEMS: readonly AssistantContextItem[] = [];

export interface PromptInputProps {
  onSubmit: (value: string) => void;
  onStop?: () => void;
  isStreaming?: boolean;
  canPrepareChanges?: boolean;
  quickPrompts?: readonly NourQuickPrompt[];
  placeholder?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  disabled?: boolean;
  className?: string;
  attachedItems?: readonly AssistantContextItem[];
  onAttachContext?: (item: AssistantContextItem) => void;
  onRemoveContext?: (kind: AssistantContextKind, id: string) => void;
  onClearContexts?: () => void;
  maxContexts?: number;
}

type OpenPopover = 'engine' | 'prompts' | 'context' | null;
type ContextPickerMode = 'inline' | 'button';

export function PromptInput({
  onSubmit,
  onStop,
  isStreaming = false,
  canPrepareChanges = false,
  quickPrompts,
  placeholder = 'Ask Nour in English or العربية…',
  value: controlledValue,
  defaultValue = '',
  onChange,
  disabled = false,
  className = '',
  attachedItems,
  onAttachContext,
  maxContexts = MAX_ATTACHED_CONTEXTS,
}: PromptInputProps) {
  const isControlled = controlledValue !== undefined;
  const [localValue, setLocalValue] = useState(defaultValue);
  const value = isControlled ? controlledValue : localValue;

  const hasContextPicker = Boolean(onAttachContext);
  const contextPickerId = useId();
  const resolvedAttachedItems = attachedItems ?? EMPTY_CONTEXT_ITEMS;
  const attachedKeys = useMemo(
    () => new Set(resolvedAttachedItems.map((item) => `${item.kind}:${item.id}`)),
    [resolvedAttachedItems],
  );
  const atContextCapacity = resolvedAttachedItems.length >= maxContexts;

  const [expanded, setExpanded] = useState(false);
  const [openPopover, setOpenPopover] = useState<OpenPopover>(null);
  const [contextMode, setContextMode] = useState<ContextPickerMode>('button');
  const [contextQuery, setContextQuery] = useState('');
  const [contextKind, setContextKind] = useState<'all' | AssistantContextKind>('all');
  const [contextActiveIndex, setContextActiveIndex] = useState(0);
  const [contextItemsCount, setContextItemsCount] = useState(0);
  const [isCompactToolbar, setIsCompactToolbar] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [audioBars, setAudioBars] = useState<number[]>(() => Array(BAR_COUNT).fill(0));
  const [textareaHeight, setTextareaHeight] = useState(COMPACT_HEIGHT);
  const [toolbarOverflowVisible, setToolbarOverflowVisible] = useState(false);
  const [isTypingResize, setIsTypingResize] = useState(false);

  const speechSupported = useMemo(() => getSpeechRecognitionCtor() !== null, []);
  const resolvedPrompts = useMemo(
    () => quickPrompts ?? getNourQuickPrompts(canPrepareChanges),
    [quickPrompts, canPrepareChanges],
  );
  const activeModel = useMemo(
    () => NOUR_MODELS.find((model) => model.status === 'active') ?? NOUR_MODELS[0]!,
    [],
  );
  const upcomingModels = useMemo(
    () => NOUR_MODELS.filter((model) => model.status === 'upcoming'),
    [],
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const engineMenuRef = useRef<HTMLDivElement>(null);
  const promptsMenuRef = useRef<HTMLDivElement>(null);
  const contextButtonRef = useRef<HTMLDivElement>(null);
  const contextPopoverRef = useRef<HTMLDivElement>(null);
  const toolbarDockRef = useRef<HTMLDivElement>(null);
  const prevExpandedRef = useRef(false);
  const inlineMatchRef = useRef<InlineMentionMatch | null>(null);
  const contextItemsRef = useRef<readonly AssistantContextItem[]>([]);

  const valueRef = useRef(value);
  const isRecordingRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const hasValue = value.trim().length > 0;
  const isExpanded = expanded || hasValue || isRecording || openPopover !== null;
  const isInlineContextOpen =
    hasContextPicker && openPopover === 'context' && contextMode === 'inline';

  const updateValue = useCallback(
    (next: string) => {
      if (!isControlled) setLocalValue(next);
      onChange?.(next);
    },
    [isControlled, onChange],
  );

  // Collapse "+ Context" label to icon-only on very narrow mobile viewports
  useEffect(() => {
    if (!hasContextPicker || typeof ResizeObserver === 'undefined') return;
    const node = containerRef.current;
    if (!node) return;
    const updateWidth = (width: number) => {
      if (width > 0) {
        setIsCompactToolbar(width < COMPACT_TOOLBAR_THRESHOLD_PX);
      }
    };
    updateWidth(node.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0;
      updateWidth(width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasContextPicker]);

  const handleContextItemsChange = useCallback(
    (items: readonly AssistantContextItem[]) => {
      contextItemsRef.current = items;
      setContextItemsCount((prev) => (prev === items.length ? prev : items.length));
    },
    [],
  );

  const closeContextPicker = useCallback((refocusTextarea = false) => {
    inlineMatchRef.current = null;
    setOpenPopover((prev) => (prev === 'context' ? null : prev));
    setContextQuery('');
    setContextKind('all');
    setContextActiveIndex(0);
    if (refocusTextarea) {
      window.requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    }
  }, []);

  const syncInlineMention = useCallback(
    (text: string, cursorPos: number | null) => {
      if (!hasContextPicker || disabled || isRecordingRef.current) return;
      if (
        openPopover === 'engine' ||
        openPopover === 'prompts' ||
        (openPopover === 'context' && contextMode === 'button')
      ) {
        return;
      }
      const pos = cursorPos ?? text.length;
      const match = detectInlineMention(text, pos);
      if (match) {
        const prevQuery = inlineMatchRef.current?.query;
        inlineMatchRef.current = match;
        setContextMode('inline');
        setContextQuery(match.query);
        if (prevQuery !== match.query) {
          setContextActiveIndex(0);
        }
        if (openPopover !== 'context') {
          setContextKind('all');
          setOpenPopover('context');
          setExpanded(true);
        }
      } else if (openPopover === 'context' && contextMode === 'inline') {
        inlineMatchRef.current = null;
        setOpenPopover(null);
        setContextQuery('');
        setContextActiveIndex(0);
      }
    },
    [hasContextPicker, disabled, openPopover, contextMode],
  );

  const handleToggleContextButton = useCallback(() => {
    if (!hasContextPicker) return;
    if (openPopover === 'context' && contextMode === 'button') {
      closeContextPicker(false);
      return;
    }
    inlineMatchRef.current = null;
    setContextMode('button');
    setContextQuery('');
    setContextKind('all');
    setContextActiveIndex(0);
    setOpenPopover('context');
    setExpanded(true);
  }, [hasContextPicker, openPopover, contextMode, closeContextPicker]);

  const handleSelectContextItem = useCallback(
    (item: AssistantContextItem) => {
      if (!onAttachContext) return;
      const key = `${item.kind}:${item.id}`;
      const isAttached = attachedKeys.has(key);
      if (atContextCapacity && !isAttached) return;

      onAttachContext(item);

      if (contextMode === 'inline' && inlineMatchRef.current) {
        const match = inlineMatchRef.current;
        const { nextText, nextCursorPos } = removeInlineMention(
          valueRef.current,
          match,
        );
        inlineMatchRef.current = null;
        updateValue(nextText);
        setOpenPopover(null);
        setContextQuery('');
        setContextActiveIndex(0);
        window.requestAnimationFrame(() => {
          const el = textareaRef.current;
          if (!el) return;
          el.focus();
          el.setSelectionRange(nextCursorPos, nextCursorPos);
        });
        return;
      }

      closeContextPicker(true);
    },
    [
      onAttachContext,
      attachedKeys,
      atContextCapacity,
      contextMode,
      updateValue,
      closeContextPicker,
    ],
  );

  // Subtle macOS Dock magnification across composer toolbar pills when no popover is open
  useEffect(() => {
    if (!isExpanded || openPopover !== null || !toolbarDockRef.current) return;
    return bindDockRow(toolbarDockRef.current, {
      radius: 108,
      maxBoost: 0.1,
      maxLiftPx: 2,
    });
  }, [isExpanded, openPopover]);

  const focusTextareaEnd = useCallback(() => {
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
  }, []);

  const stopRecording = useCallback(() => {
    isRecordingRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore already-stopped recognition instance
      }
      recognitionRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    setIsRecording(false);
    setAudioBars(Array(BAR_COUNT).fill(0));
  }, []);

  const startRecording = useCallback(async () => {
    const RecognitionCtor = getSpeechRecognitionCtor();
    if (!RecognitionCtor || disabled || isStreaming) return;

    setVoiceError(null);
    setOpenPopover(null);
    setExpanded(true);

    let recognition: SpeechRecognitionLike;
    try {
      recognition = new RecognitionCtor();
    } catch {
      setVoiceError('Voice input is unavailable in this browser.');
      return;
    }

    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = detectSpeechLang(valueRef.current);

    let baseline = valueRef.current;
    recognition.onresult = (event) => {
      let interim = '';
      let finalChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript ?? '';
        if (!transcript) continue;
        if (result?.isFinal) finalChunk += transcript;
        else interim += transcript;
      }
      if (finalChunk) {
        baseline = `${baseline}${baseline ? ' ' : ''}${finalChunk}`.trim();
      }
      const combined = `${baseline}${interim ? ` ${interim}` : ''}`.trim();
      updateValue(combined);
    };

    recognition.onerror = () => {
      stopRecording();
      setVoiceError('Voice dictation could not access your microphone.');
    };

    recognition.onend = () => {
      if (isRecordingRef.current) stopRecording();
    };

    recognitionRef.current = recognition;
    isRecordingRef.current = true;
    setIsRecording(true);

    try {
      recognition.start();
    } catch {
      stopRecording();
      setVoiceError('Could not start voice dictation.');
      return;
    }

    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!isRecordingRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const AudioCtx =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          const source = ctx.createMediaStreamSource(stream);
          source.connect(analyser);
          const bins = new Uint8Array(analyser.frequencyBinCount);

          const tick = () => {
            if (!isRecordingRef.current) return;
            analyser.getByteFrequencyData(bins);
            const step = Math.max(1, Math.floor(bins.length / BAR_COUNT));
            const nextBars: number[] = [];
            for (let i = 0; i < BAR_COUNT; i++) {
              let sum = 0;
              for (let j = 0; j < step; j++) sum += bins[i * step + j] ?? 0;
              nextBars.push(sum / step / 255);
            }
            setAudioBars(nextBars);
            rafRef.current = window.requestAnimationFrame(tick);
          };
          tick();
        }
      } catch {
        // SpeechRecognition may still run without analyser visualization
      }
    }
  }, [disabled, isStreaming, stopRecording, updateValue]);

  useEffect(() => {
    return () => {
      stopRecording();
    };
  }, [stopRecording]);

  // Smoothly unlock overflow after expand transition so upward popovers never clip
  useEffect(() => {
    if (!isExpanded) {
      setToolbarOverflowVisible(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setToolbarOverflowVisible(true);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [isExpanded]);

  // Auto-grow textarea smoothly (zero reflow on popover toggles or empty expand)
  useEffect(() => {
    const justExpanded = isExpanded && !prevExpandedRef.current;
    const justCollapsed = !isExpanded && prevExpandedRef.current;
    prevExpandedRef.current = isExpanded;

    if (!isExpanded) {
      if (justCollapsed) {
        setIsTypingResize(false);
        setTextareaHeight(COMPACT_HEIGHT);
      }
      return;
    }

    if (value.length === 0) {
      setIsTypingResize(false);
      setTextareaHeight(MIN_TEXTAREA_HEIGHT);
      return;
    }

    if (!justExpanded && openPopover !== null) {
      return;
    }

    const el = textareaRef.current;
    if (!el) return;

    const prevHeight = el.style.height;
    el.style.transition = 'none';
    el.style.height = '0px';
    const measured = el.scrollHeight;
    el.style.height = prevHeight;
    void el.offsetHeight;
    el.style.transition = '';

    setIsTypingResize(!justExpanded);
    setTextareaHeight(Math.max(MIN_TEXTAREA_HEIGHT, Math.min(measured, MAX_TEXTAREA_HEIGHT)));
  }, [value, isExpanded, openPopover]);

  // Single capture-phase outside-click & Escape handler (replaces fragile focus-loss collapsing)
  useEffect(() => {
    if (!isExpanded && openPopover === null) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (openPopover === 'context') {
        const clickedPopover =
          contextPopoverRef.current && target && contextPopoverRef.current.contains(target);
        const clickedButton =
          contextButtonRef.current && target && contextButtonRef.current.contains(target);
        const clickedTextarea =
          contextMode === 'inline' &&
          textareaRef.current &&
          target &&
          textareaRef.current.contains(target);
        if (clickedPopover || clickedButton || clickedTextarea) {
          return;
        }
        closeContextPicker(false);
        return;
      }
      if (openPopover !== null) {
        const activeMenuEl =
          openPopover === 'engine' ? engineMenuRef.current : promptsMenuRef.current;
        if (activeMenuEl && target && activeMenuEl.contains(target)) {
          return;
        }
        setOpenPopover(null);
        return;
      }
      if (containerRef.current && target && containerRef.current.contains(target)) {
        return;
      }
      if (!hasValue && !isRecordingRef.current) {
        setExpanded(false);
      }
    };

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && openPopover !== null) {
        event.stopPropagation();
        event.preventDefault();
        if (openPopover === 'context') {
          closeContextPicker(contextMode === 'button');
        } else {
          setOpenPopover(null);
        }
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, { capture: true });
    document.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, { capture: true });
      document.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [isExpanded, openPopover, hasValue, contextMode, closeContextPicker]);

  const handleSubmit = useCallback(() => {
    const trimmed = value.trim();
    if (!trimmed || disabled || isStreaming) return;
    if (isRecordingRef.current) stopRecording();
    onSubmit(trimmed);
    updateValue('');
    inlineMatchRef.current = null;
    setOpenPopover(null);
    setContextQuery('');
    setContextActiveIndex(0);
    setVoiceError(null);
  }, [value, disabled, isStreaming, stopRecording, onSubmit, updateValue]);

  const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (isInlineContextOpen) {
      const items = contextItemsRef.current;
      const safeIndex =
        items.length === 0 ? -1 : Math.max(0, Math.min(contextActiveIndex, items.length - 1));
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (items.length === 0) return;
        setContextActiveIndex(safeIndex < items.length - 1 ? safeIndex + 1 : 0);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (items.length === 0) return;
        setContextActiveIndex(safeIndex > 0 ? safeIndex - 1 : items.length - 1);
        return;
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        const selected = safeIndex >= 0 ? items[safeIndex] : undefined;
        if (selected) {
          handleSelectContextItem(selected);
        }
        return;
      }
      if (event.key === 'Tab') {
        const selected = safeIndex >= 0 ? items[safeIndex] : undefined;
        if (selected) {
          event.preventDefault();
          handleSelectContextItem(selected);
          return;
        }
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeContextPicker(false);
        return;
      }
    }

    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSubmit();
      return;
    }
    if (event.key === 'Escape' && openPopover === null && !hasValue && !isRecording) {
      if (expanded) {
        event.stopPropagation();
        setExpanded(false);
      }
    }
  };

  const handleSelectPrompt = (item: NourQuickPrompt) => {
    setVoiceError(null);
    updateValue(item.prompt);
    setOpenPopover(null);
    setExpanded(true);
    focusTextareaEnd();
  };

  const renderActionButton = () => {
    const mode =
      isStreaming && onStop
        ? 'stop'
        : isRecording
          ? 'record-stop'
          : hasValue
            ? 'send'
            : speechSupported
              ? 'mic'
              : 'send-disabled';

    const buttonClass =
      mode === 'stop'
        ? 'press flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line-strong bg-elevated text-ink transition-colors hover:border-brand-glow/45'
        : mode === 'record-stop'
          ? 'press flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-red-700 text-white transition-colors hover:bg-red-600'
          : mode === 'send'
            ? 'press flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-brand text-brand-ink transition-colors hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-45'
            : mode === 'mic'
              ? 'press flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/[0.08] text-ink-soft transition-colors hover:bg-brand-soft hover:text-ink disabled:cursor-not-allowed disabled:opacity-45'
              : 'flex h-9 w-9 shrink-0 cursor-not-allowed items-center justify-center rounded-full bg-white/[0.08] text-muted';

    const ariaLabel =
      mode === 'stop'
        ? 'Stop response'
        : mode === 'record-stop'
          ? 'Stop voice input'
          : mode === 'mic'
            ? 'Start voice input'
            : 'Send message';

    const handleClick =
      mode === 'stop'
        ? onStop
        : mode === 'record-stop'
          ? stopRecording
          : mode === 'send'
            ? handleSubmit
            : mode === 'mic'
              ? () => void startRecording()
              : undefined;

    return (
      <button
        type="button"
        onPointerDown={mode === 'send-disabled' ? undefined : (e) => e.preventDefault()}
        onClick={handleClick}
        disabled={mode === 'send-disabled' || (mode !== 'stop' && mode !== 'record-stop' && disabled)}
        aria-label={ariaLabel}
        className={buttonClass}
        style={mode === 'send-disabled' ? { opacity: 0.45 } : undefined}
      >
        <AnimatePresence mode="wait" initial={false}>
          <m.span
            key={mode}
            initial={{ opacity: 0, scale: 0.72 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.72 }}
            transition={{ duration: 0.13, ease: UI_EASE }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              willChange: 'transform, opacity',
            }}
          >
            {mode === 'stop' || mode === 'record-stop' ? (
              <Square className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true" />
            ) : mode === 'mic' ? (
              <Mic className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            )}
          </m.span>
        </AnimatePresence>
      </button>
    );
  };

  const renderVoiceVisualizer = () => (
    <div className="flex items-center gap-1" style={{ height: '1.75rem' }} aria-hidden="true">
      {audioBars.map((level, idx) => (
        <span
          key={idx}
          className="w-1 rounded-full bg-brand"
          style={{
            height: `${Math.round(Math.max(5, level * 22))}px`,
            transition: 'height 80ms ease-out',
          }}
        />
      ))}
    </div>
  );

  return (
    <div ref={containerRef} className={`relative w-full ${className}`}>
      {hasContextPicker && (
        <div ref={contextPopoverRef}>
          <ContextPickerPopover
            id={contextPickerId}
            open={openPopover === 'context'}
            mode={contextMode}
            query={contextQuery}
            onQueryChange={setContextQuery}
            activeKind={contextKind}
            onKindChange={setContextKind}
            attachedKeys={attachedKeys}
            atCapacity={atContextCapacity}
            onSelect={handleSelectContextItem}
            onClose={() => closeContextPicker(contextMode === 'button')}
            activeIndex={contextActiveIndex}
            onActiveIndexChange={setContextActiveIndex}
            onItemsChange={handleContextItemsChange}
          />
        </div>
      )}

      <AnimatePresence>
        {voiceError && (
          <m.div
            key="voice-error"
            role="alert"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.16, ease: UI_EASE }}
            className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-red-400/35 bg-surface/85 px-3 py-2 text-[12px] text-red-300"
          >
            <span>{voiceError}</span>
            <button
              type="button"
              onClick={() => setVoiceError(null)}
              className="cursor-pointer font-medium text-ink-soft hover:text-ink"
            >
              Dismiss
            </button>
          </m.div>
        )}
      </AnimatePresence>

      <div
        className={`relative flex flex-col border ${
          isExpanded
            ? 'border-brand-glow/45 bg-elevated'
            : 'border-line-strong bg-sunken'
        } ${disabled ? 'opacity-60' : ''}`}
        style={{
          borderRadius: isExpanded ? '20px' : '25px',
          boxShadow:
            openPopover === 'context'
              ? '0 0 0 3px rgb(246 196 83 / 0.24), 0 14px 32px -14px rgb(229 162 36 / 0.45)'
              : isExpanded
                ? '0 0 0 3px rgb(246 196 83 / 0.14), 0 12px 28px -16px rgb(0 0 0 / 0.8)'
                : 'none',
          transition: `border-color 180ms ease, background-color 180ms ease, border-radius 260ms ${STRUCTURAL_EASE}, box-shadow 220ms ease`,
        }}
      >
        <textarea
          ref={textareaRef}
          rows={1}
          dir="auto"
          value={value}
          disabled={disabled || isRecording}
          placeholder={isRecording ? 'Listening…' : placeholder}
          aria-label="Message Nour"
          role={isInlineContextOpen ? 'combobox' : undefined}
          aria-autocomplete={isInlineContextOpen ? 'list' : undefined}
          aria-expanded={isInlineContextOpen ? true : undefined}
          aria-controls={
            isInlineContextOpen && contextItemsCount > 0
              ? `${contextPickerId}-listbox`
              : undefined
          }
          aria-activedescendant={
            isInlineContextOpen && contextItemsCount > 0
              ? `${contextPickerId}-option-${Math.max(
                  0,
                  Math.min(contextActiveIndex, contextItemsCount - 1),
                )}`
              : undefined
          }
          onFocus={() => {
            if (!expanded) {
              setIsTypingResize(false);
              setExpanded(true);
            }
            if (voiceError) setVoiceError(null);
          }}
          onClick={(e) => {
            if (!expanded) {
              setIsTypingResize(false);
              setExpanded(true);
            }
            syncInlineMention(e.currentTarget.value, e.currentTarget.selectionStart);
          }}
          onChange={(e) => {
            if (voiceError) setVoiceError(null);
            if (isExpanded) setIsTypingResize(true);
            const nextValue = e.target.value;
            const cursorPos = e.target.selectionStart;
            updateValue(nextValue);
            syncInlineMention(nextValue, cursorPos);
          }}
          onKeyUp={(e) => {
            if (
              e.key === 'Escape' ||
              e.key === 'ArrowUp' ||
              e.key === 'ArrowDown' ||
              e.key === 'Enter' ||
              e.key === 'Tab'
            ) {
              return;
            }
            syncInlineMention(e.currentTarget.value, e.currentTarget.selectionStart);
          }}
          onKeyDown={handleTextareaKeyDown}
          className="prompt-input w-full bg-transparent text-[14px] text-ink"
          style={{
            lineHeight: '22px',
            height: `${textareaHeight}px`,
            padding: isExpanded ? '12px 16px 6px 16px' : '14px 52px 14px 16px',
            overflowY: isExpanded && textareaHeight >= MAX_TEXTAREA_HEIGHT ? 'auto' : 'hidden',
            transition: isTypingResize
              ? `height 110ms ease-out, padding 260ms ${STRUCTURAL_EASE}`
              : `height 260ms ${STRUCTURAL_EASE}, padding 260ms ${STRUCTURAL_EASE}`,
          }}
        />

        {/* Smooth 0fr <-> 1fr collapsible bottom toolbar */}
        <div
          aria-hidden={!isExpanded}
          onTransitionEnd={(e) => {
            if (
              e.target === e.currentTarget &&
              e.propertyName === 'grid-template-rows' &&
              isExpanded
            ) {
              setToolbarOverflowVisible(true);
            }
          }}
          style={{
            display: 'grid',
            gridTemplateRows: isExpanded ? '1fr' : '0fr',
            transition: `grid-template-rows 300ms ${STRUCTURAL_EASE}`,
          }}
        >
          <div
            style={{
              minHeight: 0,
              overflow: toolbarOverflowVisible || openPopover !== null ? undefined : 'hidden',
            }}
          >
            <div
              className="flex items-center justify-between gap-2"
              style={{
                height: '50px',
                padding: '7px 56px 7px 10px',
                opacity: isExpanded ? 1 : 0,
                transform: isExpanded ? 'translateY(0)' : 'translateY(6px)',
                pointerEvents: isExpanded ? 'auto' : 'none',
                transition: isExpanded
                  ? `opacity 240ms ease 50ms, transform 300ms ${STRUCTURAL_EASE} 30ms`
                  : `opacity 220ms ease, transform 300ms ${STRUCTURAL_EASE}`,
              }}
            >
              <div ref={toolbarDockRef} className="flex min-w-0 items-center gap-1.5">
                {/* Models popover (Gemini active, others upcoming) */}
                <div ref={engineMenuRef} className="relative">
                  <button
                    type="button"
                    data-dock-item
                    disabled={disabled}
                    tabIndex={isExpanded ? 0 : -1}
                    aria-haspopup="dialog"
                    aria-expanded={openPopover === 'engine'}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() =>
                      setOpenPopover((prev) => (prev === 'engine' ? null : 'engine'))
                    }
                    className={`press inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium whitespace-nowrap transition-colors ${
                      openPopover === 'engine'
                        ? 'border-brand-glow/50 bg-brand-soft text-brand-text'
                        : 'border-line bg-surface/85 text-ink-soft hover:border-brand-glow/45 hover:text-ink'
                    }`}
                    style={{ willChange: 'transform', transformOrigin: 'center bottom' }}
                  >
                    <img
                      src={activeModel.icon}
                      alt=""
                      aria-hidden="true"
                      width={15}
                      height={15}
                      decoding="async"
                      style={{ width: '15px', height: '15px', objectFit: 'contain', flexShrink: 0 }}
                    />
                    <span>{activeModel.shortLabel}</span>
                    <ChevronDown
                      className="h-3.5 w-3.5"
                      style={{
                        opacity: 0.8,
                        transform: openPopover === 'engine' ? 'rotate(180deg)' : 'rotate(0deg)',
                        transition: 'transform 160ms cubic-bezier(0.2, 0.8, 0.2, 1)',
                      }}
                      aria-hidden="true"
                    />
                  </button>

                  <AnimatePresence>
                    {openPopover === 'engine' && (
                      <m.div
                        key="models-popover"
                        role="dialog"
                        aria-label="NVMSA AI models"
                        initial={{ opacity: 0, y: 6, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 4, scale: 0.98 }}
                        transition={{ duration: 0.16, ease: UI_EASE }}
                        className="absolute start-0 z-50 rounded-2xl border border-line-strong"
                        style={{
                          bottom: '100%',
                          width: '17.5rem',
                          padding: '0.5rem',
                          marginBottom: '0.5rem',
                          transformOrigin: 'bottom left',
                          backgroundColor: '#191410',
                          boxShadow: POPOVER_SHADOW,
                        }}
                      >
                        <p
                          className="px-2.5 font-mono text-[12px] font-medium text-muted"
                          style={{
                            letterSpacing: '0.04em',
                            paddingTop: '0.25rem',
                            paddingBottom: '0.5rem',
                          }}
                        >
                          NVMSA AI MODELS
                        </p>

                        <div className="flex items-start justify-between gap-2 rounded-xl border border-brand-glow/30 bg-brand-soft px-3 py-2">
                          <div className="flex min-w-0 items-start gap-2.5">
                            <img
                              src={activeModel.icon}
                              alt=""
                              aria-hidden="true"
                              width={18}
                              height={18}
                              decoding="async"
                              style={{
                                width: '18px',
                                height: '18px',
                                marginTop: '2px',
                                objectFit: 'contain',
                                flexShrink: 0,
                              }}
                            />
                            <div className="min-w-0">
                              <p className="text-[13px] font-medium text-ink">
                                {activeModel.label}
                              </p>
                              <p className="mt-0.5 text-[12px] text-ink-soft">
                                {activeModel.description}
                              </p>
                            </div>
                          </div>
                          <Check
                            className="mt-0.5 h-4 w-4 shrink-0 text-brand-text"
                            aria-hidden="true"
                          />
                        </div>

                        <div
                          style={{
                            height: '1px',
                            margin: '0.5rem 0.25rem',
                            backgroundColor: 'var(--color-line)',
                          }}
                        />

                        <p
                          className="px-2.5 font-mono text-[12px] text-muted"
                          style={{
                            letterSpacing: '0.04em',
                            paddingBottom: '0.25rem',
                          }}
                        >
                          UPCOMING
                        </p>

                        <div className="space-y-1">
                          {upcomingModels.map((model) => (
                            <div
                              key={model.id}
                              aria-disabled="true"
                              className="flex items-center justify-between gap-2 rounded-xl px-3 py-2"
                              style={{ opacity: 0.65, cursor: 'default' }}
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <img
                                  src={model.icon}
                                  alt=""
                                  aria-hidden="true"
                                  width={16}
                                  height={16}
                                  decoding="async"
                                  style={{
                                    width: '16px',
                                    height: '16px',
                                    objectFit: 'contain',
                                    flexShrink: 0,
                                    filter: model.invertOnDark ? 'invert(1)' : undefined,
                                  }}
                                />
                                <div className="min-w-0">
                                  <p className="truncate text-[13px] font-medium text-ink">
                                    {model.label}
                                  </p>
                                  <p className="truncate text-[12px] text-muted">
                                    {model.description}
                                  </p>
                                </div>
                              </div>
                              <span
                                className="shrink-0 rounded-full border border-line bg-surface/85 px-2 py-0.5 font-mono text-[12px] text-muted"
                                style={{ fontSize: '11px', lineHeight: '1.2' }}
                              >
                                Soon
                              </span>
                            </div>
                          ))}
                        </div>

                        <p
                          className="px-2.5 text-[12px] leading-snug text-muted"
                          style={{
                            marginTop: '0.25rem',
                            paddingTop: '0.5rem',
                            paddingBottom: '0.25rem',
                            borderTop: '1px solid var(--color-line)',
                          }}
                        >
                          {canPrepareChanges
                            ? 'Proposal mode · Confirmation required'
                            : 'Read-only mode · Scores, rules & history'}
                        </p>
                      </m.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* + Context picker dock button */}
                {hasContextPicker && (
                  <div ref={contextButtonRef} className="relative">
                    <button
                      type="button"
                      data-dock-item
                      disabled={disabled}
                      tabIndex={isExpanded ? 0 : -1}
                      aria-haspopup="dialog"
                      aria-expanded={openPopover === 'context' && contextMode === 'button'}
                      aria-label="Attach context"
                      title={
                        resolvedAttachedItems.length > 0
                          ? `Attach context (${resolvedAttachedItems.length}/${maxContexts})`
                          : 'Attach context'
                      }
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={handleToggleContextButton}
                      className={`press inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium whitespace-nowrap transition-colors ${
                        openPopover === 'context'
                          ? 'border-brand-glow/50 bg-brand-soft text-brand-text'
                          : 'border-line bg-surface/85 text-ink-soft hover:border-brand-glow/45 hover:text-ink'
                      }`}
                      style={
                        isCompactToolbar
                          ? {
                              width: '36px',
                              paddingInline: 0,
                              justifyContent: 'center',
                              willChange: 'transform',
                              transformOrigin: 'center bottom',
                            }
                          : { willChange: 'transform', transformOrigin: 'center bottom' }
                      }
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      {!isCompactToolbar && <span>Context</span>}
                    </button>
                  </div>
                )}

                {/* Quick Prompts popover */}
                <div ref={promptsMenuRef} className="relative">
                  <button
                    type="button"
                    data-dock-item
                    disabled={disabled}
                    tabIndex={isExpanded ? 0 : -1}
                    aria-haspopup="menu"
                    aria-expanded={openPopover === 'prompts'}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() =>
                      setOpenPopover((prev) => (prev === 'prompts' ? null : 'prompts'))
                    }
                    className={`press inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium whitespace-nowrap transition-colors ${
                      openPopover === 'prompts'
                        ? 'border-brand-glow/50 bg-brand-soft text-brand-text'
                        : 'border-line bg-surface/85 text-ink-soft hover:border-brand-glow/45 hover:text-ink'
                    }`}
                    style={{ willChange: 'transform', transformOrigin: 'center bottom' }}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Prompts</span>
                  </button>

                  <AnimatePresence>
                    {openPopover === 'prompts' && (
                      <m.div
                        key="prompts-popover"
                        role="menu"
                        aria-label="Quick prompts"
                        initial={{ opacity: 0, y: 6, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 4, scale: 0.98 }}
                        transition={{ duration: 0.16, ease: UI_EASE }}
                        className="absolute start-0 z-50 rounded-2xl border border-line-strong"
                        style={{
                          bottom: '100%',
                          width: '16.5rem',
                          padding: '0.375rem',
                          marginBottom: '0.5rem',
                          transformOrigin: 'bottom left',
                          backgroundColor: '#191410',
                          boxShadow: POPOVER_SHADOW,
                        }}
                      >
                        {resolvedPrompts.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            role="menuitem"
                            onPointerDown={(e) => e.preventDefault()}
                            onClick={() => handleSelectPrompt(item)}
                            className="press w-full cursor-pointer rounded-xl px-3 py-2 text-start transition-colors hover:bg-white/[0.08]"
                          >
                            <p
                              dir={item.dir ?? 'auto'}
                              className="text-[13px] font-medium text-ink"
                            >
                              {item.label}
                            </p>
                            <p
                              dir={item.dir ?? 'auto'}
                              className="mt-0.5 text-[12px] text-muted"
                            >
                              {item.description}
                            </p>
                          </button>
                        ))}
                      </m.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Gliding action button & voice visualizer — pixel-centered at 25px from bottom in both states */}
        <div
          style={{
            position: 'absolute',
            right: '7px',
            bottom: '7px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            zIndex: 10,
          }}
        >
          <AnimatePresence>
            {isRecording && (
              <m.div
                key="voice-visualizer"
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.85 }}
                transition={{ duration: 0.16, ease: UI_EASE }}
              >
                {renderVoiceVisualizer()}
              </m.div>
            )}
          </AnimatePresence>
          {renderActionButton()}
        </div>
      </div>

      <span aria-live="polite" className="sr-only">
        {isRecording ? 'Listening…' : ''}
      </span>
    </div>
  );
}
