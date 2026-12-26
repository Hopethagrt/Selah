import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Highlighter,
  Layers,
  ListChecks,
  ListPlus,
  Loader2,
  Play,
  Plus,
  Search,
  Settings2,
} from 'lucide-react';
import {
  BIBLE_BOOKS,
  buildScriptureSlides,
  getBookByNumber,
} from '../data/bibleCanon';
import type { useOfflineBible } from '../hooks/useOfflineBible';
import type {
  BibleHighlightColor,
  BibleTestamentId,
  ServiceSegment,
  SlideItem,
} from '../types';
import { ResizableHeightBox, SplitPane } from './ResizablePanels';
import type { ResolvedScriptureCommit } from '../utils/scriptureAutocomplete';
import { ScriptureAutocompleteInput } from './ScriptureAutocompleteInput';

interface Props {
  bible: ReturnType<typeof useOfflineBible>;
  segments: ServiceSegment[];
  onOpenTranslationsModal: () => void;
  onPreviewScripture?: (slide: SlideItem, title: string, slides?: SlideItem[], slideIndex?: number) => void;
  onProjectScripture: (slide: SlideItem, title: string, slides?: SlideItem[], slideIndex?: number) => void;
  onQueueNewSegment: (title: string, slides: SlideItem[]) => void;
  onAppendToExistingSegment: (segmentId: string, slides: SlideItem[]) => void;
}

function highlightMatchTokens(text: string, query: string) {
  const cleanTokens = query
    .replace(/"/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  if (cleanTokens.length === 0) return text;
  const escaped = cleanTokens
    .slice(0, 6)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const splitRegex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const matchRegex = new RegExp(`^(?:${escaped.join('|')})$`, 'i');
  const parts = text.split(splitRegex);
  return parts.map((part, idx) =>
    matchRegex.test(part) ? (
      <mark
        key={idx}
        className="bg-[#ECFCCB] dark:bg-[#B5E635]/25 text-[#111114] dark:text-[#B5E635] rounded px-0.5"
      >
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

export function BibleLibraryView({
  bible,
  segments,
  onOpenTranslationsModal,
  onPreviewScripture,
  onProjectScripture,
  onQueueNewSegment,
  onAppendToExistingSegment,
}: Props) {
  const [navTab, setNavTab] = useState<'browse' | 'saved'>('browse');
  const [testamentTab, setTestamentTab] = useState<'ALL' | BibleTestamentId>('ALL');
  const [bookFilter, setBookFilter] = useState('');
  const [refInput, setRefInput] = useState('');
  const [refFeedback, setRefFeedback] = useState<string | null>(null);
  const [searchDraft, setSearchDraft] = useState(bible.searchQuery);
  const [previewSlideIdx, setPreviewSlideIdx] = useState(0);
  const [appendTargetSegId, setAppendTargetSegId] = useState<string>(segments[0]?.id ?? '');
  const [copiedNotice, setCopiedNotice] = useState(false);

  const readerScrollRef = useRef<HTMLDivElement | null>(null);
  const verseRowRefs = useRef<Map<number, HTMLDivElement | null>>(new Map());
  const lastTapRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });

  useEffect(() => {
    const first = bible.selectedVerses[0];
    if (first === undefined) return;
    verseRowRefs.current.get(first)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [bible.selectedVerses, bible.prefs.lastBookNumber, bible.prefs.lastChapterNumber]);

  useEffect(() => {
    if (!appendTargetSegId || !segments.some((s) => s.id === appendTargetSegId)) {
      setAppendTargetSegId(segments[0]?.id ?? '');
    }
  }, [segments, appendTargetSegId]);

  useEffect(() => {
    setPreviewSlideIdx(0);
  }, [bible.selectedPassageSlides?.title, bible.selectedPassageSlides?.slides.length]);

  const filteredBooks = useMemo(() => {
    const q = bookFilter.trim().toLowerCase();
    return BIBLE_BOOKS.filter((b) => {
      if (testamentTab !== 'ALL' && b.testament !== testamentTab) return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.aliases.some((a) => a.includes(q)) ||
        String(b.bookNumber) === q
      );
    });
  }, [testamentTab, bookFilter]);

  const translationCode = bible.activeTranslation?.code ?? bible.prefs.preferredTranslation;

  const bookmarkSet = useMemo(() => {
    const set = new Set<string>();
    for (const bm of bible.bookmarks) {
      set.add(`${bm.translationId}-${bm.bookNumber}-${bm.chapterNumber}-${bm.verseNumber}`);
    }
    return set;
  }, [bible.bookmarks]);

  const highlightMap = useMemo(() => {
    const map = new Map<string, BibleHighlightColor>();
    for (const hl of bible.highlights) {
      map.set(
        `${hl.translationId}-${hl.bookNumber}-${hl.chapterNumber}-${hl.verseNumber}`,
        hl.color,
      );
    }
    return map;
  }, [bible.highlights]);

  const handleCommitScripture = (commit: ResolvedScriptureCommit) => {
    bible.navigateTo(commit.book.bookNumber, commit.chapter, commit.selectedVerseNumbers);
    const refLabel =
      commit.startVerse && commit.endVerse && commit.endVerse !== commit.startVerse
        ? `${commit.book.name} ${commit.chapter}:${commit.startVerse}-${commit.endVerse}`
        : commit.startVerse
          ? `${commit.book.name} ${commit.chapter}:${commit.startVerse}`
          : `${commit.book.name} ${commit.chapter}`;
    setRefInput(refLabel);
    setRefFeedback(null);
    if (commit.slides[0]) {
      onProjectScripture(commit.slides[0], commit.title, commit.slides, 0);
    }
    if (!commit.startVerse) {
      readerScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleJumpReferenceText = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    const ok = bible.jumpByReference(clean);
    if (!ok) {
      setRefFeedback('Try a reference like "John 3:16", "Psalm 23:1-4", or "Rom 8".');
      return;
    }
    setRefFeedback(null);
    readerScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleJumpReference = (e: FormEvent) => {
    e.preventDefault();
    handleJumpReferenceText(refInput);
  };

  const handleRunSearch = async (e: FormEvent) => {
    e.preventDefault();
    await bible.runSearch(searchDraft);
  };

  const handleCopySelected = async () => {
    if (bible.selectedVerseRecords.length === 0) return;
    const title = bible.selectedPassageSlides?.title ?? `${bible.activeBook.name} ${bible.prefs.lastChapterNumber}`;
    const body = bible.selectedVerseRecords
      .map((v) => `${v.verseNumber} ${v.text}`)
      .join(' ');
    try {
      await navigator.clipboard.writeText(`${title}\n${body}`);
      setCopiedNotice(true);
      window.setTimeout(() => setCopiedNotice(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const previewSlides = bible.selectedPassageSlides?.slides ?? [];
  const activePreviewSlide =
    previewSlides[Math.min(previewSlideIdx, Math.max(0, previewSlides.length - 1))] ?? null;

  return (
    <div className="space-y-3">
      {/* Top Toolbar Card */}
      <section className="rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-sm font-semibold text-[#111114] dark:text-white">
            Offline Bible Library & Scripture Studio
          </h1>
          <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
            {bible.activeTranslation?.name ?? translationCode} · 66 Canonical Books · SQLite FTS5 Local Storage
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
          <select
            aria-label="Active Bible translation"
            value={translationCode}
            onChange={(e) => bible.setTranslation(e.target.value)}
            className="max-w-full min-w-0 px-3 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-xs font-mono-tabular font-semibold text-[#111114] dark:text-[#F4F4F6] focus:outline-none focus:ring-2 focus:ring-[#141417] dark:focus:ring-[#B5E635]"
          >
            {bible.translations.map((t) => (
              <option key={t.code} value={t.code}>
                {t.code} — {t.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onOpenTranslationsModal}
            title={`Manage Translations (${bible.translations.length})`}
            aria-label={`Manage Translations (${bible.translations.length})`}
            className="p-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1F1F24] inline-flex items-center justify-center shrink-0"
          >
            <Settings2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {/* Main 3-Pane Resizable Desktop Workspace */}
      <ResizableHeightBox
        storageKey="bible.workspace.height"
        defaultHeightPx={660}
        minHeightPx={420}
        maxHeightPx={960}
        collapseBelow="md"
      >
        <SplitPane
          storageKey="bible.main.split"
          axis="x"
          defaultRatio={24}
          minFirstPx={185}
          minSecondPx={340}
          collapseBelow="md"
          className="h-full items-stretch"
          first={
            /* LEFT PANE: Navigator (OT / NT Books, Chapter Grid, Saved Bookmarks & Highlights) */
            <section className="@container h-full rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl p-3.5 @[260px]:p-4 flex flex-col gap-3 overflow-hidden">

              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#F7F7FA] dark:bg-[#0F0F12] border border-[#E6E6EB] dark:border-[#1F1F24] shrink-0">
                <button
                  type="button"
                  onClick={() => setNavTab('browse')}
                  className={`flex-1 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    navTab === 'browse'
                      ? 'bg-white dark:bg-[#1E1E24] text-[#111114] dark:text-white shadow-2xs'
                      : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                  }`}
                >
                  Books (66)
                </button>
                <button
                  type="button"
                  onClick={() => setNavTab('saved')}
                  className={`flex-1 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    navTab === 'saved'
                      ? 'bg-white dark:bg-[#1E1E24] text-[#111114] dark:text-white shadow-2xs'
                      : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                  }`}
                >
                  Saved ({bible.bookmarks.length + bible.highlights.length})
                </button>
              </div>

              {navTab === 'browse' ? (
                <>
                  {/* Direct Reference Input */}
                  <form onSubmit={handleJumpReference} className="space-y-1 shrink-0">
                    <div className="flex items-center gap-1.5">
                      <ScriptureAutocompleteInput
                        value={refInput}
                        onChange={(next) => {
                          setRefInput(next);
                          if (refFeedback) setRefFeedback(null);
                        }}
                        onCommitScripture={handleCommitScripture}
                        onSubmitPhrase={handleJumpReferenceText}
                        translationCode={translationCode}
                        versesPerSlide={bible.prefs.versesPerSlide}
                        includeTranslation={bible.prefs.includeTranslationInSlide}
                        showVerseNumbers={bible.prefs.showVerseNumbers}
                        placeholder="Jump ref (e.g. John 3:16)"
                        ariaLabel="Direct scripture reference jump"
                        paddingClassName="px-2.5 py-1.5"
                        textClassName="text-xs"
                        wrapperClassName="relative flex-1 min-w-0"
                        inputClassName="w-full rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-[#111114] dark:text-[#F4F4F6] placeholder-[#6B6B76] dark:placeholder-[#787882] focus:outline-none focus:ring-2 focus:ring-[#141417] dark:focus:ring-[#B5E635]"
                      />
                      <button
                        type="submit"
                        className="px-2.5 py-1.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold shrink-0"
                      >
                        Go
                      </button>
                    </div>
                    {refFeedback && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400">
                        {refFeedback}
                      </p>
                    )}
                  </form>

                  {/* Testament Filter & Book Filter */}
                  <div className="space-y-2 shrink-0">
                    <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#F7F7FA] dark:bg-[#0F0F12] border border-[#E6E6EB] dark:border-[#1F1F24]">
                      {(
                        [
                          { id: 'ALL', label: 'All (66)' },
                          { id: 'OT', label: 'OT (39)' },
                          { id: 'NT', label: 'NT (27)' },
                        ] as const
                      ).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setTestamentTab(t.id)}
                          className={`flex-1 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                            testamentTab === t.id
                              ? 'bg-white dark:bg-[#1E1E24] text-[#111114] dark:text-white shadow-2xs'
                              : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>

                    <input
                      type="text"
                      value={bookFilter}
                      onChange={(e) => setBookFilter(e.target.value)}
                      placeholder="Filter books..."
                      aria-label="Filter Bible books"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-xs text-[#111114] dark:text-[#F4F4F6] placeholder-[#6B6B76] dark:placeholder-[#787882] focus:outline-none"
                    />
                  </div>

                  {/* Nested Vertical Split between Canonical Book List and Chapter Grid */}
                  <SplitPane
                    storageKey="bible.nav.books_chapters"
                    axis="y"
                    defaultRatio={60}
                    minFirstPx={120}
                    minSecondPx={95}
                    collapseBelow="never"
                    className="flex-1 min-h-[300px] md:min-h-0"
                    first={
                      <div className="h-full overflow-y-auto overscroll-contain space-y-0.5 pr-1">
                        {filteredBooks.map((book) => {
                          const isCurrent = book.bookNumber === bible.activeBook.bookNumber;
                          return (
                            <button
                              key={book.bookNumber}
                              type="button"
                              onClick={() => bible.navigateTo(book.bookNumber, 1)}
                              className={`w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 text-left transition-colors ${
                                isCurrent
                                  ? 'bg-[#EFEFF4] dark:bg-[#1B1F14] text-[#111114] dark:text-[#B5E635] font-semibold'
                                  : 'text-[#111114] dark:text-[#D4D4D8] hover:bg-[#F7F7FA] dark:hover:bg-[#18181D]'
                              }`}
                            >
                              <span className="truncate">
                                <span className="font-mono-tabular text-[11px] text-[#6B6B76] dark:text-[#787882] mr-1.5">
                                  {book.bookNumber}.{' '}
                                </span>
                                {book.name}
                              </span>
                              <span className="text-[10px] font-mono-tabular text-[#6B6B76] dark:text-[#787882] shrink-0">
                                {book.chaptersCount}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    }
                    second={
                      <div className="h-full flex flex-col gap-1.5 pt-1">
                        <p className="text-[11px] font-medium text-[#6B6B76] dark:text-[#8B8B94] shrink-0">
                          {bible.activeBook.name} · Chapters
                        </p>
                        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain grid grid-cols-[repeat(auto-fill,minmax(36px,1fr))] gap-1 content-start pr-0.5">
                          {Array.from(
                            { length: bible.activeBook.chaptersCount },
                            (_, idx) => idx + 1,
                          ).map((ch) => {
                            const active = ch === bible.prefs.lastChapterNumber;
                            return (
                              <button
                                key={ch}
                                type="button"
                                onClick={() => bible.navigateTo(bible.activeBook.bookNumber, ch)}
                                className={`py-1.5 rounded-md text-xs font-mono-tabular font-medium transition-colors ${
                                  active
                                    ? 'bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] font-semibold'
                                    : 'bg-[#F7F7FA] dark:bg-[#0F0F12] border border-[#E6E6EB] dark:border-[#1E1E22] text-[#111114] dark:text-[#D4D4D8] hover:border-[#4D7C0F] dark:hover:border-[#B5E635]/50'
                                }`}
                              >
                                {ch}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    }
                  />
                </>
              ) : (
                /* Saved Bookmarks & Highlights List */
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 pr-0.5">
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#6B6B76] dark:text-[#8B8B94]">
                      Bookmarks ({bible.bookmarks.length})
                    </p>
                    {bible.bookmarks.length === 0 ? (
                      <p className="text-xs text-[#6B6B76] dark:text-[#787882]">
                        Click the bookmark icon on any verse to save it here.
                      </p>
                    ) : (
                      bible.bookmarks.map((bm) => (
                        <button
                          key={bm.id}
                          type="button"
                          onClick={() => {
                            bible.setTranslation(bm.translationId);
                            bible.navigateTo(bm.bookNumber, bm.chapterNumber, [bm.verseNumber]);
                          }}
                          className="w-full p-2.5 rounded-lg border border-[#E6E6EB] dark:border-[#1E1E22] bg-[#F7F7FA] dark:bg-[#0F0F12] text-left hover:border-[#4D7C0F] dark:hover:border-[#B5E635]/50 space-y-0.5"
                        >
                          <p className="text-xs font-semibold text-[#4D7C0F] dark:text-[#B5E635]">
                            {bm.refKey} · {bm.translationId}
                          </p>
                          <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94] line-clamp-2">
                            {bm.label}
                          </p>
                        </button>
                      ))
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#6B6B76] dark:text-[#8B8B94]">
                      Highlighted Verses ({bible.highlights.length})
                    </p>
                    {bible.highlights.length === 0 ? (
                      <p className="text-xs text-[#6B6B76] dark:text-[#787882]">
                        Highlight any verse while reading to quick-access key passages.
                      </p>
                    ) : (
                      bible.highlights.map((hl) => {
                        const bMeta = getBookByNumber(hl.bookNumber);
                        return (
                          <button
                            key={`${hl.translationId}-${hl.bookNumber}-${hl.chapterNumber}-${hl.verseNumber}`}
                            type="button"
                            onClick={() => {
                              bible.setTranslation(hl.translationId);
                              bible.navigateTo(hl.bookNumber, hl.chapterNumber, [hl.verseNumber]);
                            }}
                            className="w-full px-2.5 py-2 rounded-lg border border-[#E6E6EB] dark:border-[#1E1E22] bg-[#F7F7FA] dark:bg-[#0F0F12] text-left text-xs flex items-center justify-between"
                          >
                            <span className="font-medium text-[#111114] dark:text-[#F4F4F6]">
                              {bMeta?.name ?? `Book ${hl.bookNumber}`} {hl.chapterNumber}:{hl.verseNumber}
                            </span>
                            <span className="text-[11px] font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94]">
                              {hl.translationId} · {hl.color}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </section>
          }
          second={
            <SplitPane
              storageKey="bible.center_right.split"
              axis="x"
              defaultRatio={62}
              minFirstPx={220}
              minSecondPx={200}
              collapseBelow="md"
              className="h-full items-stretch"
              first={
                /* CENTER PANE: Desktop Reading Interface + Multi-Verse Actions */
                <section className="@container min-h-[380px] md:min-h-0 h-full rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#101014]/90 backdrop-blur-xl flex flex-col overflow-hidden">

                  {/* Chapter Heading & Typography Controls */}
                  <div className="shrink-0 px-5 py-3.5 border-b border-[#E6E6EB] dark:border-[#1F1F24] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={bible.prevChapter}
                        aria-label="Previous chapter"
                        disabled={
                          bible.activeBook.bookNumber === 1 && bible.prefs.lastChapterNumber === 1
                        }
                        className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-[#111114] dark:text-[#F4F4F6] disabled:opacity-35"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>

                      <div className="min-w-0">
                        <h2 className="text-base font-semibold text-[#111114] dark:text-white truncate">
                          {bible.activeBook.name} {bible.prefs.lastChapterNumber}
                        </h2>
                        <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                          {bible.activeBook.testament === 'OT' ? 'Old Testament' : 'New Testament'} ·{' '}
                          {translationCode} · {bible.chapterVerses.length} verses
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={bible.nextChapter}
                        aria-label="Next chapter"
                        disabled={
                          bible.activeBook.bookNumber === 66 &&
                          bible.prefs.lastChapterNumber === bible.activeBook.chaptersCount
                        }
                        className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-[#111114] dark:text-[#F4F4F6] disabled:opacity-35"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
                      <div className="inline-flex items-center rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] p-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            bible.updatePrefs({
                              fontSizePx: Math.max(12, bible.prefs.fontSizePx - 1),
                            })
                          }
                          aria-label="Decrease font size"
                          className="px-2 py-1 text-xs font-medium text-[#111114] dark:text-[#F4F4F6] hover:bg-white dark:hover:bg-[#232329] rounded"
                        >
                          A-
                        </button>
                        <span className="px-1.5 text-[11px] font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94]">
                          {bible.prefs.fontSizePx}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            bible.updatePrefs({
                              fontSizePx: Math.min(24, bible.prefs.fontSizePx + 1),
                            })
                          }
                          aria-label="Increase font size"
                          className="px-2 py-1 text-xs font-medium text-[#111114] dark:text-[#F4F4F6] hover:bg-white dark:hover:bg-[#232329] rounded"
                        >
                          A+
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={bible.selectAllChapterVerses}
                        title="Select all verses in chapter"
                        aria-label="Select all verses in chapter"
                        className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] inline-flex items-center justify-center shrink-0"
                      >
                        <ListChecks className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={handleCopySelected}
                        disabled={bible.selectedVerses.length === 0}
                        title={copiedNotice ? 'Copied selected verses' : 'Copy selected verses'}
                        aria-label={copiedNotice ? 'Copied selected verses' : 'Copy selected verses'}
                        className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] inline-flex items-center justify-center disabled:opacity-40 shrink-0"
                      >
                        {copiedNotice ? (
                          <Check className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Scrollable Verses */}
                  <div
                    ref={readerScrollRef}
                    className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 space-y-1.5"
                  >
                    {bible.chapterVerses.map((v) => {
                      const isSelected = bible.selectedVerses.includes(v.verseNumber);
                      const key = `${v.translationId}-${v.bookNumber}-${v.chapterNumber}-${v.verseNumber}`;
                      const isBookmarked = bookmarkSet.has(key);
                      const hlColor = highlightMap.get(key);

                      const hlClass =
                        hlColor === 'lime'
                          ? 'bg-[#ECFCCB]/70 dark:bg-[#B5E635]/12'
                          : hlColor === 'amber'
                            ? 'bg-amber-100/70 dark:bg-amber-500/12'
                            : hlColor === 'sky'
                              ? 'bg-sky-100/70 dark:bg-sky-500/12'
                              : '';

                      return (
                        <div
                          key={v.verseNumber}
                          ref={(el) => {
                            verseRowRefs.current.set(v.verseNumber, el);
                          }}
                          className={`group rounded-lg px-3 py-2 transition-colors flex items-start justify-between gap-3 ${hlClass} ${
                            isSelected
                              ? 'ring-1 ring-[#4D7C0F] dark:ring-[#B5E635] bg-[#F7F7FA] dark:bg-[#181A14]'
                              : 'hover:bg-[#F7F7FA] dark:hover:bg-[#16161B]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              const tapKey = `${v.bookNumber}-${v.chapterNumber}-${v.verseNumber}`;
                              const now = Date.now();
                              const isTouchDoubleTap =
                                !e.shiftKey &&
                                !e.metaKey &&
                                !e.ctrlKey &&
                                lastTapRef.current.key === tapKey &&
                                now - lastTapRef.current.at < 320;
                              lastTapRef.current = { key: tapKey, at: now };

                              bible.toggleVerseSelection(v.verseNumber, {
                                shiftKey: e.shiftKey,
                                additive: e.metaKey || e.ctrlKey,
                              });
                              const built = buildScriptureSlides({
                                book: bible.activeBook,
                                chapterNumber: bible.prefs.lastChapterNumber,
                                verses: [v],
                                translationCode,
                                versesPerSlide: 1,
                                includeTranslation: bible.prefs.includeTranslationInSlide,
                                showVerseNumbers: bible.prefs.showVerseNumbers,
                              });
                              if (!built.slides[0]) return;
                              if (isTouchDoubleTap) {
                                onProjectScripture(built.slides[0], built.title, built.slides, 0);
                              } else {
                                onPreviewScripture?.(built.slides[0], built.title, built.slides, 0);
                              }
                            }}
                            onDoubleClick={() => {
                              bible.toggleVerseSelection(v.verseNumber, {});
                              const built = buildScriptureSlides({
                                book: bible.activeBook,
                                chapterNumber: bible.prefs.lastChapterNumber,
                                verses: [v],
                                translationCode,
                                versesPerSlide: 1,
                                includeTranslation: bible.prefs.includeTranslationInSlide,
                                showVerseNumbers: bible.prefs.showVerseNumbers,
                              });
                              if (built.slides[0]) {
                                onProjectScripture(built.slides[0], built.title, built.slides, 0);
                              }
                            }}
                            title="Single tap: Monitor · Double tap: Main Output · Ctrl+←: Prev (Live) · Ctrl+→: Next (Live)"
                            style={{ fontSize: `${bible.prefs.fontSizePx}px` }}
                            className="flex-1 text-left leading-relaxed text-[#111114] dark:text-[#F4F4F6]"
                          >
                            <span className="font-mono-tabular text-xs font-semibold text-[#4D7C0F] dark:text-[#B5E635] mr-2.5 select-none">
                              {v.verseNumber}
                            </span>
                            <span>{v.text}</span>
                          </button>

                          <div className="flex items-center gap-1 opacity-75 group-hover:opacity-100 shrink-0 pt-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                bible.toggleVerseSelection(v.verseNumber, { additive: true })
                              }
                              title="Toggle multi-verse selection"
                              aria-label={`Select verse ${v.verseNumber}`}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                                isSelected
                                  ? 'border-[#4D7C0F] dark:border-[#B5E635] text-[#4D7C0F] dark:text-[#B5E635]'
                                  : 'border-[#E6E6EB] dark:border-[#242429] text-[#6B6B76] dark:text-[#8B8B94]'
                              }`}
                            >
                              {isSelected ? 'Selected' : '+'}
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                void bible.setHighlight(
                                  v,
                                  hlColor === 'lime'
                                    ? 'amber'
                                    : hlColor === 'amber'
                                      ? 'sky'
                                      : hlColor === 'sky'
                                        ? null
                                        : 'lime',
                                )
                              }
                              title="Cycle verse highlight"
                              aria-label={`Highlight verse ${v.verseNumber}`}
                              className={`p-1 rounded hover:bg-white dark:hover:bg-[#232329] ${
                                hlColor
                                  ? 'text-[#4D7C0F] dark:text-[#B5E635]'
                                  : 'text-[#6B6B76] dark:text-[#8B8B94]'
                              }`}
                            >
                              <Highlighter className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => void bible.toggleBookmark(v)}
                              title="Toggle bookmark"
                              aria-label={`Bookmark verse ${v.verseNumber}`}
                              className={`p-1 rounded hover:bg-white dark:hover:bg-[#232329] ${
                                isBookmarked
                                  ? 'text-[#4D7C0F] dark:text-[#B5E635]'
                                  : 'text-[#6B6B76] dark:text-[#8B8B94]'
                              }`}
                            >
                              <Bookmark className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Sticky Presentation Action Footer */}
                  <div className="shrink-0 px-3 @[320px]:px-5 py-3 border-t border-[#E6E6EB] dark:border-[#1F1F24] bg-[#F7F7FA]/80 dark:bg-[#0F0F12] flex flex-wrap items-center justify-between gap-2.5 overflow-hidden">
                    <div className="flex flex-wrap items-center gap-2 text-xs min-w-0 max-w-full">
                      <span className="font-semibold text-[#111114] dark:text-white truncate max-w-full">
                        {bible.selectedPassageSlides?.title ?? 'Select verse(s) to project'}
                      </span>
                      <span className="hidden @[380px]:inline text-[#6B6B76] dark:text-[#8B8B94]">
                        · Tap: Monitor · Double-tap: Live · Ctrl+←: Prev · Ctrl+→: Next
                      </span>
                      <select
                        aria-label="Verses per slide"
                        value={bible.prefs.versesPerSlide}
                        onChange={(e) =>
                          bible.updatePrefs({
                            versesPerSlide: Number(e.target.value) as 1 | 2 | 3 | 4,
                          })
                        }
                        className="px-2 py-1 rounded border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-[11px] text-[#111114] dark:text-[#F4F4F6] max-w-full min-w-0"
                      >
                        <option value={1}>1 verse / slide</option>
                        <option value={2}>2 verses / slide</option>
                        <option value={3}>3 verses / slide</option>
                        <option value={4}>4 verses / slide</option>
                      </select>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                      {segments.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 min-w-0 max-w-full">
                          <select
                            aria-label="Target presentation segment"
                            value={appendTargetSegId}
                            onChange={(e) => setAppendTargetSegId(e.target.value)}
                            className="px-2 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-[11px] text-[#111114] dark:text-[#F4F4F6] w-full @[260px]:w-auto @[260px]:max-w-[140px] max-w-full min-w-0 truncate"
                          >
                            {segments.map((seg) => (
                              <option key={seg.id} value={seg.id}>
                                {seg.title}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={!bible.selectedPassageSlides || !appendTargetSegId}
                            onClick={() => {
                              if (!bible.selectedPassageSlides || !appendTargetSegId) return;
                              onAppendToExistingSegment(
                                appendTargetSegId,
                                bible.selectedPassageSlides.slides,
                              );
                            }}
                            title="Append selected scripture slides to existing sequence"
                            aria-label="Append selected scripture slides to existing sequence"
                            className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1C1C21] inline-flex items-center justify-center disabled:opacity-40 shrink-0"
                          >
                            <ListPlus className="w-3.5 h-3.5 shrink-0" />
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={!bible.selectedPassageSlides}
                        onClick={() => {
                          if (!bible.selectedPassageSlides) return;
                          onQueueNewSegment(
                            bible.selectedPassageSlides.title,
                            bible.selectedPassageSlides.slides,
                          );
                        }}
                        title="Add selection as new service queue segment"
                        aria-label="Add selection as new service queue segment"
                        className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1C1C21] inline-flex items-center justify-center disabled:opacity-40 shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" />
                      </button>

                      <button
                        type="button"
                        disabled={!activePreviewSlide || !bible.selectedPassageSlides}
                        onClick={() => {
                          if (!activePreviewSlide || !bible.selectedPassageSlides) return;
                          onProjectScripture(
                            activePreviewSlide,
                            bible.selectedPassageSlides.title,
                            bible.selectedPassageSlides.slides,
                            previewSlideIdx,
                          );
                        }}
                        title="Send to Main Output"
                        aria-label="Send to Main Output"
                        className="px-3 py-1.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-40 whitespace-nowrap shrink-0"
                      >
                        <Play className="w-3.5 h-3.5 shrink-0 fill-current" />
                        <span>Send</span>
                      </button>
                    </div>
                  </div>
                </section>
              }
              second={
                /* RIGHT PANE: Offline FTS5 Search Engine (Top) + Live Presentation Slide Preview (Bottom) */
                <SplitPane
                  storageKey="bible.search_preview.split"
                  axis="y"
                  defaultRatio={58}
                  minFirstPx={140}
                  minSecondPx={140}
                  collapseBelow="never"
                  className="h-full min-h-[360px] md:min-h-0"
                  first={
                    <section className="@container h-full rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl p-3.5 @[280px]:p-4 flex flex-col gap-3 overflow-hidden">
                      <div className="shrink-0">
                        <h3 className="text-xs font-semibold text-[#111114] dark:text-white">
                          Offline Full-Text Search
                        </h3>
                        <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                          Words, exact &quot;phrases&quot;, or references · Indexed with SQLite FTS5
                        </p>
                      </div>

                      <form onSubmit={handleRunSearch} className="space-y-2 shrink-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <div className="relative flex-1 min-w-[100px]">
                            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B6B76] dark:text-[#8B8B94]" />
                            <input
                              type="text"
                              value={searchDraft}
                              onChange={(e) => setSearchDraft(e.target.value)}
                              placeholder="Search words, &quot;phrase&quot;, or ref..."
                              aria-label="Offline Bible search input"
                              className="w-full pl-8 pr-2.5 py-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-xs text-[#111114] dark:text-[#F4F4F6] placeholder-[#6B6B76] dark:placeholder-[#787882] focus:outline-none focus:ring-2 focus:ring-[#141417] dark:focus:ring-[#B5E635]"
                            />
                          </div>
                          <select
                            aria-label="Search scope"
                            value={bible.searchScope}
                            onChange={(e) => {
                              const nextScope = e.target.value as 'ALL' | 'OT' | 'NT' | 'BOOK';
                              bible.setSearchScope(nextScope);
                              if (searchDraft.trim()) {
                                void bible.runSearch(searchDraft, nextScope);
                              }
                            }}
                            className="px-2 py-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-xs text-[#111114] dark:text-[#F4F4F6] max-w-[116px] shrink-0 focus:outline-none"
                          >
                            <option value="ALL">Entire Bible</option>
                            <option value="OT">Old Test.</option>
                            <option value="NT">New Test.</option>
                            <option value="BOOK">{bible.activeBook.name}</option>
                          </select>
                          <button
                            type="submit"
                            disabled={bible.searching}
                            title="Run offline Bible search"
                            aria-label="Run offline Bible search"
                            className="p-2 rounded-lg bg-[#141417] dark:bg-white text-white dark:text-[#0B0B0D] inline-flex items-center justify-center shrink-0 disabled:opacity-50"
                          >
                            {bible.searching ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Search className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </form>

                      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2 pr-0.5">
                        {!bible.hasSearched ? (
                          <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-1.5">
                            <p className="text-xs font-medium text-[#111114] dark:text-[#F4F4F6]">
                              Instant offline Scripture lookup
                            </p>
                            <p className="text-[11px] text-[#6B6B76] dark:text-[#787882]">
                              Search any word, quoted phrase, or passage reference across {translationCode} without internet.
                            </p>
                          </div>
                        ) : bible.searching ? (
                          <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] py-6 text-center">
                            Querying SQLite FTS5 index...
                          </p>
                        ) : bible.searchResults.length === 0 ? (
                          <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] py-6 text-center">
                            No matching verses in this scope.
                          </p>
                        ) : (
                          bible.searchResults.map((hit) => (
                            <div
                              key={`${hit.bookNumber}-${hit.chapterNumber}-${hit.verseNumber}`}
                              className="p-3 rounded-lg border border-[#E6E6EB] dark:border-[#1E1E22] bg-[#F7F7FA] dark:bg-[#0F0F12] space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    bible.navigateTo(hit.bookNumber, hit.chapterNumber, [
                                      hit.verseNumber,
                                    ])
                                  }
                                  className="text-xs font-semibold text-[#4D7C0F] dark:text-[#B5E635] hover:underline text-left"
                                >
                                  {hit.refKey} · {hit.translationCode}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const bMeta = getBookByNumber(hit.bookNumber);
                                    if (!bMeta) return;
                                    const built = buildScriptureSlides({
                                      book: bMeta,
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
                                    if (built.slides[0]) {
                                      onProjectScripture(built.slides[0], built.title, built.slides, 0);
                                    }
                                  }}
                                  title={`Project ${hit.refKey}`}
                                  aria-label={`Project ${hit.refKey}`}
                                  className="p-1 rounded bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] inline-flex items-center justify-center shrink-0 hover:opacity-90"
                                >
                                  <Play className="w-3 h-3 fill-current" />
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  bible.navigateTo(hit.bookNumber, hit.chapterNumber, [
                                    hit.verseNumber,
                                  ])
                                }
                                className="text-left text-xs text-[#111114] dark:text-[#E4E4E7] leading-relaxed block"
                              >
                                {highlightMatchTokens(hit.text, bible.searchQuery)}
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </section>
                  }
                  second={
                    /* Sanctuary Slide Preview Card */
                    <section className="h-full rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl p-4 flex flex-col gap-3 overflow-hidden">
                      <div className="flex items-center justify-between gap-2 shrink-0">
                        <div className="flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635]" />
                          <h3 className="text-xs font-semibold text-[#111114] dark:text-white">
                            Slide Preview
                          </h3>
                        </div>
                        {previewSlides.length > 1 && (
                          <div className="inline-flex items-center gap-1 text-[11px] font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94]">
                            <button
                              type="button"
                              onClick={() => setPreviewSlideIdx((i) => Math.max(0, i - 1))}
                              disabled={previewSlideIdx === 0}
                              aria-label="Previous preview slide"
                              className="p-0.5 rounded hover:bg-[#EFEFF4] dark:hover:bg-[#1E1E24] disabled:opacity-35"
                            >
                              <ChevronLeft className="w-3.5 h-3.5" />
                            </button>
                            <span>
                              {previewSlideIdx + 1}/{previewSlides.length}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewSlideIdx((i) =>
                                  Math.min(previewSlides.length - 1, i + 1),
                                )
                              }
                              disabled={previewSlideIdx >= previewSlides.length - 1}
                              aria-label="Next preview slide"
                              className="p-0.5 rounded hover:bg-[#EFEFF4] dark:hover:bg-[#1E1E24] disabled:opacity-35"
                            >
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="flex-1 min-h-0 rounded-xl bg-[#08080A] border border-[#1F1F24] p-4 flex flex-col justify-between text-center overflow-y-auto">
                        <div className="flex items-center justify-between text-[10px] text-[#8B8B94] shrink-0">
                          <span className="text-[#B5E635] font-medium">Audience Preview</span>
                          <span>{translationCode}</span>
                        </div>

                        {activePreviewSlide ? (
                          <div className="my-auto py-2 space-y-2">
                            <p className="text-xs font-semibold text-[#B5E635]">
                              {activePreviewSlide.heading}
                            </p>
                            <p className="text-sm font-medium text-white whitespace-pre-line leading-snug">
                              {activePreviewSlide.body}
                            </p>
                          </div>
                        ) : (
                          <p className="text-xs text-[#6B6B76] my-auto">
                            Select one or more verses to preview projection formatting.
                          </p>
                        )}

                        <p className="text-[10px] text-[#787882] truncate shrink-0">
                          {activePreviewSlide?.footer ?? 'Sanctuary Projection'}
                        </p>
                      </div>
                    </section>
                  }
                />
              }
            />
          }
        />
      </ResizableHeightBox>
    </div>
  );
}
