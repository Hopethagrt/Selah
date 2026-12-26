import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  ImagePlus,
  Layers,
  ListPlus,
  Music2,
  Pause,
  Pencil,
  Play,
  Radio,
  Repeat,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  LibraryItem,
  MediaPlaybackSync,
  MediaSlideRef,
  SegmentType,
  SlideItem,
  StoredMediaMeta,
} from '../types';
import {
  createSlideForMedia,
  createSlidesForPdf,
  deleteMediaFile,
  formatBytes,
  formatShortDuration,
  getMediaRecord,
  renameMediaFile,
  updateMediaMetaPatch,
} from '../utils/mediaStore';
import { PdfCanvasRenderer } from './PdfCanvasRenderer';
import type { LocalFolderMediaAsset } from '../utils/desktopBridge';
import { createSlideForLocalFolderAsset } from '../utils/desktopBridge';

export type UnifiedPreviewTarget =
  | { source: 'media'; meta: StoredMediaMeta }
  | { source: 'library'; item: LibraryItem }
  | { source: 'local-asset'; asset: LocalFolderMediaAsset };

interface MediaPreviewModalProps {
  target: UnifiedPreviewTarget | null;
  onClose: () => void;
  onProjectSlides: (
    slide: SlideItem,
    title: string,
    type: SegmentType,
    slides: SlideItem[],
    slideIndex?: number,
  ) => void;
  onQueueSlides: (title: string, type: SegmentType, slides: SlideItem[]) => void;
  onMediaSyncChange?: (sync: MediaPlaybackSync) => void;
  isMediaLive?: boolean;
  backgroundMediaId?: string | null;
  onSetBackgroundMedia?: (mediaRef: MediaSlideRef | null) => void;
  onNotify?: (message: string, tone?: 'info' | 'error') => void;
}

function buildPdfSlides(
  target: UnifiedPreviewTarget,
  liveMeta: StoredMediaMeta,
  totalPages: number,
): SlideItem[] {
  const total = Math.max(1, totalPages);
  if (target.source === 'local-asset') {
    const baseSlide = createSlideForLocalFolderAsset(target.asset);
    return Array.from({ length: total }, (_, idx) => ({
      ...baseSlide,
      id: `${baseSlide.id}-p${idx + 1}`,
      label: `Page ${idx + 1}`,
      mediaRef: baseSlide.mediaRef ? { ...baseSlide.mediaRef, pdfPage: idx + 1 } : undefined,
    }));
  }
  return createSlidesForPdf(liveMeta, total);
}

export function MediaPreviewModal({
  target,
  onClose,
  onProjectSlides,
  onQueueSlides,
  onMediaSyncChange,
  isMediaLive = false,
  backgroundMediaId,
  onSetBackgroundMedia,
  onNotify,
}: MediaPreviewModalProps) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // PDF state
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfTotalPages, setPdfTotalPages] = useState<number>(1);
  const [pageInput, setPageInput] = useState('1');

  // Video playback state
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [loop, setLoop] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [syncLive, setSyncLive] = useState(true);

  // Rename / Delete state (uploaded media only)
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  // Local media display name after inline rename
  const [liveMeta, setLiveMeta] = useState<StoredMediaMeta | null>(null);

  useEffect(() => {
    setEditingName(false);
    setConfirmDelete(false);
    setPdfPage(1);
    setPageInput('1');
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);

    if (!target) {
      setLiveMeta(null);
      setBlob(null);
      setObjectUrl(null);
      return;
    }

    if (target.source === 'local-asset') {
      const asset = target.asset;
      const syntheticKind = asset.kind === 'bible' ? 'other' : asset.kind;
      setLiveMeta({
        id: `local-${asset.id}`,
        name: asset.name,
        originalName: asset.relativePath,
        kind: syntheticKind,
        mimeType: asset.mimeType,
        sizeBytes: asset.sizeBytes,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      setDraftName(asset.name);
      setPdfTotalPages(1);
      setDuration(0);
      setBlob(null);
      setObjectUrl(syntheticKind !== 'pdf' ? asset.streamUrl : null);

      if (syntheticKind === 'pdf') {
        let cancelled = false;
        setLoading(true);
        const loadPdf = asset.file
          ? Promise.resolve<Blob>(asset.file)
          : fetch(asset.streamUrl).then((r) => {
              if (!r.ok) throw new Error('Failed to load PDF');
              return r.blob();
            });
        void loadPdf
          .then((b) => {
            if (!cancelled) {
              setBlob(b);
              setLoading(false);
            }
          })
          .catch(() => {
            if (!cancelled) setLoading(false);
          });
        return () => {
          cancelled = true;
        };
      }
      return;
    }

    if (target.source !== 'media') {
      setLiveMeta(null);
      setBlob(null);
      setObjectUrl(null);
      return;
    }

    const meta = target.meta;
    setLiveMeta(meta);
    setDraftName(meta.name);
    setPdfTotalPages(meta.pageCount ?? 1);
    setDuration(meta.durationSec ?? 0);

    let cancelled = false;
    let url: string | null = null;
    setLoading(true);

    void getMediaRecord(meta.id)
      .then((rec) => {
        if (cancelled) return;
        if (!rec) {
          setBlob(null);
          setObjectUrl(null);
          setLoading(false);
          return;
        }
        setBlob(rec.blob);
        if (rec.kind !== 'pdf') {
          url = URL.createObjectURL(rec.blob);
          setObjectUrl(url);
        } else {
          setObjectUrl(null);
        }
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [target]);

  // Escape & PDF keyboard navigation
  useEffect(() => {
    if (!target) return;
    const handleKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      const inInput =
        el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (!inInput && liveMeta?.kind === 'pdf') {
        if (e.key === 'ArrowRight') {
          setPdfPage((p) => {
            const next = Math.min(pdfTotalPages, p + 1);
            setPageInput(String(next));
            if (isMediaLive) {
              const slides = buildPdfSlides(target, liveMeta, pdfTotalPages);
              onProjectSlides(slides[next - 1], liveMeta.name, 'slide', slides, next - 1);
            }
            return next;
          });
        } else if (e.key === 'ArrowLeft') {
          setPdfPage((p) => {
            const next = Math.max(1, p - 1);
            setPageInput(String(next));
            if (isMediaLive) {
              const slides = buildPdfSlides(target, liveMeta, pdfTotalPages);
              onProjectSlides(slides[next - 1], liveMeta.name, 'slide', slides, next - 1);
            }
            return next;
          });
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [target, onClose, liveMeta, pdfTotalPages, isMediaLive, onProjectSlides]);

  if (!target) return null;

  const pushVideoSync = (overrides?: Partial<MediaPlaybackSync>) => {
    if (!liveMeta || liveMeta.kind !== 'video' || !syncLive || !onMediaSyncChange) return;
    onMediaSyncChange({
      mediaId: liveMeta.id,
      playing,
      muted,
      loop,
      updatedAtMs: Date.now(),
      ...overrides,
    });
  };

  const handleTogglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch(() => {});
      setPlaying(true);
      pushVideoSync({ playing: true, seekSec: video.currentTime });
    } else {
      video.pause();
      setPlaying(false);
      pushVideoSync({ playing: false, seekSec: video.currentTime });
    }
  };

  const handleSeek = (nextSec: number) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(nextSec)) return;
    video.currentTime = nextSec;
    setCurrentTime(nextSec);
    pushVideoSync({ seekSec: nextSec });
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    if (videoRef.current) videoRef.current.muted = nextMuted;
    pushVideoSync({ muted: nextMuted });
  };

  const handleToggleLoop = () => {
    const nextLoop = !loop;
    setLoop(nextLoop);
    if (videoRef.current) videoRef.current.loop = nextLoop;
    pushVideoSync({ loop: nextLoop });
  };

  const goToPdfPage = (pageNum: number) => {
    if (!liveMeta || liveMeta.kind !== 'pdf') return;
    const clamped = Math.max(1, Math.min(pdfTotalPages, pageNum));
    setPdfPage(clamped);
    setPageInput(String(clamped));
    if (isMediaLive) {
      const slides = buildPdfSlides(target, liveMeta, pdfTotalPages);
      onProjectSlides(slides[clamped - 1], liveMeta.name, 'slide', slides, clamped - 1);
    }
  };

  const handleRenameSubmit = async () => {
    if (!liveMeta) return;
    const cleaned = draftName.trim();
    if (!cleaned || cleaned === liveMeta.name) {
      setDraftName(liveMeta.name);
      setEditingName(false);
      return;
    }
    setBusy(true);
    try {
      const updated = await renameMediaFile(liveMeta.id, cleaned);
      if (updated) {
        setLiveMeta(updated);
        setDraftName(updated.name);
        onNotify?.(`Renamed to "${updated.name}".`);
      }
      setEditingName(false);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Rename failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!liveMeta) return;
    setBusy(true);
    try {
      await deleteMediaFile(liveMeta.id);
      onNotify?.(`Deleted "${liveMeta.name}" from offline storage.`);
      onClose();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Delete failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = () => {
    if (!liveMeta) return;
    if (target.source === 'local-asset') {
      const a = document.createElement('a');
      a.href = target.asset.streamUrl;
      a.download = target.asset.relativePath.split('/').pop() || target.asset.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }
    if (!blob) return;
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = liveMeta.originalName || liveMeta.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
  };

  const handleProjectPrimary = () => {
    if (target.source === 'local-asset') {
      const baseSlide = createSlideForLocalFolderAsset(target.asset);
      if (target.asset.kind === 'pdf' && liveMeta) {
        const slides = buildPdfSlides(target, liveMeta, pdfTotalPages);
        onProjectSlides(slides[pdfPage - 1], target.asset.name, 'slide', slides, pdfPage - 1);
      } else {
        onProjectSlides(baseSlide, target.asset.name, 'slide', [baseSlide], 0);
        if (target.asset.kind === 'video') {
          onMediaSyncChange?.({
            mediaId: baseSlide.id,
            playing: true,
            muted,
            loop,
            seekSec: currentTime,
            updatedAtMs: Date.now(),
          });
        }
      }
      onNotify?.(`Projected "${target.asset.name}" to Audience Output.`);
      return;
    }

    if (target.source === 'media' && liveMeta) {
      if (liveMeta.kind === 'pdf') {
        const slides = buildPdfSlides(target, liveMeta, pdfTotalPages);
        onProjectSlides(slides[pdfPage - 1], liveMeta.name, 'slide', slides, pdfPage - 1);
      } else {
        const slide = createSlideForMedia(liveMeta);
        onProjectSlides(slide, liveMeta.name, 'slide', [slide], 0);
        if (liveMeta.kind === 'video') {
          onMediaSyncChange?.({
            mediaId: liveMeta.id,
            playing: true,
            muted,
            loop,
            seekSec: currentTime,
            updatedAtMs: Date.now(),
          });
        }
      }
      onNotify?.(`Projected "${liveMeta.name}" to Audience Output.`);
      return;
    }

    if (target.source === 'library' && target.item.slides[0]) {
      const segType: SegmentType =
        target.item.category === 'song'
          ? 'lyrics'
          : target.item.category === 'scripture'
            ? 'scripture'
            : 'slide';
      onProjectSlides(target.item.slides[0], target.item.title, segType, target.item.slides, 0);
      onNotify?.(`Projected "${target.item.title}" to Audience Output.`);
    }
  };

  const handleQueuePrimary = () => {
    if (target.source === 'local-asset') {
      const slides: SlideItem[] =
        target.asset.kind === 'pdf' && liveMeta
          ? buildPdfSlides(target, liveMeta, pdfTotalPages)
          : [createSlideForLocalFolderAsset(target.asset)];
      onQueueSlides(target.asset.name, 'slide', slides);
      onNotify?.(`Queued "${target.asset.name}" in Run of Show.`);
      return;
    }
    if (target.source === 'media' && liveMeta) {
      const slides =
        liveMeta.kind === 'pdf'
          ? buildPdfSlides(target, liveMeta, pdfTotalPages)
          : [createSlideForMedia(liveMeta)];
      onQueueSlides(liveMeta.name, 'slide', slides);
      onNotify?.(`Queued "${liveMeta.name}" in Run of Show.`);
      return;
    }
    if (target.source === 'library') {
      const segType: SegmentType =
        target.item.category === 'song'
          ? 'lyrics'
          : target.item.category === 'scripture'
            ? 'scripture'
            : 'slide';
      onQueueSlides(target.item.title, segType, target.item.slides);
      onNotify?.(`Queued "${target.item.title}" in Run of Show.`);
    }
  };

  const iconForMedia = (kind: StoredMediaMeta['kind']) => {
    if (kind === 'image') return <ImageIcon className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635]" />;
    if (kind === 'video') return <Film className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635]" />;
    if (kind === 'audio') return <Music2 className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635]" />;
    return <FileText className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635]" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Media preview"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[90vh] rounded-2xl border border-[#E6E6EB] dark:border-white/[0.1] bg-white dark:bg-[#121216] text-[#111114] dark:text-[#F4F4F6] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#E6E6EB] dark:border-[#1F1F24] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {(target.source === 'media' || target.source === 'local-asset') && liveMeta ? (
              iconForMedia(liveMeta.kind)
            ) : (
              <Layers className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
            )}

            {target.source === 'media' && liveMeta && editingName ? (
              <div className="flex items-center gap-1.5 min-w-0 flex-1 max-w-md">
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleRenameSubmit();
                    if (e.key === 'Escape') {
                      setDraftName(liveMeta.name);
                      setEditingName(false);
                    }
                  }}
                  autoFocus
                  className="flex-1 min-w-0 px-2.5 py-1 rounded-md border border-[#4D7C0F] dark:border-[#B5E635] bg-[#F7F7FA] dark:bg-[#0D0D10] text-sm font-medium focus:outline-none"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRenameSubmit()}
                  aria-label="Save new name"
                  className="p-1.5 rounded-md bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D]"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="min-w-0">
                <h3 className="text-sm font-semibold truncate">
                  {(target.source === 'media' || target.source === 'local-asset') && liveMeta
                    ? liveMeta.name
                    : target.source === 'library'
                      ? target.item.title
                      : ''}
                </h3>
                <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94] truncate">
                  {(target.source === 'media' || target.source === 'local-asset') && liveMeta
                    ? `${liveMeta.kind.toUpperCase()} · ${formatBytes(liveMeta.sizeBytes)}${
                        target.source === 'local-asset' ? ` · ${target.asset.folderLabel}` : ''
                      }${
                        liveMeta.width && liveMeta.height ? ` · ${liveMeta.width}×${liveMeta.height}` : ''
                      }${liveMeta.kind === 'pdf' ? ` · ${pdfTotalPages} pages` : ''}${
                        liveMeta.kind === 'video' && duration ? ` · ${formatShortDuration(duration)}` : ''
                      }`
                    : target.source === 'library'
                      ? `${target.item.category.toUpperCase()} · ${target.item.slides.length} slides · ${target.item.subtitle}`
                      : ''}
                </p>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {target.source === 'media' && liveMeta && !editingName && (
              <>
                <button
                  type="button"
                  onClick={() => setEditingName(true)}
                  aria-label="Rename media"
                  className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                {confirmDelete ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDeleteConfirm()}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-medium hover:bg-rose-700 transition-colors whitespace-nowrap"
                  >
                    Confirm Delete
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    aria-label="Delete media"
                    className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] text-[#6B6B76] dark:text-[#8B8B94] hover:text-rose-500 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Preview Body */}
        <div className="flex-1 min-h-0 bg-[#0A0A0C] flex flex-col overflow-hidden">
          {(target.source === 'media' || target.source === 'local-asset') && liveMeta ? (
            loading ? (
              <div className="flex-1 min-h-[260px] flex items-center justify-center text-xs text-[#8B8B94]">
                Loading offline file…
              </div>
            ) : liveMeta.kind === 'image' && objectUrl ? (
              <div className="flex-1 min-h-[260px] max-h-[60vh] p-4 flex items-center justify-center overflow-hidden">
                <img
                  src={objectUrl}
                  alt={liveMeta.name}
                  className="max-w-full max-h-full object-contain rounded-sm"
                />
              </div>
            ) : liveMeta.kind === 'video' && objectUrl ? (
              <div className="flex-1 min-h-0 flex flex-col">
                <div className="flex-1 min-h-[240px] max-h-[54vh] bg-black flex items-center justify-center overflow-hidden">
                  <video
                    ref={videoRef}
                    src={objectUrl}
                    muted={muted}
                    loop={loop}
                    playsInline
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget;
                      if (Number.isFinite(v.duration)) setDuration(v.duration);
                    }}
                    onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                    onPlay={() => setPlaying(true)}
                    onPause={() => setPlaying(false)}
                    onEnded={() => {
                      if (!loop) setPlaying(false);
                    }}
                    className="max-w-full max-h-full object-contain"
                  />
                </div>
                {/* Custom Video Controls */}
                <div className="px-4 py-2.5 bg-[#121216] border-t border-[#1F1F24] flex flex-wrap items-center gap-3 text-xs text-[#F4F4F6]">
                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    aria-label={playing ? 'Pause video' : 'Play video'}
                    className="w-8 h-8 rounded-lg bg-[#B5E635] text-[#0B0B0D] flex items-center justify-center shrink-0 hover:opacity-90"
                  >
                    {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                  </button>

                  <span className="font-mono-tabular text-[11px] text-[#A1A1AA] shrink-0">
                    {formatShortDuration(currentTime) || '0:00'}
                  </span>

                  <input
                    type="range"
                    min={0}
                    max={Math.max(0.1, duration || 0.1)}
                    step={0.1}
                    value={Math.min(currentTime, duration || 0)}
                    onChange={(e) => handleSeek(Number(e.target.value))}
                    aria-label="Seek video"
                    className="flex-1 min-w-[120px] accent-[#B5E635] h-1.5 cursor-pointer"
                  />

                  <span className="font-mono-tabular text-[11px] text-[#A1A1AA] shrink-0">
                    {formatShortDuration(duration) || '0:00'}
                  </span>

                  <button
                    type="button"
                    onClick={handleToggleMute}
                    aria-label={muted ? 'Unmute video' : 'Mute video'}
                    className={`p-1.5 rounded-lg border transition-colors ${
                      muted
                        ? 'border-amber-500/40 text-amber-400 bg-amber-500/10'
                        : 'border-[#242429] text-[#D4D4D8] hover:text-white'
                    }`}
                  >
                    {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleLoop}
                    aria-label="Toggle loop playback"
                    className={`px-2 py-1 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                      loop
                        ? 'border-[#B5E635]/50 text-[#B5E635] bg-[#B5E635]/10'
                        : 'border-[#242429] text-[#8B8B94] hover:text-white'
                    }`}
                  >
                    <Repeat className="w-3 h-3" />
                    Loop
                  </button>

                  <label className="inline-flex items-center gap-1.5 text-[11px] text-[#A1A1AA] cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={syncLive}
                      onChange={(e) => setSyncLive(e.target.checked)}
                      className="accent-[#B5E635] rounded-xs"
                    />
                    Sync Output
                  </label>
                </div>
              </div>
            ) : liveMeta.kind === 'pdf' ? (
              <div className="flex-1 min-h-0 flex flex-col">
                <div className="flex-1 min-h-[300px] h-[56vh] p-4 flex items-center justify-center overflow-hidden bg-[#16161A]">
                  {blob ? (
                    <PdfCanvasRenderer
                      blob={blob}
                      pageNumber={pdfPage}
                      onPageCount={(count) => {
                        setPdfTotalPages(count);
                        if (target.source === 'media' && count !== liveMeta.pageCount) {
                          void updateMediaMetaPatch(liveMeta.id, { pageCount: count });
                        }
                      }}
                      fallbackLabel={`${liveMeta.name} page ${pdfPage}`}
                    />
                  ) : (
                    <span className="text-xs text-[#8B8B94]">PDF file not found in local offline storage.</span>
                  )}
                </div>
                {/* PDF Page Navigation Bar */}
                <div className="px-4 py-2.5 bg-[#121216] border-t border-[#1F1F24] flex flex-wrap items-center justify-between gap-2 text-xs text-[#F4F4F6]">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={pdfPage <= 1}
                      onClick={() => goToPdfPage(pdfPage - 1)}
                      className="px-2.5 py-1.5 rounded-lg border border-[#242429] bg-[#1A1A20] text-[#F4F4F6] disabled:opacity-40 inline-flex items-center gap-1 hover:bg-[#22222A]"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Prev
                    </button>

                    <div className="flex items-center gap-1.5 font-mono-tabular text-[11px] text-[#A1A1AA]">
                      <span>Page</span>
                      <input
                        type="number"
                        min={1}
                        max={pdfTotalPages}
                        value={pageInput}
                        onChange={(e) => setPageInput(e.target.value)}
                        onBlur={() => {
                          const parsed = Number.parseInt(pageInput, 10);
                          goToPdfPage(Number.isFinite(parsed) ? parsed : pdfPage);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            const parsed = Number.parseInt(pageInput, 10);
                            goToPdfPage(Number.isFinite(parsed) ? parsed : pdfPage);
                          }
                        }}
                        aria-label="PDF page number"
                        className="w-14 px-2 py-1 rounded-md border border-[#242429] bg-[#0B0B0E] text-white text-center font-mono-tabular focus:outline-none focus:border-[#B5E635]"
                      />
                      <span>of {pdfTotalPages}</span>
                    </div>

                    <button
                      type="button"
                      disabled={pdfPage >= pdfTotalPages}
                      onClick={() => goToPdfPage(pdfPage + 1)}
                      className="px-2.5 py-1.5 rounded-lg border border-[#242429] bg-[#1A1A20] text-[#F4F4F6] disabled:opacity-40 inline-flex items-center gap-1 hover:bg-[#22222A]"
                    >
                      Next
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <span className="text-[11px] text-[#8B8B94]">
                    {isMediaLive
                      ? 'Live sync on — stepping updates Audience screen'
                      : 'Use Arrow Left / Right to flip pages'}
                  </span>
                </div>
              </div>
            ) : liveMeta.kind === 'audio' && objectUrl ? (
              <div className="flex-1 min-h-[220px] p-8 flex flex-col items-center justify-center gap-4 text-center">
                <div className="w-14 h-14 rounded-2xl border border-white/15 bg-white/5 flex items-center justify-center">
                  <Music2 className="w-7 h-7 text-[#B5E635]" />
                </div>
                <div className="space-y-1">
                  <p className="text-base font-semibold text-white">{liveMeta.name}</p>
                  <p className="text-xs text-[#8B8B94]">{liveMeta.originalName}</p>
                </div>
                <audio src={objectUrl} controls className="w-full max-w-md" />
              </div>
            ) : (
              <div className="flex-1 min-h-[220px] p-8 flex flex-col items-center justify-center gap-3 text-center">
                <div className="w-14 h-14 rounded-2xl border border-white/15 bg-white/5 flex items-center justify-center">
                  <FileText className="w-7 h-7 text-[#B5E635]" />
                </div>
                <p className="text-base font-semibold text-white">{liveMeta.originalName}</p>
                <p className="text-xs text-[#8B8B94]">
                  {liveMeta.mimeType} · {formatBytes(liveMeta.sizeBytes)} · Stored offline in browser
                </p>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="mt-2 px-3.5 py-1.5 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-white hover:bg-white/10 inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Copy
                </button>
              </div>
            )
          ) : target.source === 'library' ? (
            <div className="flex-1 min-h-[240px] max-h-[60vh] overflow-y-auto p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#F7F7FA] dark:bg-[#0D0D10]">
              {target.item.slides.map((sl, idx) => (
                <button
                  key={sl.id || idx}
                  type="button"
                  onClick={() => {
                    const segType: SegmentType =
                      target.item.category === 'song'
                        ? 'lyrics'
                        : target.item.category === 'scripture'
                          ? 'scripture'
                          : 'slide';
                    onProjectSlides(sl, target.item.title, segType, target.item.slides, idx);
                    onNotify?.(`Projected slide ${idx + 1} of "${target.item.title}".`);
                  }}
                  className="text-left rounded-xl border border-[#E6E6EB] dark:border-[#1F1F24] bg-white dark:bg-[#141418] p-3.5 hover:border-[#4D7C0F] dark:hover:border-[#B5E635] transition-colors space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                    <span className="font-mono-tabular">Slide {idx + 1}</span>
                    <span>Click to Project</span>
                  </div>
                  {sl.heading && (
                    <p className="text-xs font-semibold text-[#4D7C0F] dark:text-[#B5E635] truncate">
                      {sl.heading}
                    </p>
                  )}
                  <p className="text-xs text-[#111114] dark:text-[#F4F4F6] whitespace-pre-line line-clamp-4 leading-relaxed">
                    {sl.body}
                  </p>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/* Action Footer */}
        <div className="px-4 py-3 border-t border-[#E6E6EB] dark:border-[#1F1F24] flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#121216] shrink-0">
          <div className="flex items-center gap-2">
            {(target.source === 'media' || target.source === 'local-asset') && liveMeta && (
              <button
                type="button"
                onClick={handleDownload}
                title="Download copy"
                aria-label="Download copy"
                className="p-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] inline-flex items-center justify-center shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            )}
            {onSetBackgroundMedia &&
              liveMeta?.kind === 'image' &&
              (target.source === 'media' || target.source === 'local-asset') && (() => {
                const bgRef: MediaSlideRef = {
                  id: liveMeta.id,
                  kind: 'image',
                  mimeType: liveMeta.mimeType,
                  name: liveMeta.name,
                  ...(target.source === 'local-asset'
                    ? { streamUrl: target.asset.streamUrl }
                    : {}),
                };
                const isActiveBg = backgroundMediaId === bgRef.id;
                return (
                  <button
                    type="button"
                    aria-pressed={isActiveBg}
                    onClick={() => onSetBackgroundMedia(isActiveBg ? null : bgRef)}
                    title={isActiveBg ? 'Remove background image' : 'Use as background for text slides'}
                    aria-label={isActiveBg ? 'Remove background image' : 'Use as background for text slides'}
                    className={`p-2 rounded-lg border inline-flex items-center justify-center shrink-0 transition-colors ${
                      isActiveBg
                        ? 'border-[#4D7C0F]/40 dark:border-[#B5E635]/40 bg-[#ECFCCB] dark:bg-[#B5E635]/15 text-[#3F6212] dark:text-[#B5E635]'
                        : 'border-[#E6E6EB] dark:border-[#242429] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21]'
                    }`}
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                  </button>
                );
              })()}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleQueuePrimary}
              title={
                (target.source === 'media' || target.source === 'local-asset') &&
                liveMeta?.kind === 'pdf'
                  ? `Queue all ${pdfTotalPages} pages`
                  : 'Add to service queue'
              }
              aria-label={
                (target.source === 'media' || target.source === 'local-asset') &&
                liveMeta?.kind === 'pdf'
                  ? `Queue all ${pdfTotalPages} pages`
                  : 'Add to service queue'
              }
              className="p-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] inline-flex items-center justify-center shrink-0"
            >
              <ListPlus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleProjectPrimary}
              className="px-3.5 py-1.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold hover:opacity-90 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Radio className="w-3.5 h-3.5" />
              {(target.source === 'media' || target.source === 'local-asset') &&
              liveMeta?.kind === 'pdf'
                ? `Page ${pdfPage}`
                : 'Project'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
