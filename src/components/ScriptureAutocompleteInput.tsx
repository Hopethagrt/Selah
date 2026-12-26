import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { bibleClient } from '../utils/bibleClient';
import {
  analyzeScriptureInput,
  buildResolvedScriptureCommit,
  commitBookSpacebar,
  commitChapterSpacebar,
  formatBookAdvanceValue,
  formatChapterAdvanceValue,
  type ResolvedScriptureCommit,
  type ScriptureAutocompleteSuggestion,
} from '../utils/scriptureAutocomplete';
import type { BibleVerseRecord } from '../types';

const chapterCache = new Map<string, BibleVerseRecord[]>();
const inflightChapterLoads = new Map<string, Promise<BibleVerseRecord[]>>();

function getChapterCacheKey(translationCode: string, bookNumber: number, chapter: number) {
  return `${translationCode.toUpperCase()}|${bookNumber}|${chapter}`;
}

async function fetchChapterCached(
  translationCode: string,
  bookNumber: number,
  chapter: number,
): Promise<BibleVerseRecord[]> {
  if (!translationCode) return [];
  const key = getChapterCacheKey(translationCode, bookNumber, chapter);
  const hit = chapterCache.get(key);
  if (hit) return hit;

  const existing = inflightChapterLoads.get(key);
  if (existing) return existing;

  const promise = bibleClient
    .getChapter(translationCode, bookNumber, chapter)
    .then((rows) => {
      if (chapterCache.size > 160) {
        const oldest = chapterCache.keys().next().value;
        if (oldest !== undefined) chapterCache.delete(oldest);
      }
      chapterCache.set(key, rows);
      inflightChapterLoads.delete(key);
      return rows;
    })
    .catch(() => {
      inflightChapterLoads.delete(key);
      return [];
    });

  inflightChapterLoads.set(key, promise);
  return promise;
}

export interface ScriptureAutocompleteInputProps {
  value: string;
  onChange: (next: string) => void;
  onCommitScripture: (commit: ResolvedScriptureCommit) => void;
  onSubmitPhrase?: (raw: string) => void;
  translationCode: string;
  versesPerSlide?: number;
  includeTranslation?: boolean;
  showVerseNumbers?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  autoFocus?: boolean;
  onEscapeWhenClosed?: () => void;
  wrapperClassName?: string;
  inputClassName?: string;
  /** Padding classes shared between ghost overlay and input so ghost text aligns pixel-perfectly. */
  paddingClassName?: string;
  textClassName?: string;
  leadingIcon?: ReactNode;
  dropdownAlign?: 'left' | 'right';
}

export function ScriptureAutocompleteInput({
  value,
  onChange,
  onCommitScripture,
  onSubmitPhrase,
  translationCode,
  versesPerSlide = 2,
  includeTranslation = true,
  showVerseNumbers = true,
  placeholder = 'Ref or search...',
  ariaLabel = 'Scripture reference autocomplete or search',
  inputRef: externalInputRef,
  autoFocus = false,
  onEscapeWhenClosed,
  wrapperClassName = 'relative flex-1 min-w-0',
  inputClassName = 'w-full rounded-md border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-[#111114] dark:text-[#F4F4F6] placeholder-[#6B6B76] dark:placeholder-[#787882] focus:outline-none focus:ring-1 focus:ring-[#141417] dark:focus:ring-[#B5E635]',
  paddingClassName = 'px-2.5 py-1.5',
  textClassName = 'text-xs',
  leadingIcon,
  dropdownAlign = 'left',
}: ScriptureAutocompleteInputProps) {
  const internalRef = useRef<HTMLInputElement | null>(null);
  const inputRef = externalInputRef ?? internalRef;
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<number, HTMLButtonElement | null>>(new Map());

  const [focused, setFocused] = useState(false);
  const [dropdownDismissed, setDropdownDismissed] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [didNavigateManually, setDidNavigateManually] = useState(false);
  const [chapterVerses, setChapterVerses] = useState<BibleVerseRecord[]>([]);
  const [loadedChapterKey, setLoadedChapterKey] = useState<string>('');
  const [committing, setCommitting] = useState(false);
  const [dropdownPos, setDropdownPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  // First pass without chapterVerses so we know which book/chapter to load
  const prelim = useMemo(() => analyzeScriptureInput(value), [value]);

  const targetChapterKey =
    prelim.book && prelim.chapter !== null && translationCode
      ? getChapterCacheKey(translationCode, prelim.book.bookNumber, prelim.chapter)
      : '';

  useEffect(() => {
    if (!targetChapterKey || !prelim.book || prelim.chapter === null || !translationCode) {
      return;
    }
    const cached = chapterCache.get(targetChapterKey);
    if (cached) {
      setChapterVerses(cached);
      setLoadedChapterKey(targetChapterKey);
      return;
    }
    let active = true;
    fetchChapterCached(translationCode, prelim.book.bookNumber, prelim.chapter).then((rows) => {
      if (!active) return;
      setChapterVerses(rows);
      setLoadedChapterKey(targetChapterKey);
    });
    return () => {
      active = false;
    };
  }, [targetChapterKey, prelim.book, prelim.chapter, translationCode]);

  const activeChapterVerses =
    targetChapterKey && loadedChapterKey === targetChapterKey ? chapterVerses : undefined;

  const analysis = useMemo(
    () => analyzeScriptureInput(value, { chapterVerses: activeChapterVerses }),
    [value, activeChapterVerses],
  );

  // Reset highlighted index whenever input value changes
  useEffect(() => {
    setActiveIndex(0);
    setDidNavigateManually(false);
    setDropdownDismissed(false);
  }, [value]);

  const showDropdown =
    focused &&
    !dropdownDismissed &&
    analysis.stage !== 'phrase' &&
    analysis.suggestions.length > 0;

  const updateDropdownPos = useCallback(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const desiredWidth = Math.min(Math.max(rect.width, 260), vw - 16);
    const spaceBelow = vh - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const openUp = spaceBelow < 180 && spaceAbove > spaceBelow;

    let left = dropdownAlign === 'right' ? rect.right - desiredWidth : rect.left;
    if (left + desiredWidth > vw - 8) left = vw - 8 - desiredWidth;
    if (left < 8) left = 8;

    if (openUp) {
      setDropdownPos({
        bottom: vh - rect.top + 4,
        left,
        width: desiredWidth,
        maxHeight: Math.max(120, Math.min(260, spaceAbove - 8)),
      });
    } else {
      setDropdownPos({
        top: rect.bottom + 4,
        left,
        width: desiredWidth,
        maxHeight: Math.max(120, Math.min(260, spaceBelow - 8)),
      });
    }
  }, [dropdownAlign]);

  useLayoutEffect(() => {
    if (!showDropdown) return;
    updateDropdownPos();
  }, [showDropdown, analysis.suggestions.length, value, updateDropdownPos]);

  useEffect(() => {
    if (!showDropdown) return;
    const onScrollOrResize = () => updateDropdownPos();
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [showDropdown, updateDropdownPos]);

  // Keep active row scrolled into view when navigating with arrow keys
  useEffect(() => {
    if (!showDropdown) return;
    const row = rowRefs.current.get(activeIndex);
    row?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, showDropdown]);

  const commitRefSelection = useCallback(
    async (options: {
      bookNumber: number;
      book: NonNullable<typeof analysis.book>;
      chapter: number;
      startVerse?: number | null;
      endVerse?: number | null;
    }) => {
      if (committing) return;
      setCommitting(true);
      try {
        const rows = await fetchChapterCached(
          translationCode,
          options.bookNumber,
          options.chapter,
        );
        const built = buildResolvedScriptureCommit({
          book: options.book,
          chapter: options.chapter,
          chapterVerses: rows,
          startVerse: options.startVerse,
          endVerse: options.endVerse,
          translationCode,
          versesPerSlide,
          includeTranslation,
          showVerseNumbers,
        });
        if (!built) {
          onSubmitPhrase?.(value.trim());
          return;
        }
        setDropdownDismissed(true);
        onCommitScripture(built);
      } finally {
        setCommitting(false);
      }
    },
    [
      committing,
      translationCode,
      versesPerSlide,
      includeTranslation,
      showVerseNumbers,
      onCommitScripture,
      onSubmitPhrase,
      value,
    ],
  );

  const applySuggestion = useCallback(
    (item: ScriptureAutocompleteSuggestion, commitImmediately = false) => {
      if (item.kind === 'book') {
        const next = formatBookAdvanceValue(item.book);
        onChange(next);
        setDidNavigateManually(false);
        setActiveIndex(0);
        inputRef.current?.focus();
        return;
      }
      if (item.kind === 'chapter' && typeof item.chapter === 'number') {
        const next = formatChapterAdvanceValue(item.book, item.chapter);
        onChange(next);
        setDidNavigateManually(false);
        setActiveIndex(0);
        inputRef.current?.focus();
        return;
      }
      if (item.kind === 'verse' && typeof item.chapter === 'number' && item.verse) {
        const next = `${item.book.name} ${item.chapter}:${item.verse.verseNumber}`;
        onChange(next);
        if (commitImmediately) {
          void commitRefSelection({
            bookNumber: item.book.bookNumber,
            book: item.book,
            chapter: item.chapter,
            startVerse: item.verse.verseNumber,
            endVerse: item.verse.verseNumber,
          });
        } else {
          inputRef.current?.focus();
        }
      }
    },
    [onChange, inputRef, commitRefSelection],
  );

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const suggestions = analysis.suggestions;
    const clampedIdx =
      suggestions.length > 0 ? Math.min(Math.max(0, activeIndex), suggestions.length - 1) : 0;
    const activeItem = suggestions[clampedIdx];

    if (e.key === 'ArrowDown' && showDropdown) {
      e.preventDefault();
      e.stopPropagation();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
      setDidNavigateManually(true);
      return;
    }

    if (e.key === 'ArrowUp' && showDropdown) {
      e.preventDefault();
      e.stopPropagation();
      setActiveIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
      setDidNavigateManually(true);
      return;
    }

    if (e.key === 'Escape') {
      if (showDropdown) {
        e.preventDefault();
        e.stopPropagation();
        setDropdownDismissed(true);
        return;
      }
      if (onEscapeWhenClosed) {
        e.preventDefault();
        e.stopPropagation();
        onEscapeWhenClosed();
      }
      return;
    }

    if (e.key === 'Backspace') {
      const el = e.currentTarget;
      const atEnd =
        el.selectionStart === value.length && el.selectionEnd === value.length;
      if (atEnd && value.endsWith(':') && analysis.stage === 'verse') {
        e.preventDefault();
        e.stopPropagation();
        onChange(value.slice(0, -1));
        return;
      }
    }

    if (e.key === 'Tab' && showDropdown && activeItem) {
      e.preventDefault();
      e.stopPropagation();
      applySuggestion(activeItem, false);
      return;
    }

    if (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const el = e.currentTarget;
      const caretAtEnd =
        el.selectionStart === value.length && el.selectionEnd === value.length;

      if (caretAtEnd && analysis.stage === 'book') {
        const chosenBook =
          didNavigateManually && activeItem?.kind === 'book'
            ? activeItem.book
            : analysis.book;
        const nextVal = commitBookSpacebar(analysis, chosenBook, didNavigateManually);
        if (nextVal !== null) {
          e.preventDefault();
          e.stopPropagation();
          onChange(nextVal);
          return;
        }
      }

      if (caretAtEnd && analysis.stage === 'chapter') {
        const chosenChapter =
          didNavigateManually && activeItem?.kind === 'chapter'
            ? activeItem.chapter
            : null;
        const nextVal = commitChapterSpacebar(analysis, chosenChapter);
        if (nextVal !== null) {
          e.preventDefault();
          e.stopPropagation();
          onChange(nextVal);
          return;
        }
      }
      // Always stop Space from bubbling to global "next slide" shortcut while typing
      e.stopPropagation();
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (!value.trim()) return;

      if (analysis.stage === 'verse' && analysis.book && analysis.chapter !== null) {
        e.preventDefault();
        e.stopPropagation();
        const highlightedVerse =
          didNavigateManually && activeItem?.kind === 'verse' && activeItem.verse
            ? activeItem.verse.verseNumber
            : null;
        const startVerse = highlightedVerse ?? analysis.startVerse ?? 1;
        const endVerse =
          highlightedVerse !== null
            ? highlightedVerse
            : analysis.hasRangeDash && analysis.endVerse === null
              ? startVerse
              : analysis.endVerse ?? startVerse;
        void commitRefSelection({
          bookNumber: analysis.book.bookNumber,
          book: analysis.book,
          chapter: analysis.chapter,
          startVerse,
          endVerse,
        });
        return;
      }

      if (analysis.stage === 'chapter' && analysis.book) {
        e.preventDefault();
        e.stopPropagation();
        const chapter =
          didNavigateManually && activeItem?.kind === 'chapter' && activeItem.chapter
            ? activeItem.chapter
            : analysis.chapter ?? 1;
        void commitRefSelection({
          bookNumber: analysis.book.bookNumber,
          book: analysis.book,
          chapter,
          startVerse: null,
          endVerse: null,
        });
        return;
      }

      if (analysis.stage === 'book' && analysis.book) {
        const targetBook =
          didNavigateManually && activeItem?.kind === 'book'
            ? activeItem.book
            : analysis.book;
        // Commit directly only when exact book name/alias or user manually selected from dropdown
        const lowerTrim = value.trim().toLowerCase();
        const isExact =
          targetBook.name.toLowerCase() === lowerTrim ||
          targetBook.aliases.some((a) => a.toLowerCase() === lowerTrim);
        if (didNavigateManually || isExact) {
          e.preventDefault();
          e.stopPropagation();
          void commitRefSelection({
            bookNumber: targetBook.bookNumber,
            book: targetBook,
            chapter: 1,
            startVerse: null,
            endVerse: null,
          });
          return;
        }
        // Otherwise let Space/Enter finish ambiguous phrase or match the top book
        if (analysis.suggestions.length === 1) {
          e.preventDefault();
          e.stopPropagation();
          void commitRefSelection({
            bookNumber: targetBook.bookNumber,
            book: targetBook,
            chapter: 1,
            startVerse: null,
            endVerse: null,
          });
          return;
        }
      }

      // Phrase stage falls through to form submit (or explicit onSubmitPhrase)
      if (onSubmitPhrase) {
        e.preventDefault();
        e.stopPropagation();
        setDropdownDismissed(true);
        onSubmitPhrase(value.trim());
      }
    }
  };

  const ghostSuffix = focused && analysis.stage !== 'phrase' ? analysis.ghostSuffix : '';
  const ghostLabel = focused && analysis.stage !== 'phrase' ? analysis.ghostLabel : '';

  const showGhostOverlay = Boolean(value && (ghostSuffix || ghostLabel));

  const stageHint =
    analysis.stage === 'book'
      ? 'Space: book'
      : analysis.stage === 'chapter'
        ? 'Space: verse'
        : 'Enter: live';

  const dropdownNode =
    showDropdown && dropdownPos && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={dropdownRef}
            role="listbox"
            aria-label="Scripture suggestions"
            style={{
              position: 'fixed',
              top: dropdownPos.top,
              bottom: dropdownPos.bottom,
              left: dropdownPos.left,
              width: dropdownPos.width,
              maxHeight: dropdownPos.maxHeight,
              zIndex: 90,
            }}
            onMouseDown={(e) => {
              // Keep focus inside the input so blur doesn't tear down the dropdown before click fires
              e.preventDefault();
            }}
            className="flex flex-col rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white/95 dark:bg-[#141418]/95 backdrop-blur-md shadow-sm overflow-hidden"
          >
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-[#EFEFF4] dark:divide-[#1F1F24]">
              {analysis.suggestions.map((item, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={item.key}
                    ref={(el) => {
                      if (el) rowRefs.current.set(idx, el);
                      else rowRefs.current.delete(idx);
                    }}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onClick={() => applySuggestion(item, item.kind === 'verse')}
                    onMouseEnter={() => setActiveIndex(idx)}
                    className={`w-full text-left px-2.5 py-1.5 flex items-baseline gap-2 transition-colors ${
                      isActive
                        ? 'bg-[#ECFCCB]/75 dark:bg-[#B5E635]/15 text-[#111114] dark:text-[#F4F4F6]'
                        : 'text-[#111114] dark:text-[#E4E4E8] hover:bg-[#F4F4F7] dark:hover:bg-[#1C1C22]'
                    }`}
                  >
                    {item.kind === 'book' && (
                      <>
                        <span className="text-xs font-medium truncate">{item.label}</span>
                        {item.meta && (
                          <span className="text-[10px] font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94] ml-auto shrink-0">
                            · {item.meta}
                          </span>
                        )}
                      </>
                    )}
                    {item.kind === 'chapter' && (
                      <>
                        <span className="text-xs font-mono-tabular font-semibold shrink-0">
                          {item.label}
                        </span>
                        {item.meta && (
                          <span className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94] truncate">
                            {item.meta}
                          </span>
                        )}
                      </>
                    )}
                    {item.kind === 'verse' && (
                      <>
                        <span className="text-[11px] font-mono-tabular font-semibold text-[#4D7C0F] dark:text-[#B5E635] shrink-0 w-6 text-right">
                          {item.label}
                        </span>
                        <span className="text-[11px] text-[#3F3F46] dark:text-[#C8C8D0] truncate">
                          {item.meta}
                        </span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="px-2.5 py-1 border-t border-[#EFEFF4] dark:border-[#1F1F24] bg-[#F7F7FA]/80 dark:bg-[#0F0F12]/90 flex items-center justify-between text-[10px] text-[#6B6B76] dark:text-[#8B8B94] shrink-0">
              <span>{stageHint}</span>
              <span>↑↓ · Enter · Esc</span>
            </div>
          </div>,
          document.body,
        )
      : null;

  const wrapperBgClass = inputClassName.includes('bg-')
    ? inputClassName
        .split(/\s+/)
        .filter((cls) => cls.startsWith('bg-') || cls.startsWith('dark:bg-') || cls.startsWith('rounded'))
        .join(' ')
    : 'rounded-md bg-[#F7F7FA] dark:bg-[#0F0F12]';

  const inputClassWithoutBg = inputClassName
    .split(/\s+/)
    .filter((cls) => !cls.startsWith('bg-') && !cls.startsWith('dark:bg-'))
    .join(' ');

  return (
    <div ref={wrapperRef} className={wrapperClassName}>
      {leadingIcon}
      <div className={`relative w-full min-w-0 ${wrapperBgClass}`}>
        {showGhostOverlay && (
          <div
            aria-hidden="true"
            className={`pointer-events-none select-none absolute inset-0 overflow-hidden whitespace-pre border border-transparent ${paddingClassName} ${textClassName} font-normal leading-normal`}
          >
            <span className="invisible">{value}</span>
            {ghostSuffix && (
              <span className="text-[#6B6B76]/55 dark:text-[#787882]/65">{ghostSuffix}</span>
            )}
            {ghostLabel && (
              <span
                className={
                  analysis.isOutOfRange
                    ? 'text-amber-600/80 dark:text-amber-400/80'
                    : 'text-[#6B6B76]/55 dark:text-[#787882]/65'
                }
              >
                {ghostLabel}
              </span>
            )}
          </div>
        )}
        <input
          ref={inputRef}
          type="text"
          autoFocus={autoFocus}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          role="combobox"
          aria-expanded={showDropdown}
          aria-autocomplete="both"
          aria-label={ariaLabel}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => {
            setFocused(true);
            setDropdownDismissed(false);
          }}
          onBlur={() => {
            setFocused(false);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={`relative z-[1] bg-transparent ${paddingClassName} ${textClassName} leading-normal ${inputClassWithoutBg}`}
        />
      </div>
      {dropdownNode}
    </div>
  );
}
