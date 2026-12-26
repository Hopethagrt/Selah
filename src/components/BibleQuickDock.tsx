import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Play,
  Plus,
  Search,
  Settings2,
  X,
} from 'lucide-react';
import {
  BIBLE_BOOKS,
  buildScriptureSlides,
  getBookByNumber,
  parseScriptureReference,
} from '../data/bibleCanon';
import type { useOfflineBible } from '../hooks/useOfflineBible';
import type { BibleTestamentId, BibleVerseRecord, SlideItem } from '../types';
import type { ResolvedScriptureCommit } from '../utils/scriptureAutocomplete';
import { ScriptureAutocompleteInput } from './ScriptureAutocompleteInput';

interface Props {
  bible: ReturnType<typeof useOfflineBible>;
  onOpenFullReader: () => void;
  onOpenTranslationsModal: () => void;
  onPreviewScripture?: (slide: SlideItem, title: string, slides?: SlideItem[]) => void;
  onProjectScripture: (slide: SlideItem, title: string, slides?: SlideItem[]) => void;
  onQueueScripture: (title: string, slides: SlideItem[]) => void;
}

export function BibleQuickDock({
  bible,
  onOpenFullReader,
  onOpenTranslationsModal,
  onPreviewScripture,
  onProjectScripture,
  onQueueScripture,
}: Props) {
  const [quickInput, setQuickInput] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [mode, setMode] = useState<'reader' | 'search'>('reader');
  const [testamentFilter, setTestamentFilter] = useState<'ALL' | BibleTestamentId>('ALL');
  const verseBtnRefs = useRef<Map<number, HTMLButtonElement | null>>(new Map());
  const lastTapRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });

  useEffect(() => {
    const first = bible.selectedVerses[0];
    if (first === undefined || mode !== 'reader') return;
    const el = verseBtnRefs.current.get(first);
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [bible.selectedVerses, bible.prefs.lastBookNumber, bible.prefs.lastChapterNumber, mode]);

  const filteredBooks = useMemo(() => {
    if (testamentFilter === 'ALL') return BIBLE_BOOKS;
    return BIBLE_BOOKS.filter((b) => b.testament === testamentFilter);
  }, [testamentFilter]);

  const handleCommitScripture = (commit: ResolvedScriptureCommit) => {
    bible.navigateTo(commit.book.bookNumber, commit.chapter, commit.selectedVerseNumbers);
    const refLabel =
      commit.startVerse && commit.endVerse && commit.endVerse !== commit.startVerse
        ? `${commit.book.name} ${commit.chapter}:${commit.startVerse}-${commit.endVerse}`
        : commit.startVerse
          ? `${commit.book.name} ${commit.chapter}:${commit.startVerse}`
          : `${commit.book.name} ${commit.chapter}`;
    setQuickInput(refLabel);
    setMode('reader');
    if (commit.slides[0]) {
      onProjectScripture(commit.slides[0], commit.title, commit.slides);
    }
  };

  const handleQuickPhraseSubmit = async (raw: string) => {
    const clean = raw.trim();
    if (!clean) {
      setMode('reader');
      return;
    }
    // Check if it looks like a Scripture reference
    const parsed = parseScriptureReference(clean);
    if (parsed) {
      bible.jumpByReference(clean);
      setMode('reader');
      return;
    }
    // Otherwise run instant offline SQLite FTS5 search
    setMode('search');
    await bible.runSearch(clean);
  };

  const handleQuickSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await handleQuickPhraseSubmit(quickInput);
  };

  const chapterCount = bible.activeBook.chaptersCount;
  const translationCode = bible.activeTranslation?.code ?? bible.prefs.preferredTranslation;

  const buildSingleVerseSlides = (verse: BibleVerseRecord) =>
    buildScriptureSlides({
      book: bible.activeBook,
      chapterNumber: bible.prefs.lastChapterNumber,
      verses: [verse],
      translationCode,
      versesPerSlide: 1,
      includeTranslation: bible.prefs.includeTranslationInSlide,
      showVerseNumbers: bible.prefs.showVerseNumbers,
    });

  const handleVerseSingleTap = (
    verse: BibleVerseRecord,
    opts: { shiftKey?: boolean; additive?: boolean },
  ) => {
    const tapKey = `${bible.activeBook.bookNumber}-${bible.prefs.lastChapterNumber}-${verse.verseNumber}`;
    const now = Date.now();
    const isTouchDoubleTap =
      !opts.shiftKey &&
      !opts.additive &&
      lastTapRef.current.key === tapKey &&
      now - lastTapRef.current.at < 320;
    lastTapRef.current = { key: tapKey, at: now };

    bible.toggleVerseSelection(verse.verseNumber, opts);
    const built = buildSingleVerseSlides(verse);
    if (!built.slides[0]) return;

    if (isTouchDoubleTap) {
      onProjectScripture(built.slides[0], built.title, built.slides);
    } else {
      onPreviewScripture?.(built.slides[0], built.title, built.slides);
    }
  };

  const handleVerseDoubleClick = (verse: BibleVerseRecord) => {
    bible.toggleVerseSelection(verse.verseNumber, {});
    const built = buildSingleVerseSlides(verse);
    if (built.slides[0]) {
      onProjectScripture(built.slides[0], built.title, built.slides);
    }
  };

  const projectCurrentSelection = () => {
    if (!bible.selectedPassageSlides || bible.selectedPassageSlides.slides.length === 0) return;
    onProjectScripture(
      bible.selectedPassageSlides.slides[0],
      bible.selectedPassageSlides.title,
      bible.selectedPassageSlides.slides,
    );
  };

  const queueCurrentSelection = () => {
    if (!bible.selectedPassageSlides || bible.selectedPassageSlides.slides.length === 0) return;
    onQueueScripture(
      bible.selectedPassageSlides.title,
      bible.selectedPassageSlides.slides,
    );
  };

  return (
    <section
      id="booth-bible"
      aria-label="Offline Bible Library"
      className="@container scroll-mt-4 h-full rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl px-3.5 @[420px]:px-4 py-3 flex flex-col gap-2 overflow-hidden"
    >

      {/* Top Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <BookOpen className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
          <h2 className="text-xs font-semibold text-[#111114] dark:text-[#F4F4F6] whitespace-nowrap">
            Bible Library
          </h2>
        </div>

        <div className="flex items-center gap-1 min-w-0 max-w-full">
          <select
            aria-label="Select Bible translation"
            value={translationCode}
            onChange={(e) => {
              if (e.target.value === '__manage__') {
                onOpenTranslationsModal();
                return;
              }
              bible.setTranslation(e.target.value);
            }}
            className="max-w-full min-w-0 px-2 py-1 rounded-md border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-[11px] font-mono-tabular font-semibold text-[#111114] dark:text-[#F4F4F6] focus:outline-none focus:ring-1 focus:ring-[#4D7C0F] dark:focus:ring-[#B5E635]"
          >
            {bible.translations.map((t) => (
              <option key={t.code} value={t.code}>
                {t.code}
              </option>
            ))}
            <option value="__manage__">+ Install / Import...</option>
          </select>

          <button
            type="button"
            onClick={onOpenTranslationsModal}
            title="Manage Bible Versions"
            aria-label="Manage Translations"
            className="p-1.5 rounded-md border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1F1F24] shrink-0"
          >
            <Settings2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onOpenFullReader}
            title="Open Full Bible Reader"
            aria-label="Open Full Bible Reader"
            className="p-1.5 rounded-md bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] hover:opacity-90 shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Navigation & Reference / Offline Search Bar */}
      <div className="flex flex-wrap items-center gap-1 shrink-0">
        <div className="inline-flex items-center p-0.5 rounded-md bg-[#F7F7FA] dark:bg-[#0F0F12] border border-[#E6E6EB] dark:border-[#1F1F24] shrink-0">
          {(['ALL', 'OT', 'NT'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setTestamentFilter(t);
                if (t !== 'ALL' && bible.activeBook.testament !== t) {
                  const first = BIBLE_BOOKS.find((b) => b.testament === t);
                  if (first) bible.navigateTo(first.bookNumber, 1);
                }
              }}
              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors whitespace-nowrap ${
                testamentFilter === t
                  ? 'bg-white dark:bg-[#1E1E24] text-[#111114] dark:text-white shadow-2xs'
                  : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
              }`}
            >
              {t === 'ALL' ? 'All' : t}
            </button>
          ))}
        </div>

        <select
          aria-label="Select Bible book"
          value={bible.activeBook.bookNumber}
          onChange={(e) => {
            bible.navigateTo(Number(e.target.value), 1);
            setMode('reader');
          }}
          className="px-1.5 py-1 rounded-md border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] max-w-[104px] @[460px]:max-w-[130px] min-w-0 focus:outline-none"
        >
          {filteredBooks.map((b) => (
            <option key={b.bookNumber} value={b.bookNumber}>
              {b.bookNumber}. {b.name}
            </option>
          ))}
        </select>

        <div className="inline-flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              bible.prevChapter();
              setMode('reader');
            }}
            aria-label="Previous chapter"
            disabled={bible.activeBook.bookNumber === 1 && bible.prefs.lastChapterNumber === 1}
            className="p-1 rounded border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-[#6B6B76] hover:text-[#111114] dark:hover:text-white disabled:opacity-35"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          <select
            aria-label="Select chapter"
            value={bible.prefs.lastChapterNumber}
            onChange={(e) => {
              bible.navigateTo(bible.activeBook.bookNumber, Number(e.target.value));
              setMode('reader');
            }}
            className="px-1.5 py-1 rounded-md border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-xs font-mono-tabular text-[#111114] dark:text-[#F4F4F6] focus:outline-none"
          >
            {Array.from({ length: chapterCount }, (_, idx) => idx + 1).map((ch) => (
              <option key={ch} value={ch}>
                Ch {ch}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              bible.nextChapter();
              setMode('reader');
            }}
            aria-label="Next chapter"
            disabled={
              bible.activeBook.bookNumber === 66 &&
              bible.prefs.lastChapterNumber === chapterCount
            }
            className="p-1 rounded border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-[#6B6B76] hover:text-[#111114] dark:hover:text-white disabled:opacity-35"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          disabled={!bible.selectedPassageSlides}
          onClick={queueCurrentSelection}
          title={
            bible.selectedPassageSlides
              ? `Add ${bible.selectedPassageSlides.title} to Queue`
              : 'Add to Queue'
          }
          aria-label="Add to Queue"
          className="p-1.5 rounded-md border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#18181C] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#202026] disabled:opacity-40 shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          disabled={!bible.selectedPassageSlides}
          onClick={projectCurrentSelection}
          title={
            bible.selectedPassageSlides
              ? `Project ${bible.selectedPassageSlides.title} Live`
              : 'Project Live'
          }
          aria-label="Project Live"
          className="p-1.5 rounded-md bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] hover:opacity-90 disabled:opacity-40 shrink-0"
        >
          <Play className="w-3.5 h-3.5" />
        </button>

        {searchOpen || mode === 'search' ? (
          <form onSubmit={handleQuickSubmit} className="flex-1 min-w-[130px] max-w-full flex items-center gap-1">
            <ScriptureAutocompleteInput
              value={quickInput}
              onChange={setQuickInput}
              onCommitScripture={handleCommitScripture}
              onSubmitPhrase={(raw) => {
                void handleQuickPhraseSubmit(raw);
              }}
              translationCode={translationCode}
              versesPerSlide={bible.prefs.versesPerSlide}
              includeTranslation={bible.prefs.includeTranslationInSlide}
              showVerseNumbers={bible.prefs.showVerseNumbers}
              autoFocus
              placeholder="Ref or search..."
              ariaLabel="Quick Bible reference or offline search"
              dropdownAlign="right"
              paddingClassName="pl-6 pr-2 py-1"
              textClassName="text-xs"
              wrapperClassName="relative flex-1 min-w-0"
              inputClassName="w-full rounded-md border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-[#111114] dark:text-[#F4F4F6] placeholder-[#6B6B76] dark:placeholder-[#787882] focus:outline-none focus:ring-1 focus:ring-[#141417] dark:focus:ring-[#B5E635]"
              leadingIcon={
                <Search className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2 z-[2] pointer-events-none text-[#6B6B76] dark:text-[#8B8B94]" />
              }
              onEscapeWhenClosed={() => {
                setSearchOpen(false);
                setMode('reader');
              }}
            />
            {mode === 'search' && (
              <button
                type="button"
                onClick={() => {
                  setMode('reader');
                  setSearchOpen(false);
                }}
                title="Back to chapter reader"
                aria-label="Back to chapter reader"
                className="p-1.5 rounded-md border border-[#E6E6EB] dark:border-[#242429] text-[#6B6B76] hover:text-[#111114] dark:hover:text-white shrink-0"
              >
                <BookOpen className="w-3 h-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSearchOpen(false);
                setMode('reader');
              }}
              title="Close search"
              aria-label="Close search"
              className="p-1.5 rounded-md border border-[#E6E6EB] dark:border-[#242429] text-[#6B6B76] hover:text-[#111114] dark:hover:text-white shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            title="Ref or search Bible"
            aria-label="Ref or search Bible"
            className="p-1.5 rounded-md border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#1C1C22] shrink-0"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Scrollable Verses or Offline Search Results */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain rounded-lg border border-[#E6E6EB] dark:border-[#1E1E22] bg-[#F7F7FA]/80 dark:bg-[#0F0F12] px-3 py-2 space-y-1">
        {bible.loading ? (
          <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] py-4 text-center">
            Loading offline SQLite Bible index...
          </p>
        ) : mode === 'search' ? (
          bible.searching ? (
            <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] py-4 text-center">
              Searching {translationCode} offline...
            </p>
          ) : bible.searchResults.length === 0 ? (
            <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] py-4 text-center">
              No offline matches found in {translationCode}.
            </p>
          ) : (
            bible.searchResults.slice(0, 25).map((hit) => (
              <div
                key={`${hit.bookNumber}-${hit.chapterNumber}-${hit.verseNumber}`}
                className="p-2 rounded-lg hover:bg-white dark:hover:bg-[#17171C] flex items-start justify-between gap-2 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => {
                    const bookMeta = getBookByNumber(hit.bookNumber);
                    bible.navigateTo(hit.bookNumber, hit.chapterNumber, [hit.verseNumber]);
                    if (bookMeta) {
                      const built = buildScriptureSlides({
                        book: bookMeta,
                        chapterNumber: hit.chapterNumber,
                        verses: [
                          {
                            translationId: hit.translationId,
                            bookNumber: hit.bookNumber,
                            chapterNumber: hit.chapterNumber,
                            verseNumber: hit.verseNumber,
                            refKey: hit.refKey,
                            text: hit.text,
                          },
                        ],
                        translationCode: hit.translationCode,
                      });
                      if (built.slides[0]) onPreviewScripture?.(built.slides[0], built.title, built.slides);
                    }
                    setMode('reader');
                  }}
                  onDoubleClick={() => {
                    const bookMeta = getBookByNumber(hit.bookNumber);
                    if (!bookMeta) return;
                    const built = buildScriptureSlides({
                      book: bookMeta,
                      chapterNumber: hit.chapterNumber,
                      verses: [
                        {
                          translationId: hit.translationId,
                          bookNumber: hit.bookNumber,
                          chapterNumber: hit.chapterNumber,
                          verseNumber: hit.verseNumber,
                          refKey: hit.refKey,
                          text: hit.text,
                        },
                      ],
                      translationCode: hit.translationCode,
                    });
                    if (built.slides[0]) onProjectScripture(built.slides[0], built.title, built.slides);
                  }}
                  title="Single click: Monitor preview · Double click: Main Output"
                  className="text-left min-w-0 flex-1"
                >
                  <span className="text-[11px] font-semibold text-[#4D7C0F] dark:text-[#B5E635] mr-1.5">
                    {hit.refKey}
                  </span>
                  <span className="text-xs text-[#111114] dark:text-[#F4F4F6] line-clamp-2">
                    {hit.text}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const bookMeta = getBookByNumber(hit.bookNumber);
                    if (!bookMeta) return;
                    const built = buildScriptureSlides({
                      book: bookMeta,
                      chapterNumber: hit.chapterNumber,
                      verses: [
                        {
                          translationId: hit.translationId,
                          bookNumber: hit.bookNumber,
                          chapterNumber: hit.chapterNumber,
                          verseNumber: hit.verseNumber,
                          refKey: hit.refKey,
                          text: hit.text,
                        },
                      ],
                      translationCode: hit.translationCode,
                    });
                    if (built.slides[0]) onProjectScripture(built.slides[0], built.title, built.slides);
                  }}
                  title="Project verse live"
                  aria-label="Project verse live"
                  className="p-1.5 rounded bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] shrink-0"
                >
                  <Play className="w-3 h-3" />
                </button>
              </div>
            ))
          )
        ) : (
          bible.chapterVerses.map((v) => {
            const isSelected = bible.selectedVerses.includes(v.verseNumber);
            return (
              <button
                key={v.verseNumber}
                ref={(el) => {
                  verseBtnRefs.current.set(v.verseNumber, el);
                }}
                type="button"
                onClick={(e) =>
                  handleVerseSingleTap(v, {
                    shiftKey: e.shiftKey,
                    additive: e.metaKey || e.ctrlKey,
                  })
                }
                onDoubleClick={() => handleVerseDoubleClick(v)}
                title="Single tap: Monitor · Double tap: Main Output · Ctrl+←: Prev (Live) · Ctrl+→: Next (Live)"
                className={`w-full text-left px-2 py-1 rounded-md transition-colors text-xs leading-relaxed flex items-baseline gap-2 ${
                  isSelected
                    ? 'bg-white dark:bg-[#1B1F14] text-[#111114] dark:text-white ring-1 ring-[#4D7C0F]/35 dark:ring-[#B5E635]/40'
                    : 'text-[#111114] dark:text-[#D4D4D8] hover:bg-white/70 dark:hover:bg-[#16161B]'
                }`}
              >
                <span className="font-mono-tabular text-[11px] font-semibold text-[#4D7C0F] dark:text-[#B5E635] shrink-0">
                  {v.verseNumber}
                </span>
                <span>{v.text}</span>
              </button>
            );
          })
        )}
      </div>

    </section>
  );
}
