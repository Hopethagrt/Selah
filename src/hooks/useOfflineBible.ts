import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BIBLE_BOOKS,
  buildScriptureSlides,
  getBookByNumber,
  parseScriptureReference,
} from '../data/bibleCanon';
import type {
  BibleBookmarkRecord,
  BibleHighlightColor,
  BibleHighlightRecord,
  BibleSearchHit,
  BibleTestamentId,
  BibleUserPrefs,
  BibleVerseRecord,
  InstalledBibleTranslation,
  SlideItem,
} from '../types';
import { bibleClient } from '../utils/bibleClient';
import { parseBibleFileContent } from '../utils/bibleParsers';

const PREFS_STORAGE_KEY = 'selahcue_bible_prefs_v1';

const DEFAULT_PREFS: BibleUserPrefs = {
  preferredTranslation: 'KJV',
  lastBookNumber: 43, // John
  lastChapterNumber: 3,
  fontSizePx: 15,
  showVerseNumbers: true,
  includeTranslationInSlide: true,
  versesPerSlide: 2,
};

function loadSavedPrefs(): BibleUserPrefs {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<BibleUserPrefs>;
    const bookNum =
      typeof parsed.lastBookNumber === 'number' &&
      parsed.lastBookNumber >= 1 &&
      parsed.lastBookNumber <= 66
        ? parsed.lastBookNumber
        : DEFAULT_PREFS.lastBookNumber;
    const bookMeta = getBookByNumber(bookNum);
    const maxCh = bookMeta?.chaptersCount ?? 1;
    const chNum =
      typeof parsed.lastChapterNumber === 'number' &&
      parsed.lastChapterNumber >= 1 &&
      parsed.lastChapterNumber <= maxCh
        ? parsed.lastChapterNumber
        : 1;

    return {
      preferredTranslation:
        typeof parsed.preferredTranslation === 'string' && parsed.preferredTranslation.trim()
          ? parsed.preferredTranslation.toUpperCase()
          : DEFAULT_PREFS.preferredTranslation,
      lastBookNumber: bookNum,
      lastChapterNumber: chNum,
      fontSizePx:
        typeof parsed.fontSizePx === 'number'
          ? Math.min(24, Math.max(12, parsed.fontSizePx))
          : DEFAULT_PREFS.fontSizePx,
      showVerseNumbers:
        typeof parsed.showVerseNumbers === 'boolean'
          ? parsed.showVerseNumbers
          : DEFAULT_PREFS.showVerseNumbers,
      includeTranslationInSlide:
        typeof parsed.includeTranslationInSlide === 'boolean'
          ? parsed.includeTranslationInSlide
          : DEFAULT_PREFS.includeTranslationInSlide,
      versesPerSlide:
        parsed.versesPerSlide === 1 ||
        parsed.versesPerSlide === 2 ||
        parsed.versesPerSlide === 3 ||
        parsed.versesPerSlide === 4
          ? parsed.versesPerSlide
          : DEFAULT_PREFS.versesPerSlide,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function useOfflineBible() {
  const [prefs, setPrefs] = useState<BibleUserPrefs>(loadSavedPrefs);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [translations, setTranslations] = useState<InstalledBibleTranslation[]>([]);
  const [chapterVerses, setChapterVerses] = useState<BibleVerseRecord[]>([]);
  const [bookmarks, setBookmarks] = useState<BibleBookmarkRecord[]>([]);
  const [highlights, setHighlights] = useState<BibleHighlightRecord[]>([]);

  const [selectedVerses, setSelectedVerses] = useState<number[]>([16]);
  const [lastSelectedAnchor, setLastSelectedAnchor] = useState<number | null>(16);
  const [verseStepNonce, setVerseStepNonce] = useState(0);
  const [lastSteppedEvent, setLastSteppedEvent] = useState<{
    nonce: number;
    title: string;
    slide: SlideItem;
    slides: SlideItem[];
  } | null>(null);
  const stepNonceRef = useRef(0);
  const pendingVerseFocusRef = useRef<'first' | 'last' | null>(null);
  const pendingStepNotifyRef = useRef(false);
  const chapterVersesRef = useRef<BibleVerseRecord[]>([]);
  chapterVersesRef.current = chapterVerses;
  const selectedVersesRef = useRef<number[]>(selectedVerses);
  selectedVersesRef.current = selectedVerses;
  const lastSelectedAnchorRef = useRef<number | null>(lastSelectedAnchor);
  lastSelectedAnchorRef.current = lastSelectedAnchor;
  const prefsRef = useRef<BibleUserPrefs>(prefs);
  prefsRef.current = prefs;

  const [searchQuery, setSearchQuery] = useState('');
  const [searchScope, setSearchScope] = useState<'ALL' | BibleTestamentId | 'BOOK'>('ALL');
  const [searchResults, setSearchResults] = useState<BibleSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  // Persist user preferences locally on every update
  useEffect(() => {
    try {
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore quota errors
    }
  }, [prefs]);

  const updatePrefs = useCallback((patch: Partial<BibleUserPrefs>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  // Initialize SQLite WASM worker once on mount
  useEffect(() => {
    let active = true;
    bibleClient
      .init()
      .then((res) => {
        if (!active) return;
        setTranslations(res.translations);
        setBookmarks(res.annotations.bookmarks);
        setHighlights(res.annotations.highlights);

        // Ensure active translation matches an installed translation
        const hasPref = res.translations.some(
          (t) => t.code === prefs.preferredTranslation,
        );
        if (!hasPref && res.translations.length > 0) {
          const fallback =
            res.translations.find((t) => t.isDefault)?.code ?? res.translations[0].code;
          setPrefs((p) => ({ ...p, preferredTranslation: fallback }));
        }
        setReady(true);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to initialize offline Bible database.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load verses whenever translation, book, or chapter changes
  useEffect(() => {
    if (!ready || translations.length === 0) return;
    let active = true;
    const activeCode = translations.some((t) => t.code === prefs.preferredTranslation)
      ? prefs.preferredTranslation
      : translations[0].code;

    bibleClient
      .getChapter(activeCode, prefs.lastBookNumber, prefs.lastChapterNumber)
      .then((rows) => {
        if (!active) return;
        chapterVersesRef.current = rows;
        setChapterVerses(rows);
        const focusTarget = pendingVerseFocusRef.current;
        pendingVerseFocusRef.current = null;
        let focusedVerse: BibleVerseRecord | null = null;
        if (focusTarget === 'last' && rows.length > 0) {
          focusedVerse = rows[rows.length - 1];
          selectedVersesRef.current = [focusedVerse.verseNumber];
          lastSelectedAnchorRef.current = focusedVerse.verseNumber;
          setSelectedVerses([focusedVerse.verseNumber]);
          setLastSelectedAnchor(focusedVerse.verseNumber);
        } else if (focusTarget === 'first' && rows.length > 0) {
          focusedVerse = rows[0];
          selectedVersesRef.current = [focusedVerse.verseNumber];
          lastSelectedAnchorRef.current = focusedVerse.verseNumber;
          setSelectedVerses([focusedVerse.verseNumber]);
          setLastSelectedAnchor(focusedVerse.verseNumber);
        } else {
          // Clamp selected verses to available verses in chapter
          setSelectedVerses((prev) => {
            const valid = prev.filter((vn) => rows.some((r) => r.verseNumber === vn));
            const next = valid.length > 0 ? valid : rows[0] ? [rows[0].verseNumber] : [];
            selectedVersesRef.current = next;
            if (next.length > 0 && (lastSelectedAnchorRef.current === null || !rows.some((r) => r.verseNumber === lastSelectedAnchorRef.current))) {
              lastSelectedAnchorRef.current = next[0];
              setLastSelectedAnchor(next[0]);
            }
            return next;
          });
        }
        if (pendingStepNotifyRef.current && rows.length > 0) {
          pendingStepNotifyRef.current = false;
          const targetVerse = focusedVerse ?? rows[0];
          const bookMeta = getBookByNumber(prefs.lastBookNumber) ?? BIBLE_BOOKS[0];
          const built = buildScriptureSlides({
            book: bookMeta,
            chapterNumber: prefs.lastChapterNumber,
            verses: [targetVerse],
            translationCode: activeCode,
            versesPerSlide: 1,
            includeTranslation: prefsRef.current.includeTranslationInSlide,
            showVerseNumbers: prefsRef.current.showVerseNumbers,
          });
          const nextNonce = stepNonceRef.current + 1;
          stepNonceRef.current = nextNonce;
          setVerseStepNonce(nextNonce);
          if (built.slides[0]) {
            setLastSteppedEvent({
              nonce: nextNonce,
              title: built.title,
              slide: built.slides[0],
              slides: built.slides,
            });
          }
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load chapter.');
      });

    return () => {
      active = false;
    };
  }, [ready, translations, prefs.preferredTranslation, prefs.lastBookNumber, prefs.lastChapterNumber]);

  const activeBook = useMemo(
    () => getBookByNumber(prefs.lastBookNumber) ?? BIBLE_BOOKS[0],
    [prefs.lastBookNumber],
  );

  const activeTranslation = useMemo(
    () =>
      translations.find((t) => t.code === prefs.preferredTranslation) ??
      translations[0] ??
      null,
    [translations, prefs.preferredTranslation],
  );

  const navigateTo = useCallback(
    (bookNumber: number, chapterNumber = 1, focusVerses?: number[]) => {
      const book = getBookByNumber(bookNumber) ?? BIBLE_BOOKS[0];
      const clampedChapter = Math.min(Math.max(1, chapterNumber), book.chaptersCount);
      setPrefs((prev) => ({
        ...prev,
        lastBookNumber: book.bookNumber,
        lastChapterNumber: clampedChapter,
      }));
      if (focusVerses && focusVerses.length > 0) {
        setSelectedVerses(focusVerses);
        setLastSelectedAnchor(focusVerses[0]);
      } else {
        setSelectedVerses([1]);
        setLastSelectedAnchor(1);
      }
    },
    [],
  );

  const prevChapter = useCallback(() => {
    if (prefs.lastChapterNumber > 1) {
      navigateTo(prefs.lastBookNumber, prefs.lastChapterNumber - 1);
    } else if (prefs.lastBookNumber > 1) {
      const prevBook = getBookByNumber(prefs.lastBookNumber - 1)!;
      navigateTo(prevBook.bookNumber, prevBook.chaptersCount);
    }
  }, [prefs.lastBookNumber, prefs.lastChapterNumber, navigateTo]);

  const nextChapter = useCallback(() => {
    if (prefs.lastChapterNumber < activeBook.chaptersCount) {
      navigateTo(prefs.lastBookNumber, prefs.lastChapterNumber + 1);
    } else if (prefs.lastBookNumber < 66) {
      navigateTo(prefs.lastBookNumber + 1, 1);
    }
  }, [prefs.lastBookNumber, prefs.lastChapterNumber, activeBook.chaptersCount, navigateTo]);

  const stepVerse = useCallback(
    (direction: -1 | 1) => {
      const rows = chapterVersesRef.current;
      if (rows.length === 0) return;
      const curPrefs = prefsRef.current;
      const curSelected = selectedVersesRef.current;
      const curAnchor = lastSelectedAnchorRef.current;
      const anchor =
        curAnchor ??
        (direction === 1
          ? curSelected[curSelected.length - 1]
          : curSelected[0]) ??
        rows[0].verseNumber;
      const currentIdx = rows.findIndex((v) => v.verseNumber === anchor);
      const safeIdx = currentIdx >= 0 ? currentIdx : 0;
      const nextIdx = safeIdx + direction;
      const curBook = getBookByNumber(curPrefs.lastBookNumber) ?? BIBLE_BOOKS[0];
      const curTransCode = activeTranslation?.code ?? curPrefs.preferredTranslation;

      if (nextIdx >= 0 && nextIdx < rows.length) {
        const nextVerse = rows[nextIdx];
        const nextVn = nextVerse.verseNumber;
        selectedVersesRef.current = [nextVn];
        lastSelectedAnchorRef.current = nextVn;
        setSelectedVerses([nextVn]);
        setLastSelectedAnchor(nextVn);
        const built = buildScriptureSlides({
          book: curBook,
          chapterNumber: curPrefs.lastChapterNumber,
          verses: [nextVerse],
          translationCode: curTransCode,
          versesPerSlide: 1,
          includeTranslation: curPrefs.includeTranslationInSlide,
          showVerseNumbers: curPrefs.showVerseNumbers,
        });
        const nextNonce = stepNonceRef.current + 1;
        stepNonceRef.current = nextNonce;
        setVerseStepNonce(nextNonce);
        if (built.slides[0]) {
          setLastSteppedEvent({
            nonce: nextNonce,
            title: built.title,
            slide: built.slides[0],
            slides: built.slides,
          });
        }
        return;
      }

      if (direction === -1) {
        if (curPrefs.lastChapterNumber > 1) {
          pendingVerseFocusRef.current = 'last';
          pendingStepNotifyRef.current = true;
          navigateTo(curPrefs.lastBookNumber, curPrefs.lastChapterNumber - 1);
        } else if (curPrefs.lastBookNumber > 1) {
          const prevBook = getBookByNumber(curPrefs.lastBookNumber - 1)!;
          pendingVerseFocusRef.current = 'last';
          pendingStepNotifyRef.current = true;
          navigateTo(prevBook.bookNumber, prevBook.chaptersCount);
        }
      } else {
        if (curPrefs.lastChapterNumber < curBook.chaptersCount) {
          pendingVerseFocusRef.current = 'first';
          pendingStepNotifyRef.current = true;
          navigateTo(curPrefs.lastBookNumber, curPrefs.lastChapterNumber + 1);
        } else if (curPrefs.lastBookNumber < 66) {
          pendingVerseFocusRef.current = 'first';
          pendingStepNotifyRef.current = true;
          navigateTo(curPrefs.lastBookNumber + 1, 1);
        }
      }
    },
    [activeTranslation?.code, navigateTo],
  );

  const setTranslation = useCallback((code: string) => {
    setPrefs((prev) => ({ ...prev, preferredTranslation: code.toUpperCase() }));
  }, []);

  const toggleVerseSelection = useCallback(
    (verseNumber: number, options?: { shiftKey?: boolean; additive?: boolean }) => {
      if (options?.shiftKey && lastSelectedAnchor !== null) {
        const start = Math.min(lastSelectedAnchor, verseNumber);
        const end = Math.max(lastSelectedAnchor, verseNumber);
        const range = chapterVerses
          .filter((v) => v.verseNumber >= start && v.verseNumber <= end)
          .map((v) => v.verseNumber);
        selectedVersesRef.current = range;
        setSelectedVerses(range);
        return;
      }

      if (options?.additive) {
        lastSelectedAnchorRef.current = verseNumber;
        setSelectedVerses((prev) => {
          const next = prev.includes(verseNumber)
            ? prev.filter((v) => v !== verseNumber)
            : [...prev, verseNumber].sort((a, b) => a - b);
          selectedVersesRef.current = next;
          return next;
        });
        setLastSelectedAnchor(verseNumber);
        return;
      }

      selectedVersesRef.current = [verseNumber];
      lastSelectedAnchorRef.current = verseNumber;
      setSelectedVerses((prev) =>
        prev.length === 1 && prev[0] === verseNumber ? prev : [verseNumber],
      );
      setLastSelectedAnchor(verseNumber);
    },
    [lastSelectedAnchor, chapterVerses],
  );

  const selectAllChapterVerses = useCallback(() => {
    setSelectedVerses(chapterVerses.map((v) => v.verseNumber));
  }, [chapterVerses]);

  const clearVerseSelection = useCallback(() => {
    setSelectedVerses([]);
    setLastSelectedAnchor(null);
  }, []);

  const selectedVerseRecords = useMemo(() => {
    const selectedSet = new Set(selectedVerses);
    return chapterVerses.filter((v) => selectedSet.has(v.verseNumber));
  }, [chapterVerses, selectedVerses]);

  const selectedPassageSlides = useMemo(() => {
    if (selectedVerseRecords.length === 0) return null;
    return buildScriptureSlides({
      book: activeBook,
      chapterNumber: prefs.lastChapterNumber,
      verses: selectedVerseRecords,
      translationCode: activeTranslation?.code ?? prefs.preferredTranslation,
      versesPerSlide: prefs.versesPerSlide,
      includeTranslation: prefs.includeTranslationInSlide,
      showVerseNumbers: prefs.showVerseNumbers,
    });
  }, [
    selectedVerseRecords,
    activeBook,
    prefs.lastChapterNumber,
    activeTranslation?.code,
    prefs.preferredTranslation,
    prefs.versesPerSlide,
    prefs.includeTranslationInSlide,
    prefs.showVerseNumbers,
  ]);

  const runSearch = useCallback(
    async (rawQuery: string, overrideScope?: 'ALL' | BibleTestamentId | 'BOOK') => {
      const q = rawQuery.trim();
      setSearchQuery(rawQuery);
      if (!q) {
        setSearchResults([]);
        setHasSearched(false);
        return [];
      }

      // Check direct reference first: if purely a reference, also jump if requested by caller
      setSearching(true);
      setHasSearched(true);
      setError(null);
      try {
        const scope = overrideScope ?? searchScope;
        const tId = activeTranslation?.code ?? prefs.preferredTranslation;
        const hits = await bibleClient.search({
          query: q,
          translationId: tId,
          testamentScope: scope === 'OT' || scope === 'NT' ? scope : 'ALL',
          bookNumber: scope === 'BOOK' ? prefs.lastBookNumber : null,
          limit: 60,
        });
        setSearchResults(hits);
        return hits;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Offline Bible search failed.');
        return [];
      } finally {
        setSearching(false);
      }
    },
    [searchScope, activeTranslation?.code, prefs.preferredTranslation, prefs.lastBookNumber],
  );

  const jumpByReference = useCallback(
    (input: string): boolean => {
      const parsed = parseScriptureReference(input);
      if (!parsed) return false;
      const focus: number[] = [];
      if (parsed.startVerse) {
        const end = Math.min(parsed.endVerse ?? parsed.startVerse, parsed.startVerse + 30);
        for (let v = parsed.startVerse; v <= end; v++) focus.push(v);
      }
      navigateTo(parsed.book.bookNumber, parsed.chapter, focus.length > 0 ? focus : [1]);
      return true;
    },
    [navigateTo],
  );

  const installBundledTranslation = useCallback(async (code: string) => {
    setBusyAction(code.toUpperCase());
    setError(null);
    try {
      const res = await bibleClient.installBundledTranslation(code);
      setTranslations(res.translations);
      return res.installed;
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Failed to install ${code}.`;
      setError(msg);
      throw err;
    } finally {
      setBusyAction(null);
    }
  }, []);

  const importLocalTranslationFile = useCallback(
    async (params: {
      file: File;
      code: string;
      name: string;
      licenseNote?: string;
    }) => {
      const cleanCode = params.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 12);
      const cleanName = params.name.trim().slice(0, 80);
      if (!cleanCode || !cleanName) {
        throw new Error('Please provide both a translation abbreviation (e.g. ESV) and full name.');
      }

      setBusyAction(cleanCode);
      setError(null);
      try {
        const rawText = await params.file.text();
        const parsed = parseBibleFileContent(rawText, params.file.name);
        const res = await bibleClient.importCustomTranslation({
          code: cleanCode,
          name: cleanName,
          licenseNote:
            params.licenseNote || `Imported locally from ${params.file.name}`,
          verseTuples: parsed.verseTuples,
        });
        setTranslations(res.translations);
        setPrefs((p) => ({ ...p, preferredTranslation: cleanCode }));
        return {
          installed: res.installed,
          detectedBooks: parsed.detectedBooks,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to import translation file.';
        setError(msg);
        throw err;
      } finally {
        setBusyAction(null);
      }
    },
    [],
  );

  const setDefaultTranslation = useCallback(async (code: string) => {
    setBusyAction(`default-${code}`);
    setError(null);
    try {
      const updated = await bibleClient.setDefaultTranslation(code);
      setTranslations(updated);
      setPrefs((p) => ({ ...p, preferredTranslation: code.toUpperCase() }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update default translation.');
    } finally {
      setBusyAction(null);
    }
  }, []);

  const removeTranslation = useCallback(
    async (code: string) => {
      setBusyAction(`remove-${code}`);
      setError(null);
      try {
        const updated = await bibleClient.removeTranslation(code);
        setTranslations(updated);
        if (prefs.preferredTranslation === code.toUpperCase() && updated[0]) {
          const nextDefault = updated.find((t) => t.isDefault)?.code ?? updated[0].code;
          setPrefs((p) => ({ ...p, preferredTranslation: nextDefault }));
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to remove translation.');
      } finally {
        setBusyAction(null);
      }
    },
    [prefs.preferredTranslation],
  );

  const toggleBookmark = useCallback(
    async (verse: BibleVerseRecord, label?: string) => {
      try {
        const res = await bibleClient.toggleBookmark({
          translationId: verse.translationId,
          bookNumber: verse.bookNumber,
          chapterNumber: verse.chapterNumber,
          verseNumber: verse.verseNumber,
          refKey: verse.refKey,
          label: label ?? verse.text.slice(0, 72),
        });
        setBookmarks(res.bookmarks);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to update bookmark.');
      }
    },
    [],
  );

  const setHighlight = useCallback(
    async (verse: BibleVerseRecord, color: BibleHighlightColor | null) => {
      try {
        const res = await bibleClient.setHighlight({
          translationId: verse.translationId,
          bookNumber: verse.bookNumber,
          chapterNumber: verse.chapterNumber,
          verseNumber: verse.verseNumber,
          color,
        });
        setHighlights(res.highlights);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to update highlight.');
      }
    },
    [],
  );

  return {
    ready,
    loading,
    busyAction,
    error,
    clearError: () => setError(null),
    prefs,
    updatePrefs,
    translations,
    activeTranslation,
    activeBook,
    chapterVerses,
    selectedVerses,
    selectedVerseRecords,
    selectedPassageSlides,
    bookmarks,
    highlights,
    searchQuery,
    setSearchQuery,
    searchScope,
    setSearchScope,
    searchResults,
    searching,
    hasSearched,
    navigateTo,
    prevChapter,
    nextChapter,
    stepVerse,
    verseStepNonce,
    lastSteppedEvent,
    setTranslation,
    toggleVerseSelection,
    selectAllChapterVerses,
    clearVerseSelection,
    runSearch,
    jumpByReference,
    installBundledTranslation,
    importLocalTranslationFile,
    setDefaultTranslation,
    removeTranslation,
    toggleBookmark,
    setHighlight,
  };
}
