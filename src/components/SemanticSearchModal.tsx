import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowRight,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Globe,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import type { OfflineSongRecord } from '../data/publicDomainHymns';
import type { LibraryCategory, LibraryItem, ServiceSegment, SlideItem } from '../types';
import { formatLyricsIntoSlides } from '../utils/lyricFormatter';
import {
  getSavedSearchMode,
  loadAllOfflineSongs,
  parseImportedSongFile,
  removeOfflineSong,
  saveOfflineSong,
  saveSearchMode,
  searchOfflineSongs,
  type SemanticSearchMode,
} from '../utils/offlineSongStore';

type ResultSourceLabel =
  | 'Service'
  | 'Library'
  | 'Public Domain'
  | 'Cached'
  | 'Imported'
  | 'LRCLIB'
  | 'Web Search';

interface SearchResultItem {
  id: string;
  title: string;
  subtitle: string;
  category: 'song' | 'scripture' | 'deck' | 'lyrics' | 'slide' | 'sermon' | 'announcement';
  sourceLabel: ResultSourceLabel;
  score?: number;
  segmentId?: string;
  offlineSongId?: string;
  removable?: boolean;
  sourceUrl?: string;
  summary?: string;
  slides: SlideItem[];
}

interface OnlineWebSource {
  url: string;
  title: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  segments: ServiceSegment[];
  library: LibraryItem[];
  onProjectSlide: (
    slide: SlideItem,
    title: string,
    segmentId?: string,
    slideIndex?: number,
    slides?: SlideItem[],
    type?: 'scripture' | 'lyrics' | 'slide' | 'sermon' | 'announcement',
  ) => void;
  onAddSlidesToService: (
    title: string,
    type: 'scripture' | 'lyrics' | 'slide',
    slides: SlideItem[],
  ) => void;
  onSaveToLibrary: (
    category: LibraryCategory,
    title: string,
    subtitle: string,
    slides: SlideItem[],
  ) => void;
}

function isSafeExternalUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function mapOriginLabel(origin: OfflineSongRecord['origin']): ResultSourceLabel {
  if (origin === 'public_domain') return 'Public Domain';
  if (origin === 'imported') return 'Imported';
  return 'Cached';
}

export function SemanticSearchModal({
  open,
  onClose,
  segments,
  library,
  onProjectSlide,
  onAddSlidesToService,
  onSaveToLibrary,
}: Props) {
  const [mode, setMode] = useState<SemanticSearchMode>(() =>
    typeof window !== 'undefined' ? getSavedSearchMode() : 'offline',
  );
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [offlineSongs, setOfflineSongs] = useState<OfflineSongRecord[]>([]);
  const [onlineResults, setOnlineResults] = useState<SearchResultItem[]>([]);
  const [webSources, setWebSources] = useState<OnlineWebSource[]>([]);
  const [hasSearchedOnline, setHasSearchedOnline] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Reload offline songs whenever modal opens so newly cached/imported songs stay fresh
  useEffect(() => {
    if (!open) return;
    setOfflineSongs(loadAllOfflineSongs());
    setError(null);
    setNotice(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const offlineCounts = useMemo(() => {
    let hymns = 0;
    let cached = 0;
    let imported = 0;
    for (const s of offlineSongs) {
      if (s.origin === 'public_domain') hymns++;
      else if (s.origin === 'cached') cached++;
      else imported++;
    }
    return { hymns, cached, imported };
  }, [offlineSongs]);

  // Compute live Offline results across Service segments + Media Library + Offline Song Store
  const offlineResults = useMemo<SearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    const results: SearchResultItem[] = [];

    if (q) {
      const tokens = Array.from(
        new Set(
          q
            .replace(/[^a-z0-9\s']/g, ' ')
            .split(/\s+/)
            .filter((t) => t.length >= 2),
        ),
      );

      const scoreText = (title: string, extra: string): number => {
        const tl = title.toLowerCase();
        const el = extra.toLowerCase();
        const all = `${tl} ${el}`;
        let raw = 0;
        if (tl === q) raw += 95;
        else if (tl.includes(q)) raw += 55;
        if (el.includes(q)) raw += 38;
        let matched = 0;
        for (const tok of tokens) {
          if (tl.includes(tok)) {
            raw += 16;
            matched++;
          } else if (all.includes(tok)) {
            raw += 7;
            matched++;
          }
        }
        if (raw === 0 || tokens.length === 0) return 0;
        const cov = matched / tokens.length;
        if (cov < 0.4 && !tl.includes(q) && !el.includes(q)) return 0;
        return Math.min(0.99, Math.max(0.25, (raw / 120) * 0.65 + cov * 0.35));
      };

      for (const seg of segments) {
        const extra = `${seg.type} ${seg.speaker || ''} ${seg.slides.map((s) => `${s.heading} ${s.body}`).join(' ')}`;
        const score = scoreText(seg.title, extra);
        if (score > 0) {
          results.push({
            id: `seg-${seg.id}`,
            segmentId: seg.id,
            title: seg.title,
            subtitle: seg.speaker || `${seg.type} segment`,
            category: seg.type,
            sourceLabel: 'Service',
            score,
            slides: seg.slides,
          });
        }
      }

      for (const item of library) {
        const extra = `${item.subtitle} ${item.slides.map((s) => `${s.heading} ${s.body}`).join(' ')}`;
        const score = scoreText(item.title, extra);
        if (score > 0) {
          results.push({
            id: `lib-${item.id}`,
            title: item.title,
            subtitle: item.subtitle,
            category: item.category,
            sourceLabel: 'Library',
            score,
            slides: item.slides,
          });
        }
      }
    }

    const songHits = searchOfflineSongs(query, offlineSongs, q ? 16 : 14);
    for (const { song, score } of songHits) {
      results.push({
        id: `off-${song.id}`,
        offlineSongId: song.id,
        title: song.title,
        subtitle: song.artist || 'Worship Song',
        category: 'song',
        sourceLabel: mapOriginLabel(song.origin),
        score: q ? score : undefined,
        removable: song.origin === 'cached' || song.origin === 'imported',
        sourceUrl: isSafeExternalUrl(song.sourceUrl) ? song.sourceUrl : undefined,
        slides: song.slides,
      });
    }

    if (q) {
      results.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    }
    return results;
  }, [query, segments, library, offlineSongs]);

  if (!open) return null;

  const switchMode = (nextMode: SemanticSearchMode) => {
    setMode(nextMode);
    saveSearchMode(nextMode);
    setError(null);
    setNotice(null);
    setExpandedId(null);
  };

  const runOnlineSearch = async (overrideQuery?: string, forceWeb = false) => {
    const activeQuery = (overrideQuery ?? query).trim();
    if (!activeQuery) return;
    setLoading(true);
    setError(null);
    setNotice(null);
    setHasSearchedOnline(true);
    setExpandedId(null);

    try {
      const res = await fetch('/api/lyrics/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: activeQuery, forceWeb }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Online song search failed.');
      }

      const combined: SearchResultItem[] = [];
      let cachedCount = 0;

      const lrclibList = Array.isArray(data.lrclibMatches) ? data.lrclibMatches : [];
      for (const item of lrclibList) {
        const title = typeof item.title === 'string' ? item.title : '';
        const artist = typeof item.artist === 'string' ? item.artist : '';
        const lyrics = typeof item.lyrics === 'string' ? item.lyrics : '';
        if (!title || !lyrics) continue;

        const slides = formatLyricsIntoSlides(lyrics, title, artist || undefined);
        if (slides.length === 0) continue;

        // Auto-cache every online full-lyric song for offline reuse
        const cachedRec = saveOfflineSong({
          title,
          artist,
          lyrics,
          origin: 'cached',
          sourceUrl: typeof item.sourceUrl === 'string' ? item.sourceUrl : undefined,
        });
        cachedCount++;

        combined.push({
          id: `on-lrc-${item.id}`,
          offlineSongId: cachedRec.id,
          title,
          subtitle: [artist, item.album].filter(Boolean).join(' · ') || 'Public Lyrics Match',
          category: 'song',
          sourceLabel: 'LRCLIB',
          sourceUrl: isSafeExternalUrl(item.sourceUrl) ? item.sourceUrl : undefined,
          slides,
        });
      }

      if (cachedCount > 0) {
        setOfflineSongs(loadAllOfflineSongs());
        setNotice(`Auto-cached ${cachedCount} song${cachedCount === 1 ? '' : 's'} for offline reuse.`);
      }

      const webList = Array.isArray(data.webMatches) ? data.webMatches : [];
      for (const item of webList) {
        const title = typeof item.title === 'string' ? item.title : '';
        if (!title) continue;
        const artist = typeof item.artist === 'string' ? item.artist : '';
        const lyricHint = typeof item.lyricHint === 'string' ? item.lyricHint.trim() : '';
        const summary = typeof item.summary === 'string' ? item.summary.trim() : '';
        const slides = lyricHint
          ? formatLyricsIntoSlides(lyricHint, title, artist || undefined)
          : [];
        combined.push({
          id: `on-web-${item.id}`,
          title,
          subtitle: artist || 'Web Search Result',
          category: 'song',
          sourceLabel: 'Web Search',
          summary,
          sourceUrl: isSafeExternalUrl(item.sourceUrl) ? item.sourceUrl : undefined,
          slides,
        });
      }

      setOnlineResults(combined);
      setWebSources(
        Array.isArray(data.webSources)
          ? data.webSources.filter((s: OnlineWebSource) => isSafeExternalUrl(s?.url))
          : [],
      );

      if (combined.length === 0) {
        const diag = [data.lrclibError, data.webError].filter(Boolean).join(' ');
        if (diag) setError(diag);
      } else if (data.lrclibError && webList.length === 0) {
        setNotice(data.lrclibError);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to reach online song search. Switch to Offline mode to search locally.',
      );
      setOnlineResults([]);
      setWebSources([]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (mode === 'online') {
      void runOnlineSearch();
    } else {
      setNotice(null);
      setError(null);
    }
  };

  const handleImportFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    setError(null);
    setNotice(null);
    let importedCount = 0;
    const errors: string[] = [];

    for (const file of files) {
      try {
        const content = await file.text();
        const parsed = parseImportedSongFile(content, file.name);
        saveOfflineSong({
          title: parsed.title,
          artist: parsed.artist,
          lyrics: parsed.lyrics,
          origin: 'imported',
        });
        importedCount++;
      } catch (err) {
        errors.push(err instanceof Error ? err.message : `Failed to import ${file.name}.`);
      }
    }

    if (importedCount > 0) {
      setOfflineSongs(loadAllOfflineSongs());
      setNotice(
        `Imported ${importedCount} song${importedCount === 1 ? '' : 's'} into your offline library.`,
      );
    }
    if (errors.length > 0) {
      setError(errors.join(' '));
    }
  };

  const handleRemoveOffline = (id: string, title: string) => {
    removeOfflineSong(id);
    setOfflineSongs(loadAllOfflineSongs());
    setNotice(`Removed "${title}" from offline storage.`);
  };

  const handleSaveResultToLibrary = (item: SearchResultItem) => {
    if (item.slides.length === 0) return;
    const cat: LibraryCategory =
      item.category === 'scripture'
        ? 'scripture'
        : item.category === 'deck' || item.category === 'sermon' || item.category === 'announcement'
          ? 'deck'
          : 'song';
    onSaveToLibrary(cat, item.title, item.subtitle, item.slides);
    setSavedIds((prev) => ({ ...prev, [item.id]: true }));
    setNotice(`Saved "${item.title}" to Media Library.`);
  };

  const quickQueries =
    mode === 'offline'
      ? ['Amazing Grace', 'peace like a river', 'Blessed Assurance', 'Holy, Holy, Holy']
      : ['Way Maker', 'Great Are You Lord', '10000 Reasons', 'song about grace and hope'];

  const activeResults = mode === 'offline' ? offlineResults : onlineResults;
  const hasQuery = query.trim().length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Smart Semantic Match"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-fade-in"
    >
      <div className="w-full max-w-2xl rounded-xl border border-[#E6E6EB] dark:border-[#1F1F24] bg-white dark:bg-[#131316] shadow-2xl overflow-hidden flex flex-col max-h-[88vh] animate-scale-in">
        {/* Header with Offline / Online Toggle */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-[#E6E6EB] dark:border-[#1F1F24]">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[#111114] dark:text-[#F4F4F6]">
              Smart Semantic Match
            </h2>
            <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
              {mode === 'offline'
                ? 'Search service slides, library, public-domain hymns, cached & imported songs'
                : 'Search LRCLIB lyrics DB & AI web search — full songs auto-cache offline'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Song search mode"
              className="inline-flex items-center p-0.5 rounded-lg bg-[#F5F5F7] dark:bg-[#0F0F12] border border-[#E6E6EB] dark:border-[#1F1F24]"
            >
              <button
                type="button"
                onClick={() => switchMode('offline')}
                aria-pressed={mode === 'offline'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  mode === 'offline'
                    ? 'bg-white dark:bg-[#1E1E24] text-[#111114] dark:text-white shadow-2xs'
                    : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                }`}
              >
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                Offline
              </button>
              <button
                type="button"
                onClick={() => switchMode('online')}
                aria-pressed={mode === 'online'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  mode === 'online'
                    ? 'bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] font-semibold'
                    : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                }`}
              >
                <Globe className="w-3.5 h-3.5 shrink-0" />
                Online
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close semantic search"
              className="p-2 rounded-lg text-[#6B6B76] hover:text-[#111114] dark:text-[#8B8B94] dark:hover:text-white hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search Form */}
        <form onSubmit={handleSubmit} className="shrink-0 p-4 sm:p-5 pb-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B6B76] dark:text-[#8B8B94]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  mode === 'offline'
                    ? 'Search song title, lyric phrase, artist, or slide...'
                    : 'Search song title, artist, partial lyric, or theme...'
                }
                autoFocus
                className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-sm text-[#111114] dark:text-[#F4F4F6] placeholder-[#6B6B76] dark:placeholder-[#8B8B94] focus:outline-none focus:ring-2 focus:ring-[#141417] dark:focus:ring-[#B5E635]"
              />
            </div>

            {mode === 'online' ? (
              <button
                type="submit"
                disabled={loading || !hasQuery}
                className="px-4 py-2.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-sm font-semibold hover:opacity-90 disabled:opacity-40 transition-opacity whitespace-nowrap shrink-0"
              >
                {loading ? 'Searching...' : 'Search Online'}
              </button>
            ) : (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.cho,.chopro,.chordpro,.xml"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleImportFiles(e)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Import TXT, ChordPro, or OpenLyrics XML song files"
                  className="px-3.5 py-2.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#18181C] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1F1F24] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  Import Song
                </button>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="text-[#6B6B76] dark:text-[#8B8B94]">Try:</span>
              {quickQueries.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => {
                    setQuery(sample);
                    if (mode === 'online') void runOnlineSearch(sample);
                  }}
                  className="text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white underline underline-offset-4 transition-colors"
                >
                  {sample}
                </button>
              ))}
            </div>

            {mode === 'offline' ? (
              <span className="text-[11px] font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94]">
                {offlineCounts.hymns} hymns
                {offlineCounts.cached > 0 ? ` · ${offlineCounts.cached} cached` : ''}
                {offlineCounts.imported > 0 ? ` · ${offlineCounts.imported} imported` : ''}
              </span>
            ) : (
              hasSearchedOnline && hasQuery && !loading && (
                <button
                  type="button"
                  onClick={() => void runOnlineSearch(query, true)}
                  className="text-[11px] font-medium text-[#4D7C0F] dark:text-[#B5E635] hover:underline whitespace-nowrap"
                >
                  Include AI Web Search
                </button>
              )
            )}
          </div>
        </form>

        {/* Scrollable Results Region */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 pb-5 space-y-2.5">
          {notice && (
            <div className="px-3 py-2 rounded-lg border border-[#4D7C0F]/25 dark:border-[#B5E635]/30 bg-[#ECFCCB]/60 dark:bg-[#B5E635]/10 text-xs text-[#3F6212] dark:text-[#B5E635] flex items-center justify-between gap-2">
              <span className="min-w-0 break-words">{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
                className="shrink-0 opacity-70 hover:opacity-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300 flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 flex-1 break-words">{error}</span>
              {mode === 'online' && (
                <button
                  type="button"
                  onClick={() => switchMode('offline')}
                  className="px-2.5 py-1 rounded-md border border-rose-500/30 bg-white/80 dark:bg-[#18181C] text-[#111114] dark:text-[#F4F4F6] text-[11px] font-medium whitespace-nowrap shrink-0"
                >
                  Switch to Offline
                </button>
              )}
            </div>
          )}

          {loading ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-24 rounded-xl bg-[#F7F7FA] dark:bg-[#1C1C21] animate-pulse"
                />
              ))}
            </div>
          ) : mode === 'online' && !hasSearchedOnline ? (
            <div className="py-10 px-4 text-center space-y-2">
              <p className="text-sm font-medium text-[#111114] dark:text-[#F4F4F6]">
                Search songs &amp; lyrics online
              </p>
              <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] max-w-md mx-auto leading-relaxed">
                Enter a worship song title, artist, partial lyric, or theme. Full matches from LRCLIB are split into 2–4 line slides and auto-cached for offline use.
              </p>
            </div>
          ) : activeResults.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-3">
              <p className="text-sm text-[#6B6B76] dark:text-[#8B8B94]">
                {mode === 'offline'
                  ? 'No matching songs or slides found in your offline library.'
                  : 'No online matches found for this query.'}
              </p>
              {mode === 'offline' ? (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      switchMode('online');
                      if (hasQuery) void runOnlineSearch(query);
                    }}
                    className="px-3.5 py-2 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold hover:opacity-90 inline-flex items-center gap-1.5"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    Search Online Instead
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3.5 py-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] inline-flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Import Song File
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => switchMode('offline')}
                  className="px-3.5 py-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] inline-flex items-center gap-1.5"
                >
                  <WifiOff className="w-3.5 h-3.5" />
                  Switch to Offline Library
                </button>
              )}
            </div>
          ) : (
            <>
              {activeResults.map((item) => {
                const firstSlide = item.slides[0];
                const isExpanded = expandedId === item.id;
                const isSaved = Boolean(savedIds[item.id]);

                return (
                  <div
                    key={item.id}
                    className="p-3.5 sm:p-4 rounded-xl border border-[#E6E6EB] dark:border-[#1F1F24] bg-[#F7F7FA] dark:bg-[#0F0F12] space-y-3 overflow-hidden min-w-0"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 basis-[200px] space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                          <span
                            className={
                              item.sourceLabel === 'LRCLIB' || item.sourceLabel === 'Cached'
                                ? 'font-medium text-[#4D7C0F] dark:text-[#B5E635]'
                                : 'font-medium'
                            }
                          >
                            {item.sourceLabel}
                          </span>
                          {item.slides.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums font-mono-tabular">
                                {item.slides.length} slide{item.slides.length === 1 ? '' : 's'}
                              </span>
                            </>
                          )}
                          {typeof item.score === 'number' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums font-mono-tabular">
                                {Math.round(item.score * 100)}% match
                              </span>
                            </>
                          )}
                        </div>

                        <h3 className="text-sm font-semibold text-[#111114] dark:text-[#F4F4F6] truncate">
                          {item.title}
                        </h3>
                        <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] truncate">
                          {item.subtitle}
                        </p>

                        {firstSlide ? (
                          <p className="text-xs text-[#6B6B76] dark:text-[#A1A1AA] line-clamp-2 whitespace-pre-line break-words pt-0.5">
                            {firstSlide.body}
                          </p>
                        ) : item.summary ? (
                          <p className="text-xs text-[#6B6B76] dark:text-[#A1A1AA] line-clamp-2 break-words pt-0.5">
                            {item.summary}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 max-w-full min-w-0">
                        {item.slides.length > 0 && !item.segmentId && (
                          <button
                            type="button"
                            onClick={() => handleSaveResultToLibrary(item)}
                            disabled={isSaved}
                            className="px-2.5 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1F1F24] transition-colors inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-65"
                          >
                            {isSaved ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635]" />
                                Saved
                              </>
                            ) : (
                              <>
                                <BookmarkPlus className="w-3.5 h-3.5" />
                                Save
                              </>
                            )}
                          </button>
                        )}

                        {item.slides.length > 0 && !item.segmentId && (
                          <button
                            type="button"
                            onClick={() => {
                              const segType =
                                item.category === 'scripture'
                                  ? 'scripture'
                                  : item.category === 'deck' ||
                                      item.category === 'sermon' ||
                                      item.category === 'announcement'
                                    ? 'slide'
                                    : 'lyrics';
                              onAddSlidesToService(item.title, segType, item.slides);
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1F1F24] transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Queue
                          </button>
                        )}

                        {firstSlide && (
                          <button
                            type="button"
                            onClick={() => {
                              const segType =
                                item.category === 'scripture'
                                  ? 'scripture'
                                  : item.category === 'sermon'
                                    ? 'sermon'
                                    : item.category === 'announcement'
                                      ? 'announcement'
                                      : item.category === 'deck' || item.category === 'slide'
                                        ? 'slide'
                                        : 'lyrics';
                              onProjectSlide(
                                firstSlide,
                                item.title,
                                item.segmentId,
                                0,
                                item.slides,
                                segType,
                              );
                              onClose();
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold hover:opacity-90 transition-opacity inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Play className="w-3.5 h-3.5" />
                            Project
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        )}

                        {item.sourceUrl && (
                          <a
                            href={item.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open source for ${item.title}`}
                            title="Open source link"
                            className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-[#6B6B76] hover:text-[#111114] dark:text-[#8B8B94] dark:hover:text-white transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}

                        {item.removable && item.offlineSongId && (
                          <button
                            type="button"
                            onClick={() => handleRemoveOffline(item.offlineSongId!, item.title)}
                            aria-label={`Remove ${item.title} from offline library`}
                            title="Remove from offline storage"
                            className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-[#6B6B76] hover:text-rose-600 dark:text-[#8B8B94] dark:hover:text-rose-400 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Inline Expandable Slide Preview */}
                    {item.slides.length > 0 && (
                      <div className="pt-1 border-t border-[#E6E6EB]/70 dark:border-[#1F1F24]/80">
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : item.id)}
                          className="text-[11px] font-medium text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white inline-flex items-center gap-1 transition-colors"
                        >
                          {isExpanded ? (
                            <>
                              <ChevronUp className="w-3.5 h-3.5" />
                              Hide slides
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-3.5 h-3.5" />
                              Preview {item.slides.length} slide{item.slides.length === 1 ? '' : 's'}
                            </>
                          )}
                        </button>

                        {isExpanded && (
                          <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {item.slides.map((sl, idx) => (
                              <button
                                key={sl.id || idx}
                                type="button"
                                onClick={() => {
                                  const segType =
                                    item.category === 'scripture'
                                      ? 'scripture'
                                      : item.category === 'sermon'
                                        ? 'sermon'
                                        : item.category === 'announcement'
                                          ? 'announcement'
                                          : item.category === 'deck' || item.category === 'slide'
                                            ? 'slide'
                                            : 'lyrics';
                                  onProjectSlide(sl, item.title, item.segmentId, idx, item.slides, segType);
                                  onClose();
                                }}
                                className="text-left p-2.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] hover:border-[#4D7C0F] dark:hover:border-[#B5E635] transition-colors space-y-1 min-w-0"
                              >
                                <span className="block text-[10px] font-mono-tabular uppercase tracking-wide text-[#6B6B76] dark:text-[#8B8B94]">
                                  {sl.label || `Slide ${idx + 1}`}
                                </span>
                                <span className="block text-xs text-[#111114] dark:text-[#F4F4F6] whitespace-pre-line break-words leading-relaxed">
                                  {sl.body}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {mode === 'online' && webSources.length > 0 && (
                <div className="pt-2 border-t border-[#E6E6EB] dark:border-[#1F1F24] space-y-1.5">
                  <p className="text-[11px] font-medium text-[#6B6B76] dark:text-[#8B8B94]">
                    Web search sources
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {webSources.map((src) => (
                      <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-[#4D7C0F] dark:text-[#B5E635] hover:underline inline-flex items-center gap-1 max-w-full truncate"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        <span className="truncate">{src.title}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
