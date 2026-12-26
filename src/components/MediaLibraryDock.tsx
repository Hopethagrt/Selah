import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  Check,
  Eye,
  FileText,
  Film,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  ImagePlus,
  Layers,
  ListPlus,
  Maximize2,
  Music2,
  Pencil,
  Radio,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { LibraryItem, MediaSlideRef, SegmentType, SlideItem, StoredMediaMeta } from '../types';
import {
  createSlideForMedia,
  createSlidesForPdf,
  deleteMediaFile,
  formatBytes,
  formatShortDuration,
  renameMediaFile,
  saveMediaFiles,
} from '../utils/mediaStore';
import {
  createSlideForLocalFolderAsset,
  listLocalFoldersSnapshot,
  pickAndMountLocalFolder,
  rescanLocalFolders,
  subscribeLocalFolders,
  unmountLocalFolder,
  type LocalFolderMediaAsset,
  type MountedLocalFolder,
} from '../utils/desktopBridge';
import type { UnifiedPreviewTarget } from './MediaPreviewModal';

export type MediaTabId = 'all' | 'images' | 'videos' | 'pdfs' | 'songs' | 'slides';

const MEDIA_TABS: Array<{ id: MediaTabId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'images', label: 'Images' },
  { id: 'videos', label: 'Videos' },
  { id: 'pdfs', label: 'PDFs' },
  { id: 'songs', label: 'Songs' },
  { id: 'slides', label: 'Slides' },
];

type UnifiedEntry =
  | {
      key: string;
      source: 'media';
      title: string;
      subtitle: string;
      tabBucket: MediaTabId;
      meta: StoredMediaMeta;
    }
  | {
      key: string;
      source: 'library';
      title: string;
      subtitle: string;
      tabBucket: MediaTabId;
      item: LibraryItem;
    }
  | {
      key: string;
      source: 'local';
      title: string;
      subtitle: string;
      tabBucket: MediaTabId;
      asset: LocalFolderMediaAsset;
    };

interface MediaLibraryDockProps {
  uploadedMedia: StoredMediaMeta[];
  library: LibraryItem[];
  externalTab?: MediaTabId;
  extraActionLabel?: string;
  onExtraAction?: () => void;
  onProjectSlides: (
    slide: SlideItem,
    title: string,
    type: SegmentType,
    slides: SlideItem[],
    slideIndex?: number,
  ) => void;
  onQueueSlides: (title: string, type: SegmentType, slides: SlideItem[]) => void;
  onPreview: (target: UnifiedPreviewTarget) => void;
  onOpenFullLibrary: () => void;
  backgroundMediaId?: string | null;
  onSetBackgroundMedia?: (mediaRef: MediaSlideRef | null) => void;
  onNotify?: (message: string, tone?: 'info' | 'error') => void;
}

export function MediaLibraryDock({
  uploadedMedia,
  library,
  externalTab,
  extraActionLabel,
  onExtraAction,
  onProjectSlides,
  onQueueSlides,
  onPreview,
  onOpenFullLibrary,
  backgroundMediaId,
  onSetBackgroundMedia,
  onNotify,
}: MediaLibraryDockProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);

  const [activeTab, setActiveTab] = useState<MediaTabId>(externalTab ?? 'all');

  useEffect(() => {
    if (externalTab) {
      setActiveTab(externalTab);
    }
  }, [externalTab]);
  const [query, setQuery] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Inline rename / delete confirmation
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Direct local watch folders (Rust native FS on desktop or Browser File System Access)
  const [mountedFolders, setMountedFolders] = useState<MountedLocalFolder[]>([]);
  const [localAssets, setLocalAssets] = useState<LocalFolderMediaAsset[]>([]);
  const [linkingFolder, setLinkingFolder] = useState(false);

  useEffect(() => {
    let active = true;
    const loadFolders = () => {
      void listLocalFoldersSnapshot()
        .then((snap) => {
          if (!active) return;
          setMountedFolders(snap.folders);
          setLocalAssets(snap.assets);
        })
        .catch(() => {});
    };
    loadFolders();
    const unsub = subscribeLocalFolders(loadFolders);
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const handleLinkLocalFolder = async () => {
    setLinkingFolder(true);
    try {
      const snap = await pickAndMountLocalFolder();
      if (snap) {
        setMountedFolders(snap.folders);
        setLocalAssets(snap.assets);
        onNotify?.(
          `Linked local folder (${snap.assets.length} media ${snap.assets.length === 1 ? 'file' : 'files'} indexed directly).`,
        );
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Could not link local folder.', 'error');
    } finally {
      setLinkingFolder(false);
    }
  };

  const handleRescanFolders = async () => {
    try {
      const snap = await rescanLocalFolders();
      setMountedFolders(snap.folders);
      setLocalAssets(snap.assets);
      onNotify?.(`Rescanned local folders (${snap.assets.length} items).`);
    } catch {
      onNotify?.('Rescan failed.', 'error');
    }
  };

  const handleUnmountFolder = async (folderId: string, label: string) => {
    try {
      const snap = await unmountLocalFolder(folderId);
      setMountedFolders(snap.folders);
      setLocalAssets(snap.assets);
      onNotify?.(`Unlinked folder "${label}".`);
    } catch {
      onNotify?.('Could not unlink folder.', 'error');
    }
  };

  const unifiedEntries = useMemo<UnifiedEntry[]>(() => {
    const mediaRows: UnifiedEntry[] = uploadedMedia.map((meta) => {
      const bucket: MediaTabId =
        meta.kind === 'image'
          ? 'images'
          : meta.kind === 'video'
            ? 'videos'
            : meta.kind === 'pdf'
              ? 'pdfs'
              : meta.kind === 'audio'
                ? 'songs'
                : 'slides';
      const detailParts = [formatBytes(meta.sizeBytes)];
      if (meta.kind === 'pdf' && meta.pageCount) detailParts.push(`${meta.pageCount}p`);
      if (meta.kind === 'video' && meta.durationSec) detailParts.push(formatShortDuration(meta.durationSec));
      return {
        key: `m:${meta.id}`,
        source: 'media',
        title: meta.name,
        subtitle: detailParts.join(' · '),
        tabBucket: bucket,
        meta,
      };
    });

    const localRows: UnifiedEntry[] = localAssets
      .filter((a) => a.kind !== 'bible')
      .map((asset) => {
        const bucket: MediaTabId =
          asset.kind === 'image'
            ? 'images'
            : asset.kind === 'video'
              ? 'videos'
              : asset.kind === 'pdf'
                ? 'pdfs'
                : asset.kind === 'audio'
                  ? 'songs'
                  : 'slides';
        return {
          key: `f:${asset.id}`,
          source: 'local',
          title: asset.name,
          subtitle: `${asset.folderLabel} · ${formatBytes(asset.sizeBytes)}`,
          tabBucket: bucket,
          asset,
        };
      });

    const libraryRows: UnifiedEntry[] = library.map((item) => {
      const bucket: MediaTabId = item.category === 'song' ? 'songs' : 'slides';
      return {
        key: `l:${item.id}`,
        source: 'library',
        title: item.title,
        subtitle: `${item.category === 'scripture' ? 'Scripture' : item.category === 'song' ? 'Song' : 'Deck'} · ${
          item.slides.length === 1 ? '1 slide' : `${item.slides.length} slides`
        }`,
        tabBucket: bucket,
        item,
      };
    });

    return [...mediaRows, ...localRows, ...libraryRows];
  }, [uploadedMedia, localAssets, library]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return unifiedEntries.filter((entry) => {
      if (activeTab !== 'all' && entry.tabBucket !== activeTab) return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.subtitle.toLowerCase().includes(q) ||
        (entry.source === 'media' && entry.meta.originalName.toLowerCase().includes(q)) ||
        (entry.source === 'local' && entry.asset.relativePath.toLowerCase().includes(q))
      );
    });
  }, [unifiedEntries, activeTab, query]);

  const handleFilesSelected = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setUploadError(null);
    try {
      const { saved, rejected } = await saveMediaFiles(files);
      if (saved.length > 0) {
        onNotify?.(
          saved.length === 1
            ? `Saved "${saved[0].name}" locally for offline use.`
            : `Saved ${saved.length} files locally for offline use.`,
        );
        setSelectedKey(`m:${saved[0].id}`);
      }
      if (rejected.length > 0) {
        const msg = rejected.map((r) => `${r.name}: ${r.reason}`).join(' · ');
        setUploadError(msg);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to save uploaded files.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDragEnter = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDragLeave = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    void handleFilesSelected(e.dataTransfer.files);
  };

  const handleProjectEntry = (entry: UnifiedEntry) => {
    if (entry.source === 'local') {
      const slide = createSlideForLocalFolderAsset(entry.asset);
      onProjectSlides(slide, entry.asset.name, 'slide', [slide], 0);
      onNotify?.(`Projected "${entry.title}".`);
      return;
    }
    if (entry.source === 'media') {
      if (entry.meta.kind === 'pdf') {
        const slides = createSlidesForPdf(entry.meta);
        onProjectSlides(slides[0], entry.meta.name, 'slide', slides, 0);
      } else {
        const slide = createSlideForMedia(entry.meta);
        onProjectSlides(slide, entry.meta.name, 'slide', [slide], 0);
      }
      onNotify?.(`Projected "${entry.title}".`);
      return;
    }
    if (entry.item.slides[0]) {
      const segType: SegmentType =
        entry.item.category === 'song'
          ? 'lyrics'
          : entry.item.category === 'scripture'
            ? 'scripture'
            : 'slide';
      onProjectSlides(entry.item.slides[0], entry.item.title, segType, entry.item.slides, 0);
      onNotify?.(`Projected "${entry.title}".`);
    }
  };

  const handleQueueEntry = (entry: UnifiedEntry) => {
    if (entry.source === 'local') {
      const slide = createSlideForLocalFolderAsset(entry.asset);
      onQueueSlides(entry.asset.name, 'slide', [slide]);
      onNotify?.(`Queued "${entry.title}".`);
      return;
    }
    if (entry.source === 'media') {
      const slides =
        entry.meta.kind === 'pdf'
          ? createSlidesForPdf(entry.meta)
          : [createSlideForMedia(entry.meta)];
      onQueueSlides(entry.meta.name, 'slide', slides);
      onNotify?.(`Queued "${entry.title}".`);
      return;
    }
    const segType: SegmentType =
      entry.item.category === 'song'
        ? 'lyrics'
        : entry.item.category === 'scripture'
          ? 'scripture'
          : 'slide';
    onQueueSlides(entry.item.title, segType, entry.item.slides);
    onNotify?.(`Queued "${entry.title}".`);
  };

  const handleCommitRename = async (id: string) => {
    const cleaned = renameDraft.trim();
    if (!cleaned) {
      setRenamingId(null);
      return;
    }
    try {
      await renameMediaFile(id, cleaned);
      onNotify?.(`Renamed to "${cleaned}".`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Rename failed.', 'error');
    } finally {
      setRenamingId(null);
    }
  };

  const handleDelete = async (meta: StoredMediaMeta) => {
    try {
      await deleteMediaFile(meta.id);
      if (selectedKey === `m:${meta.id}`) setSelectedKey(null);
      setConfirmDeleteId(null);
      onNotify?.(`Deleted "${meta.name}".`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const renderThumb = (entry: UnifiedEntry) => {
    if (entry.source === 'local') {
      const { asset } = entry;
      if (asset.kind === 'image') {
        return <img src={asset.streamUrl} alt="" className="w-full h-full object-cover" loading="lazy" />;
      }
      if (asset.kind === 'video') return <Film className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635]" />;
      if (asset.kind === 'audio') return <Music2 className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635]" />;
      return <FileText className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635]" />;
    }
    if (entry.source === 'media') {
      const { meta } = entry;
      if (meta.thumbnailDataUrl) {
        return (
          <img
            src={meta.thumbnailDataUrl}
            alt=""
            className="w-full h-full object-cover"
          />
        );
      }
      if (meta.kind === 'image') return <ImageIcon className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635]" />;
      if (meta.kind === 'video') return <Film className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635]" />;
      if (meta.kind === 'audio') return <Music2 className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635]" />;
      return <FileText className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635]" />;
    }
    return entry.item.category === 'song' ? (
      <Music2 className="w-4 h-4 text-[#6B6B76] dark:text-[#9CA3AF]" />
    ) : (
      <Layers className="w-4 h-4 text-[#6B6B76] dark:text-[#9CA3AF]" />
    );
  };

  const emptyMessage =
    activeTab === 'images'
      ? 'No images'
      : activeTab === 'videos'
        ? 'No videos'
        : activeTab === 'pdfs'
          ? 'No PDFs'
          : activeTab === 'songs'
            ? 'No songs'
            : activeTab === 'slides'
              ? 'No slides'
              : 'Drop files here';

  return (
    <section
      id="booth-media-library"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="@container scroll-mt-4 h-full rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl overflow-hidden flex flex-col relative min-w-0 min-h-0"
    >

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/*,application/pdf,audio/*,.ppt,.pptx,.key,.txt,.cho,.xml"
        onChange={(e) => void handleFilesSelected(e.target.files)}
        className="hidden"
        aria-label="Upload media files"
      />

      {/* Drag-and-drop overlay */}
      {isDragging && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-white/90 dark:bg-[#0E0E12]/92 border-2 border-dashed border-[#4D7C0F] dark:border-[#B5E635] rounded-xl pointer-events-none">
          <Upload className="w-6 h-6 text-[#4D7C0F] dark:text-[#B5E635]" />
          <p className="text-xs font-semibold text-[#111114] dark:text-white">
            Drop files to add to Media Library
          </p>
          <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
            Images, Videos, PDFs, Audio &amp; other files saved offline
          </p>
        </div>
      )}

      {/* Dock Header */}
      <div className="px-3.5 py-2 border-b border-[#E6E6EB] dark:border-[#1F1F24] flex flex-wrap items-center justify-between gap-2 shrink-0 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <FolderOpen className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
          <h2 className="text-xs font-semibold text-[#111114] dark:text-[#F4F4F6] truncate">
            Media Library
          </h2>
          <span className="text-[11px] font-mono-tabular text-[#6B6B76] dark:text-[#787882] shrink-0">
            {unifiedEntries.length}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {extraActionLabel && onExtraAction && (
            <button
              type="button"
              onClick={onExtraAction}
              title={extraActionLabel}
              aria-label={extraActionLabel}
              className="p-1.5 rounded-md border border-[#E6E6EB] dark:border-[#242429] text-[#4D7C0F] dark:text-[#B5E635] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C22] transition-colors shrink-0"
            >
              <Search className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            disabled={linkingFolder}
            onClick={() => void handleLinkLocalFolder()}
            title="Link Local Media Folder (Zero-Copy Direct Access)"
            aria-label="Link Local Media Folder"
            className="p-1.5 rounded-md border border-[#E6E6EB] dark:border-[#242429] text-[#4D7C0F] dark:text-[#B5E635] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C22] transition-colors disabled:opacity-50 shrink-0"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            title={uploading ? 'Saving…' : 'Upload media files'}
            aria-label={uploading ? 'Saving…' : 'Upload media files'}
            className="p-1.5 rounded-md bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] hover:opacity-90 transition-opacity disabled:opacity-50 shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenFullLibrary}
            title="Open Full Media Library"
            aria-label="Open Full Media Library"
            className="p-1.5 rounded-md border border-[#E6E6EB] dark:border-[#242429] text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white transition-colors shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Linked Local Watch Folders Strip */}
      {mountedFolders.length > 0 && (
        <div className="px-2.5 py-1.5 border-b border-[#E6E6EB] dark:border-[#1F1F24] bg-[#F7FAEE]/60 dark:bg-[#13170E] flex items-center justify-between gap-2 shrink-0 min-w-0">
          <div className="flex items-center gap-1.5 overflow-x-auto min-w-0">
            {mountedFolders.map((folder) => (
              <span
                key={folder.id}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-[#4D7C0F]/30 dark:border-[#B5E635]/30 bg-white/80 dark:bg-[#0D0D11] text-[10.5px] text-[#111114] dark:text-[#F4F4F6] whitespace-nowrap shrink-0"
                title={folder.rootPath}
              >
                <HardDrive className="w-3 h-3 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
                <span className="font-medium truncate max-w-[120px]">{folder.label}</span>
                <span className="font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94]">
                  {folder.itemCount}
                </span>
                <button
                  type="button"
                  onClick={() => void handleUnmountFolder(folder.id, folder.label)}
                  aria-label={`Unlink ${folder.label}`}
                  className="text-[#6B6B76] hover:text-rose-500 ml-0.5"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void handleRescanFolders()}
            title="Rescan local watch folders"
            aria-label="Rescan local watch folders"
            className="p-1 rounded border border-[#E6E6EB] dark:border-[#242429] text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Tabs + Search */}
      <div className="px-2.5 @[420px]:px-3 py-1.5 border-b border-[#E6E6EB] dark:border-[#1F1F24] flex flex-wrap items-center justify-between gap-2 shrink-0 min-w-0 bg-[#FAFAFC] dark:bg-[#0E0E12]/60">
        <div
          className="flex items-center gap-0.5 @[420px]:gap-1 overflow-x-auto max-w-full pb-0.5"
          role="tablist"
          aria-label="Media categories"
        >
          {MEDIA_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`px-1.5 @[420px]:px-2 py-1 rounded-md text-[10.5px] @[420px]:text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#141417] dark:bg-white text-white dark:text-[#0B0B0D]'
                    : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#1C1C22]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <label className="relative flex-1 min-w-[110px] max-w-[200px] hidden @[440px]:block">
          <Search className="w-3 h-3 text-[#8B8B94] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter media…"
            aria-label="Filter media library"
            className="w-full pl-6 pr-2 py-1 rounded-md border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#141418] text-[11px] text-[#111114] dark:text-[#F4F4F6] placeholder:text-[#8B8B94] focus:outline-none focus:border-[#4D7C0F] dark:focus:border-[#B5E635]"
          />
        </label>
      </div>

      {/* Inline Upload Error Banner */}
      {uploadError && (
        <div className="px-3 py-1.5 bg-rose-500/10 border-b border-rose-500/20 flex items-center justify-between gap-2 text-[11px] text-rose-600 dark:text-rose-400 shrink-0">
          <span className="truncate">{uploadError}</span>
          <button
            type="button"
            onClick={() => setUploadError(null)}
            aria-label="Dismiss upload error"
            className="shrink-0"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Scrollable Catalog Area */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5">
        {filteredEntries.length === 0 ? (
          <div className="h-full min-h-[96px] flex flex-col items-center justify-center text-center px-3 py-4 gap-2 rounded-lg border border-dashed border-[#E6E6EB] dark:border-[#26262E]">
            <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
              {emptyMessage}
            </p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Choose Files"
              aria-label="Choose Files"
              className="p-2 rounded-md border border-[#E6E6EB] dark:border-[#2A2A32] bg-white dark:bg-[#16161C] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1F1F26]"
            >
              <Upload className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 @[420px]:grid-cols-2 items-start gap-2">
            {filteredEntries.map((entry) => {
              const selected = selectedKey === entry.key;
              const isUploaded = entry.source === 'media';
              const isRenaming = isUploaded && renamingId === entry.meta.id;
              const isConfirmingDel = isUploaded && confirmDeleteId === entry.meta.id;

              return (
                <div
                  key={entry.key}
                  onClick={() => {
                    if (!isRenaming) setSelectedKey(selected ? null : entry.key);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedKey(selected ? null : entry.key);
                    }
                  }}
                  className={`group rounded-lg border p-2 transition-colors cursor-pointer min-w-0 ${
                    selected
                      ? 'border-[#4D7C0F] dark:border-[#B5E635] bg-[#F7FAEE] dark:bg-[#B5E635]/[0.07]'
                      : 'border-[#E6E6EB] dark:border-[#22222A] bg-[#FAFAFC] dark:bg-[#16161B] hover:border-[#C7C7D1] dark:hover:border-[#34343E]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-md overflow-hidden border border-[#E6E6EB] dark:border-[#26262E] bg-[#EFEFF4] dark:bg-[#0E0E12] flex items-center justify-center shrink-0">
                      {renderThumb(entry)}
                    </div>

                    <div className="min-w-0 flex-1">
                      {isRenaming ? (
                        <div
                          className="flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleCommitRename(entry.meta.id);
                              if (e.key === 'Escape') setRenamingId(null);
                            }}
                            autoFocus
                            className="flex-1 min-w-0 px-1.5 py-0.5 rounded-sm border border-[#4D7C0F] dark:border-[#B5E635] bg-white dark:bg-[#0B0B0E] text-[11px] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => void handleCommitRename(entry.meta.id)}
                            aria-label="Confirm rename"
                            className="p-1 rounded-sm bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D]"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <p className="text-xs font-medium text-[#111114] dark:text-[#F4F4F6] truncate">
                            {entry.title}
                          </p>
                          <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94] truncate">
                            {entry.subtitle}
                          </p>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Quick Actions revealed on click */}
                  {selected && !isRenaming && (
                    <div
                      className="mt-2 pt-2 border-t border-[#E6E6EB] dark:border-[#2A2A32] flex flex-wrap items-center justify-between gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleProjectEntry(entry)}
                          title="Project Live"
                          aria-label="Project"
                          className="p-1.5 rounded-md bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] hover:opacity-90"
                        >
                          <Radio className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQueueEntry(entry)}
                          title="Add to Queue"
                          aria-label="Queue"
                          className="p-1.5 rounded-md border border-[#E6E6EB] dark:border-[#2E2E38] bg-white dark:bg-[#1B1B22] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#24242E]"
                        >
                          <ListPlus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onPreview(
                              entry.source === 'media'
                                ? { source: 'media', meta: entry.meta }
                                : entry.source === 'local'
                                  ? { source: 'local-asset', asset: entry.asset }
                                  : { source: 'library', item: entry.item },
                            )
                          }
                          title="Preview"
                          aria-label="Preview"
                          className="p-1.5 rounded-md border border-[#E6E6EB] dark:border-[#2E2E38] bg-white dark:bg-[#1B1B22] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#24242E]"
                        >
                          <Eye className="w-3 h-3" />
                        </button>
                        {onSetBackgroundMedia &&
                          ((entry.source === 'media' && entry.meta.kind === 'image') ||
                            (entry.source === 'local' && entry.asset.kind === 'image')) && (() => {
                            const ref: MediaSlideRef =
                              entry.source === 'media'
                                ? {
                                    id: entry.meta.id,
                                    kind: 'image',
                                    mimeType: entry.meta.mimeType,
                                    name: entry.meta.name,
                                  }
                                : {
                                    id: entry.asset.id,
                                    kind: 'image',
                                    mimeType: entry.asset.mimeType,
                                    name: entry.asset.name,
                                    streamUrl: entry.asset.streamUrl,
                                  };
                            const isActiveBg = backgroundMediaId === ref.id;
                            return (
                              <button
                                type="button"
                                onClick={() => onSetBackgroundMedia(isActiveBg ? null : ref)}
                                title={isActiveBg ? 'Clear text slide background' : 'Use as background for text slides'}
                                aria-label={isActiveBg ? 'Clear text slide background' : 'Use as background for text slides'}
                                aria-pressed={isActiveBg}
                                className={`p-1.5 rounded-md border transition-colors ${
                                  isActiveBg
                                    ? 'border-[#4D7C0F] dark:border-[#B5E635] bg-[#ECFCCB] dark:bg-[#B5E635]/15 text-[#3F6212] dark:text-[#B5E635]'
                                    : 'border-[#E6E6EB] dark:border-[#2E2E38] bg-white dark:bg-[#1B1B22] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#24242E]'
                                }`}
                              >
                                <ImagePlus className="w-3 h-3" />
                              </button>
                            );
                          })()}
                      </div>

                      {entry.source === 'media' && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(entry.meta.id);
                              setRenameDraft(entry.meta.name);
                            }}
                            aria-label={`Rename ${entry.title}`}
                            className="p-1 rounded-md text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          {isConfirmingDel ? (
                            <button
                              type="button"
                              onClick={() => void handleDelete(entry.meta)}
                              className="px-1.5 py-0.5 rounded-sm bg-rose-600 text-white text-[10px] font-semibold"
                            >
                              Delete?
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(entry.meta.id)}
                              aria-label={`Delete ${entry.title}`}
                              className="p-1 rounded-md text-[#6B6B76] dark:text-[#8B8B94] hover:text-rose-500"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
