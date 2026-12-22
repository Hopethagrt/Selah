import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Sparkles, X } from 'lucide-react';
import type { LibraryCategory, SegmentType, SlideItem } from '../types';
import { SplitPane } from './ResizablePanels';

interface Props {
  open: boolean;
  onClose: () => void;
  onAddToService: (title: string, type: SegmentType, slides: SlideItem[]) => void;
  onSaveToLibrary: (category: LibraryCategory, title: string, subtitle: string, slides: SlideItem[]) => void;
}

export function SlideBuilderModal({
  open,
  onClose,
  onAddToService,
  onSaveToLibrary,
}: Props) {
  const [mode, setMode] = useState<'scripture' | 'lyrics' | 'deck'>('scripture');
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    title: string;
    subtitle: string;
    slides: SlideItem[];
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/generate-slides', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: prompt.trim(), mode }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not build slides.');
      }
      setPreview({
        title: data.title || 'Generated Deck',
        subtitle: data.subtitle || '',
        slides: data.slides || [],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate slides.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Build Scripture, Lyric & Sermon Slides"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
    >
      <div className="w-full max-w-2xl rounded-xl border border-[#E6E6EB] dark:border-[#1F1F24] bg-white dark:bg-[#131316] shadow-2xl overflow-hidden flex flex-col max-h-[85vh] animate-scale-in">
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-4 border-b border-[#E6E6EB] dark:border-[#1F1F24]">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[#111114] dark:text-[#F4F4F6]">
              Build Scripture, Lyric & Sermon Slides
            </h2>
            <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
              Format multi-slide passages or sermon notes automatically for sanctuary readability
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close slide builder"
            className="p-2 rounded-lg text-[#6B6B76] hover:text-[#111114] dark:text-[#8B8B94] dark:hover:text-white hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {(() => {
          const formNode = (
            <form onSubmit={handleGenerate} className="space-y-4">
              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#F7F7FA] dark:bg-[#0F0F12] border border-[#E6E6EB] dark:border-[#1F1F24]">
                {(['scripture', 'lyrics', 'deck'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={`px-3.5 py-1.5 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                      mode === m
                        ? 'bg-white dark:bg-[#1E1E24] text-[#111114] dark:text-white shadow-xs'
                        : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                    }`}
                  >
                    {m === 'deck' ? 'Sermon / Announcement' : m}
                  </button>
                ))}
              </div>

              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={4}
                placeholder={
                  mode === 'scripture'
                    ? 'e.g., Psalm 121:1-8 (NIV) split across 3 readable slides'
                    : mode === 'lyrics'
                      ? 'Paste song title and lyrics to split into clean 4-line projection stanzas...'
                      : 'e.g., 3-slide welcome & baptism Sunday announcement deck'
                }
                className="w-full p-3.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-sm text-[#111114] dark:text-[#F4F4F6] placeholder-[#6B6B76] dark:placeholder-[#8B8B94] focus:outline-none focus:ring-2 focus:ring-[#141417] dark:focus:ring-[#B5E635]"
              />

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={loading || !prompt.trim()}
                  className="px-4 py-2 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-sm font-semibold hover:opacity-90 disabled:opacity-40 transition-opacity inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-4 h-4" />
                  {loading ? 'Generating Slides...' : 'Generate Slides'}
                </button>
              </div>

              {error && (
                <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300">
                  {error}
                </div>
              )}
            </form>
          );

          if (!preview) {
            return <div className="p-5 overflow-y-auto overscroll-contain">{formNode}</div>;
          }

          return (
            <div className="p-5 flex-1 min-h-0 flex flex-col">
              <SplitPane
                storageKey="slidebuilder.modal.split"
                axis="y"
                defaultRatio={50}
                minFirstPx={160}
                minSecondPx={140}
                collapseBelow="never"
                showLine
                className="h-[520px] max-h-full"
                first={<div className="h-full overflow-y-auto overscroll-contain pr-0.5">{formNode}</div>}
                second={
                  <div className="h-full flex flex-col gap-3 overflow-y-auto overscroll-contain pr-0.5 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
                      <div>
                        <h3 className="text-sm font-semibold text-[#111114] dark:text-[#F4F4F6]">
                          {preview.title}
                        </h3>
                        <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                          {preview.subtitle} · {preview.slides.length} slides
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const libCat: LibraryCategory =
                              mode === 'lyrics' ? 'song' : mode === 'scripture' ? 'scripture' : 'deck';
                            onSaveToLibrary(libCat, preview.title, preview.subtitle, preview.slides);
                            onClose();
                          }}
                          className="px-3 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] whitespace-nowrap shrink-0"
                        >
                          Save to Library
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const segType: SegmentType =
                              mode === 'lyrics' ? 'lyrics' : mode === 'scripture' ? 'scripture' : 'slide';
                            onAddToService(preview.title, segType, preview.slides);
                            onClose();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#141417] dark:bg-white text-white dark:text-[#0B0B0D] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add to Service
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {preview.slides.map((sl, i) => (
                        <div
                          key={sl.id || i}
                          className="p-3 rounded-lg border border-[#E6E6EB] dark:border-[#1F1F24] bg-[#F7F7FA] dark:bg-[#0F0F12] space-y-1"
                        >
                          <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                            {sl.label} · {sl.heading}
                          </p>
                          <p className="text-xs text-[#111114] dark:text-[#F4F4F6] whitespace-pre-line">
                            {sl.body}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                }
              />
            </div>
          );
        })()}
      </div>
    </div>
  );
}
