import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  Activity,
  AppWindow,
  ArrowDown,
  ArrowUp,
  BookOpen,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  CornerDownLeft,
  Download,
  Eraser,
  ExternalLink,
  Eye,
  FileAudio,
  Film,
  Folder,
  FolderOpen,
  ImagePlus,
  Languages,
  Layers,
  ListMusic,
  ListPlus,
  Lock,
  LogIn,
  LogOut,
  MessageSquare,
  Mic,
  Minus,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Pencil,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Search,
  Settings,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Tv,
  Upload,
  VolumeX,
  Wand2,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { BibleQuickDock } from './components/BibleQuickDock';
import { ScriptureAutocompleteInput } from './components/ScriptureAutocompleteInput';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LiveMicWaveform, ReactiveMicBadge } from './components/LiveMicWaveform';
import { MediaLibraryDock } from './components/MediaLibraryDock';
import type { UnifiedPreviewTarget } from './components/MediaPreviewModal';
import { MediaProjectionSurface } from './components/MediaProjectionSurface';
import { PWAInstallButton } from './components/PWAInstallButton';
import { UpdateBanner } from './components/UpdateBanner';
import {
  EdgeResizeHandle,
  ResizableHeightBox,
  SplitPane,
  getPersistedNumber,
  resetAllPanelLayouts,
} from './components/ResizablePanels';
import { ServiceOverviewFooter } from './components/ServiceOverviewFooter';
import { playMicChime } from './utils/micChimes';

const AudienceView = lazy(() =>
  import('./components/AudienceView').then((m) => ({ default: m.AudienceView })),
);
const AudioUploadModal = lazy(() =>
  import('./components/AudioUploadModal').then((m) => ({ default: m.AudioUploadModal })),
);
const BibleLibraryView = lazy(() =>
  import('./components/BibleLibraryView').then((m) => ({ default: m.BibleLibraryView })),
);
const BibleTranslationModal = lazy(() =>
  import('./components/BibleTranslationModal').then((m) => ({ default: m.BibleTranslationModal })),
);
const CopilotDrawer = lazy(() =>
  import('./components/CopilotDrawer').then((m) => ({ default: m.CopilotDrawer })),
);
const MediaPreviewModal = lazy(() =>
  import('./components/MediaPreviewModal').then((m) => ({ default: m.MediaPreviewModal })),
);
const MobileControlView = lazy(() =>
  import('./components/MobileControlView').then((m) => ({ default: m.MobileControlView })),
);
const MobileRemoteApp = lazy(() =>
  import('./components/MobileRemoteApp').then((m) => ({ default: m.MobileRemoteApp })),
);
const SemanticSearchModal = lazy(() =>
  import('./components/SemanticSearchModal').then((m) => ({ default: m.SemanticSearchModal })),
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView })),
);
const SlideBuilderModal = lazy(() =>
  import('./components/SlideBuilderModal').then((m) => ({ default: m.SlideBuilderModal })),
);
const StageMonitorView = lazy(() =>
  import('./components/StageMonitorView').then((m) => ({ default: m.StageMonitorView })),
);
const TranslationStudio = lazy(() =>
  import('./components/TranslationStudio').then((m) => ({ default: m.TranslationStudio })),
);
const TrailerModal = lazy(() =>
  import('./components/TrailerModal').then((m) => ({ default: m.TrailerModal })),
);
import {
  buildScriptureSlides,
  extractScriptureReferences,
  getBookByNumber,
} from './data/bibleCanon';
import { useDesktopRemoteHost } from './hooks/useDesktopRemoteHost';
import { useFirestoreWorkspace } from './hooks/useFirestoreWorkspace';
import { useLiveAudioBridge } from './hooks/useLiveAudioBridge';
import { useOfflineBible } from './hooks/useOfflineBible';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useUndoClipboard } from './hooks/useUndoClipboard';
import { CompactActionMenu } from './components/CompactActionMenu';
import { DisplayQuickDrawer } from './components/DisplayQuickDrawer';
import type {
  ActiveProjectionPayload,
  AudioOutputDeviceInfo,
  CueSuggestion,
  DisplayErrorCode,
  DisplaySettingsState,
  DisplayTopology,
  LibraryCategory,
  MediaPlaybackSync,
  MediaSlideRef,
  OutputLayersState,
  PacingRecommendation,
  RemoteSyncedState,
  ScreenMode,
  SegmentType,
  SettingsTab,
  SlideItem,
  StoredMediaMeta,
  ThemeMode,
  WirelessCastStatus,
  WorkspaceView,
} from './types';
import { formatDurationClock } from './utils/audioPcm';
import { bibleClient } from './utils/bibleClient';
import {
  createSlideForMedia,
  createSlidesForPdf,
  deleteMediaFile,
  formatBytes,
  listMediaMeta,
  saveMediaFiles,
  subscribeMediaUpdates,
} from './utils/mediaStore';
import { buildFastCueIndex } from './utils/fastCueIndex';
import {
  publishAudienceCommand,
  publishProjectionState,
  subscribeAudienceCommands,
} from './utils/projectionChannel';
import {
  FREESHOW_SHORTCUTS,
  applyInlineFormatting,
  eventToCombo,
  getEffectiveCombo,
  isSongJumpPatternCombo,
  isValidSongJumpPrefix,
  loadShortcutOverrides,
  loadShortcutPrefs,
  normalizeCombo,
  resolveSongJumpTarget,
  saveShortcutOverrides,
  saveShortcutPrefs,
  type ShortcutActionId,
  type ShortcutPrefs,
} from './utils/shortcuts';
import { initRustWasmEngine, normalizeSpokenCueFast } from './utils/rustWasmBridge';
import {
  DISPLAY_ERROR_MESSAGES,
  listAudioOutputDevices,
  loadDisplaySettings,
  saveDisplaySettings,
  startBrowserWirelessCast,
  stopBrowserWirelessCast,
  subscribeAudioDeviceChanges,
} from './utils/displayManager';
import {
  closeProjectionDisplay,
  getDesktopRuntimeInfo,
  getDisplayTopology,
  isTauriDesktop,
  listLocalFoldersSnapshot,
  openProjectionDisplays,
  openWindowsDisplaySettings,
  pickAndMountLocalFolder,
  registerDesktopGlobalHotkeys,
  requestDisplayPermissionAndList,
  setProjectionWindowFullscreen,
  subscribeDesktopShortcuts,
  subscribeDisplaysChanged,
  subscribeLocalFolders,
  type DesktopMonitorInfo,
} from './utils/desktopBridge';

const THEME_STORAGE_KEY = 'selahcue_theme';

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
  return stored === 'light' ? 'light' : 'dark';
}

// Spoken navigation commands, e.g. "next verse" after a projected verse.
function parseSpokenNavigationCommand(raw: string): 'next-verse' | null {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (/^(?:go to |read |show |please )?(?:the )?next (?:verse|scripture)$/.test(clean)) {
    return 'next-verse';
  }
  return null;
}

function SelahCueStudio() {
  const {
    user,
    profile,
    services,
    activeService,
    activeServiceId,
    setActiveServiceId,
    segments,
    library,
    seeding,
    authError,
    clearAuthError,
    handleSignIn,
    handleSignOut,
    updatePreferences,
    seedStarterService,
    createService,
    addSegmentToService,
    appendSlidesToSegment,
    updateSegmentDuration,
    deleteSegment,
    reorderSegments,
    renameSegment,
    replaceSegments,
    addLibraryItem,
    deleteLibraryItem,
  } = useFirestoreWorkspace();

  const bible = useOfflineBible();

  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [view, setView] = useState<WorkspaceView>('booth');
  const [activeBoothSection, setActiveBoothSection] = useState<
    'overview' | 'autocue' | 'output'
  >('overview');
  const [boothContentTab, setBoothContentTab] = useState<'scriptures' | 'slides' | 'songs'>(
    'scriptures',
  );
  const [libraryFilter, setLibraryFilter] = useState<'all' | LibraryCategory>('all');
  const pageScrollRef = useRef<HTMLDivElement | null>(null);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const initialSidebarWidth = getPersistedNumber('sidebar.expanded.width', 288);
  const pendingBoothSectionRef = useRef<'overview' | 'autocue' | 'output' | null>(
    null,
  );
  const pageScrollPositions = useRef<Record<WorkspaceView, number>>({
    booth: 0,
    pacing: 0,
    bible: 0,
    schedule: 0,
    library: 0,
    translate: 0,
    remote: 0,
    settings: 0,
  });

  const [settingsTab, setSettingsTab] = useState<SettingsTab>('shortcuts');
  const [focusMode, setFocusMode] = useState(false);
  const [shortcutOverrides, setShortcutOverrides] = useState<
    Partial<Record<ShortcutActionId, string | null>>
  >(() => loadShortcutOverrides());
  const [shortcutPrefs, setShortcutPrefs] = useState<ShortcutPrefs>(() => loadShortcutPrefs());
  const [renamingSegmentId, setRenamingSegmentId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [songJumpBuffer, setSongJumpBuffer] = useState('');
  const songJumpTimerRef = useRef<number | null>(null);
  const quickCueInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    saveShortcutOverrides(shortcutOverrides);
  }, [shortcutOverrides]);

  useEffect(() => {
    saveShortcutPrefs(shortcutPrefs);
  }, [shortcutPrefs]);

  const [isScrolled, setIsScrolled] = useState(false);
  const [layoutResetNotice, setLayoutResetNotice] = useState(false);

  const handleResetLayout = useCallback(() => {
    resetAllPanelLayouts();
    setLayoutResetNotice(true);
    window.setTimeout(() => setLayoutResetNotice(false), 1800);
  }, []);

  useLayoutEffect(() => {
    if (view === 'booth' && pendingBoothSectionRef.current) {
      const targetId = pendingBoothSectionRef.current;
      pendingBoothSectionRef.current = null;
      const el =
        document.getElementById(`booth-${targetId}`) ??
        (targetId === 'overview'
          ? document.getElementById('booth-bible') ??
            document.getElementById('booth-media-library') ??
            document.getElementById('booth-autocue')
          : null);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
    }
    if (pageScrollRef.current) {
      pageScrollRef.current.scrollTop = pageScrollPositions.current[view] ?? 0;
      setIsScrolled(pageScrollRef.current.scrollTop > 10);
    }
  }, [view]);

  const scrollToBoothSection = useCallback(
    (sectionId: 'overview' | 'autocue' | 'output') => {
      setActiveBoothSection(sectionId);
      if (view === 'booth') {
        const el =
          document.getElementById(`booth-${sectionId}`) ??
          (sectionId === 'overview'
            ? document.getElementById('booth-bible') ??
              document.getElementById('booth-media-library') ??
              document.getElementById('booth-autocue')
            : null);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      } else {
        pendingBoothSectionRef.current = sectionId;
        setView('booth');
      }
    },
    [view],
  );

  // Active projection & cue state
  const [activeSegmentIdx, setActiveSegmentIdx] = useState(0);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [adHocSlide, setAdHocSlide] = useState<{
    title: string;
    type: SegmentType;
    slides: SlideItem[];
    slideIndex: number;
  } | null>(null);
  const [screenMode, setScreenMode] = useState<ScreenMode>('live');
  const [outputLayers, setOutputLayers] = useState<OutputLayersState>({
    clearBackground: false,
    clearSlideText: false,
    clearOverlays: false,
    audioMuted: false,
    outputLocked: false,
  });
  const outputLayersRef = useRef(outputLayers);
  outputLayersRef.current = outputLayers;

  const [backgroundMedia, setBackgroundMedia] = useState<MediaSlideRef | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem('selahcue_bg_media_v1');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as MediaSlideRef;
      return parsed && parsed.id && parsed.kind === 'image' ? parsed : null;
    } catch {
      return null;
    }
  });
  const [backgroundOverlayOpacity, setBackgroundOverlayOpacity] = useState<number>(() => {
    if (typeof window === 'undefined') return 0.45;
    const raw = window.localStorage.getItem('selahcue_bg_opacity_v1');
    const n = raw !== null ? Number(raw) : NaN;
    return Number.isFinite(n) ? Math.min(0.85, Math.max(0, n)) : 0.45;
  });
  const [monitorPreview, setMonitorPreview] = useState<{
    title: string;
    slide: SlideItem;
    source: 'scripture' | 'manual';
  } | null>(null);

  useEffect(() => {
    try {
      if (backgroundMedia) {
        window.localStorage.setItem('selahcue_bg_media_v1', JSON.stringify(backgroundMedia));
      } else {
        window.localStorage.removeItem('selahcue_bg_media_v1');
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [backgroundMedia]);

  useEffect(() => {
    try {
      window.localStorage.setItem('selahcue_bg_opacity_v1', String(backgroundOverlayOpacity));
    } catch {
      // Ignore storage quota errors
    }
  }, [backgroundOverlayOpacity]);

  const handleSetBackgroundMedia = useCallback((mediaRef: MediaSlideRef | null) => {
    setBackgroundMedia(mediaRef);
    if (mediaRef) {
      setOutputLayers((l) => (l.clearBackground ? { ...l, clearBackground: false } : l));
      setToast(`Background set: ${mediaRef.name}`);
    } else {
      setToast('Background image cleared');
    }
  }, []);

  const handleUploadBackgroundImage = useCallback(async (file: File) => {
    const { saved, rejected } = await saveMediaFiles([file]);
    const imageMeta = saved.find((m) => m.kind === 'image');
    if (imageMeta) {
      const ref: MediaSlideRef = {
        id: imageMeta.id,
        kind: 'image',
        mimeType: imageMeta.mimeType,
        name: imageMeta.name,
      };
      setBackgroundMedia(ref);
      setOutputLayers((l) => (l.clearBackground ? { ...l, clearBackground: false } : l));
      setToast(`Background set: ${imageMeta.name}`);
      return;
    }
    if (rejected.length > 0) {
      setToast(rejected[0].reason || 'Could not load image file');
    } else {
      setToast('Please choose an image file');
    }
  }, []);

  const handlePreviewScripture = useCallback(
    (slide: SlideItem, title: string, _slides?: SlideItem[], _slideIndex?: number) => {
      setMonitorPreview({ title, slide, source: 'scripture' });
    },
    [],
  );

  const projectLiveRef = useRef<
    | ((
        slide: SlideItem,
        title: string,
        segmentId?: string,
        slideIndex?: number,
        type?: SegmentType,
        customSlides?: SlideItem[],
      ) => void)
    | null
  >(null);
  const lastProcessedStepNonceRef = useRef(0);
  // Last Scripture verse sent to the Audience output, so spoken "next verse" can
  // move one verse forward from what the audience currently sees.
  const lastProjectedScriptureRef = useRef<{
    translationCode: string;
    bookNumber: number;
    chapterNumber: number;
    verseNumber: number;
  } | null>(null);

  // When stepping scriptures via Ctrl + < (next) / Ctrl + > (previous), project directly to Main Output
  useEffect(() => {
    const evt = bible.lastSteppedEvent;
    if (!evt || evt.nonce === lastProcessedStepNonceRef.current) return;
    lastProcessedStepNonceRef.current = evt.nonce;
    const parsed = extractScriptureReferences(evt.title)[0];
    if (parsed) {
      lastProjectedScriptureRef.current = {
        translationCode: bible.activeTranslation?.code ?? bible.prefs.preferredTranslation,
        bookNumber: parsed.book.bookNumber,
        chapterNumber: parsed.chapter,
        verseNumber: parsed.endVerse ?? parsed.startVerse ?? 1,
      };
    }
    projectLiveRef.current?.(evt.slide, evt.title, undefined, 0, 'scripture', evt.slides);
  }, [bible.lastSteppedEvent, bible.activeTranslation?.code, bible.prefs.preferredTranslation]);

  // Timer & service pacing state
  const [isRunning, setIsRunning] = useState(false);
  const [segmentElapsedSec, setSegmentElapsedSec] = useState(0);
  const [serviceElapsedSec, setServiceElapsedSec] = useState(0);
  const [pacingLoading, setPacingLoading] = useState(false);
  const [pacingAdvice, setPacingAdvice] = useState<PacingRecommendation | null>(null);
  const [pacingError, setPacingError] = useState<string | null>(null);

  // AI Auto-Cue state (defaults to 100% Offline mode with automatic fallback)
  const isOnline = useOnlineStatus();
  const [autoCueArmed, setAutoCueArmed] = useState(false);
  const [autoCueMode, setAutoCueMode] = useState<'hybrid' | 'offline'>(() => {
    if (typeof window === 'undefined') return 'offline';
    return window.localStorage.getItem('selahcue_autocue_mode_v1') === 'hybrid'
      ? 'hybrid'
      : 'offline';
  });
  const [cueSuggestions, setCueSuggestions] = useState<CueSuggestion[]>([]);
  const [cueLoading, setCueLoading] = useState(false);
  const [cueError, setCueError] = useState<string | null>(null);
  const [manualPhrase, setManualPhrase] = useState('');

  useEffect(() => {
    try {
      window.localStorage.setItem('selahcue_autocue_mode_v1', autoCueMode);
    } catch {
      // Ignore storage quota errors
    }
  }, [autoCueMode]);

  // Live Translation & Captions state
  const [targetLang, setTargetLang] = useState('es');
  const [translatorVoice, setTranslatorVoice] = useState('');
  const [mirrorCaptions, setMirrorCaptions] = useState(true);
  const [liveCaptions, setLiveCaptions] = useState({ source: '', translated: '' });

  // Modals & Drawers
  const [searchOpen, setSearchOpen] = useState(false);
  const [audioUploadOpen, setAudioUploadOpen] = useState(false);
  const [slideBuilderOpen, setSlideBuilderOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [trailerOpen, setTrailerOpen] = useState(false);

  // Offline IndexedDB Media Library state
  const [uploadedMedia, setUploadedMedia] = useState<StoredMediaMeta[]>([]);
  const [mediaPreviewTarget, setMediaPreviewTarget] = useState<UnifiedPreviewTarget | null>(null);
  const [mediaSync, setMediaSync] = useState<MediaPlaybackSync | undefined>(undefined);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const libraryFileInputRef = useRef<HTMLInputElement>(null);

  const setToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      void listMediaMeta()
        .then((rows) => {
          if (active) setUploadedMedia(rows);
        })
        .catch(() => {});
    };
    refresh();
    const unsub = subscribeMediaUpdates(refresh);
    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Rust WASM engine + Native Tauri Desktop runtime / monitors / external display management / local watch folders
  const [isDesktopRuntime, setIsDesktopRuntime] = useState(() => isTauriDesktop());
  const [desktopMonitors, setDesktopMonitors] = useState<DesktopMonitorInfo[]>([]);
  const [displayTopology, setDisplayTopology] = useState<DisplayTopology>('single');
  const [displaySettings, setDisplaySettings] = useState<DisplaySettingsState>(() =>
    loadDisplaySettings(),
  );
  const [displayDrawerOpen, setDisplayDrawerOpen] = useState(false);
  const [isProjectingAudience, setIsProjectingAudience] = useState(false);
  const [isProjectingStage, setIsProjectingStage] = useState(false);
  const [isAudienceFullscreen, setIsAudienceFullscreen] = useState(false);
  const [isScanningDisplays, setIsScanningDisplays] = useState(false);
  const [audioDevices, setAudioDevices] = useState<AudioOutputDeviceInfo[]>([
    {
      deviceId: 'default',
      label: 'System Default Audio Output',
      isDefault: true,
      isDisplayAudio: false,
    },
  ]);
  const [wirelessStatus, setWirelessStatus] = useState<WirelessCastStatus>('idle');
  const [wirelessDeviceLabel, setWirelessDeviceLabel] = useState<string | null>(null);
  const [displayError, setDisplayError] = useState<{
    code: DisplayErrorCode;
    message: string;
  } | null>(null);
  const [localFoldersCount, setLocalFoldersCount] = useState(0);
  const [localAssetsCount, setLocalAssetsCount] = useState(0);
  const prevMonitorsRef = useRef<DesktopMonitorInfo[]>([]);
  const projectingAudienceRef = useRef(false);
  const displaySettingsRef = useRef(displaySettings);
  projectingAudienceRef.current = isProjectingAudience;
  displaySettingsRef.current = displaySettings;

  const updateDisplaySettings = useCallback((patch: Partial<DisplaySettingsState>) => {
    setDisplaySettings((prev) => {
      const next = { ...prev, ...patch };
      saveDisplaySettings(next);
      return next;
    });
  }, []);

  const refreshAudioDevices = useCallback(async () => {
    const list = await listAudioOutputDevices();
    setAudioDevices(list);
    const currentId = displaySettingsRef.current.audioOutputDeviceId;
    if (
      currentId &&
      currentId !== 'default' &&
      !list.some((d) => d.deviceId === currentId)
    ) {
      updateDisplaySettings({ audioOutputDeviceId: 'default' });
      const msg = DISPLAY_ERROR_MESSAGES['audio-unavailable'];
      setDisplayError({ code: 'audio-unavailable', message: msg });
      setToast('Audio output disconnected. Switched back to Windows default.');
    }
  }, [setToast, updateDisplaySettings]);

  const handleDisplayTopologyUpdate = useCallback(
    async (nextPayload: { topology: DisplayTopology; monitors: DesktopMonitorInfo[] }) => {
      const prev = prevMonitorsRef.current;
      const next = nextPayload.monitors;
      prevMonitorsRef.current = next;
      setDesktopMonitors(next);
      setDisplayTopology(nextPayload.topology);

      if (prev.length === 0) return;

      const prevIds = new Set(prev.map((m) => m.id));
      const nextIds = new Set(next.map((m) => m.id));
      const added = next.filter((m) => !prevIds.has(m.id));
      const removed = prev.filter((m) => !nextIds.has(m.id));

      if (added.length > 0) {
        const names = added.map((m) => m.friendlyName).join(', ');
        setToast(`New external display detected: ${names}`);
        setDisplayError((cur) =>
          cur?.code === 'no-external-display' ||
          cur?.code === 'display-disconnected' ||
          cur?.code === 'display-unavailable'
            ? null
            : cur,
        );
      }

      if (removed.length > 0) {
        const targetId = displaySettingsRef.current.selectedAudienceDisplayId;
        const targetDisconnected = removed.some(
          (m) => m.id === targetId || m.name === targetId,
        );

        if (
          targetDisconnected &&
          projectingAudienceRef.current &&
          displaySettingsRef.current.autoRecoverOnDisconnect
        ) {
          const msg = DISPLAY_ERROR_MESSAGES['display-disconnected'];
          setDisplayError({ code: 'display-disconnected', message: msg });
          setToast(msg);
          const fallback = next.find((m) => m.isPrimary) ?? next[0];
          if (fallback) {
            updateDisplaySettings({ selectedAudienceDisplayId: fallback.id });
            setIsAudienceFullscreen(false);
            await openProjectionDisplays('audience', {
              displayId: fallback.id,
              fullscreen: false,
            }).catch(() => {});
          }
        } else if (targetDisconnected) {
          const msg = DISPLAY_ERROR_MESSAGES['display-unavailable'];
          setDisplayError({ code: 'display-unavailable', message: msg });
          setToast(msg);
        } else {
          setToast(`Display disconnected: ${removed.map((m) => m.friendlyName).join(', ')}`);
        }
      }
    },
    [setToast, updateDisplaySettings],
  );

  useEffect(() => {
    void initRustWasmEngine();
    void getDesktopRuntimeInfo().then((info) => {
      setIsDesktopRuntime(info.desktop);
      prevMonitorsRef.current = info.monitors;
      setDesktopMonitors(info.monitors);
      setDisplayTopology(info.topology);
    });
    void refreshAudioDevices();

    const unsubDisplays = subscribeDisplaysChanged((payload) => {
      void handleDisplayTopologyUpdate(payload);
    });
    const unsubAudio = subscribeAudioDeviceChanges(() => {
      void refreshAudioDevices();
    });
    const refreshFolders = () => {
      void listLocalFoldersSnapshot().then((snap) => {
        setLocalFoldersCount(snap.folders.length);
        setLocalAssetsCount(snap.assets.length);
      });
    };
    refreshFolders();
    const unsubFolders = subscribeLocalFolders(refreshFolders);
    return () => {
      unsubDisplays();
      unsubAudio();
      unsubFolders();
    };
  }, [handleDisplayTopologyUpdate, refreshAudioDevices]);

  const handleRefreshDisplays = useCallback(async () => {
    setIsScanningDisplays(true);
    try {
      const list = await requestDisplayPermissionAndList().catch(() => []);
      const topo = await getDisplayTopology().catch(() => ({
        topology: (list.length <= 1 ? 'single' : 'extended') as DisplayTopology,
        monitors: list,
      }));
      const merged = list.length > 0 ? list : topo.monitors;
      prevMonitorsRef.current = merged;
      setDesktopMonitors(merged);
      setDisplayTopology(topo.topology);
      const externals = merged.filter((m) => !m.isPrimary);
      if (externals.length === 0) {
        setDisplayError({
          code: 'no-external-display',
          message: DISPLAY_ERROR_MESSAGES['no-external-display'],
        });
      } else {
        setDisplayError(null);
      }
      setToast(`Detected ${merged.length} display${merged.length === 1 ? '' : 's'}.`);
    } finally {
      setIsScanningDisplays(false);
    }
  }, [setToast]);

  const handleAutoPlaceDisplays = useCallback(
    async (target: 'audience' | 'stage' | 'both') => {
      try {
        const chosenId =
          target === 'stage'
            ? displaySettingsRef.current.selectedStageDisplayId
            : displaySettingsRef.current.selectedAudienceDisplayId;
        const wantFullscreen =
          displaySettingsRef.current.preferFullscreen && target !== 'stage';
        const res = await openProjectionDisplays(target, {
          displayId: chosenId,
          fullscreen: wantFullscreen,
        });
        if (res.monitors.length > 0) {
          prevMonitorsRef.current = res.monitors;
          setDesktopMonitors(res.monitors);
          setDisplayTopology(res.topology);
        }
        if (target === 'audience' || target === 'both') {
          setIsProjectingAudience(true);
          setIsAudienceFullscreen(wantFullscreen);
        }
        if (target === 'stage' || target === 'both') {
          setIsProjectingStage(true);
        }
        setDisplayError(null);
        setToast(res.note);
      } catch {
        const msg = DISPLAY_ERROR_MESSAGES['projection-failure'];
        setDisplayError({ code: 'projection-failure', message: msg });
        setToast(msg);
      }
    },
    [setToast],
  );

  const handleStopProjection = useCallback(
    async (target: 'audience' | 'stage' | 'both') => {
      await closeProjectionDisplay(target);
      if (target === 'audience' || target === 'both') {
        setIsProjectingAudience(false);
        setIsAudienceFullscreen(false);
      }
      if (target === 'stage' || target === 'both') {
        setIsProjectingStage(false);
      }
      setToast(
        target === 'both'
          ? 'Stopped Audience & Stage projection.'
          : `Stopped ${target} projection.`,
      );
    },
    [setToast],
  );

  const handleToggleAudienceFullscreen = useCallback(async () => {
    const next = !isAudienceFullscreen;
    if (isDesktopRuntime) {
      const ok = await setProjectionWindowFullscreen('audience', next);
      if (ok) {
        setIsAudienceFullscreen(next);
        setToast(next ? 'Audience entered full screen.' : 'Audience exited full screen.');
        return;
      }
    }
    publishAudienceCommand(next ? 'toggle-fullscreen' : 'exit-fullscreen');
    setIsAudienceFullscreen(next);
    setToast(
      isDesktopRuntime
        ? 'Open Audience projection first to toggle full screen.'
        : 'Press F inside the Audience window to toggle full screen.',
    );
  }, [isAudienceFullscreen, isDesktopRuntime, setToast]);

  const handleOpenWindowsDisplaySettings = useCallback(async () => {
    const res = await openWindowsDisplaySettings('display');
    if (!res.ok && res.error) {
      setToast(res.error);
    }
  }, [setToast]);

  const handleLaunchWindowsCast = useCallback(async () => {
    const res = await openWindowsDisplaySettings('cast');
    if (!res.ok) {
      setWirelessStatus('error');
      setToast(res.error || 'Press Win + K on Windows to connect a wireless display.');
    } else {
      setToast('Opened Windows wireless display settings. Pick a receiver to connect.');
    }
  }, [setToast]);

  const handleStartBrowserCast = useCallback(async () => {
    setWirelessStatus('connecting');
    const url = `${window.location.origin}/audience`;
    const res = await startBrowserWirelessCast(url, (state) => {
      if (state === 'connecting') setWirelessStatus('connecting');
      else if (state === 'connected') setWirelessStatus('connected');
      else {
        setWirelessStatus('idle');
        setWirelessDeviceLabel(null);
      }
    });
    if (res.ok) {
      setWirelessDeviceLabel(res.deviceLabel ?? 'Wireless Receiver');
      setDisplayError(null);
      setToast(`Connected to ${res.deviceLabel ?? 'wireless display'}.`);
    } else {
      setWirelessStatus('error');
      const msg = res.error || DISPLAY_ERROR_MESSAGES['wireless-failure'];
      setDisplayError({ code: 'wireless-failure', message: msg });
      setToast(msg);
    }
  }, [setToast]);

  const handleStopWirelessCast = useCallback(() => {
    stopBrowserWirelessCast();
    setWirelessStatus('idle');
    setWirelessDeviceLabel(null);
    setToast('Stopped wireless projection.');
  }, [setToast]);

  const handleLinkLocalFolder = useCallback(async () => {
    try {
      const snap = await pickAndMountLocalFolder();
      if (snap) {
        setLocalFoldersCount(snap.folders.length);
        setLocalAssetsCount(snap.assets.length);
        setToast(`Linked local folder (${snap.assets.length} media items indexed directly).`);
      }
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not link local folder.');
    }
  }, [setToast]);

  const [bibleModalOpen, setBibleModalOpen] = useState(false);
  const [newServiceTitle, setNewServiceTitle] = useState('');
  const [creatingService, setCreatingService] = useState(false);

  // Sync theme & target language from Firestore profile when loaded
  useEffect(() => {
    if (profile?.preferredTheme) {
      setTheme(profile.preferredTheme);
    }
    if (profile?.defaultTargetLang) {
      setTargetLang(profile.defaultTargetLang);
    }
  }, [profile]);

  // Apply .dark class and persist local preference
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage error
    }
  }, [theme]);

  const setSelectedTheme = (next: ThemeMode) => {
    setTheme(next);
    if (user) {
      void updatePreferences({ preferredTheme: next });
    }
  };

  const toggleTheme = () => {
    setSelectedTheme(theme === 'dark' ? 'light' : 'dark');
  };

  // Clamp active segment/slide indexes when segments change
  useEffect(() => {
    if (segments.length === 0) {
      setActiveSegmentIdx(0);
      setActiveSlideIdx(0);
      return;
    }
    if (activeSegmentIdx >= segments.length) {
      setActiveSegmentIdx(0);
      setActiveSlideIdx(0);
    } else {
      const seg = segments[activeSegmentIdx];
      if (seg && activeSlideIdx >= seg.slides.length) {
        setActiveSlideIdx(0);
      }
    }
  }, [segments, activeSegmentIdx, activeSlideIdx]);

  const activeSegment = segments[activeSegmentIdx] ?? null;
  const activeSlide = adHocSlide
    ? adHocSlide.slides[adHocSlide.slideIndex] ?? adHocSlide.slides[0] ?? null
    : activeSegment?.slides?.[activeSlideIdx] ?? null;

  const nextSlideInfo = useMemo(() => {
    if (adHocSlide) {
      if (adHocSlide.slideIndex + 1 < adHocSlide.slides.length) {
        return {
          slide: adHocSlide.slides[adHocSlide.slideIndex + 1],
          segmentTitle: `${adHocSlide.title} (${adHocSlide.slideIndex + 2}/${adHocSlide.slides.length})`,
        };
      }
      return {
        slide: activeSegment?.slides?.[activeSlideIdx] ?? null,
        segmentTitle: activeSegment?.title ?? null,
      };
    }
    if (!activeSegment) return { slide: null, segmentTitle: null };
    if (activeSlideIdx + 1 < activeSegment.slides.length) {
      return {
        slide: activeSegment.slides[activeSlideIdx + 1],
        segmentTitle: null,
      };
    }
    const nextSeg = segments[activeSegmentIdx + 1];
    return {
      slide: nextSeg?.slides?.[0] ?? null,
      segmentTitle: nextSeg?.title ?? null,
    };
  }, [adHocSlide, activeSegment, activeSlideIdx, segments, activeSegmentIdx]);

  const totalPlannedServiceSec = useMemo(() => {
    return segments.reduce((acc, s) => acc + s.plannedDurationSec, 0);
  }, [segments]);

  const completedPriorPlannedSec = useMemo(() => {
    return segments
      .slice(0, activeSegmentIdx)
      .reduce((acc, s) => acc + s.plannedDurationSec, 0);
  }, [segments, activeSegmentIdx]);

  const actualVarianceSec = useMemo(() => {
    if (serviceElapsedSec === 0 && !isRunning) return 0;
    const expectedCurrentProgress = completedPriorPlannedSec + segmentElapsedSec;
    return expectedCurrentProgress - serviceElapsedSec;
  }, [serviceElapsedSec, isRunning, completedPriorPlannedSec, segmentElapsedSec]);

  const segmentRemainingSec = Math.max(
    0,
    (activeSegment?.plannedDurationSec ?? 0) - segmentElapsedSec,
  );

  // Live 1-second timer tick
  useEffect(() => {
    if (!isRunning) return;
    const id = window.setInterval(() => {
      setSegmentElapsedSec((prev) => prev + 1);
      setServiceElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isRunning]);

  // Broadcast projection state to /audience and /stage windows
  useEffect(() => {
    const payload: ActiveProjectionPayload = {
      serviceTitle: activeService?.title ?? 'Sunday Morning Gathering',
      segmentId: activeSegment?.id ?? 'ad-hoc',
      segmentTitle: adHocSlide?.title ?? activeSegment?.title ?? 'Standby',
      segmentType: adHocSlide?.type ?? activeSegment?.type ?? 'slide',
      slideIndex: adHocSlide ? adHocSlide.slideIndex : activeSlideIdx,
      totalSlides: adHocSlide ? adHocSlide.slides.length : activeSegment?.slides.length ?? 1,
      slide: activeSlide,
      nextSlide: nextSlideInfo.slide,
      nextSegmentTitle: nextSlideInfo.segmentTitle,
      screenMode,
      stageNotes: activeSegment?.stageNotes ?? '',
      segmentRemainingSec,
      segmentPlannedSec: activeSegment?.plannedDurationSec ?? 0,
      serviceVarianceSec: actualVarianceSec,
      isServiceRunning: isRunning,
      showTranslatedCaptions: mirrorCaptions,
      translatedCaption: liveCaptions.translated,
      sourceCaption: liveCaptions.source,
      mediaSync,
      outputLayers,
      aspectFitMode: displaySettings.aspectFitMode,
      audioOutputDeviceId: displaySettings.audioOutputDeviceId,
      backgroundMedia,
      backgroundOverlayOpacity,
      monitorPreview,
      updatedAtMs: Date.now(),
    };
    publishProjectionState(payload);
  }, [
    activeService?.title,
    activeSegment,
    activeSlideIdx,
    activeSlide,
    adHocSlide,
    nextSlideInfo,
    screenMode,
    segmentRemainingSec,
    actualVarianceSec,
    isRunning,
    mirrorCaptions,
    liveCaptions,
    mediaSync,
    outputLayers,
    displaySettings.aspectFitMode,
    displaySettings.audioOutputDeviceId,
    backgroundMedia,
    backgroundOverlayOpacity,
    monitorPreview,
  ]);

  const projectionMetaRef = useRef({
    serviceTitle: activeService?.title ?? 'Sunday Morning Gathering',
    segmentRemainingSec,
    serviceVarianceSec: actualVarianceSec,
    isServiceRunning: isRunning,
    showTranslatedCaptions: mirrorCaptions,
    translatedCaption: liveCaptions.translated,
    sourceCaption: liveCaptions.source,
    mediaSync,
    outputLayers,
    aspectFitMode: displaySettings.aspectFitMode,
    audioOutputDeviceId: displaySettings.audioOutputDeviceId,
    backgroundMedia,
    backgroundOverlayOpacity,
    monitorPreview,
  });
  projectionMetaRef.current = {
    serviceTitle: activeService?.title ?? 'Sunday Morning Gathering',
    segmentRemainingSec,
    serviceVarianceSec: actualVarianceSec,
    isServiceRunning: isRunning,
    showTranslatedCaptions: mirrorCaptions,
    translatedCaption: liveCaptions.translated,
    sourceCaption: liveCaptions.source,
    mediaSync,
    outputLayers,
    aspectFitMode: displaySettings.aspectFitMode,
    audioOutputDeviceId: displaySettings.audioOutputDeviceId,
    backgroundMedia,
    backgroundOverlayOpacity,
    monitorPreview,
  };

  const projectCatalogOrAdHoc = useCallback(
    (
      slide: SlideItem,
      title: string,
      segmentId?: string,
      slideIndex?: number,
      type: SegmentType = 'scripture',
      customSlides?: SlideItem[],
    ) => {
      const meta = projectionMetaRef.current;
      setScreenMode('live');
      if (segmentId) {
        const foundIdx = segments.findIndex((s) => s.id === segmentId);
        if (foundIdx >= 0) {
          const targetSeg = segments[foundIdx];
          const nextSlideIdx =
            typeof slideIndex === 'number' &&
            slideIndex >= 0 &&
            slideIndex < targetSeg.slides.length
              ? slideIndex
              : 0;
          const nextSlide = targetSeg.slides[nextSlideIdx] ?? slide;
          const nextWithinSeg = targetSeg.slides[nextSlideIdx + 1] ?? null;
          const nextSeg = segments[foundIdx + 1] ?? null;

          // Synchronous dispatch hits /audience and /stage before React commits the re-render
          publishProjectionState({
            serviceTitle: meta.serviceTitle,
            segmentId: targetSeg.id,
            segmentTitle: targetSeg.title,
            segmentType: targetSeg.type,
            slideIndex: nextSlideIdx,
            totalSlides: targetSeg.slides.length,
            slide: nextSlide,
            nextSlide: nextWithinSeg ?? nextSeg?.slides[0] ?? null,
            nextSegmentTitle: nextWithinSeg ? targetSeg.title : nextSeg?.title ?? '',
            screenMode: 'live',
            stageNotes: targetSeg.stageNotes ?? '',
            segmentRemainingSec: meta.segmentRemainingSec,
            segmentPlannedSec: targetSeg.plannedDurationSec ?? 0,
            serviceVarianceSec: meta.serviceVarianceSec,
            isServiceRunning: meta.isServiceRunning,
            showTranslatedCaptions: meta.showTranslatedCaptions,
            translatedCaption: meta.translatedCaption,
            sourceCaption: meta.sourceCaption,
            mediaSync: meta.mediaSync,
            outputLayers: meta.outputLayers,
            aspectFitMode: meta.aspectFitMode,
            audioOutputDeviceId: meta.audioOutputDeviceId,
            backgroundMedia: meta.backgroundMedia,
            backgroundOverlayOpacity: meta.backgroundOverlayOpacity,
            monitorPreview: null,
            updatedAtMs: Date.now(),
          });

          setMonitorPreview(null);
          setAdHocSlide(null);
          if (foundIdx !== activeSegmentIdx) {
            setActiveSegmentIdx(foundIdx);
            setSegmentElapsedSec(0);
          }
          setActiveSlideIdx(nextSlideIdx);
          return;
        }
      }
      const slides = customSlides && customSlides.length > 0 ? customSlides : [slide];
      const idx =
        typeof slideIndex === 'number' && slideIndex >= 0 && slideIndex < slides.length
          ? slideIndex
          : 0;
      const currentSeg = segments[activeSegmentIdx];

      publishProjectionState({
        serviceTitle: meta.serviceTitle,
        segmentId: currentSeg?.id ?? 'ad-hoc',
        segmentTitle: title,
        segmentType: type,
        slideIndex: idx,
        totalSlides: slides.length,
        slide: slides[idx] ?? slide,
        nextSlide: slides[idx + 1] ?? null,
        nextSegmentTitle: idx + 1 < slides.length ? title : '',
        screenMode: 'live',
        stageNotes: currentSeg?.stageNotes ?? '',
        segmentRemainingSec: meta.segmentRemainingSec,
        segmentPlannedSec: currentSeg?.plannedDurationSec ?? 0,
        serviceVarianceSec: meta.serviceVarianceSec,
        isServiceRunning: meta.isServiceRunning,
        showTranslatedCaptions: meta.showTranslatedCaptions,
        translatedCaption: meta.translatedCaption,
        sourceCaption: meta.sourceCaption,
        mediaSync: meta.mediaSync,
        outputLayers: meta.outputLayers,
        aspectFitMode: meta.aspectFitMode,
        audioOutputDeviceId: meta.audioOutputDeviceId,
        backgroundMedia: meta.backgroundMedia,
        backgroundOverlayOpacity: meta.backgroundOverlayOpacity,
        monitorPreview: null,
        updatedAtMs: Date.now(),
      });

      setMonitorPreview(null);
      setAdHocSlide({ title, type, slides, slideIndex: idx });
    },
    [segments, activeSegmentIdx],
  );
  projectLiveRef.current = projectCatalogOrAdHoc;

  const rememberProjectedScripture = useCallback((cue: CueSuggestion) => {
    if (cue.type !== 'scripture' || !cue.bibleRef) return;
    const parsed = extractScriptureReferences(cue.title)[0];
    lastProjectedScriptureRef.current = {
      translationCode: cue.bibleRef.translationCode,
      bookNumber: cue.bibleRef.bookNumber,
      chapterNumber: cue.bibleRef.chapterNumber,
      verseNumber: parsed?.endVerse ?? parsed?.startVerse ?? cue.bibleRef.verseNumber,
    };
  }, []);

  const advanceSpokenVerse = useCallback(async () => {
    const cur = lastProjectedScriptureRef.current;
    if (!cur) return;
    const translationCode =
      cur.translationCode || bible.activeTranslation?.code || bible.prefs.preferredTranslation;
    const startBook = getBookByNumber(cur.bookNumber);
    if (!startBook) return;
    let bookNumber = cur.bookNumber;
    let chapterNumber = cur.chapterNumber;
    let rows = await bibleClient
      .getChapter(translationCode, bookNumber, chapterNumber)
      .catch(() => []);
    let next = rows.find((v) => v.verseNumber === cur.verseNumber + 1);
    if (!next) {
      if (chapterNumber < startBook.chaptersCount) {
        chapterNumber += 1;
      } else if (bookNumber < 66) {
        bookNumber += 1;
        chapterNumber = 1;
      } else {
        return;
      }
      rows = await bibleClient
        .getChapter(translationCode, bookNumber, chapterNumber)
        .catch(() => []);
      next = rows[0];
    }
    if (!next) return;
    const nextBook = getBookByNumber(bookNumber);
    if (!nextBook) return;
    const built = buildScriptureSlides({
      book: nextBook,
      chapterNumber,
      verses: [next],
      translationCode,
      versesPerSlide: 1,
      includeTranslation: bible.prefs.includeTranslationInSlide,
      showVerseNumbers: bible.prefs.showVerseNumbers,
    });
    const slide = built.slides[0];
    if (!slide) return;
    lastProjectedScriptureRef.current = {
      translationCode,
      bookNumber,
      chapterNumber,
      verseNumber: next.verseNumber,
    };
    projectCatalogOrAdHoc(slide, built.title, undefined, 0, 'scripture', built.slides);
    setCueSuggestions([
      {
        id: `spoken-next-${bookNumber}-${chapterNumber}-${next.verseNumber}`,
        source: 'catalog',
        type: 'scripture',
        title: built.title,
        subtitle: `${translationCode} Offline Bible`,
        confidence: 1,
        reason: 'Spoken "next verse"',
        slide,
        slides: built.slides,
        bibleRef: {
          translationCode,
          bookNumber,
          chapterNumber,
          verseNumber: next.verseNumber,
        },
      },
    ]);
  }, [
    projectCatalogOrAdHoc,
    bible.activeTranslation?.code,
    bible.prefs.preferredTranslation,
    bible.prefs.includeTranslationInSlide,
    bible.prefs.showVerseNumbers,
  ]);

  const autoCueRef = useRef(autoCueArmed);
  autoCueRef.current = autoCueArmed;
  const cueSeqRef = useRef(0);
  const lastTranscriptRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const partialCueTimerRef = useRef<number | null>(null);
  const partialRefStreakRef = useRef<{ sig: string; count: number }>({ sig: '', count: 0 });
  const lastAutoProjectRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });

  // Pre-tokenized inverted index across segments, library, and offline songs (<1ms lookup)
  const fastCueIndex = useMemo(
    () => buildFastCueIndex(segments, library),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [segments, library, searchOpen],
  );

  const matchLocalCatalogCues = useCallback(
    (clean: string): CueSuggestion[] => fastCueIndex.search(clean, 6),
    [fastCueIndex],
  );

  const searchOfflineBibleForCue = useCallback(
    async (clean: string, activeBibleCode: string) => {
      if (!bible.ready) {
        return { isExplicitRef: false, cues: [] as CueSuggestion[] };
      }

      const hits = await bibleClient.search({
        query: clean,
        translationId: activeBibleCode,
        spokenMatch: true,
        limit: 12,
      });

      if (hits.length === 0) {
        return { isExplicitRef: false, cues: [] as CueSuggestion[] };
      }

      const isExplicitRef = hits.some((h) => h.isReferenceMatch);
      if (isExplicitRef) {
        // Group consecutive reference verses per book/chapter into complete multi-slide Scripture cues
        const grouped = new Map<string, typeof hits>();
        for (const h of hits) {
          const key = `${h.bookNumber}:${h.chapterNumber}`;
          const arr = grouped.get(key) ?? [];
          arr.push(h);
          grouped.set(key, arr);
        }

        const refCues: CueSuggestion[] = [];
        for (const group of grouped.values()) {
          const first = group[0];
          const bookMeta = getBookByNumber(first.bookNumber);
          if (!bookMeta) continue;
          const built = buildScriptureSlides({
            book: bookMeta,
            chapterNumber: first.chapterNumber,
            verses: group.map((h) => ({
              translationId: h.translationId,
              bookNumber: h.bookNumber,
              chapterNumber: h.chapterNumber,
              verseNumber: h.verseNumber,
              refKey: h.refKey,
              text: h.text,
            })),
            translationCode: activeBibleCode,
            versesPerSlide: bible.prefs.versesPerSlide,
            includeTranslation: bible.prefs.includeTranslationInSlide,
            showVerseNumbers: bible.prefs.showVerseNumbers,
          });
          if (built.slides[0]) {
            refCues.push({
              id: `offline-ref-${first.bookNumber}-${first.chapterNumber}-${first.verseNumber}`,
              source: 'catalog',
              type: 'scripture',
              title: built.title,
              subtitle: `${activeBibleCode} Offline Bible`,
              confidence: 0.96,
              reason: `Offline SQLite reference match (${activeBibleCode})`,
              slide: built.slides[0],
              slides: built.slides,
              bibleRef: {
                translationCode: activeBibleCode,
                bookNumber: first.bookNumber,
                chapterNumber: first.chapterNumber,
                verseNumber: first.verseNumber,
              },
            });
          }
        }
        return { isExplicitRef: true, cues: refCues };
      }

      // Phrase / keyword / spoken-quote match from offline FTS5 index
      const cleanLower = clean.replace(/^"|"$/g, '').toLowerCase();
      const queryTokens = cleanLower.split(/[^\p{L}\p{N}]+/u).filter((t) => t.length >= 3);
      const phraseCues: CueSuggestion[] = [];

      for (const h of hits.slice(0, 6)) {
        const bookMeta = getBookByNumber(h.bookNumber);
        if (!bookMeta) continue;
        const built = buildScriptureSlides({
          book: bookMeta,
          chapterNumber: h.chapterNumber,
          verses: [
            {
              translationId: h.translationId,
              bookNumber: h.bookNumber,
              chapterNumber: h.chapterNumber,
              verseNumber: h.verseNumber,
              refKey: h.refKey,
              text: h.text,
            },
          ],
          translationCode: h.translationCode,
          versesPerSlide: bible.prefs.versesPerSlide,
          includeTranslation: bible.prefs.includeTranslationInSlide,
          showVerseNumbers: bible.prefs.showVerseNumbers,
        });
        if (!built.slides[0]) continue;

        const textLower = h.text.toLowerCase();
        const exactPhrase = cleanLower.length >= 6 && textLower.includes(cleanLower);
        const matchedWords = queryTokens.filter((t) => textLower.includes(t)).length;
        const ratio = queryTokens.length > 0 ? matchedWords / queryTokens.length : 0.6;
        const confidence = exactPhrase
          ? 0.91
          : Number(Math.min(0.87, 0.68 + ratio * 0.19).toFixed(2));

        phraseCues.push({
          id: `offline-fts-${h.bookNumber}-${h.chapterNumber}-${h.verseNumber}`,
          source: 'catalog',
          type: 'scripture',
          title: built.title,
          subtitle: `${h.translationCode} Offline Bible`,
          confidence,
          reason: exactPhrase
            ? `Exact phrase in ${h.translationCode} offline library`
            : `Offline FTS5 match (${h.translationCode})`,
          slide: built.slides[0],
          slides: built.slides,
          bibleRef: {
            translationCode: h.translationCode,
            bookNumber: h.bookNumber,
            chapterNumber: h.chapterNumber,
            verseNumber: h.verseNumber,
          },
        });
      }

      return { isExplicitRef: false, cues: phraseCues };
    },
    [
      bible.ready,
      bible.prefs.versesPerSlide,
      bible.prefs.includeTranslationInSlide,
      bible.prefs.showVerseNumbers,
    ],
  );

  const analyzeSpokenCue = useCallback(
    async (spokenText: string, options?: { previewOnly?: boolean; projectIfExplicit?: boolean }) => {
      const clean = spokenText.trim();
      if (!clean) return;
      const normalized = normalizeSpokenCueFast(clean) || clean;
      const previewOnly = options?.previewOnly ?? false;
      const projectPartial = previewOnly && options?.projectIfExplicit === true;
      const seq = ++cueSeqRef.current;
      if (!previewOnly) setCueLoading(true);
      setCueError(null);
      const activeBibleCode = bible.activeTranslation?.code ?? bible.prefs.preferredTranslation;

      // Project to Audience output when armed. Skip an identical cue that was just
      // auto-projected so repeated partials do not republish the same slide.
      const tryAutoProject = (cue: CueSuggestion | undefined) => {
        if (!cue || !cue.slide) return;
        if (!autoCueRef.current || outputLayersRef.current.outputLocked) return;
        if (cue.confidence < 0.82) return;
        const key = `${cue.id}|${cue.title}|${cue.slide.id}|${cue.slides?.length ?? 1}`;
        const now = Date.now();
        if (lastAutoProjectRef.current.key === key && now - lastAutoProjectRef.current.at < 8000) {
          return;
        }
        lastAutoProjectRef.current = { key, at: now };
        rememberProjectedScripture(cue);
        projectCatalogOrAdHoc(cue.slide, cue.title, cue.segmentId, cue.slideIndex, cue.type, cue.slides);
      };

      try {
        const [bibleRes, localCatalog] = await Promise.all([
          searchOfflineBibleForCue(normalized, activeBibleCode).catch(() => ({
            isExplicitRef: false,
            cues: [] as CueSuggestion[],
          })),
          Promise.resolve(matchLocalCatalogCues(clean)),
        ]);

        if (seq !== cueSeqRef.current) return;

        // 1. Explicit Scripture citation OR Offline-Only mode OR offline network -> instant offline resolution
        const isOfflineEnv = typeof navigator !== 'undefined' && !navigator.onLine;
        if (
          previewOnly ||
          (bibleRes.isExplicitRef && bibleRes.cues.length > 0) ||
          autoCueMode === 'offline' ||
          isOfflineEnv
        ) {
          const combined = [...bibleRes.cues, ...localCatalog].sort(
            (a, b) => b.confidence - a.confidence,
          );
          setCueSuggestions(combined);
          // A settled partial with a complete chapter:verse reference can go live
          // before Vosk finalizes the sentence at the next pause.
          const partialHasCompleteRef =
            projectPartial && bibleRes.isExplicitRef && /\d{1,3}:\d{1,3}/.test(normalized);
          if (!previewOnly || partialHasCompleteRef) {
            tryAutoProject(combined[0]);
          }
          return;
        }

        // 2. Hybrid mode: query /api/cue for AI semantic/lyric matching and enrich with offline Bible FTS5
        const res = await fetch('/api/cue', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transcriptText: clean,
            serviceSegments: segments,
            libraryItems: library,
            activeSegmentId: activeSegment?.id ?? '',
          }),
        });
        const data = await res.json();
        if (seq !== cueSeqRef.current) return;
        if (!res.ok) {
          throw new Error(data.error || 'Could not match spoken cue.');
        }

        const aiSuggestions: CueSuggestion[] = Array.isArray(data.suggestions)
          ? data.suggestions
          : [];

        // Hydrate any Scripture suggestions returned by AI using the exact local offline Bible translation
        const hydratedAi: CueSuggestion[] = [];
        for (const s of aiSuggestions) {
          if (s.type === 'scripture' && bible.ready) {
            const refs = extractScriptureReferences(`${s.title} ${s.slide?.heading ?? ''}`);
            if (refs.length > 0) {
              const offlineMatch = await searchOfflineBibleForCue(
                `${refs[0].book.name} ${refs[0].chapter}:${refs[0].startVerse ?? 1}${
                  refs[0].endVerse && refs[0].endVerse !== refs[0].startVerse
                    ? `-${refs[0].endVerse}`
                    : ''
                }`,
                activeBibleCode,
              ).catch(() => null);
              if (offlineMatch && offlineMatch.cues[0]) {
                hydratedAi.push({
                  ...offlineMatch.cues[0],
                  confidence: Math.max(s.confidence, offlineMatch.cues[0].confidence),
                  reason: `${activeBibleCode} offline text verified via AI Auto-Cue`,
                });
                continue;
              }
            }
          }
          hydratedAi.push(s);
        }

        const seenTitles = new Set(hydratedAi.map((c) => c.title.toLowerCase()));
        const merged = [
          ...hydratedAi,
          ...bibleRes.cues.filter((c) => !seenTitles.has(c.title.toLowerCase())),
          ...localCatalog.filter((c) => !seenTitles.has(c.title.toLowerCase())),
        ].slice(0, 6);

        if (seq !== cueSeqRef.current) return;
        setCueSuggestions(merged);
        if (!previewOnly) tryAutoProject(merged[0]);
      } catch (err) {
        if (seq !== cueSeqRef.current) return;
        // Seamless offline SQLite + local catalog fallback if Gemini API fails / quota reached
        const fallbackBible = await searchOfflineBibleForCue(normalized, activeBibleCode).catch(() => ({
          isExplicitRef: false,
          cues: [] as CueSuggestion[],
        }));
        const fallbackLocal = matchLocalCatalogCues(clean);
        const fallbackMerged = [...fallbackBible.cues, ...fallbackLocal].sort(
          (a, b) => b.confidence - a.confidence,
        );

        if (seq !== cueSeqRef.current) return;
        if (fallbackMerged.length > 0) {
          setCueSuggestions(fallbackMerged);
          const top = fallbackMerged[0];
          if (!previewOnly && top && top.confidence >= 0.85) {
            tryAutoProject(top);
          }
          return;
        }
        setCueError(err instanceof Error ? err.message : 'Unable to reach Auto-Cue service.');
      } finally {
        if (!previewOnly && seq === cueSeqRef.current) {
          setCueLoading(false);
        }
      }
    },
    [
      segments,
      library,
      activeSegment?.id,
      projectCatalogOrAdHoc,
      rememberProjectedScripture,
      bible.ready,
      bible.activeTranslation?.code,
      bible.prefs.preferredTranslation,
      autoCueMode,
      searchOfflineBibleForCue,
      matchLocalCatalogCues,
    ],
  );

  // Instant live offline Bible search as user types when Offline Bible mode is selected
  useEffect(() => {
    if (autoCueMode !== 'offline') return;
    const trimmed = manualPhrase.trim();
    if (trimmed.length < 2) return;
    const timer = window.setTimeout(() => {
      void analyzeSpokenCue(trimmed, { previewOnly: true });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [autoCueMode, manualPhrase, analyzeSpokenCue]);

  useEffect(() => {
    return () => {
      if (partialCueTimerRef.current !== null) {
        window.clearTimeout(partialCueTimerRef.current);
      }
    };
  }, []);

  const liveAudio = useLiveAudioBridge({
    onPartialTranscript: (text) => {
      const trimmed = text.trim();
      if (trimmed.length < 4) return;
      if (parseSpokenNavigationCommand(trimmed)) return;
      if (partialCueTimerRef.current !== null) {
        window.clearTimeout(partialCueTimerRef.current);
      }
      // Preview suggestions mid-sentence. When four partials in a row resolve to the
      // same complete chapter:verse reference, project it to the Audience output
      // right away instead of waiting for Vosk to finalize at the next pause.
      // Four matching partials avoid firing on a half-heard word (3:6 before 3:16).
      const normalizedPartial = normalizeSpokenCueFast(trimmed) || trimmed;
      // Full list of complete verse references in the partial, so a partial that adds
      // a second (possibly half-heard) reference counts as a new, unstable signature.
      const refSig = extractScriptureReferences(normalizedPartial)
        .filter((r) => r.startVerse !== undefined)
        .map((r) => `${r.book.bookNumber}:${r.chapter}:${r.startVerse}-${r.endVerse ?? r.startVerse}`)
        .join('|');
      const prevStreak = partialRefStreakRef.current;
      const nextStreak =
        refSig && refSig === prevStreak.sig
          ? { sig: refSig, count: prevStreak.count + 1 }
          : { sig: refSig, count: refSig ? 1 : 0 };
      partialRefStreakRef.current = nextStreak;
      const stableCompleteRef = nextStreak.count >= 4;
      partialCueTimerRef.current = window.setTimeout(() => {
        partialCueTimerRef.current = null;
        void analyzeSpokenCue(trimmed, { previewOnly: true, projectIfExplicit: stableCompleteRef });
      }, 120);
    },
    onFinalTranscript: (text) => {
      if (partialCueTimerRef.current !== null) {
        window.clearTimeout(partialCueTimerRef.current);
        partialCueTimerRef.current = null;
      }
      partialRefStreakRef.current = { sig: '', count: 0 };
      const navCommand = parseSpokenNavigationCommand(text);
      if (navCommand) {
        lastTranscriptRef.current = { text: '', at: 0 };
        if (navCommand === 'next-verse') void advanceSpokenVerse();
        return;
      }
      const now = Date.now();
      const prev = lastTranscriptRef.current;
      const words = text.trim().split(/\s+/).filter(Boolean).length;
      // Only join a short fragment to the previous phrase when it is recent and does
      // not contain a reference of its own, so stale or new references never merge.
      const hasOwnReference = /\d/.test(normalizeSpokenCueFast(text) || text);
      const phrase =
        words < 5 && prev.text && now - prev.at < 5000 && !hasOwnReference
          ? `${prev.text} ${text}`
          : text;
      lastTranscriptRef.current = { text, at: now };
      void analyzeSpokenCue(phrase);
    },
    onTranslationCaptions: (source, translated) => {
      setLiveCaptions({ source, translated });
    },
  });

  const notifyShortcut = useCallback(
    (msg: string) => {
      if (shortcutPrefs.showKeyHud) setToast(msg);
    },
    [shortcutPrefs.showKeyHud, setToast],
  );

  const undoClipboard = useUndoClipboard({
    segments,
    replaceSegments,
    onNotify: notifyShortcut,
  });

  const handleNextSlide = useCallback(() => {
    if (outputLayersRef.current.outputLocked) {
      notifyShortcut('Output is locked (Ctrl/Cmd+L to unlock)');
      return;
    }
    setScreenMode('live');
    setOutputLayers((l) => (l.clearSlideText ? { ...l, clearSlideText: false } : l));
    if (adHocSlide) {
      if (adHocSlide.slideIndex + 1 < adHocSlide.slides.length) {
        setAdHocSlide({ ...adHocSlide, slideIndex: adHocSlide.slideIndex + 1 });
      } else {
        setAdHocSlide(null);
      }
      return;
    }
    if (!activeSegment) return;
    if (activeSlideIdx + 1 < activeSegment.slides.length) {
      setActiveSlideIdx((i) => i + 1);
    } else if (activeSegmentIdx + 1 < segments.length) {
      setActiveSegmentIdx((s) => s + 1);
      setActiveSlideIdx(0);
      setSegmentElapsedSec(0);
    }
  }, [adHocSlide, activeSegment, activeSlideIdx, activeSegmentIdx, segments.length, notifyShortcut]);

  const handlePrevSlide = useCallback(() => {
    if (outputLayersRef.current.outputLocked) {
      notifyShortcut('Output is locked (Ctrl/Cmd+L to unlock)');
      return;
    }
    setScreenMode('live');
    setOutputLayers((l) => (l.clearSlideText ? { ...l, clearSlideText: false } : l));
    if (adHocSlide) {
      if (adHocSlide.slideIndex > 0) {
        setAdHocSlide({ ...adHocSlide, slideIndex: adHocSlide.slideIndex - 1 });
      } else {
        setAdHocSlide(null);
      }
      return;
    }
    if (activeSlideIdx > 0) {
      setActiveSlideIdx((i) => i - 1);
    } else if (activeSegmentIdx > 0) {
      const prevSeg = segments[activeSegmentIdx - 1];
      setActiveSegmentIdx((s) => s - 1);
      setActiveSlideIdx(Math.max(0, (prevSeg?.slides.length ?? 1) - 1));
      setSegmentElapsedSec(0);
    }
  }, [adHocSlide, activeSlideIdx, activeSegmentIdx, segments, notifyShortcut]);

  const forceResyncProjection = useCallback(() => {
    const meta = projectionMetaRef.current;
    publishProjectionState({
      serviceTitle: meta.serviceTitle,
      segmentId: activeSegment?.id ?? 'ad-hoc',
      segmentTitle: adHocSlide?.title ?? activeSegment?.title ?? 'Standby',
      segmentType: adHocSlide?.type ?? activeSegment?.type ?? 'slide',
      slideIndex: adHocSlide ? adHocSlide.slideIndex : activeSlideIdx,
      totalSlides: adHocSlide ? adHocSlide.slides.length : activeSegment?.slides.length ?? 1,
      slide: activeSlide,
      nextSlide: nextSlideInfo.slide,
      nextSegmentTitle: nextSlideInfo.segmentTitle,
      screenMode,
      stageNotes: activeSegment?.stageNotes ?? '',
      segmentRemainingSec: meta.segmentRemainingSec,
      segmentPlannedSec: activeSegment?.plannedDurationSec ?? 0,
      serviceVarianceSec: meta.serviceVarianceSec,
      isServiceRunning: meta.isServiceRunning,
      showTranslatedCaptions: meta.showTranslatedCaptions,
      translatedCaption: meta.translatedCaption,
      sourceCaption: meta.sourceCaption,
      mediaSync: meta.mediaSync,
      outputLayers: meta.outputLayers,
      aspectFitMode: meta.aspectFitMode,
      audioOutputDeviceId: meta.audioOutputDeviceId,
      backgroundMedia: meta.backgroundMedia,
      backgroundOverlayOpacity: meta.backgroundOverlayOpacity,
      monitorPreview: meta.monitorPreview,
      updatedAtMs: Date.now(),
    });
    notifyShortcut('Output resynced');
  }, [activeSegment, adHocSlide, activeSlideIdx, activeSlide, nextSlideInfo, screenMode, notifyShortcut]);

  const handleExportServiceJson = useCallback(() => {
    const payload = {
      exportedAt: new Date().toISOString(),
      service: activeService,
      segments,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(activeService?.title || 'selahcue-service').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notifyShortcut('Exported service JSON');
  }, [activeService, segments, notifyShortcut]);

  const handleImportSlidesFromClipboard = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      const trimmed = text.trim();
      if (!trimmed) {
        notifyShortcut('Clipboard is empty');
        return;
      }
      const blocks = trimmed
        .split(/\n\s*\n+/)
        .map((b) => b.trim())
        .filter(Boolean);
      const slides: SlideItem[] = blocks.slice(0, 24).map((body, idx) => ({
        id: `clip-${Date.now()}-${idx}`,
        label: `Slide ${idx + 1}`,
        heading: '',
        body,
        footer: 'Imported from clipboard',
      }));
      const title = slides[0]?.body.split('\n')[0].slice(0, 36) || 'Clipboard Deck';
      await handleAddSlidesToService(title, 'lyrics', slides);
      notifyShortcut(`Imported ${slides.length} slide${slides.length === 1 ? '' : 's'} from clipboard`);
    } catch {
      notifyShortcut('Clipboard permission blocked by browser');
    }
  }, [notifyShortcut]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSaveSnapshot = useCallback(() => {
    try {
      window.localStorage.setItem(
        'selahcue_service_snapshot_v1',
        JSON.stringify({ savedAt: Date.now(), service: activeService, segments }),
      );
      notifyShortcut('Service snapshot saved');
    } catch {
      notifyShortcut('Could not save snapshot');
    }
  }, [activeService, segments, notifyShortcut]);

  const commitSongJump = useCallback(
    (token: string) => {
      if (outputLayersRef.current.outputLocked) {
        notifyShortcut('Output is locked (Ctrl/Cmd+L to unlock)');
        return;
      }
      const slides = adHocSlide ? adHocSlide.slides : activeSegment?.slides ?? [];
      const idx = resolveSongJumpTarget(token, slides);
      if (idx < 0) {
        notifyShortcut(`No slide matched "${token.toUpperCase()}"`);
        return;
      }
      setScreenMode('live');
      if (adHocSlide) {
        setAdHocSlide({ ...adHocSlide, slideIndex: idx });
      } else {
        setActiveSlideIdx(idx);
      }
      notifyShortcut(`Jumped to ${slides[idx].label || `Slide ${idx + 1}`}`);
    },
    [adHocSlide, activeSegment, notifyShortcut],
  );

  // Centralized FreeShow global keyboard shortcut dispatcher
  useEffect(() => {
    const anyModalOpen =
      searchOpen ||
      audioUploadOpen ||
      slideBuilderOpen ||
      copilotOpen ||
      trailerOpen ||
      bibleModalOpen ||
      Boolean(mediaPreviewTarget) ||
      displayDrawerOpen;

    const matchAction = (
      combo: string,
      inTextInput: boolean,
      inSelect: boolean,
    ): ShortcutActionId | null => {
      for (const def of FREESHOW_SHORTCUTS) {
        if (def.editorOnly && !inTextInput) continue;
        if (inTextInput && !def.allowInInput) continue;
        if (inSelect && !def.allowInInput && def.id !== 'scripture.next' && def.id !== 'scripture.prev') {
          continue;
        }
        const rawPrimary = getEffectiveCombo(def, shortcutOverrides);
        if (!rawPrimary || isSongJumpPatternCombo(rawPrimary)) continue;
        const primary = normalizeCombo(rawPrimary);
        const alt = normalizeCombo(def.altCombo);
        const isCustom = Object.prototype.hasOwnProperty.call(shortcutOverrides, def.id);
        if (primary && combo === primary) return def.id;
        if (!isCustom && alt && combo === alt) return def.id;
      }
      return null;
    };

    const runAction = (id: ShortcutActionId, target: HTMLElement | null, e: KeyboardEvent) => {
      const inEditable =
        target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

      // Rich-text Markdown formatting inside inputs/textareas
      if (inEditable) {
        if (id === 'edit.bold') {
          e.preventDefault();
          applyInlineFormatting(target, '**');
          return;
        }
        if (id === 'edit.italic') {
          e.preventDefault();
          applyInlineFormatting(target, '*');
          return;
        }
        if (id === 'edit.underline') {
          e.preventDefault();
          applyInlineFormatting(target, '__');
          return;
        }
      }

      switch (id) {
        case 'output.clearAll':
          if (songJumpBuffer) {
            setSongJumpBuffer('');
            return;
          }
          if (renamingSegmentId) {
            setRenamingSegmentId(null);
            return;
          }
          if (sidebarExpanded) {
            setSidebarExpanded(false);
            return;
          }
          if (anyModalOpen) return;
          if (screenMode === 'live' && !outputLayers.clearBackground && !outputLayers.clearSlideText && !outputLayers.clearOverlays) {
            setScreenMode('clear');
            notifyShortcut('Cleared output (Esc)');
          } else {
            setOutputLayers((l) => ({
              ...l,
              clearBackground: false,
              clearSlideText: false,
              clearOverlays: false,
            }));
            setScreenMode('live');
            notifyShortcut('Output restored live');
          }
          return;
        case 'output.clearBackground':
          e.preventDefault();
          setOutputLayers((l) => {
            const next = !l.clearBackground;
            notifyShortcut(next ? 'Background cleared (F1)' : 'Background restored (F1)');
            return { ...l, clearBackground: next };
          });
          return;
        case 'output.clearSlideTextOrRename':
          e.preventDefault();
          if (view === 'schedule' && segments.length > 0) {
            const targetId =
              Array.from(undoClipboard.selectedIds)[0] ?? activeSegment?.id ?? segments[0].id;
            const found = segments.find((s) => s.id === targetId);
            if (found) {
              setRenamingSegmentId(found.id);
              setRenameDraft(found.title);
              return;
            }
          }
          setOutputLayers((l) => {
            const next = !l.clearSlideText;
            notifyShortcut(next ? 'Slide text cleared (F2)' : 'Slide text restored (F2)');
            return { ...l, clearSlideText: next };
          });
          return;
        case 'output.clearOverlays':
          e.preventDefault();
          setOutputLayers((l) => {
            const next = !l.clearOverlays;
            notifyShortcut(next ? 'Overlays cleared (F3)' : 'Overlays restored (F3)');
            return { ...l, clearOverlays: next };
          });
          return;
        case 'output.clearAudio':
          e.preventDefault();
          setOutputLayers((l) => {
            const next = !l.audioMuted;
            notifyShortcut(next ? 'Audio cleared / muted (F4)' : 'Audio unmuted (F4)');
            return { ...l, audioMuted: next };
          });
          setMediaSync((prev) =>
            prev ? { ...prev, playing: false, muted: true, updatedAtMs: Date.now() } : prev,
          );
          return;
        case 'output.lock':
          e.preventDefault();
          setOutputLayers((l) => {
            const next = !l.outputLocked;
            notifyShortcut(next ? 'Output locked' : 'Output unlocked');
            return { ...l, outputLocked: next };
          });
          return;
        case 'output.mute':
          e.preventDefault();
          setOutputLayers((l) => {
            const next = !l.audioMuted;
            notifyShortcut(next ? 'Audio muted' : 'Audio unmuted');
            return { ...l, audioMuted: next };
          });
          return;
        case 'output.toggleScreen':
          e.preventDefault();
          setScreenMode((m) => {
            const next = m === 'black' ? 'live' : 'black';
            notifyShortcut(next === 'black' ? 'Output blacked out' : 'Output live');
            return next;
          });
          return;
        case 'output.resync':
          e.preventDefault();
          forceResyncProjection();
          return;
        case 'output.fullscreen':
          e.preventDefault();
          if (!document.fullscreenElement) {
            void document.documentElement.requestFullscreen?.().catch(() => {});
          } else {
            void document.exitFullscreen?.().catch(() => {});
          }
          return;
        case 'nav.nextSlide':
          e.preventDefault();
          handleNextSlide();
          return;
        case 'nav.prevSlide':
          e.preventDefault();
          handlePrevSlide();
          return;
        case 'nav.firstSlide':
          e.preventDefault();
          if (outputLayers.outputLocked) {
            notifyShortcut('Output is locked');
            return;
          }
          if (adHocSlide) setAdHocSlide({ ...adHocSlide, slideIndex: 0 });
          else setActiveSlideIdx(0);
          return;
        case 'nav.lastSlide':
          e.preventDefault();
          if (outputLayers.outputLocked) {
            notifyShortcut('Output is locked');
            return;
          }
          if (adHocSlide) {
            setAdHocSlide({ ...adHocSlide, slideIndex: Math.max(0, adHocSlide.slides.length - 1) });
          } else if (activeSegment) {
            setActiveSlideIdx(Math.max(0, activeSegment.slides.length - 1));
          }
          return;
        case 'nav.nextSegment':
          e.preventDefault();
          if (segments.length === 0) return;
          if (outputLayers.outputLocked) {
            notifyShortcut('Output is locked');
            return;
          }
          setAdHocSlide(null);
          setActiveSegmentIdx((i) => Math.min(segments.length - 1, i + 1));
          setActiveSlideIdx(0);
          setSegmentElapsedSec(0);
          return;
        case 'nav.prevSegment':
          e.preventDefault();
          if (segments.length === 0) return;
          if (outputLayers.outputLocked) {
            notifyShortcut('Output is locked');
            return;
          }
          setAdHocSlide(null);
          setActiveSegmentIdx((i) => Math.max(0, i - 1));
          setActiveSlideIdx(0);
          setSegmentElapsedSec(0);
          return;
        case 'scripture.next':
          e.preventDefault();
          bible.stepVerse(1);
          return;
        case 'scripture.prev':
          e.preventDefault();
          bible.stepVerse(-1);
          return;
        case 'song.verse':
          e.preventDefault();
          commitSongJump('V');
          return;
        case 'song.chorus':
          e.preventDefault();
          commitSongJump('C');
          return;
        case 'song.preChorus':
          e.preventDefault();
          commitSongJump('P');
          return;
        case 'song.bridge':
          e.preventDefault();
          commitSongJump('B');
          return;
        case 'song.intro':
          e.preventDefault();
          commitSongJump('I');
          return;
        case 'song.outro':
          e.preventDefault();
          commitSongJump('O');
          return;
        case 'song.tag':
          e.preventDefault();
          commitSongJump('T');
          return;
        case 'nav.view1':
          setView('booth');
          return;
        case 'nav.view2':
          setView('pacing');
          return;
        case 'nav.view3':
          setView('schedule');
          return;
        case 'nav.view4':
          setView('library');
          return;
        case 'nav.view5':
          setView('bible');
          return;
        case 'nav.view6':
          setView('translate');
          return;
        case 'nav.view7':
          setView('remote');
          return;
        case 'nav.boothTab1':
          e.preventDefault();
          setView('booth');
          setBoothContentTab('scriptures');
          return;
        case 'nav.boothTab2':
          e.preventDefault();
          setView('booth');
          setBoothContentTab('slides');
          return;
        case 'nav.boothTab3':
          e.preventDefault();
          setView('booth');
          setBoothContentTab('songs');
          return;
        case 'nav.drawerPrev': {
          e.preventDefault();
          const order: Array<'scriptures' | 'slides' | 'songs'> = ['scriptures', 'slides', 'songs'];
          setBoothContentTab((cur) => order[(order.indexOf(cur) + 2) % 3]);
          return;
        }
        case 'nav.drawerNext':
        case 'nav.slideViewMode': {
          e.preventDefault();
          const order: Array<'scriptures' | 'slides' | 'songs'> = ['scriptures', 'slides', 'songs'];
          setBoothContentTab((cur) => order[(order.indexOf(cur) + 1) % 3]);
          return;
        }
        case 'nav.categoryPrev': {
          e.preventDefault();
          const cats: Array<'all' | LibraryCategory> = ['all', 'song', 'scripture', 'deck'];
          setLibraryFilter((cur) => cats[(cats.indexOf(cur) + 3) % 4]);
          return;
        }
        case 'nav.categoryNext': {
          e.preventDefault();
          const cats: Array<'all' | LibraryCategory> = ['all', 'song', 'scripture', 'deck'];
          setLibraryFilter((cur) => cats[(cats.indexOf(cur) + 1) % 4]);
          return;
        }
        case 'nav.search':
          e.preventDefault();
          setSearchOpen(true);
          return;
        case 'nav.quickSearch':
          e.preventDefault();
          setView('booth');
          window.setTimeout(() => quickCueInputRef.current?.focus(), 40);
          return;
        case 'nav.focusMode':
          e.preventDefault();
          setFocusMode((f) => {
            const next = !f;
            setSidebarExpanded(false);
            notifyShortcut(next ? 'Focus Mode enabled' : 'Focus Mode off');
            return next;
          });
          return;
        case 'nav.togglePanels':
          e.preventDefault();
          setSidebarExpanded((v) => !v);
          return;
        case 'edit.selectAll':
          e.preventDefault();
          undoClipboard.selectAll();
          return;
        case 'edit.copy': {
          const selectedText = window.getSelection?.()?.toString();
          if (selectedText && view !== 'schedule' && undoClipboard.selectedIds.size === 0) {
            return;
          }
          e.preventDefault();
          undoClipboard.copySegments(activeSegment?.id);
          return;
        }
        case 'edit.cut':
          e.preventDefault();
          void undoClipboard.cutSegments(activeSegment?.id);
          return;
        case 'edit.paste':
          e.preventDefault();
          void undoClipboard.pasteSegments(activeSegment?.id);
          return;
        case 'edit.duplicate':
          e.preventDefault();
          void undoClipboard.duplicateSegments(activeSegment?.id);
          return;
        case 'edit.delete':
          if (undoClipboard.selectedIds.size > 0) {
            e.preventDefault();
            void undoClipboard.deleteSelectedSegments(activeSegment?.id);
          }
          return;
        case 'edit.undo':
          e.preventDefault();
          void undoClipboard.undo();
          return;
        case 'edit.redo':
          e.preventDefault();
          void undoClipboard.redo();
          return;
        case 'general.newShow':
          e.preventDefault();
          setSlideBuilderOpen(true);
          return;
        case 'general.save':
          e.preventDefault();
          handleSaveSnapshot();
          return;
        case 'general.export':
          e.preventDefault();
          handleExportServiceJson();
          return;
        case 'general.import':
          e.preventDefault();
          setAudioUploadOpen(true);
          return;
        case 'general.importClipboard':
          e.preventDefault();
          void handleImportSlidesFromClipboard();
          return;
        case 'general.history':
          e.preventDefault();
          setSettingsTab('history');
          setView('settings');
          return;
        case 'general.shortcuts':
          e.preventDefault();
          setSettingsTab('shortcuts');
          setView('settings');
          return;
        default:
          return;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const inSelect = tag === 'SELECT';
      const inTextInput =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        Boolean(target?.isContentEditable);
      const inInput = inTextInput || inSelect;

      // Avoid stealing keys while recording or manually editing a shortcut inside Settings
      if (e.defaultPrevented || target?.dataset?.shortcutEditor === 'true') return;

      const combo = eventToCombo(e);
      if (combo) {
        const matched = matchAction(combo, inTextInput, inSelect);
        if (matched) {
          if (anyModalOpen && matched !== 'output.clearAll' && matched !== 'general.shortcuts') {
            return;
          }
          runAction(matched, target, e);
          return;
        }
      }

      if (anyModalOpen || inInput || e.ctrlKey || e.metaKey || e.altKey) return;

      // FreeShow song section jump buffer: V/C/P/B/I/O/T + optional digits + Enter
      if (e.key === 'Enter' && songJumpBuffer) {
        e.preventDefault();
        const token = songJumpBuffer;
        setSongJumpBuffer('');
        if (songJumpTimerRef.current !== null) window.clearTimeout(songJumpTimerRef.current);
        commitSongJump(token);
        return;
      }
      if (e.key === 'Backspace' && songJumpBuffer) {
        e.preventDefault();
        setSongJumpBuffer((s) => s.slice(0, -1));
        return;
      }
      if (e.key.length === 1) {
        const candidate = `${songJumpBuffer}${e.key}`;
        if (isValidSongJumpPrefix(candidate)) {
          setSongJumpBuffer(candidate.toUpperCase());
          if (songJumpTimerRef.current !== null) window.clearTimeout(songJumpTimerRef.current);
          songJumpTimerRef.current = window.setTimeout(() => {
            setSongJumpBuffer('');
          }, 1500);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    shortcutOverrides,
    sidebarExpanded,
    searchOpen,
    audioUploadOpen,
    slideBuilderOpen,
    copilotOpen,
    trailerOpen,
    bibleModalOpen,
    mediaPreviewTarget,
    displayDrawerOpen,
    screenMode,
    outputLayers,
    songJumpBuffer,
    renamingSegmentId,
    view,
    segments,
    activeSegment,
    adHocSlide,
    undoClipboard,
    handleNextSlide,
    handlePrevSlide,
    forceResyncProjection,
    handleSaveSnapshot,
    handleExportServiceJson,
    handleImportSlidesFromClipboard,
    commitSongJump,
    notifyShortcut,
    bible.stepVerse,
  ]);

  // Register global OS hotkeys and listen to Tauri system tray / background hotkey actions
  useEffect(() => {
    if (!isDesktopRuntime) return;
    const lockCombo =
      getEffectiveCombo(
        FREESHOW_SHORTCUTS.find((s) => s.id === 'output.lock')!,
        shortcutOverrides,
      ) ?? 'CommandOrControl+Shift+L';
    const bindings: Array<[string, ShortcutActionId]> = [
      ['CommandOrControl+Shift+Right', 'nav.nextSlide'],
      ['CommandOrControl+Shift+Left', 'nav.prevSlide'],
      [lockCombo.includes('+') ? lockCombo : 'CommandOrControl+Shift+L', 'output.lock'],
      ['CommandOrControl+Shift+X', 'output.clearAll'],
    ];
    void registerDesktopGlobalHotkeys(bindings);
  }, [isDesktopRuntime, shortcutOverrides]);

  useEffect(() => {
    if (!isDesktopRuntime) return;
    return subscribeDesktopShortcuts((actionId) => {
      switch (actionId) {
        case 'nav.nextSlide':
          handleNextSlide();
          return;
        case 'nav.prevSlide':
          handlePrevSlide();
          return;
        case 'output.lock':
          setOutputLayers((l) => {
            const next = !l.outputLocked;
            notifyShortcut(next ? 'Output locked' : 'Output unlocked');
            return { ...l, outputLocked: next };
          });
          return;
        case 'output.clearAll':
          setScreenMode((m) => (m === 'clear' ? 'live' : 'clear'));
          notifyShortcut('Toggled clear output');
          return;
        default:
          return;
      }
    });
  }, [isDesktopRuntime, handleNextSlide, handlePrevSlide, notifyShortcut]);

  // Listen for keyboard navigation commands relayed from the Audience projection window
  useEffect(() => {
    return subscribeAudienceCommands((cmd) => {
      if (cmd === 'next-slide') {
        handleNextSlide();
      } else if (cmd === 'prev-slide') {
        handlePrevSlide();
      } else if (cmd === 'exit-fullscreen') {
        setIsAudienceFullscreen(false);
      }
    });
  }, [handleNextSlide, handlePrevSlide]);

  const handleRequestPacingAdvice = async () => {
    setPacingLoading(true);
    setPacingError(null);
    try {
      const remaining = segments.slice(activeSegmentIdx).map((s) => ({
        segmentId: s.id,
        title: s.title,
        type: s.type,
        plannedDurationSec: s.plannedDurationSec,
      }));
      const res = await fetch('/api/pacing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceTitle: activeService?.title ?? 'Sunday Service',
          targetEndTime: activeService?.targetEndTime ?? '11:15 AM',
          varianceSec: actualVarianceSec,
          remainingSegments: remaining,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not compute pacing advice.');
      setPacingAdvice(data);
    } catch (err) {
      setPacingError(err instanceof Error ? err.message : 'Unable to rebalance schedule.');
    } finally {
      setPacingLoading(false);
    }
  };

  const applyPacingAdjustments = async () => {
    if (!pacingAdvice) return;
    for (const adj of pacingAdvice.adjustments) {
      await updateSegmentDuration(adj.segmentId, adj.recommendedDurationSec);
    }
    setPacingAdvice(null);
  };

  const handleAddSlidesToService = async (
    title: string,
    type: SegmentType,
    slides: SlideItem[],
  ) => {
    const newSeg = {
      id: `seg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      serviceId: activeServiceId,
      ownerId: user?.uid || 'local-preview',
      orderIndex: segments.length,
      title,
      type,
      speaker: type === 'scripture' ? 'Reader' : type === 'lyrics' ? 'Worship Team' : 'Pastor',
      plannedDurationSec: Math.max(180, slides.length * 90),
      actualDurationSec: 0,
      stageNotes: 'Added via SelahCue.',
      slides,
    };
    await undoClipboard.commitWithHistory(`Add "${title}"`, [...segments, newSeg]);
  };

  const serviceProgressRatio = useMemo(() => {
    if (totalPlannedServiceSec <= 0) return 0;
    const progressed = completedPriorPlannedSec + segmentElapsedSec;
    return Math.min(1, Math.max(0, progressed / totalPlannedServiceSec));
  }, [completedPriorPlannedSec, segmentElapsedSec, totalPlannedServiceSec]);

  const filledBars = Math.round(serviceProgressRatio * 12);

  const varianceDisplay =
    actualVarianceSec < -30
      ? `${formatDurationClock(Math.abs(actualVarianceSec))} Behind`
      : actualVarianceSec > 30
        ? `${formatDurationClock(actualVarianceSec)} Ahead`
        : 'On Schedule';

  const filteredLibrary = library.filter((item) =>
    libraryFilter === 'all' ? true : item.category === libraryFilter,
  );

  const handleToggleTranscribe = () => {
    if (liveAudio.mode === 'transcribe') {
      playMicChime('off');
      liveAudio.stopSession();
    } else {
      playMicChime('on');
      // Listening means the operator wants spoken Scripture cues to reach the
      // Audience output, so arm Auto-Cue when the mic starts.
      lastAutoProjectRef.current = { key: '', at: 0 };
      partialRefStreakRef.current = { sig: '', count: 0 };
      setAutoCueArmed(true);
      setToast('Auto-Cue armed · spoken references go to Audience output');
      void liveAudio.startSession('transcribe');
    }
  };

  const handleToggleTranslate = () => {
    if (liveAudio.mode === 'translate') {
      playMicChime('off');
      liveAudio.stopSession();
    } else {
      playMicChime('on');
      void liveAudio.startSession('translate', {
        targetLang,
        voice: translatorVoice,
      });
    }
  };

  const maxSegmentMinutes = useMemo(() => {
    const maxSec = Math.max(900, ...segments.map((s) => s.plannedDurationSec));
    return Math.ceil(maxSec / 300) * 5;
  }, [segments]);

  const activeScriptureRef = useMemo(() => {
    if (adHocSlide?.type === 'scripture') {
      return adHocSlide.title;
    }
    if (activeSegment?.type === 'scripture') {
      return activeSlide?.heading
        ? `${activeSegment.title} · ${activeSlide.heading}`
        : activeSegment.title;
    }
    return null;
  }, [adHocSlide, activeSegment, activeSlide]);

  const remoteSyncedState = useMemo<RemoteSyncedState>(
    () => ({
      serviceTitle: activeService?.title ?? 'Sunday Morning Gathering',
      serviceDateLabel: activeService?.dateLabel ?? 'Sunday Service',
      targetEndTime: activeService?.targetEndTime ?? '11:30 AM',
      isServiceRunning: isRunning,
      screenMode,
      activeSegmentIdx,
      activeSlideIdx,
      isAdHoc: Boolean(adHocSlide),
      adHocTitle: adHocSlide?.title ?? null,
      adHocSlides: adHocSlide?.slides ?? [],
      adHocSlideIndex: adHocSlide?.slideIndex ?? 0,
      activeSlide,
      nextSlide: nextSlideInfo.slide,
      nextSegmentTitle: nextSlideInfo.segmentTitle,
      segmentRemainingSec,
      serviceVarianceSec: actualVarianceSec,
      segments: segments.map((s) => ({
        id: s.id,
        title: s.title,
        type: s.type,
        speaker: s.speaker,
        plannedDurationSec: s.plannedDurationSec,
        slides: s.slides,
      })),
      bibleTranslations: bible.translations.map((t) => ({
        code: t.code,
        name: t.name,
        language: t.language,
        isDefault: t.isDefault,
        verseCount: t.verseCount,
      })),
      activeBibleTranslation: bible.activeTranslation?.code ?? bible.prefs.preferredTranslation,
      activeScriptureRef,
      updatedAtMs: Date.now(),
    }),
    [
      activeService?.title,
      activeService?.dateLabel,
      activeService?.targetEndTime,
      isRunning,
      screenMode,
      activeSegmentIdx,
      activeSlideIdx,
      adHocSlide,
      activeSlide,
      nextSlideInfo.slide,
      nextSlideInfo.segmentTitle,
      segmentRemainingSec,
      actualVarianceSec,
      segments,
      bible.translations,
      bible.activeTranslation?.code,
      bible.prefs.preferredTranslation,
      activeScriptureRef,
    ],
  );

  const remoteHost = useDesktopRemoteHost(remoteSyncedState, {
    onNextSlide: handleNextSlide,
    onPrevSlide: handlePrevSlide,
    onGoToSlide: (slideIndex, segmentIndex) => {
      setScreenMode('live');
      if (typeof segmentIndex === 'number' && segmentIndex >= 0 && segmentIndex < segments.length) {
        setAdHocSlide(null);
        if (segmentIndex !== activeSegmentIdx) {
          setActiveSegmentIdx(segmentIndex);
          setSegmentElapsedSec(0);
        }
        const segSlides = segments[segmentIndex]?.slides ?? [];
        setActiveSlideIdx(Math.max(0, Math.min(slideIndex, segSlides.length - 1)));
      } else if (adHocSlide) {
        setAdHocSlide({
          ...adHocSlide,
          slideIndex: Math.max(0, Math.min(slideIndex, adHocSlide.slides.length - 1)),
        });
      } else if (activeSegment) {
        setActiveSlideIdx(Math.max(0, Math.min(slideIndex, activeSegment.slides.length - 1)));
      }
    },
    onPlayService: () => setIsRunning(true),
    onPauseService: () => setIsRunning(false),
    onEndService: () => {
      setIsRunning(false);
      setScreenMode('logo');
      setAdHocSlide(null);
      setActiveSegmentIdx(0);
      setActiveSlideIdx(0);
      setSegmentElapsedSec(0);
    },
    onSetScreenMode: (mode) => setScreenMode(mode),
    onToggleHideContent: () =>
      setScreenMode((m) => (m === 'clear' || m === 'black' ? 'live' : 'clear')),
    onSelectQueueSegment: (segmentIndex) => {
      if (segmentIndex >= 0 && segmentIndex < segments.length) {
        setAdHocSlide(null);
        setScreenMode('live');
        setActiveSegmentIdx(segmentIndex);
        setActiveSlideIdx(0);
        setSegmentElapsedSec(0);
      }
    },
    onReorderQueueSegment: async (fromIndex, toIndex) => {
      await reorderSegments(fromIndex, toIndex);
      if (!adHocSlide) {
        if (activeSegmentIdx === fromIndex) setActiveSegmentIdx(toIndex);
        else if (fromIndex < activeSegmentIdx && toIndex >= activeSegmentIdx) {
          setActiveSegmentIdx((i) => Math.max(0, i - 1));
        } else if (fromIndex > activeSegmentIdx && toIndex <= activeSegmentIdx) {
          setActiveSegmentIdx((i) => i + 1);
        }
      }
    },
    onRemoveQueueSegment: async (segmentId) => {
      await deleteSegment(segmentId);
    },
    onProjectScripture: (slides, title, slideIndex = 0) => {
      if (slides[0]) {
        projectCatalogOrAdHoc(
          slides[slideIndex] ?? slides[0],
          title,
          undefined,
          slideIndex,
          'scripture',
          slides,
        );
      }
    },
    onQueueScripture: async (title, slides) => {
      await handleAddSlidesToService(title, 'scripture', slides);
    },
    onSelectBibleTranslation: (code) => bible.setTranslation(code),
    biblePrefs: {
      versesPerSlide: bible.prefs.versesPerSlide,
      includeTranslationInSlide: bible.prefs.includeTranslationInSlide,
      showVerseNumbers: bible.prefs.showVerseNumbers,
    },
  });

  const generalNavItems = [
    {
      id: 'booth' as const,
      label: 'Overview',
      explainer: 'Stage overview & quick status',
      icon: Radio,
      count: null as number | null,
      active: view === 'booth' && activeBoothSection === 'overview',
      onClick: () => scrollToBoothSection('overview'),
    },
    {
      id: 'bible' as const,
      label: 'Bible Library',
      explainer: 'Offline 66 books & SQLite FTS5',
      icon: BookOpen,
      count: bible.translations.length || 1,
      active: view === 'bible',
      onClick: () => setView('bible'),
    },
    {
      id: 'schedule' as const,
      label: 'Run of Show',
      explainer: 'Service order & segment timings',
      icon: CalendarClock,
      count: segments.length,
      active: view === 'schedule',
      onClick: () => setView('schedule'),
    },
    {
      id: 'library' as const,
      label: 'Media Library',
      explainer: 'Saved songs, Scripture & decks',
      icon: Layers,
      count: library.length,
      active: view === 'library',
      onClick: () => setView('library'),
    },
    {
      id: 'translate' as const,
      label: 'Live Translation',
      explainer: 'Real-time speech & captions',
      icon: Languages,
      count: null as number | null,
      active: view === 'translate',
      onClick: () => setView('translate'),
    },
    {
      id: 'remote' as const,
      label: 'Mobile Control',
      explainer: 'Wi-Fi QR pairing & remote booth',
      icon: Smartphone,
      count:
        remoteHost.pendingDevices.length > 0
          ? remoteHost.pendingDevices.length
          : remoteHost.onlineApprovedCount > 0
            ? remoteHost.onlineApprovedCount
            : null,
      active: view === 'remote',
      onClick: () => setView('remote'),
    },
  ];

  const liveBoothItems = [
    {
      id: 'autocue' as const,
      label: 'AI Auto-Cue Listener',
      explainer: 'Live transcript & Scripture matching',
      icon: Mic,
      badge: liveAudio.mode === 'transcribe' ? 'Live' : autoCueArmed ? 'Armed' : null,
      active: view === 'booth' && activeBoothSection === 'autocue',
      onClick: () => scrollToBoothSection('autocue'),
    },
    {
      id: 'output' as const,
      label: 'Audience Output',
      explainer: 'Sanctuary stage & next slide cue',
      icon: Monitor,
      badge:
        screenMode === 'live'
          ? 'Live'
          : screenMode === 'clear'
            ? 'Clear'
            : screenMode === 'black'
              ? 'Black'
              : 'Logo',
      active: view === 'booth' && activeBoothSection === 'output',
      onClick: () => scrollToBoothSection('output'),
    },
    {
      id: 'timekeeper' as const,
      label: 'Pacing & Queue',
      explainer: 'Timekeeper, AI rebalance & live queue',
      icon: Clock,
      badge: formatDurationClock(segmentRemainingSec),
      active: view === 'pacing',
      onClick: () => setView('pacing'),
    },
  ];

  const aiToolItems = [
    {
      id: 'search',
      label: 'Smart Match Search',
      explainer: 'Find verses & lyrics by meaning',
      icon: Search,
      active: searchOpen,
      onClick: () => setSearchOpen(true),
    },
    {
      id: 'builder',
      label: 'Slide & Lyric Builder',
      explainer: 'Generate Scripture & lyric slides',
      icon: Wand2,
      active: slideBuilderOpen,
      onClick: () => setSlideBuilderOpen(true),
    },
    {
      id: 'transcribe',
      label: 'Audio File Transcriber',
      explainer: 'Turn recordings into slide notes',
      icon: FileAudio,
      active: audioUploadOpen,
      onClick: () => setAudioUploadOpen(true),
    },
    {
      id: 'copilot',
      label: 'Service Copilot',
      explainer: 'AI chat for prep & live cueing',
      icon: MessageSquare,
      active: copilotOpen,
      onClick: () => setCopilotOpen((o) => !o),
    },
    {
      id: 'trailer',
      label: 'Software Trailer',
      explainer: 'Hardware-accelerated MP4 preview',
      icon: Film,
      active: trailerOpen,
      onClick: () => setTrailerOpen(true),
    },
  ];

  return (
    <div className="h-screen overflow-hidden flex bg-[#F6F6F8] dark:bg-[#070709] text-[#111114] dark:text-[#F4F4F6] relative">

      {/* Blurred backdrop across all screen sizes when sidebar is expanded */}
      {sidebarExpanded && (
        <div
          onClick={() => setSidebarExpanded(false)}
          className="fixed inset-0 z-30 bg-black/30 dark:bg-black/55 backdrop-blur-sm transition-opacity touch-none overscroll-none"
          aria-hidden="true"
        />
      )}

      {/* Static w-14 layout placeholder so expanding the unified sidebar never shifts the workspace */}
      <div className={`w-14 shrink-0 relative z-40 ${focusMode ? 'hidden' : ''}`}>
        {/* Unified Expandable Left Sidebar (overlays cleanly & edge-resizable when expanded) */}
        <aside
          ref={sidebarRef}
          style={{ '--sidebar-w': `${initialSidebarWidth}px` } as CSSProperties}
          className={`fixed inset-y-0 left-0 z-40 overflow-x-hidden backdrop-blur-2xl border-r border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#101014]/85 text-[#111114] dark:text-[#F4F4F6] flex flex-col py-3 justify-between ${
            sidebarExpanded
              ? 'w-[var(--sidebar-w)] max-w-[90vw] px-3 shadow-2xl'
              : 'w-14 items-center transition-[width] duration-200 ease-out'
          }`}
        >
          {/* Top Brand Emblem + Expand / Collapse Button */}
          <div
            className={`shrink-0 flex items-center mb-2 ${
              sidebarExpanded ? 'w-full justify-between px-1' : 'flex-col gap-1.5'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                scrollToBoothSection('overview');
                setSidebarExpanded(false);
              }}
              title="SelahCue"
              aria-label="SelahCue Home"
              className={`flex items-center gap-2.5 ${
                sidebarExpanded ? 'py-1' : 'w-8 h-8 justify-center'
              }`}
            >
              <span className="w-8 h-8 rounded-full border border-[#E6E6EB] dark:border-[#26262C] bg-white dark:bg-[#16161A] flex items-center justify-center shrink-0">
                <span className="w-4 h-4 rounded-full border-2 border-[#4D7C0F] dark:border-[#B5E635] relative overflow-hidden">
                  <span className="absolute inset-y-0 left-0 w-1/2 bg-[#4D7C0F] dark:bg-[#B5E635]" />
                </span>
              </span>
              {sidebarExpanded && (
                <span className="text-sm font-semibold tracking-tight text-[#111114] dark:text-white whitespace-nowrap">
                  SelahCue
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setSidebarExpanded((prev) => !prev)}
              title={sidebarExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
              aria-label={sidebarExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
              aria-expanded={sidebarExpanded}
              className="w-8 h-8 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#1D1D22] flex items-center justify-center transition-colors shrink-0"
            >
              {sidebarExpanded ? (
                <PanelLeftClose className="w-4 h-4" />
              ) : (
                <PanelLeftOpen className="w-4 h-4" />
              )}
            </button>
          </div>

          {/* Scrollable Unified Sidebar Sections */}
          <div
            className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain flex flex-col gap-1 ${
              sidebarExpanded ? 'w-full pr-0.5' : 'items-center w-full'
            }`}
          >
            {/* General */}
            {sidebarExpanded && (
              <p className="px-2 pt-1 pb-0.5 text-[11px] font-medium text-[#6B6B76] dark:text-[#787882]">
                General
              </p>
            )}
            {generalNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    item.onClick();
                    setSidebarExpanded(false);
                  }}
                  title={sidebarExpanded ? undefined : `${item.label} — ${item.explainer}`}
                  aria-label={item.label}
                  className={`relative overflow-hidden rounded-lg flex items-center transition-colors shrink-0 ${
                    sidebarExpanded
                      ? 'w-full px-2.5 py-2 gap-3 text-left'
                      : 'w-9 h-9 justify-center'
                  } ${
                    item.active
                      ? 'bg-[#EFEFF4] dark:bg-[#1C1C22] text-[#111114] dark:text-white border border-[#E6E6EB] dark:border-white/10 shadow-inner'
                      : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white hover:bg-[#EFEFF4]/70 dark:hover:bg-[#16161A]'
                  }`}
                >
                  {item.active && (
                    <span className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-4 bg-[#B5E635] rounded-r-full" />
                  )}
                  <Icon className="w-4 h-4 shrink-0" />
                  {sidebarExpanded && (
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold leading-tight truncate text-[#111114] dark:text-white">
                          {item.label}
                        </p>
                        {item.count !== null && (
                          <span className="text-[11px] font-mono-tabular text-[#6B6B76] dark:text-[#787882] shrink-0">
                            {item.count}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] leading-tight text-[#6B6B76] dark:text-[#8B8B94] truncate mt-0.5">
                        {item.explainer}
                      </p>
                    </div>
                  )}
                </button>
              );
            })}

            <div
              className={`h-px bg-[#E6E6EB] dark:bg-[#1F1F24] my-1.5 shrink-0 ${
                sidebarExpanded ? 'w-full' : 'w-5'
              }`}
            />

            {/* SelahCue · Live Booth */}
            {sidebarExpanded && (
              <p className="px-2 pb-0.5 text-[11px] font-medium text-[#6B6B76] dark:text-[#787882] flex items-center gap-1.5">
                <Activity className="w-3 h-3 text-[#4D7C0F] dark:text-[#B5E635]" />
                <span>SelahCue · Live Booth</span>
              </p>
            )}
            {liveBoothItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    item.onClick();
                    setSidebarExpanded(false);
                  }}
                  title={sidebarExpanded ? undefined : `${item.label} — ${item.explainer}`}
                  aria-label={item.label}
                  className={`relative overflow-hidden rounded-lg flex items-center transition-colors shrink-0 ${
                    sidebarExpanded
                      ? 'w-full px-2.5 py-2 gap-3 text-left'
                      : 'w-9 h-9 justify-center'
                  } ${
                    item.active
                      ? 'bg-[#EFEFF4] dark:bg-[#1C1C22] text-[#111114] dark:text-white border border-[#E6E6EB] dark:border-white/10 shadow-inner'
                      : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white hover:bg-[#EFEFF4]/70 dark:hover:bg-[#16161A]'
                  }`}
                >
                  {item.active && (
                    <span className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-4 bg-[#B5E635] rounded-r-full" />
                  )}
                  <Icon className="w-4 h-4 shrink-0" />
                  {sidebarExpanded && (
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold leading-tight truncate text-[#111114] dark:text-white">
                          {item.label}
                        </p>
                        {item.badge && (
                          <span className="text-[11px] font-mono-tabular text-[#6B6B76] dark:text-[#787882] shrink-0">
                            {item.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] leading-tight text-[#6B6B76] dark:text-[#8B8B94] truncate mt-0.5">
                        {item.explainer}
                      </p>
                    </div>
                  )}
                </button>
              );
            })}

            <div
              className={`h-px bg-[#E6E6EB] dark:bg-[#1F1F24] my-1.5 shrink-0 ${
                sidebarExpanded ? 'w-full' : 'w-5'
              }`}
            />

            {/* Services Folders */}
            {sidebarExpanded ? (
              <div className="space-y-1.5 pb-1">
                <div className="flex items-center justify-between px-2">
                  <p className="text-[11px] font-medium text-[#6B6B76] dark:text-[#787882]">
                    Services
                  </p>
                  <button
                    type="button"
                    onClick={() => setCreatingService((v) => !v)}
                    aria-label="Create new service"
                    className="p-1 rounded-md text-[#6B6B76] hover:text-[#111114] dark:text-[#8B8B94] dark:hover:text-white"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                {creatingService && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!newServiceTitle.trim()) return;
                      await createService(newServiceTitle.trim(), 'Upcoming Sunday', '11:30 AM');
                      setNewServiceTitle('');
                      setCreatingService(false);
                    }}
                    className="px-1 space-y-1.5 pb-1"
                  >
                    <input
                      type="text"
                      value={newServiceTitle}
                      onChange={(e) => setNewServiceTitle(e.target.value)}
                      placeholder="Service title..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#0F0F12] text-xs text-[#111114] dark:text-[#F4F4F6] placeholder-[#6B6B76] dark:placeholder-[#787882] focus:outline-none focus:ring-2 focus:ring-[#141417] dark:focus:ring-[#B5E635]"
                    />
                    <button
                      type="submit"
                      className="w-full py-1.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold"
                    >
                      Create Service
                    </button>
                  </form>
                )}

                <div className="space-y-0.5">
                  {services.map((svc) => {
                    const isSelected = svc.id === activeServiceId;
                    return (
                      <button
                        key={svc.id}
                        type="button"
                        onClick={() => {
                          setActiveServiceId(svc.id);
                          setSidebarExpanded(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs text-left transition-colors ${
                          isSelected
                            ? 'bg-white dark:bg-[#18181C] text-[#111114] dark:text-white font-medium border border-[#E6E6EB] dark:border-[#242429]'
                            : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white hover:bg-[#EFEFF4]/70 dark:hover:bg-[#18181C]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2 truncate">
                          {isSelected ? (
                            <FolderOpen className="w-3.5 h-3.5 shrink-0 text-[#4D7C0F] dark:text-[#B5E635]" />
                          ) : (
                            <Folder className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span className="truncate">{svc.title}</span>
                        </span>
                        <span className="text-[11px] font-mono-tabular text-[#6B6B76] dark:text-[#787882] shrink-0">
                          {isSelected ? segments.length : '·'}
                        </span>
                      </button>
                    );
                  })}

                  {user && services.length === 0 && (
                    <button
                      type="button"
                      onClick={() => void seedStarterService()}
                      disabled={seeding}
                      className="w-full mt-1.5 px-3 py-2 rounded-lg border border-dashed border-[#D4D4DD] dark:border-[#2C2C34] text-xs font-medium text-[#111114] dark:text-[#B5E635] hover:bg-white dark:hover:bg-[#18181C]"
                    >
                      {seeding ? 'Loading Starter...' : 'Load Starter Service'}
                    </button>
                  )}
                </div>

                <div className="h-px bg-[#E6E6EB] dark:bg-[#1F1F24] my-1.5 w-full" />
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setSidebarExpanded(true)}
                  title={`Services — ${activeService?.title || 'Manage services'}`}
                  aria-label="Services"
                  className="w-9 h-9 rounded-lg flex items-center justify-center transition-colors text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white hover:bg-[#EFEFF4]/70 dark:hover:bg-[#18181C] shrink-0"
                >
                  <FolderOpen className="w-4 h-4 shrink-0" />
                </button>
                <div className="h-px w-5 bg-[#E6E6EB] dark:bg-[#1F1F24] my-1.5 shrink-0" />
              </>
            )}

            {/* AI Tools */}
            {sidebarExpanded && (
              <p className="px-2 pb-0.5 text-[11px] font-medium text-[#6B6B76] dark:text-[#787882]">
                AI Tools
              </p>
            )}
            {aiToolItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    item.onClick();
                    setSidebarExpanded(false);
                  }}
                  title={sidebarExpanded ? undefined : `${item.label} — ${item.explainer}`}
                  aria-label={item.label}
                  className={`rounded-lg flex items-center transition-colors shrink-0 ${
                    sidebarExpanded
                      ? 'w-full px-2.5 py-2 gap-3 text-left'
                      : 'w-9 h-9 justify-center'
                  } ${
                    item.active
                      ? 'bg-[#EFEFF4] dark:bg-[#1D1D22] text-[#4D7C0F] dark:text-[#B5E635] border border-[#E6E6EB] dark:border-[#28282F]'
                      : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white hover:bg-[#EFEFF4]/70 dark:hover:bg-[#18181C]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {sidebarExpanded && (
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold leading-tight truncate text-[#111114] dark:text-white">
                        {item.label}
                      </p>
                      <p className="text-[11px] leading-tight text-[#6B6B76] dark:text-[#8B8B94] truncate mt-0.5">
                        {item.explainer}
                      </p>
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Bottom Footer: Settings, Theme & Account Status */}
          <div
            className={`shrink-0 flex flex-col gap-1.5 pt-3 border-t border-[#E6E6EB] dark:border-[#1F1F24] ${
              sidebarExpanded ? 'w-full' : 'items-center'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setView('settings');
                setSidebarExpanded(false);
              }}
              title={sidebarExpanded ? undefined : 'Settings & Keyboard Shortcuts'}
              aria-label="Settings"
              className={`rounded-lg flex items-center transition-colors ${
                sidebarExpanded
                  ? 'w-full px-2.5 py-2 gap-3 text-left'
                  : 'w-9 h-9 justify-center'
              } ${
                view === 'settings'
                  ? 'bg-[#EFEFF4] dark:bg-[#1D1D22] text-[#4D7C0F] dark:text-[#B5E635] border border-[#E6E6EB] dark:border-[#28282F]'
                  : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white hover:bg-[#EFEFF4]/70 dark:hover:bg-[#18181C]'
              }`}
            >
              <Settings className="w-4 h-4 shrink-0" />
              {sidebarExpanded && (
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold leading-tight truncate text-[#111114] dark:text-white">
                    Settings
                  </p>
                  <p className="text-[11px] leading-tight text-[#6B6B76] dark:text-[#8B8B94] truncate mt-0.5">
                    Shortcuts, history & preferences
                  </p>
                </div>
              )}
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title={
                sidebarExpanded
                  ? undefined
                  : theme === 'dark'
                    ? 'Switch to Light Mode'
                    : 'Switch to Dark Mode'
              }
              aria-label="Toggle Theme"
              className={`rounded-lg flex items-center transition-colors text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white hover:bg-[#EFEFF4]/70 dark:hover:bg-[#18181C] ${
                sidebarExpanded
                  ? 'w-full px-2.5 py-2 gap-3 text-left'
                  : 'w-9 h-9 justify-center'
              }`}
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 shrink-0" />
              ) : (
                <Moon className="w-4 h-4 shrink-0" />
              )}
              {sidebarExpanded && (
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold leading-tight truncate text-[#111114] dark:text-white">
                    {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
                  </p>
                  <p className="text-[11px] leading-tight text-[#6B6B76] dark:text-[#8B8B94] truncate mt-0.5">
                    {theme === 'dark' ? 'Switch to bright canvas' : 'Switch to obsidian canvas'}
                  </p>
                </div>
              )}
            </button>

            {sidebarExpanded ? (
              <div className="pt-1.5 mt-0.5 border-t border-[#E6E6EB] dark:border-[#1F1F24]">
                {user ? (
                  <div className="flex items-center justify-between gap-2 px-1.5 py-1">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#111114] dark:text-[#F4F4F6] truncate">
                        {user.displayName || 'Media Booth'}
                      </p>
                      <p className="text-[11px] text-[#6B6B76] dark:text-[#787882] truncate">
                        Cloud Sync Active
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSignOut()}
                      title="Sign out"
                      aria-label="Sign out"
                      className="p-2 rounded-lg text-[#6B6B76] hover:text-[#111114] dark:text-[#8B8B94] dark:hover:text-white hover:bg-white dark:hover:bg-[#18181C]"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleSignIn()}
                    className="w-full py-2 px-3 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1C1C21] inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    Sign In to Sync
                  </button>
                )}
                {authError && (
                  <div className="mt-2 px-2.5 py-2 rounded-lg border border-rose-500/25 bg-rose-500/8 flex items-start justify-between gap-2">
                    <p className="text-[11px] leading-snug text-rose-600 dark:text-rose-300">
                      {authError}
                    </p>
                    <button
                      type="button"
                      onClick={clearAuthError}
                      aria-label="Dismiss sign-in notice"
                      className="text-rose-600 dark:text-rose-300 hover:opacity-75 shrink-0 p-0.5"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            ) : user ? (
              <button
                type="button"
                onClick={() => setSidebarExpanded(true)}
                title={`${user.displayName || 'Media Booth'} — Cloud Sync Active`}
                aria-label="Account Status"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#4D7C0F] dark:text-[#B5E635] hover:bg-[#EFEFF4]/70 dark:hover:bg-[#18181C] transition-colors"
              >
                <LogOut className="w-4 h-4 shrink-0" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                title="Sign In to Sync"
                aria-label="Sign In to Sync"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white hover:bg-[#EFEFF4]/70 dark:hover:bg-[#18181C] transition-colors"
              >
                <LogIn className="w-4 h-4 shrink-0" />
              </button>
            )}
          </div>
          {sidebarExpanded && (
            <EdgeResizeHandle
              storageKey="sidebar.expanded.width"
              edge="right"
              defaultWidthPx={288}
              minWidthPx={240}
              maxWidthPx={440}
              targetRef={sidebarRef}
              cssVar="--sidebar-w"
              className="hidden sm:flex absolute inset-y-0 right-0 z-50"
            />
          )}
        </aside>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        {/* Clean Compact Icon-First Header Bar */}
        <header className={`h-12 shrink-0 px-2.5 sm:px-4 border-b transition-all duration-200 flex items-center justify-between gap-2 overflow-hidden ${
          isScrolled
            ? 'bg-white/35 dark:bg-[#070709]/35 backdrop-blur-sm border-[#E6E6EB]/20 dark:border-white/[0.02] shadow-2xs'
            : 'bg-white/75 dark:bg-[#070709]/70 backdrop-blur-md border-[#E6E6EB]/60 dark:border-white/[0.06]'
        }`}>
          <div className="min-w-0 flex-1 flex items-center gap-2.5 overflow-hidden">
            <span className="text-xs sm:text-sm font-semibold text-[#111114] dark:text-white truncate">
              {activeService?.title || 'SelahCue'}
            </span>

            {view === 'booth' && (
              <div
                role="tablist"
                aria-label="Booth content library"
                className="inline-flex items-center p-0.5 rounded-lg bg-[#F5F5F7] dark:bg-[#0F0F12] border border-[#E6E6EB] dark:border-[#1F1F24] shrink-0"
              >
                {(
                  [
                    { id: 'scriptures', label: 'Scriptures', icon: BookOpen },
                    { id: 'slides', label: 'Slides', icon: Layers },
                    { id: 'songs', label: 'Songs', icon: ListMusic },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = boothContentTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-label={tab.label}
                      title={tab.label}
                      onClick={() => setBoothContentTab(tab.id)}
                      className={`px-2 sm:px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] font-semibold'
                          : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="hidden sm:inline">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Controls: Booth Utilities + Appearance + Layout + Trailer + Stage & Audience Outputs */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {view === 'booth' && (
              <>
                <button
                  type="button"
                  onClick={() => setSearchOpen(true)}
                  title="Smart Match Search"
                  aria-label="Smart Match Search"
                  className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#131316] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] transition-colors shrink-0"
                >
                  <Search className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635]" />
                </button>
                <button
                  type="button"
                  onClick={() => setSlideBuilderOpen(true)}
                  title="New Slide Deck"
                  aria-label="New Slide Deck"
                  className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#131316] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] transition-colors shrink-0"
                >
                  <Wand2 className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635]" />
                </button>
                <div className="hidden sm:block h-4 w-px bg-[#E6E6EB] dark:bg-[#242429] mx-0.5 shrink-0" />
              </>
            )}

            <div
              role="group"
              aria-label="Appearance mode"
              className="inline-flex items-center p-0.5 rounded-lg bg-[#F5F5F7] dark:bg-[#131316] border border-[#E6E6EB] dark:border-[#1F1F24] shrink-0"
            >
              <button
                type="button"
                onClick={() => setSelectedTheme('light')}
                title="Light mode"
                aria-label="Light mode"
                className={`p-1 rounded-md transition-colors shrink-0 ${
                  theme === 'light'
                    ? 'bg-white text-[#111114] shadow-2xs'
                    : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedTheme('dark')}
                title="Dark mode"
                aria-label="Dark mode"
                className={`p-1 rounded-md transition-colors shrink-0 ${
                  theme === 'dark'
                    ? 'bg-[#1D1D22] text-white'
                    : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleResetLayout}
              title={layoutResetNotice ? 'Layout reset' : 'Reset all panel sizes'}
              aria-label="Reset Layout"
              className="hidden sm:inline-flex p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#131316] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] transition-colors shrink-0"
            >
              {layoutResetNotice ? (
                <Check className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635]" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" />
              )}
            </button>

            {!isOnline && (
              <span
                role="status"
                title="Offline Mode — Using local SQLite, cached Vosk speech model & local projection"
                aria-label="Offline Mode"
                className="inline-flex p-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-300 shrink-0"
              >
                <WifiOff className="w-3.5 h-3.5" />
              </span>
            )}

            <PWAInstallButton />

            <button
              type="button"
              onClick={() => setTrailerOpen(true)}
              aria-label="Watch Software Trailer"
              title="Watch Software Trailer"
              className="hidden sm:inline-flex p-1.5 rounded-lg border border-[#B5E635]/40 bg-[#B5E635]/10 hover:bg-[#B5E635]/20 text-[#3F6212] dark:text-[#B5E635] transition-colors shrink-0"
            >
              <Film className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setDisplayDrawerOpen(true)}
              title="External Display Controls"
              aria-label="Open External Display Controls"
              className={`hidden sm:inline-flex p-1.5 rounded-lg border transition-colors shrink-0 ${
                desktopMonitors.length > 1 || isProjectingAudience
                  ? 'border-[#4D7C0F]/40 dark:border-[#B5E635]/40 bg-[#ECFCCB]/60 dark:bg-[#B5E635]/12 text-[#3F6212] dark:text-[#B5E635]'
                  : 'border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#131316] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21]'
              }`}
            >
              <AppWindow className="w-3.5 h-3.5" />
            </button>

            {isDesktopRuntime ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleAutoPlaceDisplays('stage')}
                  title="Open Stage Display"
                  aria-label="Open Stage Display"
                  className="hidden sm:inline-flex p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#131316] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] transition-colors shrink-0"
                >
                  <Tv className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleAutoPlaceDisplays('audience')}
                  title="Open Audience Screen"
                  aria-label="Open Audience Screen"
                  className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
                >
                  <Monitor className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden md:inline">Audience</span>
                </button>
              </>
            ) : (
              <>
                <a
                  href="/stage"
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Open Stage Display"
                  aria-label="Open Stage Display"
                  className="hidden sm:inline-flex p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#131316] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] transition-colors shrink-0"
                >
                  <Tv className="w-3.5 h-3.5" />
                </a>

                <a
                  href="/audience"
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Open Audience Screen"
                  aria-label="Open Audience Screen"
                  className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
                >
                  <Monitor className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden md:inline">Audience</span>
                </a>
              </>
            )}
          </div>
        </header>

        {/* Static Main Shell; each page (booth, schedule, library, translate) owns its own independent scroll */}
        <main className="flex-1 min-h-0 overflow-hidden flex flex-col">
          <div
            key={view}
            ref={pageScrollRef}
            onScroll={(e) => {
              const st = e.currentTarget.scrollTop;
              pageScrollPositions.current[view] = st;
              setIsScrolled(st > 10);
            }}
            className={`flex-1 min-h-0 relative overscroll-contain flex flex-col ${
              sidebarExpanded
                ? 'overflow-hidden'
                : view === 'booth' || view === 'pacing' || view === 'settings'
                  ? 'overflow-y-auto md:overflow-hidden'
                  : 'overflow-y-auto'
            }`}
          >
            <div
              className={`relative z-10 p-3.5 md:p-4 max-w-[1440px] w-full mx-auto ${
                view === 'booth' || view === 'pacing' || view === 'settings'
                  ? 'md:flex-1 md:min-h-0 flex flex-col gap-3'
                  : 'space-y-4'
              }`}
            >
          {view !== 'remote' && remoteHost.pendingDevices.length > 0 && (
            <div className="rounded-xl border border-[#4D7C0F]/40 dark:border-[#B5E635]/40 bg-[#ECFCCB]/70 dark:bg-[#191F10]/95 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex items-center gap-2.5 text-xs">
                <Smartphone className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
                <span className="font-semibold text-[#111114] dark:text-white truncate">
                  Mobile Pairing Request: {remoteHost.pendingDevices[0].name}
                </span>
                <span className="text-[#6B6B76] dark:text-[#8B8B94] hidden sm:inline">
                  · {remoteHost.pendingDevices[0].ipAddress}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    void remoteHost.approveDevice(remoteHost.pendingDevices[0].id, 'full')
                  }
                  className="px-3 py-1.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  Approve Full
                </button>
                <button
                  type="button"
                  onClick={() => void remoteHost.rejectDevice(remoteHost.pendingDevices[0].id)}
                  className="px-2.5 py-1.5 rounded-lg border border-rose-500/30 text-xs font-medium text-rose-600 dark:text-rose-400 whitespace-nowrap shrink-0"
                >
                  Reject
                </button>
                <button
                  type="button"
                  onClick={() => setView('remote')}
                  className="px-2.5 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] whitespace-nowrap shrink-0"
                >
                  Mobile Control
                </button>
              </div>
            </div>
          )}
          {view === 'booth' && (
            <div className="w-full md:flex-1 md:h-full md:min-h-0 flex flex-col">
              {/* Two-Column Operator Desk */}
              <SplitPane
                storageKey="booth.main.split"
                axis="x"
                defaultRatio={62}
                minFirstPx={420}
                minSecondPx={280}
                collapseBelow="md"
                className="w-full md:flex-1 md:h-full md:min-h-0 items-stretch gap-3 md:gap-0"
                firstClassName="shrink-0 md:shrink md:min-h-0"
                secondClassName="shrink-0 flex-none md:flex-1 md:min-h-0"
                first={
                  <SplitPane
                    storageKey="booth.left.rows"
                    axis="y"
                    defaultRatio={47}
                    minFirstPx={175}
                    minSecondPx={205}
                    collapseBelow="md"
                    className="md:h-full md:min-h-0 gap-3 md:gap-0"
                    firstClassName="shrink-0 md:shrink md:min-h-0"
                    secondClassName="shrink-0 flex-none md:flex-1 md:min-h-0"
                    first={
                      <div className="md:h-full rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#101014]/90 backdrop-blur-xl overflow-hidden">
                        <SplitPane
                          storageKey="booth.top2.split"
                          axis="x"
                          defaultRatio={44}
                          minFirstPx={170}
                          minSecondPx={210}
                          collapseBelow="sm"
                          className="md:h-full items-stretch gap-0 divide-y sm:divide-y-0"
                          firstClassName="h-[225px] sm:h-full min-h-0"
                          secondClassName="h-[270px] sm:h-full min-h-0"
                          first={
                            <section
                              id="booth-autocue"
                              aria-label="Live transcript"
                              className="@container scroll-mt-4 h-full p-3 flex flex-col gap-2 overflow-hidden"
                            >
                              <div className="flex items-center justify-between gap-1.5 shrink-0 min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Mic className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
                                  <h2 className="text-xs font-semibold text-[#111114] dark:text-white truncate">
                                    Live transcript
                                  </h2>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (liveAudio.whisperStatus === 'downloading') {
                                        liveAudio.cancelWhisperDownload();
                                      } else if (!liveAudio.whisperCached && liveAudio.whisperStatus !== 'ready') {
                                        void liveAudio.preloadWhisper().catch(() => {});
                                      }
                                    }}
                                    title={
                                      liveAudio.whisperStatus === 'ready'
                                        ? 'Offline Vosk speech ready (streaming)'
                                        : liveAudio.whisperCached
                                          ? 'Offline Vosk speech model cached locally'
                                          : liveAudio.whisperStatus === 'downloading'
                                            ? `Downloading offline speech model (${liveAudio.whisperProgress}%) — click to cancel`
                                            : 'Download ~41MB offline Vosk speech model'
                                    }
                                    aria-label={
                                      liveAudio.whisperCached || liveAudio.whisperStatus === 'ready'
                                        ? 'Offline model ready'
                                        : liveAudio.whisperStatus === 'downloading'
                                          ? 'Cancel offline model download'
                                          : 'Download offline speech model'
                                    }
                                    className={`p-1.5 rounded-md border transition-colors shrink-0 ${
                                      liveAudio.whisperStatus === 'ready' || liveAudio.whisperCached
                                        ? 'border-[#4D7C0F]/35 dark:border-[#B5E635]/40 bg-[#ECFCCB]/60 dark:bg-[#B5E635]/10 text-[#3F6212] dark:text-[#B5E635]'
                                        : liveAudio.whisperStatus === 'downloading'
                                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300'
                                          : 'border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                                    }`}
                                  >
                                    {liveAudio.whisperStatus === 'ready' || liveAudio.whisperCached ? (
                                      <Check className="w-3 h-3" />
                                    ) : liveAudio.whisperStatus === 'downloading' ? (
                                      <X className="w-3 h-3" />
                                    ) : (
                                      <Download className="w-3 h-3" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setAutoCueArmed((a) => !a)}
                                    title={autoCueArmed ? 'Auto-Cue Armed (click for Manual)' : 'Manual Approval (click to Arm Auto-Cue)'}
                                    aria-label={autoCueArmed ? 'Auto-Cue Armed' : 'Manual Approval'}
                                    aria-pressed={autoCueArmed}
                                    className={`p-1.5 rounded-md border transition-colors shrink-0 ${
                                      autoCueArmed
                                        ? 'border-[#4D7C0F]/35 dark:border-[#B5E635]/40 bg-[#ECFCCB] dark:bg-[#B5E635]/15 text-[#3F6212] dark:text-[#B5E635]'
                                        : 'border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-[#6B6B76] dark:text-[#8B8B94]'
                                    }`}
                                  >
                                    <Zap className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={handleToggleTranscribe}
                                    disabled={liveAudio.connecting && liveAudio.whisperStatus !== 'downloading'}
                                    title={liveAudio.mode === 'transcribe' ? 'Stop Microphone' : 'Listen Live (Offline Vosk)'}
                                    aria-label={liveAudio.mode === 'transcribe' ? 'Stop Mic' : 'Listen Live'}
                                    className={`px-2 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                                      liveAudio.mode === 'transcribe'
                                        ? 'bg-rose-500 text-white'
                                        : 'bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D]'
                                    }`}
                                  >
                                    {liveAudio.mode === 'transcribe' ? (
                                      <>
                                        <LiveMicWaveform
                                          active
                                          variant="button"
                                          getAnalyser={liveAudio.getMicAnalyser}
                                          getFallbackLevel={liveAudio.getAudioLevel}
                                        />
                                        <span>Stop</span>
                                      </>
                                    ) : (
                                      <>
                                        <Mic className="w-3 h-3 shrink-0" />
                                        {liveAudio.connecting ? (
                                          <span className="inline-flex items-baseline font-mono-tabular">
                                            {liveAudio.whisperStatus === 'downloading'
                                              ? `${liveAudio.whisperProgress}%`
                                              : '...'}
                                          </span>
                                        ) : (
                                          <span>Listen</span>
                                        )}
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>

                              {liveAudio.whisperStatus === 'downloading' && (
                                <div className="shrink-0 space-y-1">
                                  <div className="flex items-center justify-between text-[10px] font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94]">
                                    <span>
                                      {liveAudio.whisperCached
                                        ? 'Loading local model'
                                        : 'Caching Vosk model'}
                                    </span>
                                    <span>{liveAudio.whisperProgress}%</span>
                                  </div>
                                  <div className="h-1 w-full rounded-full bg-[#E6E6EB] dark:bg-[#1E1E22] overflow-hidden">
                                    <div
                                      className="h-full bg-[#4D7C0F] dark:bg-[#B5E635] transition-all duration-150"
                                      style={{ width: `${Math.max(4, liveAudio.whisperProgress)}%` }}
                                    />
                                  </div>
                                </div>
                              )}

                              {liveAudio.error && liveAudio.errorMode !== 'translate' && (
                                <div className="p-2 rounded-lg border border-rose-500/30 bg-rose-500/10 space-y-1.5 shrink-0">
                                  <p className="text-[11px] text-rose-600 dark:text-rose-300 leading-snug line-clamp-2">
                                    {liveAudio.error}
                                  </p>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={handleToggleTranscribe}
                                      title="Retry Microphone"
                                      aria-label="Retry Microphone"
                                      className="p-1 rounded bg-[#141417] dark:bg-white text-white dark:text-[#0B0B0D]"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                    </button>
                                    <label
                                      title="Stream Audio Clip"
                                      aria-label="Stream Audio Clip"
                                      className="p-1 rounded border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#131316] text-[#111114] dark:text-[#F4F4F6] inline-flex items-center cursor-pointer"
                                    >
                                      <Upload className="w-3 h-3" />
                                      <input
                                        type="file"
                                        accept="audio/*"
                                        className="hidden"
                                        onChange={(e) => {
                                          const file = e.target.files?.[0];
                                          if (file) void liveAudio.streamAudioFile(file, 'transcribe');
                                          e.target.value = '';
                                        }}
                                      />
                                    </label>
                                  </div>
                                </div>
                              )}

                              <div className="flex-1 min-h-0 rounded-lg border border-[#E6E6EB] dark:border-[#1E1E22] bg-[#F7F7FA] dark:bg-[#0F0F12] p-2.5 overflow-y-auto overflow-x-hidden overscroll-contain text-xs space-y-1.5">
                                {liveAudio.transcriptHistory.length === 0 &&
                                !liveAudio.interimTranscript ? (
                                  <div className="h-full flex flex-col items-center justify-center text-center gap-1.5">
                                    {liveAudio.mode === 'transcribe' ? (
                                      <ReactiveMicBadge
                                        active
                                        getAnalyser={liveAudio.getMicAnalyser}
                                        getFallbackLevel={liveAudio.getAudioLevel}
                                      />
                                    ) : (
                                      <Mic className="w-4 h-4 text-[#6B6B76] dark:text-[#787882]" />
                                    )}
                                    <span className="text-[11px] font-medium text-[#6B6B76] dark:text-[#8B8B94]">
                                      {liveAudio.mode === 'transcribe' ? 'Listening' : 'Standby'}
                                    </span>
                                  </div>
                                ) : (
                                  <>
                                    {liveAudio.transcriptHistory.slice(-12).map((line, i) => (
                                      <p
                                        key={i}
                                        className="text-[11px] leading-relaxed text-[#111114] dark:text-[#F4F4F6] break-words"
                                      >
                                        {line}
                                      </p>
                                    ))}
                                    {liveAudio.interimTranscript && (
                                      <p className="text-[11px] leading-relaxed text-[#4D7C0F] dark:text-[#B5E635] italic break-words">
                                        {liveAudio.interimTranscript}
                                      </p>
                                    )}
                                  </>
                                )}
                              </div>

                              {liveAudio.mode === 'transcribe' && (
                                <div className="shrink-0 flex items-center justify-center">
                                  <LiveMicWaveform
                                    active
                                    variant="compact"
                                    getAnalyser={liveAudio.getMicAnalyser}
                                    getFallbackLevel={liveAudio.getAudioLevel}
                                  />
                                </div>
                              )}
                            </section>
                          }
                          second={
                            <div className="@container h-full p-3 flex flex-col gap-2 overflow-hidden">
                              <div className="flex items-center justify-between gap-1.5 shrink-0 min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Sparkles className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
                                  <h2 className="text-xs font-semibold text-[#111114] dark:text-white truncate">
                                    Recent detections
                                  </h2>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <div
                                    role="group"
                                    aria-label="Auto-Cue source mode"
                                    className="inline-flex items-center p-0.5 rounded-md bg-[#F5F5F7] dark:bg-[#0F0F12] border border-[#E6E6EB] dark:border-[#1F1F24] shrink-0"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => setAutoCueMode('hybrid')}
                                      className={`px-1.5 py-0.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                                        autoCueMode === 'hybrid'
                                          ? 'bg-white dark:bg-[#1E1E24] text-[#111114] dark:text-white shadow-2xs'
                                          : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                                      }`}
                                    >
                                      Hybrid
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setAutoCueMode('offline')}
                                      className={`px-1.5 py-0.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                                        autoCueMode === 'offline'
                                          ? 'bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] font-semibold'
                                          : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                                      }`}
                                    >
                                      Offline
                                    </button>
                                  </div>

                                  <select
                                    aria-label="Auto-Cue offline Bible translation"
                                    value={bible.activeTranslation?.code ?? bible.prefs.preferredTranslation}
                                    onChange={(e) => bible.setTranslation(e.target.value)}
                                    className="px-1.5 py-0.5 rounded-md border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-[11px] font-mono-tabular font-semibold text-[#111114] dark:text-[#F4F4F6] focus:outline-none shrink-0"
                                  >
                                    {bible.translations.map((t) => (
                                      <option key={t.code} value={t.code}>
                                        {t.code}
                                      </option>
                                    ))}
                                  </select>

                                  {cueSuggestions.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => setCueSuggestions([])}
                                      title="Clear all detections"
                                      aria-label="Clear all"
                                      className="p-1 rounded text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white shrink-0"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>

                              {cueError && (
                                <div className="px-2 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 flex items-center justify-between gap-1.5 shrink-0">
                                  <p className="text-[11px] text-rose-600 dark:text-rose-300 truncate">
                                    {cueError}
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => setCueError(null)}
                                    aria-label="Dismiss error"
                                    className="text-rose-600 dark:text-rose-300 shrink-0"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              )}

                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  if (!manualPhrase.trim()) return;
                                  void analyzeSpokenCue(manualPhrase);
                                }}
                                className="flex items-center gap-1 shrink-0 min-w-0"
                              >
                                <ScriptureAutocompleteInput
                                  inputRef={quickCueInputRef}
                                  value={manualPhrase}
                                  onChange={setManualPhrase}
                                  onCommitScripture={(commit) => {
                                    bible.navigateTo(
                                      commit.book.bookNumber,
                                      commit.chapter,
                                      commit.selectedVerseNumbers,
                                    );
                                    const refLabel =
                                      commit.startVerse &&
                                      commit.endVerse &&
                                      commit.endVerse !== commit.startVerse
                                        ? `${commit.book.name} ${commit.chapter}:${commit.startVerse}-${commit.endVerse}`
                                        : commit.startVerse
                                          ? `${commit.book.name} ${commit.chapter}:${commit.startVerse}`
                                          : `${commit.book.name} ${commit.chapter}`;
                                    setManualPhrase(refLabel);
                                    setCueError(null);
                                    if (commit.slides[0]) {
                                      projectCatalogOrAdHoc(
                                        commit.slides[0],
                                        commit.title,
                                        undefined,
                                        0,
                                        'scripture',
                                        commit.slides,
                                      );
                                    }
                                  }}
                                  onSubmitPhrase={(raw) => {
                                    if (!raw.trim()) return;
                                    void analyzeSpokenCue(raw);
                                  }}
                                  translationCode={
                                    bible.activeTranslation?.code ??
                                    bible.prefs.preferredTranslation
                                  }
                                  versesPerSlide={bible.prefs.versesPerSlide}
                                  includeTranslation={bible.prefs.includeTranslationInSlide}
                                  showVerseNumbers={bible.prefs.showVerseNumbers}
                                  placeholder="Ref or phrase..."
                                  ariaLabel="AI Auto-Cue spoken cue or offline Bible search"
                                  dropdownAlign="left"
                                  paddingClassName="px-2.5 py-1.5"
                                  textClassName="text-xs"
                                  wrapperClassName="relative flex-1 min-w-0"
                                  inputClassName="w-full rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-[#111114] dark:text-[#F4F4F6] placeholder-[#6B6B76] dark:placeholder-[#787882] focus:outline-none focus:ring-1 focus:ring-[#141417] dark:focus:ring-[#B5E635]"
                                />
                                {manualPhrase && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setManualPhrase('');
                                      setCueSuggestions([]);
                                    }}
                                    title="Clear cue input"
                                    aria-label="Clear cue input"
                                    className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] text-[#6B6B76] hover:text-[#111114] dark:hover:text-white shrink-0"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                                <button
                                  type="submit"
                                  disabled={cueLoading || !manualPhrase.trim()}
                                  title="Match Cue"
                                  aria-label="Match Cue"
                                  className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1F1F24] disabled:opacity-40 shrink-0"
                                >
                                  <CornerDownLeft className="w-3.5 h-3.5" />
                                </button>
                              </form>

                              {cueSuggestions.length === 0 ? (
                                <div className="flex-1 min-h-0 rounded-lg border border-[#E6E6EB] dark:border-[#1E1E22] bg-[#F7F7FA] dark:bg-[#0F0F12] px-3 py-2 flex flex-col items-center justify-center text-center gap-1.5 overflow-y-auto overscroll-contain">
                                  {liveAudio.mode === 'transcribe' ? (
                                    <ReactiveMicBadge
                                      active
                                      getAnalyser={liveAudio.getMicAnalyser}
                                      getFallbackLevel={liveAudio.getAudioLevel}
                                    />
                                  ) : (
                                    <Sparkles className="w-4 h-4 text-[#6B6B76] dark:text-[#787882]" />
                                  )}
                                  <span className="text-[11px] font-medium text-[#6B6B76] dark:text-[#8B8B94]">
                                    {liveAudio.mode === 'transcribe' ? 'Listening' : 'Ready'}
                                  </span>
                                </div>
                              ) : (
                                <div className="flex-1 min-h-0 space-y-1.5 overflow-y-auto overflow-x-hidden overscroll-contain pr-0.5">
                                  {cueSuggestions.map((cue) => (
                                    <div
                                      key={cue.id}
                                      className="p-2 rounded-lg border border-[#E6E6EB] dark:border-[#1E1E22] bg-[#F7F7FA] dark:bg-[#0F0F12] flex items-center justify-between gap-2 min-w-0"
                                    >
                                      <div className="min-w-0 flex-1 space-y-0.5">
                                        <div className="flex items-center gap-1.5 text-[11px] min-w-0">
                                          <span className="font-mono-tabular font-semibold text-[#4D7C0F] dark:text-[#B5E635] shrink-0">
                                            {Math.round(cue.confidence * 100)}%
                                          </span>
                                          <span className="font-semibold text-[#111114] dark:text-white truncate">
                                            {cue.slides && cue.slides.length > 1
                                              ? cue.title
                                              : cue.slide?.heading || cue.title}
                                          </span>
                                        </div>
                                        <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94] line-clamp-2 whitespace-pre-line break-words leading-snug">
                                          {cue.slide?.body}
                                        </p>
                                      </div>

                                      <div className="flex items-center gap-1 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            rememberProjectedScripture(cue);
                                            projectCatalogOrAdHoc(
                                              cue.slide,
                                              cue.title,
                                              cue.segmentId,
                                              cue.slideIndex,
                                              cue.type,
                                              cue.slides,
                                            );
                                          }}
                                          title="Project Now"
                                          aria-label="Project Now"
                                          className="p-1.5 rounded bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] hover:opacity-90"
                                        >
                                          <Play className="w-3 h-3" />
                                        </button>
                                        {cue.bibleRef && (
                                          <>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                const slides =
                                                  cue.slides && cue.slides.length > 0
                                                    ? cue.slides
                                                    : [cue.slide];
                                                void handleAddSlidesToService(
                                                  cue.title,
                                                  'scripture',
                                                  slides,
                                                );
                                              }}
                                              title="Add to Queue"
                                              aria-label="Add to Queue"
                                              className="p-1.5 rounded border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1E1E24]"
                                            >
                                              <ListPlus className="w-3 h-3" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                if (!cue.bibleRef) return;
                                                bible.setTranslation(cue.bibleRef.translationCode);
                                                bible.navigateTo(
                                                  cue.bibleRef.bookNumber,
                                                  cue.bibleRef.chapterNumber,
                                                  [cue.bibleRef.verseNumber],
                                                );
                                                setView('bible');
                                              }}
                                              title="Open in Bible Reader"
                                              aria-label="Open in Bible Reader"
                                              className="p-1.5 rounded border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1E1E24]"
                                            >
                                              <BookOpen className="w-3 h-3" />
                                            </button>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          }
                        />
                      </div>
                    }
                    second={
                      <SplitPane
                        storageKey="booth.bottomLeft.split"
                        axis="x"
                        defaultRatio={66}
                        minFirstPx={250}
                        minSecondPx={170}
                        collapseBelow="md"
                        className="md:h-full items-stretch gap-3 md:gap-0"
                        firstClassName="h-[300px] md:h-full md:min-h-0"
                        secondClassName="h-[240px] md:h-full md:min-h-0"
                        first={
                          boothContentTab === 'scriptures' ? (
                            <BibleQuickDock
                              bible={bible}
                              onOpenFullReader={() => setView('bible')}
                              onOpenTranslationsModal={() => setBibleModalOpen(true)}
                              onPreviewScripture={handlePreviewScripture}
                              onProjectScripture={(slide, title, slides) => {
                                projectCatalogOrAdHoc(slide, title, undefined, 0, 'scripture', slides);
                              }}
                              onQueueScripture={(title, slides) => {
                                void handleAddSlidesToService(title, 'scripture', slides);
                              }}
                            />
                          ) : (
                            <MediaLibraryDock
                              uploadedMedia={uploadedMedia}
                              library={library}
                              externalTab={boothContentTab === 'songs' ? 'songs' : 'all'}
                              extraActionLabel={
                                boothContentTab === 'songs' ? 'Smart Match' : undefined
                              }
                              onExtraAction={
                                boothContentTab === 'songs' ? () => setSearchOpen(true) : undefined
                              }
                              backgroundMediaId={backgroundMedia?.id ?? null}
                              onSetBackgroundMedia={handleSetBackgroundMedia}
                              onProjectSlides={(slide, title, type, slides, slideIndex) => {
                                projectCatalogOrAdHoc(
                                  slide,
                                  title,
                                  undefined,
                                  slideIndex ?? 0,
                                  type,
                                  slides,
                                );
                              }}
                              onQueueSlides={(title, type, slides) => {
                                void handleAddSlidesToService(title, type, slides);
                              }}
                              onPreview={(target) => setMediaPreviewTarget(target)}
                              onOpenFullLibrary={() => setView('library')}
                              onNotify={(message) => setToast(message)}
                            />
                          )
                        }
                        second={(() => {
                          const previewSlide = monitorPreview?.slide ?? activeSlide;
                          const previewHasBg = Boolean(
                            backgroundMedia?.kind === 'image' &&
                              !outputLayers.clearBackground &&
                              !previewSlide?.mediaRef,
                          );
                          return (
                            <section
                              aria-label="Preview Stage Monitor"
                              className="@container h-full rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl p-3 flex flex-col gap-2 overflow-hidden"
                            >
                              <div className="flex items-center justify-between gap-2 shrink-0 min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Monitor className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
                                  <h2 className="text-xs font-semibold text-[#111114] dark:text-white truncate">
                                    {monitorPreview ? `Preview · ${monitorPreview.title}` : 'Preview'}
                                  </h2>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {monitorPreview && (
                                    <button
                                      type="button"
                                      onClick={() => setMonitorPreview(null)}
                                      title="Return preview to live output"
                                      aria-label="Clear monitor preview"
                                      className="p-1 rounded border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  )}
                                  <span className="text-[11px] font-mono-tabular font-semibold text-[#4D7C0F] dark:text-[#B5E635]">
                                    {formatDurationClock(segmentRemainingSec)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setScreenMode((m) => (m === 'clear' ? 'live' : 'clear'))
                                    }
                                    title={screenMode === 'clear' ? 'Go Live' : 'Clear Output'}
                                    aria-label={screenMode === 'clear' ? 'Go Live' : 'Clear Output'}
                                    className={`p-1 rounded border transition-colors shrink-0 ${
                                      screenMode === 'clear'
                                        ? 'border-[#4D7C0F]/40 dark:border-[#B5E635]/40 bg-[#ECFCCB] dark:bg-[#B5E635]/15 text-[#3F6212] dark:text-[#B5E635]'
                                        : 'border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                                    }`}
                                  >
                                    <Eraser className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>

                              <div className="relative flex-1 min-h-0 rounded-lg bg-[#0B0B0E] border border-[#1F1F24] p-3 flex flex-col justify-center items-center text-center overflow-hidden">
                                {previewHasBg && backgroundMedia && (
                                  <>
                                    <div className="absolute inset-0 z-0 pointer-events-none">
                                      <MediaProjectionSurface
                                        mediaRef={backgroundMedia}
                                        mode="thumbnail"
                                        aspectFitMode="cover"
                                      />
                                    </div>
                                    <div
                                      className="absolute inset-0 z-0 pointer-events-none bg-black"
                                      style={{ opacity: backgroundOverlayOpacity }}
                                    />
                                  </>
                                )}
                                <div className="relative z-10 flex-1 min-h-0 w-full flex flex-col justify-center items-center">
                                  {previewSlide?.mediaRef ? (
                                    <div className="flex-1 min-h-0 w-full rounded overflow-hidden bg-black">
                                      <MediaProjectionSurface
                                        mediaRef={previewSlide.mediaRef}
                                        mediaSync={mediaSync}
                                        mode="thumbnail"
                                      />
                                    </div>
                                  ) : previewSlide ? (
                                    <div className="py-1 space-y-1 max-w-full min-h-0">
                                      {previewSlide.heading && (
                                        <p className="text-[11px] font-medium text-[#B5E635] truncate drop-shadow">
                                          {previewSlide.heading}
                                        </p>
                                      )}
                                      <p className="text-xs font-medium text-[#F4F4F6] line-clamp-5 whitespace-pre-line leading-snug drop-shadow">
                                        {previewSlide.body}
                                      </p>
                                    </div>
                                  ) : (
                                    <Monitor className="w-5 h-5 text-[#6B6B76]" />
                                  )}
                                </div>
                              </div>
                            </section>
                          );
                        })()}
                      />
                    }
                  />
                }
                second={
                  <SplitPane
                    storageKey="booth.right.rows"
                    axis="y"
                    defaultRatio={62}
                    minFirstPx={195}
                    minSecondPx={135}
                    collapseBelow="md"
                    className="md:h-full md:min-h-0 gap-3 md:gap-0"
                    firstClassName="max-md:h-[340px] shrink-0 md:min-h-0"
                    secondClassName="max-md:h-[240px] shrink-0 flex-none md:flex-1 md:min-h-0"
                    first={
                      <section
                        id="booth-output"
                        className="@container scroll-mt-4 h-full rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#101014]/90 backdrop-blur-xl p-3.5 flex flex-col gap-2.5 overflow-hidden"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 shrink-0 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <Tv className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
                            <h2 className="text-xs font-semibold text-[#111114] dark:text-white truncate">
                              Main Output
                            </h2>
                            <span className="text-[11px] font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94] shrink-0">
                              {adHocSlide
                                ? `${adHocSlide.slideIndex + 1}/${adHocSlide.slides.length}`
                                : activeSegment
                                  ? `${activeSlideIdx + 1}/${activeSegment.slides.length}`
                                  : '—'}
                            </span>
                            {outputLayers.outputLocked && (
                              <span
                                title="Output Locked (Ctrl/Cmd+L)"
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-300 shrink-0"
                              >
                                <Lock className="w-3 h-3" />
                                Locked
                              </span>
                            )}
                            {outputLayers.audioMuted && (
                              <span
                                title="Audio Muted (Ctrl/Cmd+M)"
                                className="inline-flex items-center text-rose-500 shrink-0"
                                aria-label="Audio muted"
                              >
                                <VolumeX className="w-3.5 h-3.5" />
                              </span>
                            )}
                          </div>

                          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#F5F5F7] dark:bg-[#0F0F12] border border-[#E6E6EB] dark:border-[#1F1F24] shrink-0">
                            {(
                              [
                                { id: 'live', label: 'Live' },
                                { id: 'clear', label: 'Clear' },
                                { id: 'black', label: 'Black' },
                                { id: 'logo', label: 'Logo' },
                              ] as const
                            ).map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => setScreenMode(m.id)}
                                className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                                  screenMode === m.id
                                    ? 'bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] font-semibold'
                                    : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                                }`}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="relative flex-1 min-h-0 rounded-xl bg-[#08080A] border border-[#1F1F24] p-4 flex flex-col justify-center items-center text-center overflow-hidden">
                          {backgroundMedia?.kind === 'image' &&
                            !outputLayers.clearBackground &&
                            screenMode !== 'black' &&
                            !activeSlide?.mediaRef && (
                              <>
                                <div className="absolute inset-0 z-0 pointer-events-none">
                                  <MediaProjectionSurface
                                    mediaRef={backgroundMedia}
                                    mode="thumbnail"
                                    aspectFitMode="cover"
                                  />
                                </div>
                                <div
                                  className="absolute inset-0 z-0 pointer-events-none bg-black"
                                  style={{ opacity: backgroundOverlayOpacity }}
                                />
                              </>
                            )}
                          <div className="relative z-10 flex-1 min-h-0 w-full flex flex-col justify-center items-center">
                            {screenMode === 'black' ? (
                              <span className="text-xs text-[#6B6B76]">Black</span>
                            ) : screenMode === 'logo' ? (
                              <div className="space-y-1.5">
                                <Radio className="w-7 h-7 text-[#B5E635] mx-auto drop-shadow" />
                                <p className="text-sm font-semibold text-white truncate drop-shadow">
                                  {activeService?.title || 'SelahCue'}
                                </p>
                              </div>
                            ) : screenMode === 'clear' || outputLayers.clearSlideText || !activeSlide ? (
                              <div className="flex flex-col items-center gap-1.5 text-[#6B6B76]">
                                <Eraser className="w-5 h-5" />
                                {outputLayers.clearSlideText && (
                                  <span className="text-[11px]">Text cleared (F2)</span>
                                )}
                              </div>
                            ) : activeSlide.mediaRef && !outputLayers.clearBackground ? (
                              <div className="flex-1 min-h-0 w-full rounded-md overflow-hidden bg-black">
                                <MediaProjectionSurface
                                  mediaRef={activeSlide.mediaRef}
                                  mediaSync={mediaSync}
                                  mode="thumbnail"
                                />
                              </div>
                            ) : (
                              <div className="py-1 space-y-1.5 max-w-full min-h-0 px-2">
                                {activeSlide.heading && (
                                  <p className="text-xs font-medium text-[#B5E635] truncate drop-shadow">
                                    {activeSlide.heading}
                                  </p>
                                )}
                                <p className="text-sm @[340px]:text-base font-semibold text-white whitespace-pre-line leading-snug line-clamp-5 drop-shadow">
                                  {activeSlide.body}
                                </p>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-1.5 shrink-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {backgroundMedia && (
                              <button
                                type="button"
                                onClick={() => handleSetBackgroundMedia(null)}
                                title={`Clear background (${backgroundMedia.name})`}
                                aria-label={`Clear background (${backgroundMedia.name})`}
                                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-[#4D7C0F]/35 dark:border-[#B5E635]/35 bg-[#ECFCCB] dark:bg-[#B5E635]/10 text-[11px] font-medium text-[#3F6212] dark:text-[#B5E635] truncate max-w-[180px]"
                              >
                                <ImagePlus className="w-3 h-3 shrink-0" />
                                <span className="truncate">{backgroundMedia.name}</span>
                                <X className="w-3 h-3 shrink-0" />
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={handlePrevSlide}
                              title="Previous slide"
                              aria-label="Previous slide"
                              className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#151519] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1C1C21]"
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={handleNextSlide}
                              title="Next slide"
                              aria-label="Next slide"
                              className="p-1.5 rounded-lg bg-[#141417] dark:bg-white text-white dark:text-[#0B0B0D] hover:opacity-90 shrink-0"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </section>
                    }
                    second={(() => {
                      const activeQueueSlides = adHocSlide
                        ? adHocSlide.slides
                        : activeSegment?.slides ?? [];
                      const currentQueueIdx = adHocSlide ? adHocSlide.slideIndex : activeSlideIdx;
                      return (
                        <section
                          aria-label="Active Cue Queue"
                          className="@container h-full rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl p-3.5 flex flex-col gap-2 overflow-hidden"
                        >
                          <div className="flex items-center justify-between gap-2 shrink-0 min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <ListMusic className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
                              <h2 className="text-xs font-semibold text-[#111114] dark:text-white shrink-0">
                                Queue
                              </h2>
                              <span className="text-[11px] font-mono-tabular text-[#6B6B76] dark:text-[#787882] shrink-0">
                                ({activeQueueSlides.length})
                              </span>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {adHocSlide && (
                                <button
                                  type="button"
                                  onClick={() => setAdHocSlide(null)}
                                  title="Resume Service"
                                  aria-label="Resume Service"
                                  className="p-1.5 rounded border border-[#E6E6EB] dark:border-[#242429] text-[#4D7C0F] dark:text-[#B5E635] hover:bg-[#F7F7FA] dark:hover:bg-[#18181C]"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setView('pacing')}
                                title="Open Pacing & Queue"
                                aria-label="Open Pacing & Queue"
                                className="p-1.5 rounded border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1F1F24]"
                              >
                                <Clock className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain space-y-1.5 pr-0.5">
                            {activeQueueSlides.length === 0 ? (
                              <div className="h-full flex flex-col items-center justify-center text-center gap-2 px-3">
                                <ListMusic className="w-4 h-4 text-[#6B6B76] dark:text-[#8B8B94]" />
                                <button
                                  type="button"
                                  onClick={() => setView('pacing')}
                                  title="Open Pacing & Queue"
                                  aria-label="Open Pacing & Queue"
                                  className="p-2 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D]"
                                >
                                  <Clock className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              activeQueueSlides.map((slide, idx) => {
                                const isCurrent = idx === currentQueueIdx;
                                return (
                                  <button
                                    key={slide.id || idx}
                                    type="button"
                                    onClick={() => {
                                      setScreenMode('live');
                                      if (adHocSlide) {
                                        setAdHocSlide({ ...adHocSlide, slideIndex: idx });
                                      } else {
                                        setActiveSlideIdx(idx);
                                      }
                                    }}
                                    className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors flex items-center justify-between gap-2 min-w-0 ${
                                      isCurrent
                                        ? 'border-[#4D7C0F]/45 dark:border-[#B5E635]/45 bg-[#ECFCCB]/75 dark:bg-[#B5E635]/[0.1]'
                                        : 'border-[#E6E6EB] dark:border-[#1E1E22] bg-[#F7F7FA] dark:bg-[#0F0F12] hover:border-[#D4D4DC] dark:hover:border-[#2E2E36]'
                                    }`}
                                  >
                                    <div className="min-w-0 flex-1 space-y-0.5">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="text-[10px] font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94] shrink-0">
                                          {idx + 1}.
                                        </span>
                                        <p className="text-xs font-semibold text-[#111114] dark:text-white truncate">
                                          {slide.heading || slide.label || `Slide ${idx + 1}`}
                                        </p>
                                      </div>
                                      <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94] truncate">
                                        {slide.body || slide.mediaRef?.name || 'Media slide'}
                                      </p>
                                    </div>
                                    <Play
                                      className={`w-3.5 h-3.5 shrink-0 ${
                                        isCurrent
                                          ? 'text-[#3F6212] dark:text-[#B5E635]'
                                          : 'text-[#6B6B76] dark:text-[#787882]'
                                      }`}
                                    />
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </section>
                      );
                    })()}
                  />
                }
              />
            </div>
          )}

          {view === 'pacing' && (
            <SplitPane
              storageKey="pacing.main.split"
              axis="x"
              defaultRatio={42}
              minFirstPx={260}
              minSecondPx={280}
              collapseBelow="md"
              className="w-full md:flex-1 md:h-full md:min-h-0 items-stretch gap-3 md:gap-0"
              firstClassName="h-[380px] md:h-full md:min-h-0"
              secondClassName="h-[360px] md:h-full md:min-h-0"
              first={
                    <section
                      id="booth-timekeeper"
                      className="@container scroll-mt-4 h-full rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl p-4 @[380px]:p-5 flex flex-col gap-3 overflow-hidden"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0 min-w-0">
                        <div className="min-w-0">
                          <h2 className="text-sm font-semibold text-[#111114] dark:text-white truncate">
                            Timekeeper & Pacing
                          </h2>
                          <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] truncate">
                            Planned duration breakdown
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRequestPacingAdvice()}
                          disabled={pacingLoading || segments.length === 0}
                          title={pacingLoading ? 'Analyzing pacing...' : 'AI Rebalance Pacing'}
                          aria-label={pacingLoading ? 'Analyzing pacing...' : 'AI Rebalance Pacing'}
                          className="p-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-[#4D7C0F] dark:text-[#B5E635] hover:bg-[#EFEFF4] dark:hover:bg-[#1F1F24] inline-flex items-center justify-center disabled:opacity-40 shrink-0"
                        >
                          <Clock className={`w-3.5 h-3.5 ${pacingLoading ? 'animate-spin' : ''}`} />
                        </button>
                      </div>

                      {/* Planned Duration Scale Chart */}
                      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain flex flex-col gap-3">
                      <div className="flex-1 min-h-[140px] rounded-xl border border-[#E6E6EB] dark:border-[#1E1E22] bg-[#F7F7FA] dark:bg-[#0F0F12] p-3.5 flex flex-col gap-3 overflow-hidden">
                        {segments.length === 0 ? (
                          <p className="text-xs text-[#6B6B76] dark:text-[#787882] text-center my-auto">
                            No segments scheduled
                          </p>
                        ) : (
                          <div className="flex-1 min-h-[100px] flex items-stretch gap-3">
                            <div className="flex flex-col justify-between text-[11px] font-mono-tabular text-[#6B6B76] dark:text-[#787882] py-0.5 select-none">
                              <span>{maxSegmentMinutes}m</span>
                              <span>{Math.round(maxSegmentMinutes * 0.66)}m</span>
                              <span>{Math.round(maxSegmentMinutes * 0.33)}m</span>
                              <span>0</span>
                            </div>
                            <div className="flex-1 flex items-end gap-2 h-full pt-1 border-b border-l border-[#E6E6EB] dark:border-[#1F1F24] px-2">
                              {segments.slice(0, 8).map((seg, idx) => {
                                const mins = Math.max(1, Math.round(seg.plannedDurationSec / 60));
                                const pct = Math.min(100, Math.round((mins / maxSegmentMinutes) * 100));
                                const isCurrent = !adHocSlide && idx === activeSegmentIdx;
                                return (
                                  <button
                                    key={seg.id}
                                    type="button"
                                    onClick={() => {
                                      setAdHocSlide(null);
                                      setScreenMode('live');
                                      setActiveSegmentIdx(idx);
                                      setActiveSlideIdx(0);
                                      setSegmentElapsedSec(0);
                                    }}
                                    title={`${seg.title} (${mins}m)`}
                                    className="flex-1 h-full flex flex-col justify-end items-center gap-1 group"
                                  >
                                    <div
                                      style={{ height: `${Math.max(14, pct)}%` }}
                                      className={`w-full rounded-t-md transition-colors ${
                                        isCurrent
                                          ? 'bg-[#141417] dark:bg-[#B5E635]'
                                          : 'bg-[#D4D4DD] dark:bg-[#26262E] group-hover:bg-[#A1A1AA] dark:group-hover:bg-[#3A3A46]'
                                      }`}
                                    />
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-1 shrink-0">
                          <button
                            type="button"
                            disabled={segments.length === 0}
                            onClick={() => setIsRunning((r) => !r)}
                            className="flex-1 min-w-[120px] py-2 px-3 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-40 whitespace-nowrap shrink-0"
                          >
                            {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                            {isRunning ? 'Pause Timer' : 'Start Service Timer'}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (activeSegmentIdx + 1 < segments.length) {
                                setActiveSegmentIdx((i) => i + 1);
                                setActiveSlideIdx(0);
                                setSegmentElapsedSec(0);
                                setAdHocSlide(null);
                              }
                            }}
                            disabled={activeSegmentIdx + 1 >= segments.length}
                            title="Next segment"
                            aria-label="Next segment"
                            className="p-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#151519] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1C1C21] disabled:opacity-40 shrink-0 inline-flex items-center justify-center"
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {pacingError && (
                        <p className="text-xs text-rose-600 dark:text-rose-400 shrink-0">{pacingError}</p>
                      )}

                      {pacingAdvice && (
                        <div className="p-3.5 rounded-xl border border-[#4D7C0F]/30 dark:border-[#B5E635]/30 bg-[#ECFCCB]/60 dark:bg-[#B5E635]/8 space-y-2.5 shrink-0">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-[#111114] dark:text-white">
                              {pacingAdvice.statusLabel}
                            </p>
                            <button
                              type="button"
                              onClick={() => void applyPacingAdjustments()}
                              className="px-2.5 py-1 rounded-md bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-[11px] font-semibold whitespace-nowrap shrink-0"
                            >
                              Apply Durations
                            </button>
                          </div>
                          <p className="text-xs text-[#4B4B55] dark:text-[#B4B4BE]">
                            {pacingAdvice.summary}
                          </p>
                        </div>
                      )}
                      </div>
                    </section>
                  }
                  second={
                    <section className="h-full rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl overflow-hidden flex flex-col">
                      <div className="px-5 py-3.5 border-b border-[#E6E6EB] dark:border-[#1F1F24] flex flex-wrap items-center justify-between gap-2 shrink-0">
                        <div>
                          <h2 className="text-sm font-semibold text-[#111114] dark:text-white">
                            Run of Show
                          </h2>
                          <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                            {segments.length} segments · {formatDurationClock(totalPlannedServiceSec)} total
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setView('schedule')}
                            title="Edit Schedule"
                            aria-label="Edit Schedule"
                            className="p-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#141418] text-[#6B6B76] dark:text-[#A1A1AA] hover:text-[#111114] dark:hover:text-white hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C22] inline-flex items-center justify-center shrink-0"
                          >
                            <CalendarClock className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setSlideBuilderOpen(true)}
                            title="Add segment"
                            aria-label="Add segment"
                            className="p-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1F1F24] inline-flex items-center justify-center shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {segments.length === 0 ? (
                        <div className="flex-1 py-12 px-4 text-center flex flex-col items-center justify-center space-y-2.5">
                          <div className="w-9 h-9 mx-auto rounded-lg bg-[#F7F7FA] dark:bg-[#1B1B20] border border-[#E6E6EB] dark:border-[#26262C] flex items-center justify-center">
                            <ListMusic className="w-4 h-4 text-[#6B6B76] dark:text-[#8B8B94]" />
                          </div>
                          <p className="text-xs font-medium text-[#111114] dark:text-white">
                            No segments in this service yet
                          </p>
                          <button
                            type="button"
                            onClick={() => setSlideBuilderOpen(true)}
                            className="px-3.5 py-1.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold"
                          >
                            Build First Segment
                          </button>
                        </div>
                      ) : (
                        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-[#E6E6EB] dark:divide-[#1F1F24]">
                          {segments.map((seg, idx) => {
                            const isCurrent = !adHocSlide && idx === activeSegmentIdx;
                            return (
                              <button
                                key={seg.id}
                                type="button"
                                onClick={() => {
                                  setAdHocSlide(null);
                                  setScreenMode('live');
                                  setActiveSegmentIdx(idx);
                                  setActiveSlideIdx(0);
                                  setSegmentElapsedSec(0);
                                }}
                                className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors ${
                                  isCurrent
                                    ? 'bg-[#F7F7FA] dark:bg-[#18181D]'
                                    : 'bg-white dark:bg-[#131316] hover:bg-[#F7F7FA]/70 dark:hover:bg-[#18181D]/60'
                                }`}
                              >
                                <div className="min-w-0 flex items-center gap-3">
                                  <span
                                    className={`w-6 h-6 rounded-md text-xs font-mono-tabular font-semibold flex items-center justify-center shrink-0 ${
                                      isCurrent
                                        ? 'bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D]'
                                        : 'bg-[#EFEFF4] dark:bg-[#1D1D22] text-[#6B6B76] dark:text-[#8B8B94]'
                                    }`}
                                  >
                                    {idx + 1}
                                  </span>
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-[#111114] dark:text-white truncate">
                                      {seg.title}
                                    </p>
                                    <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94] truncate">
                                      <span className="capitalize">{seg.type}</span> · {seg.speaker} ·{' '}
                                      {seg.slides.length} slides
                                    </p>
                                  </div>
                                </div>
                                <span className="text-xs font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94] shrink-0">
                                  {formatDurationClock(seg.plannedDurationSec)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  }
                />
          )}

          {view === 'schedule' && (
            <ResizableHeightBox
              storageKey="schedule.planner.height"
              defaultHeightPx={540}
              minHeightPx={300}
              maxHeightPx={900}
              collapseBelow="md"
            >
              <section className="h-full rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl overflow-hidden flex flex-col">
                <div className="shrink-0 flex flex-wrap items-center justify-between gap-4 px-5 sm:px-6 py-4 border-b border-[#E6E6EB] dark:border-[#1F1F24]">
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-[#111114] dark:text-white">
                      Service Order & Duration Planner
                    </h2>
                    <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                      Adjust planned segment lengths or add Scripture, lyric, and sermon decks
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSlideBuilderOpen(true)}
                      title="Add new segment"
                      aria-label="Add new segment"
                      className="px-3 py-1.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Segment
                    </button>
                    <CompactActionMenu
                      label="More schedule actions"
                      items={[
                        {
                          id: 'import-audio',
                          label: 'Import from Audio',
                          icon: FileAudio,
                          onClick: () => setAudioUploadOpen(true),
                        },
                      ]}
                    />
                  </div>
                </div>

                {segments.length === 0 ? (
                  <div className="flex-1 py-16 px-4 text-center flex flex-col items-center justify-center space-y-2.5">
                    <div className="w-9 h-9 mx-auto rounded-lg bg-[#F7F7FA] dark:bg-[#1B1B20] border border-[#E6E6EB] dark:border-[#26262C] flex items-center justify-center">
                      <CalendarClock className="w-4 h-4 text-[#6B6B76] dark:text-[#8B8B94]" />
                    </div>
                    <p className="text-sm font-medium text-[#111114] dark:text-white">
                      No segments in this run of show
                    </p>
                    <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                      Add a Scripture reading, worship song, or sermon deck to begin scheduling.
                    </p>
                  </div>
                ) : (
                  <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-[#E6E6EB] dark:divide-[#1F1F24]">
                    {segments.map((seg, idx) => {
                      const isSelected = undoClipboard.selectedIds.has(seg.id);
                      const isRenaming = renamingSegmentId === seg.id;
                      return (
                        <div
                          key={seg.id}
                          onClick={(e) => {
                            if (e.metaKey || e.ctrlKey || e.shiftKey) {
                              undoClipboard.toggleSelect(seg.id);
                            }
                          }}
                          className={`px-5 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 transition-colors ${
                            isSelected
                              ? 'bg-[#ECFCCB]/50 dark:bg-[#B5E635]/10'
                              : 'bg-white dark:bg-[#131316]'
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            {isRenaming ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  const clean = renameDraft.trim();
                                  if (clean) {
                                    const before = segments;
                                    const after = segments.map((s) =>
                                      s.id === seg.id ? { ...s, title: clean } : s,
                                    );
                                    undoClipboard.recordMutation(`Rename "${seg.title}"`, before, after);
                                    void renameSegment(seg.id, clean);
                                  }
                                  setRenamingSegmentId(null);
                                }}
                                className="flex items-center gap-2 max-w-sm"
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  value={renameDraft}
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  onBlur={() => setRenamingSegmentId(null)}
                                  className="w-full px-2 py-1 rounded-md border border-[#4D7C0F] dark:border-[#B5E635] bg-white dark:bg-[#0F0F12] text-sm text-[#111114] dark:text-white focus:outline-none"
                                />
                              </form>
                            ) : (
                              <p
                                onDoubleClick={() => {
                                  setRenamingSegmentId(seg.id);
                                  setRenameDraft(seg.title);
                                }}
                                className="text-sm font-medium text-[#111114] dark:text-white truncate cursor-pointer"
                                title="Double-click or press F2 to rename"
                              >
                                {idx + 1}. {seg.title}
                              </p>
                            )}
                            <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                              <span className="capitalize">{seg.type}</span> · {seg.speaker} ·{' '}
                              {seg.slides.length} slides
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <div className="inline-flex items-center rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] p-0.5">
                              <button
                                type="button"
                                title="Decrease duration by 1 minute"
                                aria-label={`Decrease duration for ${seg.title}`}
                                onClick={() => {
                                  const nextSec = Math.max(60, seg.plannedDurationSec - 60);
                                  undoClipboard.recordMutation(
                                    `Shorten "${seg.title}"`,
                                    segments,
                                    segments.map((s) =>
                                      s.id === seg.id ? { ...s, plannedDurationSec: nextSec } : s,
                                    ),
                                  );
                                  void updateSegmentDuration(seg.id, nextSec);
                                }}
                                className="p-1 rounded text-[#111114] dark:text-[#F4F4F6] hover:bg-white dark:hover:bg-[#24242B]"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="w-12 text-center text-xs font-mono-tabular font-semibold text-[#111114] dark:text-[#F4F4F6]">
                                {formatDurationClock(seg.plannedDurationSec)}
                              </span>
                              <button
                                type="button"
                                title="Increase duration by 1 minute"
                                aria-label={`Increase duration for ${seg.title}`}
                                onClick={() => {
                                  const nextSec = seg.plannedDurationSec + 60;
                                  undoClipboard.recordMutation(
                                    `Extend "${seg.title}"`,
                                    segments,
                                    segments.map((s) =>
                                      s.id === seg.id ? { ...s, plannedDurationSec: nextSec } : s,
                                    ),
                                  );
                                  void updateSegmentDuration(seg.id, nextSec);
                                }}
                                className="p-1 rounded text-[#111114] dark:text-[#F4F4F6] hover:bg-white dark:hover:bg-[#24242B]"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                            <CompactActionMenu
                              label={`Actions for ${seg.title}`}
                              items={[
                                {
                                  id: 'move-up',
                                  label: 'Move Up',
                                  icon: ArrowUp,
                                  disabled: idx === 0,
                                  onClick: () => {
                                    const next = [...segments];
                                    [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                                    undoClipboard.recordMutation(`Move "${seg.title}" up`, segments, next);
                                    void reorderSegments(idx, idx - 1);
                                  },
                                },
                                {
                                  id: 'move-down',
                                  label: 'Move Down',
                                  icon: ArrowDown,
                                  disabled: idx === segments.length - 1,
                                  onClick: () => {
                                    const next = [...segments];
                                    [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                                    undoClipboard.recordMutation(`Move "${seg.title}" down`, segments, next);
                                    void reorderSegments(idx, idx + 1);
                                  },
                                },
                                {
                                  id: 'rename',
                                  label: 'Rename',
                                  icon: Pencil,
                                  onClick: () => {
                                    setRenamingSegmentId(seg.id);
                                    setRenameDraft(seg.title);
                                  },
                                },
                                {
                                  id: 'delete',
                                  label: 'Delete',
                                  icon: Trash2,
                                  danger: true,
                                  onClick: () => {
                                    undoClipboard.recordMutation(
                                      `Delete "${seg.title}"`,
                                      segments,
                                      segments.filter((s) => s.id !== seg.id),
                                    );
                                    void deleteSegment(seg.id);
                                  },
                                },
                              ]}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </ResizableHeightBox>
          )}

          {view === 'library' && (
            <section className="space-y-5">
              {/* Synced Offline Uploaded Files (IndexedDB) */}
              <div className="rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl p-4 space-y-3">
                <input
                  ref={libraryFileInputRef}
                  type="file"
                  multiple
                  accept="image/*,video/*,application/pdf,audio/*,.ppt,.pptx,.key,.txt,.cho,.xml"
                  onChange={(e) => {
                    const files = e.target.files;
                    if (!files || files.length === 0) return;
                    void saveMediaFiles(files).then(({ saved, rejected }) => {
                      if (saved.length > 0) {
                        setToast(
                          saved.length === 1
                            ? `Saved "${saved[0].name}" locally.`
                            : `Saved ${saved.length} files locally.`,
                        );
                      }
                      if (rejected.length > 0) {
                        setToast(rejected.map((r) => `${r.name}: ${r.reason}`).join(' · '));
                      }
                    });
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-[#111114] dark:text-white">
                      Uploaded Media Files ({uploadedMedia.length})
                    </h2>
                    <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                      Images, videos, PDFs, audio &amp; other files stored offline in your browser.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => libraryFileInputRef.current?.click()}
                    title="Upload media files"
                    aria-label="Upload media files"
                    className="px-3 py-1.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload
                  </button>
                </div>

                {uploadedMedia.length === 0 ? (
                  <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] py-4 border border-dashed border-[#E6E6EB] dark:border-[#242429] rounded-lg text-center">
                    No files uploaded yet. Upload here or drag directly onto the Booth Media Library dock.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                    {uploadedMedia.map((meta) => (
                      <div
                        key={meta.id}
                        className="rounded-xl border border-[#E6E6EB] dark:border-[#22222A] bg-[#FAFAFC] dark:bg-[#16161B] p-3 flex flex-col gap-2.5"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-12 h-12 rounded-lg overflow-hidden border border-[#E6E6EB] dark:border-[#26262E] bg-[#EFEFF4] dark:bg-[#0E0E12] flex items-center justify-center shrink-0">
                            {meta.thumbnailDataUrl ? (
                              <img src={meta.thumbnailDataUrl} alt="" className="w-full h-full object-cover" />
                            ) : (
                              <Film className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635]" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-[#111114] dark:text-white truncate">
                              {meta.name}
                            </p>
                            <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94] truncate">
                              {meta.kind.toUpperCase()} · {formatBytes(meta.sizeBytes)}
                              {meta.kind === 'pdf' && meta.pageCount ? ` · ${meta.pageCount} pages` : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E6E6EB] dark:border-[#242429]">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              title={`Project ${meta.name}`}
                              aria-label={`Project ${meta.name}`}
                              onClick={() => {
                                const slides =
                                  meta.kind === 'pdf'
                                    ? createSlidesForPdf(meta)
                                    : [createSlideForMedia(meta)];
                                projectCatalogOrAdHoc(slides[0], meta.name, undefined, 0, 'slide', slides);
                                setView('booth');
                              }}
                              className="p-1.5 rounded-lg bg-[#141417] dark:bg-white text-white dark:text-[#0B0B0D] hover:opacity-90 inline-flex items-center justify-center shrink-0"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                            </button>
                            <button
                              type="button"
                              title={`Preview ${meta.name}`}
                              aria-label={`Preview ${meta.name}`}
                              onClick={() => setMediaPreviewTarget({ source: 'media', meta })}
                              className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#222228] inline-flex items-center justify-center shrink-0"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <CompactActionMenu
                            label={`Actions for ${meta.name}`}
                            items={[
                              ...(meta.kind === 'image'
                                ? [
                                    {
                                      id: 'set-bg',
                                      label:
                                        backgroundMedia?.id === meta.id
                                          ? 'Clear Background'
                                          : 'Set as Background',
                                      icon: ImagePlus,
                                      onClick: () => {
                                        if (backgroundMedia?.id === meta.id) {
                                          handleSetBackgroundMedia(null);
                                        } else {
                                          handleSetBackgroundMedia({
                                            id: meta.id,
                                            kind: 'image',
                                            mimeType: meta.mimeType,
                                            name: meta.name,
                                          });
                                        }
                                      },
                                    },
                                  ]
                                : []),
                              {
                                id: 'queue',
                                label: 'Add to Service Queue',
                                icon: ListPlus,
                                onClick: () => {
                                  const slides =
                                    meta.kind === 'pdf'
                                      ? createSlidesForPdf(meta)
                                      : [createSlideForMedia(meta)];
                                  void handleAddSlidesToService(meta.name, 'slide', slides);
                                },
                              },
                              {
                                id: 'delete',
                                label: 'Delete File',
                                icon: Trash2,
                                danger: true,
                                onClick: () => void deleteMediaFile(meta.id),
                              },
                            ]}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-white dark:bg-[#131316] border border-[#E6E6EB] dark:border-[#1F1F24]">
                  {(['all', 'song', 'scripture', 'deck'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setLibraryFilter(cat)}
                      className={`px-3.5 py-1.5 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                        libraryFilter === cat
                          ? 'bg-[#141417] dark:bg-white text-white dark:text-[#0B0B0D]'
                          : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                      }`}
                    >
                      {cat === 'all' ? 'All Items' : `${cat}s`}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSearchOpen(true)}
                    title="Semantic Match Search"
                    aria-label="Semantic Match Search"
                    className="p-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#131316] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] inline-flex items-center justify-center shrink-0"
                  >
                    <Search className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSlideBuilderOpen(true)}
                    title="New Library Deck"
                    aria-label="New Library Deck"
                    className="px-3 py-1.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Deck
                  </button>
                </div>
              </div>

              {filteredLibrary.length === 0 ? (
                <div className="rounded-xl border border-[#E6E6EB] dark:border-[#1F1F24] bg-white dark:bg-[#131316] py-16 text-center space-y-2.5">
                  <div className="w-9 h-9 mx-auto rounded-lg bg-[#F7F7FA] dark:bg-[#1B1B20] border border-[#E6E6EB] dark:border-[#26262C] flex items-center justify-center">
                    <BookOpen className="w-4 h-4 text-[#6B6B76] dark:text-[#8B8B94]" />
                  </div>
                  <p className="text-sm font-medium text-[#111114] dark:text-white">
                    No items in this folder
                  </p>
                  <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                    Create a new song, Scripture passage, or announcement deck to store it here.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {filteredLibrary.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-1.5">
                        <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] capitalize">
                          {item.category} · {item.slides.length} slides
                        </p>
                        <h3 className="text-base font-semibold text-[#111114] dark:text-white">
                          {item.title}
                        </h3>
                        <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                          {item.subtitle}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#E6E6EB] dark:border-[#1F1F24]">
                        <button
                          type="button"
                          title={`Project ${item.title}`}
                          aria-label={`Project ${item.title}`}
                          onClick={() => {
                            if (item.slides[0]) {
                              const segType: SegmentType =
                                item.category === 'song'
                                  ? 'lyrics'
                                  : item.category === 'scripture'
                                    ? 'scripture'
                                    : 'slide';
                              projectCatalogOrAdHoc(
                                item.slides[0],
                                item.title,
                                undefined,
                                0,
                                segType,
                                item.slides,
                              );
                              setView('booth');
                            }
                          }}
                          className="p-1.5 rounded-lg bg-[#141417] dark:bg-white text-white dark:text-[#0B0B0D] hover:opacity-90 inline-flex items-center justify-center shrink-0"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                        </button>
                        <CompactActionMenu
                          label={`Actions for ${item.title}`}
                          items={[
                            {
                              id: 'add-service',
                              label: 'Add to Service',
                              icon: ListPlus,
                              onClick: () =>
                                void handleAddSlidesToService(
                                  item.title,
                                  item.category === 'song'
                                    ? 'lyrics'
                                    : item.category === 'scripture'
                                      ? 'scripture'
                                      : 'slide',
                                  item.slides,
                                ),
                            },
                            {
                              id: 'remove',
                              label: 'Remove',
                              icon: Trash2,
                              danger: true,
                              onClick: () => void deleteLibraryItem(item.id),
                            },
                          ]}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {view === 'bible' && (
            <Suspense
              fallback={
                <div className="p-8 text-center text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                  Loading Bible Library…
                </div>
              }
            >
              <BibleLibraryView
                bible={bible}
                segments={segments}
                onOpenTranslationsModal={() => setBibleModalOpen(true)}
                onPreviewScripture={handlePreviewScripture}
                onProjectScripture={(slide, title, slides, slideIndex) => {
                  projectCatalogOrAdHoc(slide, title, undefined, slideIndex, 'scripture', slides);
                }}
                onQueueNewSegment={(title, slides) => {
                  void handleAddSlidesToService(title, 'scripture', slides);
                }}
                onAppendToExistingSegment={(segmentId, slides) => {
                  void appendSlidesToSegment(segmentId, slides);
                }}
              />
            </Suspense>
          )}

          {view === 'translate' && (
            <Suspense
              fallback={
                <div className="p-8 text-center text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                  Loading Translation Studio…
                </div>
              }
            >
              <TranslationStudio
                isTranslating={liveAudio.mode === 'translate'}
                connecting={liveAudio.connecting}
                targetLang={targetLang}
                onChangeTargetLang={(lang) => {
                  setTargetLang(lang);
                  if (user) {
                    void updatePreferences({ defaultTargetLang: lang });
                  }
                }}
                voice={translatorVoice}
                onChangeVoice={setTranslatorVoice}
                playAudio={liveAudio.playTranslatedAudio}
                onTogglePlayAudio={() =>
                  liveAudio.setPlayTranslatedAudio((prev) => !prev)
                }
                mirrorCaptions={mirrorCaptions}
                onToggleMirrorCaptions={() => setMirrorCaptions((m) => !m)}
                onToggleTranslate={handleToggleTranslate}
                onStreamAudioFile={(file) =>
                  void liveAudio.streamAudioFile(file, 'translate', {
                    targetLang,
                    voice: translatorVoice,
                  })
                }
                translationPairs={liveAudio.translationPairs}
                error={liveAudio.errorMode === 'transcribe' ? null : liveAudio.error}
              />
            </Suspense>
          )}

          {view === 'remote' && (
            <Suspense
              fallback={
                <div className="p-8 text-center text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                  Loading Mobile Control…
                </div>
              }
            >
              <MobileControlView
                session={remoteHost.session}
                devices={remoteHost.devices}
                pendingDevices={remoteHost.pendingDevices}
                approvedDevices={remoteHost.approvedDevices}
                onlineApprovedCount={remoteHost.onlineApprovedCount}
                networkInfo={remoteHost.networkInfo}
                wsConnected={remoteHost.wsConnected}
                hostError={remoteHost.hostError}
                lastRemoteCommand={remoteHost.lastRemoteCommand}
                onRefreshNetwork={remoteHost.refreshNetworkInfo}
                onRotateQr={remoteHost.rotateQrCode}
                onUpdateSettings={remoteHost.updateSettings}
                onApproveDevice={remoteHost.approveDevice}
                onRejectDevice={remoteHost.rejectDevice}
                onSetDevicePermission={remoteHost.setDevicePermission}
                onDisconnectDevice={remoteHost.disconnectDevice}
                onRevokeAll={remoteHost.revokeAllDevices}
              />
            </Suspense>
          )}

          {view === 'settings' && (
            <Suspense
              fallback={
                <div className="p-8 text-center text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                  Loading Settings…
                </div>
              }
            >
              <SettingsView
                activeTab={settingsTab}
                onChangeTab={setSettingsTab}
                theme={theme}
                onToggleTheme={toggleTheme}
                outputLayers={outputLayers}
                onToggleOutputLock={() =>
                  setOutputLayers((l) => {
                    const next = !l.outputLocked;
                    notifyShortcut(next ? 'Output locked' : 'Output unlocked');
                    return { ...l, outputLocked: next };
                  })
                }
                shortcutOverrides={shortcutOverrides}
                onUpdateOverride={(id, combo) =>
                  setShortcutOverrides((prev) => ({ ...prev, [id]: combo }))
                }
                onResetOverride={(id) =>
                  setShortcutOverrides((prev) => {
                    const next = { ...prev };
                    delete next[id];
                    return next;
                  })
                }
                onResetAllOverrides={() => {
                  setShortcutOverrides({});
                  notifyShortcut('Reset all shortcuts to FreeShow defaults');
                }}
                onImportOverrides={(overrides) => setShortcutOverrides(overrides)}
                shortcutPrefs={shortcutPrefs}
                onUpdatePrefs={setShortcutPrefs}
                undoStack={undoClipboard.undoStack}
                redoStack={undoClipboard.redoStack}
                onUndo={() => void undoClipboard.undo()}
                onRedo={() => void undoClipboard.redo()}
                onNotify={setToast}
                isDesktop={isDesktopRuntime}
                monitors={desktopMonitors}
                displayTopology={displayTopology}
                displaySettings={displaySettings}
                isProjectingAudience={isProjectingAudience}
                isProjectingStage={isProjectingStage}
                isAudienceFullscreen={isAudienceFullscreen}
                isScanningDisplays={isScanningDisplays}
                audioDevices={audioDevices}
                wirelessStatus={wirelessStatus}
                wirelessDeviceLabel={wirelessDeviceLabel}
                displayError={displayError}
                onDismissDisplayError={() => setDisplayError(null)}
                onUpdateDisplaySettings={updateDisplaySettings}
                onAutoPlaceDisplays={(target) => void handleAutoPlaceDisplays(target)}
                onStopProjection={(target) => void handleStopProjection(target)}
                onToggleAudienceFullscreen={() => void handleToggleAudienceFullscreen()}
                onRefreshDisplays={() => void handleRefreshDisplays()}
                onRefreshAudio={() => void refreshAudioDevices()}
                onOpenWindowsDisplaySettings={() => void handleOpenWindowsDisplaySettings()}
                onLaunchWindowsCast={() => void handleLaunchWindowsCast()}
                onStartBrowserCast={() => void handleStartBrowserCast()}
                onStopWirelessCast={handleStopWirelessCast}
                onLinkLocalFolder={() => void handleLinkLocalFolder()}
                localFoldersCount={localFoldersCount}
                localAssetsCount={localAssetsCount}
                backgroundMedia={backgroundMedia}
                backgroundOverlayOpacity={backgroundOverlayOpacity}
                onSetBackgroundMedia={handleSetBackgroundMedia}
                onChangeBackgroundOpacity={setBackgroundOverlayOpacity}
                onUploadBackgroundImage={(file) => void handleUploadBackgroundImage(file)}
              />
            </Suspense>
          )}
            </div>
          </div>
        </main>

        {/* Static Service Overview Footer — fixed across all workspace pages */}
        <ServiceOverviewFooter
          dateLabel={activeService?.dateLabel ?? 'Sunday'}
          segmentsCount={segments.length}
          activeSegmentTitle={activeSegment?.title ?? 'Standby'}
          segmentRemainingSec={segmentRemainingSec}
          hasActiveSegment={Boolean(activeSegment)}
          actualVarianceSec={actualVarianceSec}
          varianceDisplay={varianceDisplay}
          serviceElapsedSec={serviceElapsedSec}
          serviceProgressRatio={serviceProgressRatio}
          filledBars={filledBars}
          targetEndTime={activeService?.targetEndTime ?? '11:15 AM'}
          isRunning={isRunning}
        />
      </div>

      {/* Booth External Display Quick Drawer */}
      <DisplayQuickDrawer
        open={displayDrawerOpen}
        onClose={() => setDisplayDrawerOpen(false)}
        monitors={desktopMonitors}
        topology={displayTopology}
        settings={displaySettings}
        isProjectingAudience={isProjectingAudience}
        isProjectingStage={isProjectingStage}
        isFullscreen={isAudienceFullscreen}
        isServiceRunning={isRunning}
        isScanning={isScanningDisplays}
        lastError={displayError}
        onUpdateSettings={updateDisplaySettings}
        onRefreshDisplays={() => void handleRefreshDisplays()}
        onStartProjection={(target) => void handleAutoPlaceDisplays(target)}
        onStopProjection={(target) => void handleStopProjection(target)}
        onToggleFullscreen={() => void handleToggleAudienceFullscreen()}
        onPrevSlide={handlePrevSlide}
        onNextSlide={handleNextSlide}
        onTogglePause={() => setIsRunning((r) => !r)}
        onOpenFullSettings={() => {
          setSettingsTab('displays');
          setView('settings');
        }}
      />

      {/* Lazy-Loaded Modals & Copilot Drawer */}
      {searchOpen && (
        <Suspense fallback={null}>
          <SemanticSearchModal
            open={searchOpen}
            onClose={() => setSearchOpen(false)}
            segments={segments}
            library={library}
            onProjectSlide={(slide, title, segmentId, slideIndex, slides, type) => {
              projectCatalogOrAdHoc(slide, title, segmentId, slideIndex, type ?? 'lyrics', slides);
              setView('booth');
            }}
            onAddSlidesToService={(title, type, slides) =>
              void handleAddSlidesToService(title, type, slides)
            }
            onSaveToLibrary={(category, title, subtitle, slides) =>
              void addLibraryItem({ category, title, subtitle, slides })
            }
          />
        </Suspense>
      )}

      {audioUploadOpen && (
        <Suspense fallback={null}>
          <AudioUploadModal
            open={audioUploadOpen}
            onClose={() => setAudioUploadOpen(false)}
            onAddSlidesToService={(title, type, slides) =>
              void handleAddSlidesToService(title, type, slides)
            }
            onProjectSlide={(slide, title) => {
              projectCatalogOrAdHoc(slide, title, undefined, undefined, 'sermon');
              setView('booth');
            }}
          />
        </Suspense>
      )}

      {slideBuilderOpen && (
        <Suspense fallback={null}>
          <SlideBuilderModal
            open={slideBuilderOpen}
            onClose={() => setSlideBuilderOpen(false)}
            onAddToService={(title, type, slides) =>
              void handleAddSlidesToService(title, type, slides)
            }
            onSaveToLibrary={(category, title, subtitle, slides) =>
              void addLibraryItem({ category, title, subtitle, slides })
            }
          />
        </Suspense>
      )}

      {copilotOpen && (
        <Suspense fallback={null}>
          <CopilotDrawer
            open={copilotOpen}
            onClose={() => setCopilotOpen(false)}
            serviceTitle={activeService?.title ?? 'Sunday Morning Gathering'}
            segments={segments}
            varianceSec={actualVarianceSec}
            onAddSlidesToService={(title, type, slides) =>
              void handleAddSlidesToService(title, type, slides)
            }
          />
        </Suspense>
      )}

      {bibleModalOpen && (
        <Suspense fallback={null}>
          <BibleTranslationModal
            open={bibleModalOpen}
            onClose={() => setBibleModalOpen(false)}
            translations={bible.translations}
            activeCode={bible.activeTranslation?.code ?? bible.prefs.preferredTranslation}
            busyAction={bible.busyAction}
            error={bible.error}
            onSelectTranslation={(code) => {
              bible.setTranslation(code);
            }}
            onInstallBundled={(code) => bible.installBundledTranslation(code)}
            onImportLocalFile={(params) => bible.importLocalTranslationFile(params)}
            onSetDefault={(code) => bible.setDefaultTranslation(code)}
            onRemoveTranslation={(code) => bible.removeTranslation(code)}
          />
        </Suspense>
      )}

      {trailerOpen && (
        <Suspense fallback={null}>
          <TrailerModal
            isOpen={trailerOpen}
            onClose={() => setTrailerOpen(false)}
          />
        </Suspense>
      )}

      {mediaPreviewTarget && (
        <Suspense fallback={null}>
          <MediaPreviewModal
            target={mediaPreviewTarget}
            onClose={() => setMediaPreviewTarget(null)}
            onProjectSlides={(slide, title, type, slides, slideIndex) => {
              projectCatalogOrAdHoc(slide, title, undefined, slideIndex ?? 0, type, slides);
            }}
            onQueueSlides={(title, type, slides) => {
              void handleAddSlidesToService(title, type, slides);
            }}
            onMediaSyncChange={(sync) => setMediaSync(sync)}
            isMediaLive={Boolean(
              mediaPreviewTarget?.source === 'media' &&
                activeSlide?.mediaRef?.id === mediaPreviewTarget.meta.id &&
                screenMode === 'live',
            )}
            backgroundMediaId={backgroundMedia?.id ?? null}
            onSetBackgroundMedia={handleSetBackgroundMedia}
            onNotify={(message) => setToast(message)}
          />
        </Suspense>
      )}

      {songJumpBuffer && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-lg border border-[#4D7C0F]/40 dark:border-[#B5E635]/40 bg-[#141417] text-white text-xs font-mono-tabular font-medium shadow-lg inline-flex items-center gap-2"
        >
          <span className="text-[#B5E635]">Jump:</span>
          <span>{songJumpBuffer}</span>
          <CornerDownLeft className="w-3 h-3 text-[#8B8B94]" />
        </div>
      )}

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 right-5 z-50 max-w-sm px-3.5 py-2 rounded-lg border border-[#E6E6EB] dark:border-white/[0.12] bg-[#141417] dark:bg-[#1A1A22] text-white text-xs font-medium shadow-lg animate-fade-in"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}

declare global {
  interface Window {
    __SELAHCUE_WINDOW_ROLE__?: string;
  }
}

export default function App() {
  const rawPath = typeof window !== 'undefined' ? window.location.pathname : '/';
  const pathname = rawPath.replace(/\/+$/, '') || '/';
  // Desktop projection windows load index.html directly and get their role injected
  // by the Tauri window builder, so routing does not depend on URL path fallback.
  const injectedRole = typeof window !== 'undefined' ? window.__SELAHCUE_WINDOW_ROLE__ : undefined;
  const resolvedRoute =
    injectedRole === 'audience' || injectedRole === 'stage' ? `/${injectedRole}` : pathname;
  const routeFallback = (
    <div className="min-h-screen bg-[#070709] text-[#8B8B94] flex items-center justify-center text-xs">
      Loading SelahCue…
    </div>
  );

  if (pathname === '/trailer') {
    return (
      <ErrorBoundary>
        <Suspense fallback={routeFallback}>
          <TrailerModal
            isOpen={true}
            onClose={() => {
              window.location.href = '/';
            }}
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (resolvedRoute === '/audience') {
    return (
      <ErrorBoundary>
        <Suspense fallback={routeFallback}>
          <AudienceView />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (resolvedRoute === '/stage') {
    return (
      <ErrorBoundary>
        <Suspense fallback={routeFallback}>
          <StageMonitorView />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (resolvedRoute === '/remote') {
    return (
      <ErrorBoundary>
        <Suspense fallback={routeFallback}>
          <MobileRemoteApp />
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <SelahCueStudio />
      <UpdateBanner />
    </ErrorBoundary>
  );
}
