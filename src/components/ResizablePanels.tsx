import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';

const STORAGE_KEY = 'selahcue_panel_layout_v1';
const RESET_EVENT_NAME = 'selahcue:layout-reset';

type LayoutStore = Record<string, number | number[]>;

function readStore(): LayoutStore {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStoreValue(key: string, value: number | number[] | null): void {
  if (typeof window === 'undefined') return;
  try {
    const store = readStore();
    if (value === null) {
      delete store[key];
    } else {
      store[key] = value;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function resetAllPanelLayouts(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
  window.dispatchEvent(new CustomEvent(RESET_EVENT_NAME));
}

export function getPersistedNumber(key: string, fallback: number): number {
  const val = readStore()[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

export function getPersistedArray(key: string, fallback: number[]): number[] {
  const val = readStore()[key];
  if (
    Array.isArray(val) &&
    val.length === fallback.length &&
    val.every((n) => typeof n === 'number' && Number.isFinite(n))
  ) {
    return val;
  }
  return fallback;
}

function setDragCursor(cursor: 'col-resize' | 'row-resize' | null) {
  if (typeof document === 'undefined') return;
  if (cursor) {
    document.body.style.cursor = cursor;
    document.body.style.userSelect = 'none';
  } else {
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }
}

function computeClampedRatio(
  desiredRatio: number,
  totalPx: number,
  minFirstPx: number,
  minSecondPx: number,
  handlePx = 12,
): number {
  const available = totalPx - handlePx;
  if (available <= 40) return Math.min(85, Math.max(15, desiredRatio));
  const desiredPx = (desiredRatio / 100) * available;
  // Never let combined minimums exceed available space (reserve proportional room when cramped)
  const minSum = minFirstPx + minSecondPx;
  const scale = minSum > available * 0.9 ? (available * 0.9) / Math.max(1, minSum) : 1;
  const safeMinA = minFirstPx * scale;
  const safeMinB = minSecondPx * scale;
  const clampedPx = Math.min(Math.max(desiredPx, safeMinA), Math.max(safeMinA, available - safeMinB));
  return Math.min(90, Math.max(10, (clampedPx / available) * 100));
}

function clampColumnRatios(
  desired: number[],
  totalPx: number,
  minColumnPx: number,
  handleCount: number,
): number[] {
  const n = desired.length;
  if (n === 0) return desired;
  const available = totalPx - handleCount * 12;
  if (available <= 40) return desired;

  const rawMinPct = (minColumnPx / available) * 100;
  const minPct = Math.min(rawMinPct, 90 / n);

  const sum = desired.reduce((a, b) => a + b, 0) || 100;
  const normalized = desired.map((v) => (v / sum) * 100);
  const clamped = normalized.map((v) => Math.max(minPct, v));
  const clampedSum = clamped.reduce((a, b) => a + b, 0);
  if (clampedSum <= 0) return desired;

  // Redistribute excess above minPct proportionally so total stays strictly 100%
  if (Math.abs(clampedSum - 100) < 0.01) return clamped;
  const excess = clampedSum - 100;
  const flexibleTotal = clamped.reduce((acc, v) => acc + Math.max(0, v - minPct), 0);
  if (flexibleTotal <= 0) {
    return clamped.map(() => 100 / n);
  }
  return clamped.map((v) => v - excess * (Math.max(0, v - minPct) / flexibleTotal));
}

interface HandleProps {
  orientation: 'vertical' | 'horizontal';
  ariaValueNow?: number;
  ariaValueMin?: number;
  ariaValueMax?: number;
  ariaLabel?: string;
  resizeKey?: string;
  className?: string;
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onDoubleClick: () => void;
  onStep?: (delta: number) => void;
}

function SplitterHandle({
  orientation,
  ariaValueNow,
  ariaValueMin = 10,
  ariaValueMax = 90,
  ariaLabel,
  resizeKey,
  className = '',
  onPointerDown,
  onDoubleClick,
  onStep,
}: HandleProps) {
  const isVertical = orientation === 'vertical';

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!onStep) return;
    if (isVertical && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      onStep(e.key === 'ArrowRight' ? 2 : -2);
    } else if (!isVertical && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      onStep(e.key === 'ArrowDown' ? 2 : -2);
    } else if (e.key === 'Enter' || e.key === 'Home') {
      e.preventDefault();
      onDoubleClick();
    }
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      data-resize-key={resizeKey}
      aria-orientation={orientation}
      aria-label={
        ariaLabel ??
        (isVertical
          ? 'Resize adjacent panels horizontally. Double-click to reset.'
          : 'Resize adjacent panels vertically. Double-click to reset.')
      }
      aria-valuenow={ariaValueNow !== undefined ? Math.round(ariaValueNow) : undefined}
      aria-valuemin={ariaValueMin}
      aria-valuemax={ariaValueMax}
      title="Drag to resize · Double-click to reset"
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      onKeyDown={handleKeyDown}
      className={`group relative shrink-0 select-none touch-none flex items-center justify-center focus:outline-none focus-visible:ring-1 focus-visible:ring-[#4D7C0F] dark:focus-visible:ring-[#B5E635] rounded ${
        isVertical
          ? 'w-3 cursor-col-resize self-stretch'
          : 'h-3 cursor-row-resize w-full'
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none rounded-full transition-all duration-150 ${
          isVertical
            ? 'w-[2px] h-8 group-hover:h-16 group-active:h-20'
            : 'h-[2px] w-10 group-hover:w-20 group-active:w-24'
        } bg-[#D4D4DD]/70 dark:bg-white/12 group-hover:bg-[#4D7C0F] dark:group-hover:bg-[#B5E635] group-active:bg-[#4D7C0F] dark:group-active:bg-[#B5E635]`}
      />
    </div>
  );
}

interface SplitPaneProps {
  storageKey: string;
  axis: 'x' | 'y';
  defaultRatio: number;
  minFirstPx?: number;
  minSecondPx?: number;
  collapseBelow?: 'sm' | 'md' | 'never';
  showLine?: boolean;
  className?: string;
  firstClassName?: string;
  secondClassName?: string;
  ariaLabel?: string;
  first: ReactNode;
  second: ReactNode;
}

export function SplitPane({
  storageKey,
  axis,
  defaultRatio,
  minFirstPx = 160,
  minSecondPx = 160,
  collapseBelow = 'md',
  showLine = false,
  className = '',
  firstClassName = '',
  secondClassName = '',
  ariaLabel,
  first,
  second,
}: SplitPaneProps) {
  const [ratio, setRatio] = useState<number>(() => getPersistedNumber(storageKey, defaultRatio));
  const containerRef = useRef<HTMLDivElement | null>(null);
  const ratioRef = useRef(ratio);
  ratioRef.current = ratio;

  const applyClampedCssRatio = useCallback(
    (desiredRatio: number, totalPx?: number) => {
      const el = containerRef.current;
      if (!el) return desiredRatio;
      const measured =
        totalPx ?? (axis === 'x' ? el.getBoundingClientRect().width : el.getBoundingClientRect().height);
      const effective =
        measured > 0
          ? computeClampedRatio(desiredRatio, measured, minFirstPx, minSecondPx, 12)
          : desiredRatio;
      el.style.setProperty('--split-frac', `${effective / 100}`);
      return effective;
    },
    [axis, minFirstPx, minSecondPx],
  );

  // Sync persisted ratio and observe container resizes so shrinking the window never overflows panes
  useEffect(() => {
    applyClampedCssRatio(ratio);
  }, [ratio, applyClampedCssRatio]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const size = axis === 'x' ? entry.contentRect.width : entry.contentRect.height;
      if (size > 0) {
        applyClampedCssRatio(ratioRef.current, size);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [axis, applyClampedCssRatio]);

  useEffect(() => {
    const onGlobalReset = () => {
      setRatio(defaultRatio);
      applyClampedCssRatio(defaultRatio);
    };
    window.addEventListener(RESET_EVENT_NAME, onGlobalReset);
    return () => window.removeEventListener(RESET_EVENT_NAME, onGlobalReset);
  }, [defaultRatio, applyClampedCssRatio]);

  const clampPxToRatio = useCallback(
    (nextPx: number, totalPx: number): number => {
      const available = Math.max(1, totalPx - 12);
      const desiredRatio = (nextPx / available) * 100;
      return computeClampedRatio(desiredRatio, totalPx, minFirstPx, minSecondPx, 12);
    },
    [minFirstPx, minSecondPx],
  );

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !containerRef.current) return;
    e.preventDefault();
    const el = containerRef.current;
    const rect = el.getBoundingClientRect();
    const totalPx = axis === 'x' ? rect.width : rect.height;
    const available = Math.max(1, totalPx - 12);
    const startClient = axis === 'x' ? e.clientX : e.clientY;
    const currentEffective = computeClampedRatio(ratioRef.current, totalPx, minFirstPx, minSecondPx, 12);
    const startFirstPx = (currentEffective / 100) * available;

    let latestRatio = currentEffective;
    let rafId = 0;

    setDragCursor(axis === 'x' ? 'col-resize' : 'row-resize');

    const onMove = (moveEvent: PointerEvent) => {
      const currentClient = axis === 'x' ? moveEvent.clientX : moveEvent.clientY;
      const delta = currentClient - startClient;
      latestRatio = clampPxToRatio(startFirstPx + delta, totalPx);
      if (!rafId) {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          el.style.setProperty('--split-frac', `${latestRatio / 100}`);
        });
      }
    };

    const onUp = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setDragCursor(null);
      el.style.setProperty('--split-frac', `${latestRatio / 100}`);
      setRatio(latestRatio);
      writeStoreValue(storageKey, Number(latestRatio.toFixed(2)));
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleReset = useCallback(() => {
    setRatio(defaultRatio);
    applyClampedCssRatio(defaultRatio);
    writeStoreValue(storageKey, null);
  }, [defaultRatio, storageKey, applyClampedCssRatio]);

  const handleStep = useCallback(
    (deltaPct: number) => {
      const el = containerRef.current;
      const rect = el?.getBoundingClientRect();
      const totalPx = rect ? (axis === 'x' ? rect.width : rect.height) : 1000;
      const available = Math.max(1, totalPx - 12);
      const next = clampPxToRatio(((ratioRef.current + deltaPct) / 100) * available, totalPx);
      setRatio(next);
      writeStoreValue(storageKey, Number(next.toFixed(2)));
    },
    [axis, clampPxToRatio, storageKey],
  );

  const layoutClasses =
    axis === 'x'
      ? collapseBelow === 'sm'
        ? 'flex flex-col sm:flex-row gap-3 sm:gap-0 min-w-0 max-w-full'
        : collapseBelow === 'never'
          ? 'flex flex-row gap-0 min-w-0 max-w-full'
          : 'flex flex-col md:flex-row gap-4 md:gap-0 min-w-0 max-w-full'
      : 'flex flex-col gap-0 min-h-0 min-w-0 max-w-full';

  const firstPaneClasses =
    axis === 'x'
      ? collapseBelow === 'sm'
        ? '@container w-full sm:w-[var(--split-size)] sm:shrink-0 sm:grow-0 min-w-0 min-h-0 overflow-hidden'
        : collapseBelow === 'never'
          ? '@container w-[var(--split-size)] shrink-0 grow-0 min-w-0 min-h-0 overflow-hidden'
          : '@container w-full md:w-[var(--split-size)] md:shrink-0 md:grow-0 min-w-0 min-h-0 overflow-hidden'
      : collapseBelow === 'sm'
        ? '@container w-full sm:h-[var(--split-size)] sm:shrink-0 sm:grow-0 min-h-0 min-w-0 overflow-hidden'
        : collapseBelow === 'md'
          ? '@container w-full md:h-[var(--split-size)] md:shrink-0 md:grow-0 min-h-0 min-w-0 overflow-hidden'
          : '@container w-full h-[var(--split-size)] shrink-0 grow-0 min-h-0 min-w-0 overflow-hidden';

  const secondPaneClasses =
    axis === 'x'
      ? collapseBelow === 'sm'
        ? '@container w-full sm:flex-1 min-w-0 min-h-0 overflow-hidden'
        : collapseBelow === 'never'
          ? '@container flex-1 min-w-0 min-h-0 overflow-hidden'
          : '@container w-full md:flex-1 min-w-0 min-h-0 overflow-hidden'
      : '@container flex-1 min-h-0 min-w-0 overflow-hidden';

  const handleHideClass =
    collapseBelow === 'sm'
      ? 'hidden sm:flex'
      : collapseBelow === 'md'
        ? 'hidden md:flex'
        : 'flex';

  return (
    <div
      ref={containerRef}
      style={
        {
          '--split-frac': `${ratio / 100}`,
          '--split-size': 'calc((100% - 12px) * var(--split-frac))',
        } as CSSProperties
      }
      className={`${layoutClasses} ${className}`}
    >
      <div className={`${firstPaneClasses} ${firstClassName}`}>{first}</div>
      {showLine ? (
        <div className={`${handleHideClass} relative self-stretch items-stretch shrink-0`}>
          <div
            aria-hidden="true"
            className={
              axis === 'x'
                ? 'pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-px bg-[#E6E6EB] dark:bg-[#1F1F24]'
                : 'pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-px bg-[#E6E6EB] dark:bg-[#1F1F24]'
            }
          />
          <SplitterHandle
            orientation={axis === 'x' ? 'vertical' : 'horizontal'}
            resizeKey={storageKey}
            ariaLabel={ariaLabel}
            ariaValueNow={ratio}
            onPointerDown={handlePointerDown}
            onDoubleClick={handleReset}
            onStep={handleStep}
          />
        </div>
      ) : (
        <SplitterHandle
          orientation={axis === 'x' ? 'vertical' : 'horizontal'}
          resizeKey={storageKey}
          ariaLabel={ariaLabel}
          ariaValueNow={ratio}
          className={handleHideClass}
          onPointerDown={handlePointerDown}
          onDoubleClick={handleReset}
          onStep={handleStep}
        />
      )}
      <div className={`${secondPaneClasses} ${secondClassName}`}>{second}</div>
    </div>
  );
}

interface MultiSplitColumn {
  id: string;
  content: ReactNode;
  className?: string;
}

interface MultiSplitRowProps {
  storageKey: string;
  columns: MultiSplitColumn[];
  defaultRatios: number[];
  minColumnPx?: number;
  className?: string;
}

export function MultiSplitRow({
  storageKey,
  columns,
  defaultRatios,
  minColumnPx = 170,
  className = '',
}: MultiSplitRowProps) {
  const [ratios, setRatios] = useState<number[]>(() => getPersistedArray(storageKey, defaultRatios));
  const containerRef = useRef<HTMLDivElement | null>(null);
  const ratiosRef = useRef(ratios);
  ratiosRef.current = ratios;

  const applyClampedVars = useCallback(
    (desired: number[], width?: number) => {
      const el = containerRef.current;
      if (!el) return desired;
      const w = width ?? el.getBoundingClientRect().width;
      const effective =
        w > 0
          ? clampColumnRatios(desired, w, minColumnPx, Math.max(0, columns.length - 1))
          : desired;
      effective.forEach((pct, i) => {
        el.style.setProperty(`--col-frac-${i}`, `${pct / 100}`);
      });
      return effective;
    },
    [columns.length, minColumnPx],
  );

  useEffect(() => {
    applyClampedVars(ratios);
  }, [ratios, applyClampedVars]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      if (entry.contentRect.width > 0) {
        applyClampedVars(ratiosRef.current, entry.contentRect.width);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [applyClampedVars]);

  useEffect(() => {
    const onGlobalReset = () => {
      setRatios(defaultRatios);
      applyClampedVars(defaultRatios);
    };
    window.addEventListener(RESET_EVENT_NAME, onGlobalReset);
    return () => window.removeEventListener(RESET_EVENT_NAME, onGlobalReset);
  }, [defaultRatios, applyClampedVars]);

  const startResize = (idx: number, e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !containerRef.current) return;
    e.preventDefault();
    const el = containerRef.current;
    const rectW = el.getBoundingClientRect().width;
    const totalHandlesPx = Math.max(0, columns.length - 1) * 12;
    const totalW = Math.max(1, rectW - totalHandlesPx);
    const startX = e.clientX;
    const startRatios = clampColumnRatios(
      ratiosRef.current,
      rectW,
      minColumnPx,
      Math.max(0, columns.length - 1),
    );
    const pairPct = startRatios[idx] + startRatios[idx + 1];
    const minPct = Math.min((minColumnPx / totalW) * 100, pairPct * 0.42);

    let latest = startRatios;
    let rafId = 0;

    setDragCursor('col-resize');

    const onMove = (moveEvent: PointerEvent) => {
      const deltaPct = ((moveEvent.clientX - startX) / totalW) * 100;
      const nextA = Math.min(Math.max(startRatios[idx] + deltaPct, minPct), pairPct - minPct);
      const nextB = pairPct - nextA;
      const copy = [...startRatios];
      copy[idx] = nextA;
      copy[idx + 1] = nextB;
      latest = copy;
      if (!rafId) {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          copy.forEach((pct, i) => {
            el.style.setProperty(`--col-frac-${i}`, `${pct / 100}`);
          });
        });
      }
    };

    const onUp = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setDragCursor(null);
      latest.forEach((pct, i) => {
        el.style.setProperty(`--col-frac-${i}`, `${pct / 100}`);
      });
      const rounded = latest.map((n) => Number(n.toFixed(2)));
      setRatios(rounded);
      writeStoreValue(storageKey, rounded);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const resetAll = () => {
    setRatios(defaultRatios);
    applyClampedVars(defaultRatios);
    writeStoreValue(storageKey, null);
  };

  const cssVars: Record<string, string> = {};
  ratios.forEach((pct, i) => {
    cssVars[`--col-frac-${i}`] = `${pct / 100}`;
  });

  const totalHandlesPx = Math.max(0, columns.length - 1) * 12;

  return (
    <div
      ref={containerRef}
      style={cssVars as CSSProperties}
      className={`@container flex flex-col @[320px]:flex-row divide-y @[320px]:divide-y-0 min-w-0 max-w-full overflow-hidden ${className}`}
    >
      {columns.map((col, i) => (
        <Fragment key={col.id}>
          <div
            style={
              {
                '--col-basis': `calc((100% - ${totalHandlesPx}px) * var(--col-frac-${i}))`,
              } as CSSProperties
            }
            className={`@container w-full @[320px]:w-[var(--col-basis)] @[320px]:shrink-0 @[320px]:grow-0 min-w-0 min-h-0 overflow-hidden ${col.className ?? ''}`}
          >
            {col.content}
          </div>
          {i < columns.length - 1 && (
            <div className="hidden @[320px]:flex relative self-stretch items-stretch shrink-0">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-px bg-[#E6E6EB] dark:bg-[#1F1F24]"
              />
              <SplitterHandle
                orientation="vertical"
                resizeKey={`${storageKey}.${i}`}
                ariaValueNow={ratios[i]}
                onPointerDown={(e) => startResize(i, e)}
                onDoubleClick={resetAll}
                onStep={(delta) => {
                  const copy = [...ratiosRef.current];
                  const pairPct = copy[i] + copy[i + 1];
                  const nextA = Math.min(Math.max(copy[i] + delta, 15), pairPct - 15);
                  copy[i] = nextA;
                  copy[i + 1] = pairPct - nextA;
                  setRatios(copy);
                  writeStoreValue(storageKey, copy);
                }}
              />
            </div>
          )}
        </Fragment>
      ))}
    </div>
  );
}

interface ResizableHeightBoxProps {
  storageKey: string;
  defaultHeightPx: number;
  minHeightPx: number;
  maxHeightPx: number;
  collapseBelow?: 'sm' | 'md' | 'never';
  className?: string;
  children: ReactNode;
}

export function ResizableHeightBox({
  storageKey,
  defaultHeightPx,
  minHeightPx,
  maxHeightPx,
  collapseBelow = 'md',
  className = '',
  children,
}: ResizableHeightBoxProps) {
  const [heightPx, setHeightPx] = useState<number>(() =>
    getPersistedNumber(storageKey, defaultHeightPx),
  );
  const boxRef = useRef<HTMLDivElement | null>(null);
  const heightRef = useRef(heightPx);
  heightRef.current = heightPx;

  useEffect(() => {
    const safeH = Math.min(maxHeightPx, Math.max(minHeightPx, heightPx));
    if (boxRef.current) {
      boxRef.current.style.setProperty('--box-h', `${safeH}px`);
    }
  }, [heightPx, minHeightPx, maxHeightPx]);

  useEffect(() => {
    const onGlobalReset = () => {
      setHeightPx(defaultHeightPx);
      if (boxRef.current) {
        boxRef.current.style.setProperty('--box-h', `${defaultHeightPx}px`);
      }
    };
    window.addEventListener(RESET_EVENT_NAME, onGlobalReset);
    return () => window.removeEventListener(RESET_EVENT_NAME, onGlobalReset);
  }, [defaultHeightPx]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !boxRef.current) return;
    e.preventDefault();
    const el = boxRef.current;
    const startY = e.clientY;
    const startH = el.getBoundingClientRect().height || heightRef.current;
    let latest = startH;
    let rafId = 0;

    setDragCursor('row-resize');

    const onMove = (moveEvent: PointerEvent) => {
      latest = Math.min(maxHeightPx, Math.max(minHeightPx, startH + (moveEvent.clientY - startY)));
      if (!rafId) {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          el.style.setProperty('--box-h', `${latest}px`);
        });
      }
    };

    const onUp = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setDragCursor(null);
      const finalH = Math.round(latest);
      el.style.setProperty('--box-h', `${finalH}px`);
      setHeightPx(finalH);
      writeStoreValue(storageKey, finalH);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleReset = () => {
    setHeightPx(defaultHeightPx);
    if (boxRef.current) {
      boxRef.current.style.setProperty('--box-h', `${defaultHeightPx}px`);
    }
    writeStoreValue(storageKey, null);
  };

  const heightClass =
    collapseBelow === 'sm'
      ? 'sm:h-[var(--box-h)]'
      : collapseBelow === 'never'
        ? 'h-[var(--box-h)]'
        : 'md:h-[var(--box-h)]';

  const handleHideClass =
    collapseBelow === 'sm'
      ? 'hidden sm:flex'
      : collapseBelow === 'never'
        ? 'flex'
        : 'hidden md:flex';

  return (
    <div className="flex flex-col min-w-0 max-w-full">
      <div
        ref={boxRef}
        style={{ '--box-h': `${Math.min(maxHeightPx, Math.max(minHeightPx, heightPx))}px` } as CSSProperties}
        className={`min-w-0 min-h-0 max-w-full overflow-hidden ${heightClass} ${className}`}
      >
        {children}
      </div>
      <SplitterHandle
        orientation="horizontal"
        resizeKey={storageKey}
        ariaLabel="Resize section height. Double-click to reset."
        ariaValueNow={heightPx}
        ariaValueMin={minHeightPx}
        ariaValueMax={maxHeightPx}
        className={`${handleHideClass} pt-1`}
        onPointerDown={handlePointerDown}
        onDoubleClick={handleReset}
        onStep={(delta) => {
          const next = Math.min(maxHeightPx, Math.max(minHeightPx, heightRef.current + delta * 12));
          setHeightPx(next);
          writeStoreValue(storageKey, next);
        }}
      />
    </div>
  );
}

interface EdgeResizeHandleProps {
  storageKey: string;
  edge: 'left' | 'right';
  defaultWidthPx: number;
  minWidthPx: number;
  maxWidthPx: number;
  targetRef?: RefObject<HTMLElement | null>;
  cssVar?: string;
  onWidthChange?: (widthPx: number) => void;
  className?: string;
}

export function EdgeResizeHandle({
  storageKey,
  edge,
  defaultWidthPx,
  minWidthPx,
  maxWidthPx,
  targetRef,
  cssVar = '--panel-w',
  onWidthChange,
  className = '',
}: EdgeResizeHandleProps) {
  const widthRef = useRef(getPersistedNumber(storageKey, defaultWidthPx));

  const getViewportSafeMax = useCallback(() => {
    if (typeof window === 'undefined') return maxWidthPx;
    return Math.max(minWidthPx, Math.min(maxWidthPx, Math.round(window.innerWidth * 0.85)));
  }, [maxWidthPx, minWidthPx]);

  const applyWidth = useCallback(
    (w: number) => {
      const clamped = Math.round(Math.min(getViewportSafeMax(), Math.max(minWidthPx, w)));
      widthRef.current = clamped;
      if (targetRef?.current) {
        targetRef.current.style.setProperty(cssVar, `${clamped}px`);
      }
      onWidthChange?.(clamped);
    },
    [targetRef, cssVar, onWidthChange, getViewportSafeMax, minWidthPx],
  );

  useEffect(() => {
    applyWidth(widthRef.current);
  }, [applyWidth]);

  useEffect(() => {
    const onResize = () => applyWidth(widthRef.current);
    const onGlobalReset = () => applyWidth(defaultWidthPx);
    window.addEventListener('resize', onResize);
    window.addEventListener(RESET_EVENT_NAME, onGlobalReset);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener(RESET_EVENT_NAME, onGlobalReset);
    };
  }, [applyWidth, defaultWidthPx]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = widthRef.current;
    let latest = startW;
    let rafId = 0;

    setDragCursor('col-resize');

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const raw = edge === 'right' ? startW + dx : startW - dx;
      latest = Math.round(Math.min(getViewportSafeMax(), Math.max(minWidthPx, raw)));
      if (!rafId) {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          applyWidth(latest);
        });
      }
    };

    const onUp = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setDragCursor(null);
      applyWidth(latest);
      writeStoreValue(storageKey, latest);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleReset = () => {
    applyWidth(defaultWidthPx);
    writeStoreValue(storageKey, null);
  };

  return (
    <SplitterHandle
      orientation="vertical"
      resizeKey={storageKey}
      ariaLabel="Resize panel width. Double-click to reset."
      ariaValueNow={widthRef.current}
      ariaValueMin={minWidthPx}
      ariaValueMax={maxWidthPx}
      className={className}
      onPointerDown={handlePointerDown}
      onDoubleClick={handleReset}
      onStep={(delta) => {
        const next = Math.min(getViewportSafeMax(), Math.max(minWidthPx, widthRef.current + delta * 12));
        applyWidth(next);
        writeStoreValue(storageKey, next);
      }}
    />
  );
}
