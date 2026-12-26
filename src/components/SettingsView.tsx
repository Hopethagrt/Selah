import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Cpu,
  Download,
  FolderPlus,
  History,
  Keyboard,
  Lock,
  Monitor,
  Moon,
  Pencil,
  Redo2,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sun,
  Tv,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import type { DesktopMonitorInfo } from '../utils/desktopBridge';
import { CompactActionMenu } from './CompactActionMenu';
import { DisplaysSettingsPanel } from './DisplaysSettingsPanel';
import { DEFAULT_DISPLAY_SETTINGS } from '../utils/displayManager';
import type {
  AudioOutputDeviceInfo,
  DisplayErrorCode,
  DisplaySettingsState,
  DisplayTopology,
  MediaSlideRef,
  OutputLayersState,
  ServiceHistoryEntry,
  SettingsTab,
  ShortcutCategory,
  ThemeMode,
  WirelessCastStatus,
} from '../types';
import {
  FREESHOW_SHORTCUTS,
  SHORTCUT_CATEGORY_LABELS,
  detectShortcutConflicts,
  eventToCombo,
  formatComboTokens,
  getEffectiveCombo,
  isMacPlatform,
  normalizeCombo,
  type ShortcutActionId,
  type ShortcutPrefs,
} from '../utils/shortcuts';

interface SettingsViewProps {
  activeTab: SettingsTab;
  onChangeTab: (tab: SettingsTab) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  outputLayers: OutputLayersState;
  onToggleOutputLock: () => void;
  shortcutOverrides: Partial<Record<ShortcutActionId, string | null>>;
  onUpdateOverride: (id: ShortcutActionId, combo: string | null) => void;
  onResetOverride: (id: ShortcutActionId) => void;
  onResetAllOverrides: () => void;
  onImportOverrides: (overrides: Partial<Record<ShortcutActionId, string | null>>) => void;
  shortcutPrefs: ShortcutPrefs;
  onUpdatePrefs: (prefs: ShortcutPrefs) => void;
  undoStack: ServiceHistoryEntry[];
  redoStack: ServiceHistoryEntry[];
  onUndo: () => void;
  onRedo: () => void;
  onNotify: (msg: string) => void;
  isDesktop?: boolean;
  monitors?: DesktopMonitorInfo[];
  displayTopology?: DisplayTopology;
  displaySettings?: DisplaySettingsState;
  isProjectingAudience?: boolean;
  isProjectingStage?: boolean;
  isAudienceFullscreen?: boolean;
  isScanningDisplays?: boolean;
  audioDevices?: AudioOutputDeviceInfo[];
  wirelessStatus?: WirelessCastStatus;
  wirelessDeviceLabel?: string | null;
  displayError?: { code: DisplayErrorCode; message: string } | null;
  onDismissDisplayError?: () => void;
  onUpdateDisplaySettings?: (patch: Partial<DisplaySettingsState>) => void;
  onAutoPlaceDisplays?: (target: 'audience' | 'stage' | 'both') => void;
  onStopProjection?: (target: 'audience' | 'stage' | 'both') => void;
  onToggleAudienceFullscreen?: () => void;
  onRefreshDisplays?: () => void;
  onRefreshAudio?: () => void;
  onOpenWindowsDisplaySettings?: () => void;
  onLaunchWindowsCast?: () => void;
  onStartBrowserCast?: () => void;
  onStopWirelessCast?: () => void;
  onLinkLocalFolder?: () => void;
  localFoldersCount?: number;
  localAssetsCount?: number;
  backgroundMedia?: MediaSlideRef | null;
  backgroundOverlayOpacity?: number;
  onSetBackgroundMedia?: (mediaRef: MediaSlideRef | null) => void;
  onChangeBackgroundOpacity?: (opacity: number) => void;
  onUploadBackgroundImage?: (file: File) => void;
}

function KeycapCluster({ combo, mac }: { combo: string | null; mac: boolean }) {
  if (!combo) {
    return (
      <span className="text-xs text-[#6B6B76] dark:text-[#787882] italic">Unbound</span>
    );
  }
  const tokens = formatComboTokens(combo, mac);
  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      {tokens.map((tok, i) => (
        <kbd
          key={`${tok}-${i}`}
          className="min-w-[22px] h-6 px-1.5 inline-flex items-center justify-center rounded-md border border-[#D4D4DD] dark:border-[#2E2E36] bg-[#F5F5F7] dark:bg-[#18181D] text-[11px] font-mono-tabular font-medium text-[#111114] dark:text-[#F4F4F6] shadow-[0_1px_0_rgba(0,0,0,0.06)] dark:shadow-[0_1px_0_rgba(255,255,255,0.04)]"
        >
          {tok}
        </kbd>
      ))}
    </span>
  );
}

export function SettingsView({
  activeTab,
  onChangeTab,
  theme,
  onToggleTheme,
  outputLayers,
  onToggleOutputLock,
  shortcutOverrides,
  onUpdateOverride,
  onResetOverride,
  onResetAllOverrides,
  onImportOverrides,
  shortcutPrefs,
  onUpdatePrefs,
  undoStack,
  redoStack,
  onUndo,
  onRedo,
  onNotify,
  isDesktop = false,
  monitors = [],
  displayTopology = 'single',
  displaySettings = DEFAULT_DISPLAY_SETTINGS,
  isProjectingAudience = false,
  isProjectingStage = false,
  isAudienceFullscreen = false,
  isScanningDisplays = false,
  audioDevices = [],
  wirelessStatus = 'idle',
  wirelessDeviceLabel = null,
  displayError = null,
  onDismissDisplayError,
  onUpdateDisplaySettings,
  onAutoPlaceDisplays,
  onStopProjection,
  onToggleAudienceFullscreen,
  onRefreshDisplays,
  onRefreshAudio,
  onOpenWindowsDisplaySettings,
  onLaunchWindowsCast,
  onStartBrowserCast,
  onStopWirelessCast,
  onLinkLocalFolder,
  localFoldersCount = 0,
  localAssetsCount = 0,
  backgroundMedia = null,
  backgroundOverlayOpacity = 0.45,
  onSetBackgroundMedia,
  onChangeBackgroundOpacity,
  onUploadBackgroundImage,
}: SettingsViewProps) {
  const mac = useMemo(() => isMacPlatform(), []);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ShortcutCategory>('all');
  const [recordingId, setRecordingId] = useState<ShortcutActionId | null>(null);
  const [manualEditId, setManualEditId] = useState<ShortcutActionId | null>(null);
  const [manualEditDraft, setManualEditDraft] = useState('');
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const commitManualEdit = (id: ShortcutActionId) => {
    const trimmed = manualEditDraft.trim();
    if (!trimmed) {
      onUpdateOverride(id, null);
      setManualEditId(null);
      setManualEditDraft('');
      return;
    }
    const normalized = normalizeCombo(trimmed);
    if (!normalized) {
      onNotify('Enter a shortcut like Ctrl + >, Alt + Right, or F8');
      return;
    }
    onUpdateOverride(id, normalized);
    setManualEditId(null);
    setManualEditDraft('');
  };

  const conflicts = useMemo(
    () => detectShortcutConflicts(shortcutOverrides),
    [shortcutOverrides],
  );

  // Capture the next pressed key combination when remapping a row
  useEffect(() => {
    if (!recordingId) return;
    const handleCapture = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingId(null);
        return;
      }
      if (e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        onUpdateOverride(recordingId, null);
        setRecordingId(null);
        return;
      }
      const combo = eventToCombo(e);
      if (!combo) return;
      onUpdateOverride(recordingId, combo);
      setRecordingId(null);
    };
    window.addEventListener('keydown', handleCapture, true);
    return () => window.removeEventListener('keydown', handleCapture, true);
  }, [recordingId, onUpdateOverride]);

  const filteredShortcuts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return FREESHOW_SHORTCUTS.filter((def) => {
      if (categoryFilter !== 'all' && def.category !== categoryFilter) return false;
      if (!q) return true;
      const effective = getEffectiveCombo(def, shortcutOverrides) ?? '';
      return (
        def.label.toLowerCase().includes(q) ||
        def.description.toLowerCase().includes(q) ||
        def.category.toLowerCase().includes(q) ||
        effective.toLowerCase().includes(q) ||
        (def.altCombo ?? '').toLowerCase().includes(q)
      );
    });
  }, [categoryFilter, searchQuery, shortcutOverrides]);

  const modifiedCount = useMemo(
    () => Object.keys(shortcutOverrides).length,
    [shortcutOverrides],
  );

  const handleExportKeymap = () => {
    const payload = {
      version: 1,
      app: 'SelahCue',
      profile: 'FreeShow-Compatible',
      exportedAt: new Date().toISOString(),
      overrides: shortcutOverrides,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'selahcue-shortcuts.json';
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Exported keyboard shortcut keymap');
  };

  const handleImportFile = (file: File) => {
    void file
      .text()
      .then((text) => {
        const parsed = JSON.parse(text);
        const overrides = parsed?.overrides;
        if (!overrides || typeof overrides !== 'object') {
          throw new Error('Invalid keymap file');
        }
        onImportOverrides(overrides as Partial<Record<ShortcutActionId, string | null>>);
        onNotify('Imported keyboard shortcut keymap');
      })
      .catch(() => {
        onNotify('Could not import keymap JSON');
      });
  };

  const tabs: Array<{ id: SettingsTab; label: string; icon: typeof SlidersHorizontal }> = [
    { id: 'general', label: 'General', icon: SlidersHorizontal },
    { id: 'displays', label: 'Displays', icon: Monitor },
    { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard },
    { id: 'history', label: 'History', icon: History },
  ];

  const categories: Array<'all' | ShortcutCategory> = [
    'all',
    'output',
    'navigation',
    'song',
    'editing',
    'general',
  ];

  return (
    <section
      aria-label="Settings"
      className="h-full min-h-0 flex flex-col gap-4 max-w-[1200px] w-full mx-auto"
    >
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0 pb-3 border-b border-[#E6E6EB] dark:border-[#1F1F24]">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-[#111114] dark:text-white tracking-tight">
            Settings
          </h2>
          <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
            Workspace preferences · FreeShow keyboard shortcuts · Action history
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Settings sections"
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#EFEFF4] dark:bg-[#141418] border border-[#E6E6EB] dark:border-[#242429] shrink-0"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => onChangeTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4D7C0F] dark:focus-visible:ring-[#B5E635] ${
                  active
                    ? 'bg-white dark:bg-[#202026] text-[#111114] dark:text-white shadow-sm'
                    : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* General Tab */}
      {activeTab === 'general' && (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 pb-4">
          <div className="rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#121216] divide-y divide-[#E6E6EB] dark:divide-[#1F1F24]">
            <div className="px-5 py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#111114] dark:text-white">Appearance</p>
                <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                  Switch between dark sanctuary booth and light daytime mode
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleTheme}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-xs font-medium text-[#111114] dark:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#222228] whitespace-nowrap shrink-0 transition-colors"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="w-3.5 h-3.5" />
                    Light Mode
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5" />
                    Dark Mode
                  </>
                )}
              </button>
            </div>

            <div className="px-5 py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#111114] dark:text-white">Output Lock</p>
                <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                  Prevent accidental slide advances or Auto-Cue switches on live screens ({mac ? '⌘L' : 'Ctrl+L'})
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleOutputLock}
                aria-pressed={outputLayers.outputLocked}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors border ${
                  outputLayers.outputLocked
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-[#111114] dark:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#222228]'
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                {outputLayers.outputLocked ? 'Locked' : 'Unlocked'}
              </button>
            </div>

            <div className="px-5 py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#111114] dark:text-white">
                  Live Shortcut Feedback
                </p>
                <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                  Show a subtle toast confirmation when layer, lock, or editing shortcuts run
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdatePrefs({ ...shortcutPrefs, showKeyHud: !shortcutPrefs.showKeyHud })
                }
                aria-pressed={shortcutPrefs.showKeyHud}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors border ${
                  shortcutPrefs.showKeyHud
                    ? 'border-[#4D7C0F]/40 dark:border-[#B5E635]/40 bg-[#ECFCCB] dark:bg-[#B5E635]/15 text-[#3F6212] dark:text-[#B5E635]'
                    : 'border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-[#6B6B76] dark:text-[#8B8B94]'
                }`}
              >
                {shortcutPrefs.showKeyHud ? 'Enabled' : 'Off'}
              </button>
            </div>
          </div>

          {/* Desktop Runtime, Multi-Display Placement & Watch Folders */}
          <div className="rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#121216] divide-y divide-[#E6E6EB] dark:divide-[#1F1F24]">
            <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <Cpu className="w-4 h-4 mt-0.5 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
                <div>
                  <p className="text-sm font-medium text-[#111114] dark:text-white">
                    {isDesktop ? 'Rust + Tauri Native Desktop' : 'Rust WASM + PWA Desktop Runtime'}
                  </p>
                  <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                    {isDesktop
                      ? 'System tray controls, background OS hotkeys, and direct multi-monitor projection active'
                      : 'Installable PWA with Rust WebAssembly Auto-Cue and Window Management display detection'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {onRefreshDisplays && (
                  <button
                    type="button"
                    onClick={onRefreshDisplays}
                    title="Refresh Displays"
                    aria-label="Refresh Displays"
                    className="p-2 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-[#111114] dark:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#222228] transition-colors shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                )}
                {onAutoPlaceDisplays && (
                  <button
                    type="button"
                    onClick={() => onAutoPlaceDisplays('both')}
                    title="Auto-Place Audience & Stage"
                    aria-label="Auto-Place Audience & Stage"
                    className="p-2 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] hover:opacity-90 transition-opacity shrink-0"
                  >
                    <Tv className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {monitors.length > 0 && (
              <div className="px-5 py-3.5 space-y-2">
                <p className="text-[11px] font-medium text-[#6B6B76] dark:text-[#8B8B94]">
                  Detected Monitors ({monitors.length})
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {monitors.map((m) => (
                    <div
                      key={`${m.index}-${m.name}`}
                      className="px-3 py-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#FAFAFC] dark:bg-[#16161B] flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Monitor className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
                        <span className="text-xs font-medium text-[#111114] dark:text-white truncate">
                          {m.friendlyName || m.name}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94] whitespace-nowrap shrink-0">
                        {m.width}×{m.height} · {m.isPrimary ? 'Primary' : 'External'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {onLinkLocalFolder && (
              <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-[#111114] dark:text-white">
                    Direct Local Watch Folders
                  </p>
                  <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                    {localFoldersCount > 0
                      ? `${localFoldersCount} linked folder${localFoldersCount === 1 ? '' : 's'} · ${localAssetsCount} media items streamed directly without duplication`
                      : 'Stream images, videos, PDFs, and Bibles directly from local folders without copying into browser storage'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onLinkLocalFolder}
                  title="Link Local Media Folder"
                  aria-label="Link Local Media Folder"
                  className="p-2 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-[#4D7C0F] dark:text-[#B5E635] hover:bg-[#EFEFF4] dark:hover:bg-[#222228] transition-colors shrink-0"
                >
                  <FolderPlus className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#121216] p-5 space-y-2">
            <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <h3 className="text-sm font-semibold">
                {isDesktop ? 'Global OS Hotkeys & System Tray' : 'Browser-Reserved Key Note'}
              </h3>
            </div>
            <p className="text-xs text-[#6B6B76] dark:text-[#9A9AA5] leading-relaxed">
              {isDesktop
                ? `In Desktop mode, background OS hotkeys (${mac ? '⌘⇧→/←' : 'Ctrl+Shift+Right/Left'} Next/Prev Slide, ${mac ? '⌘⇧L' : 'Ctrl+Shift+L'} Lock Output, ${mac ? '⌘⇧X' : 'Ctrl+Shift+X'} Clear Output) and the system tray menu work even when another app is focused.`
                : 'SelahCue intercepts every FreeShow shortcut allowed by desktop browsers, including search, save, layer clearing, output lock, undo/redo, and clipboard editing.'}{' '}
              For browser-locked chords ({mac ? '⌘N' : 'Ctrl+N'},{' '}
              {mac ? '⌘T' : 'Ctrl+T'}, {mac ? '⌘R' : 'Ctrl+R'}), reliable fallback keys (
              <span className="font-mono-tabular font-medium text-[#111114] dark:text-white">
                {mac ? '⌥N' : 'Alt+N'}
              </span>
              ,{' '}
              <span className="font-mono-tabular font-medium text-[#111114] dark:text-white">
                {mac ? '⌥T' : 'Alt+T'}
              </span>
              ,{' '}
              <span className="font-mono-tabular font-medium text-[#111114] dark:text-white">
                {mac ? '⌥R' : 'Alt+R'}
              </span>
              ) work automatically—and every binding can be customized in the Shortcuts tab.
            </p>
          </div>
        </div>
      )}

      {/* Displays Tab */}
      {activeTab === 'displays' && (
        <DisplaysSettingsPanel
          isDesktop={isDesktop}
          monitors={monitors}
          topology={displayTopology}
          settings={displaySettings}
          isProjectingAudience={isProjectingAudience}
          isProjectingStage={isProjectingStage}
          isFullscreen={isAudienceFullscreen}
          isScanning={isScanningDisplays}
          audioDevices={audioDevices}
          wirelessStatus={wirelessStatus}
          wirelessDeviceLabel={wirelessDeviceLabel}
          lastError={displayError}
          onDismissError={() => onDismissDisplayError?.()}
          onUpdateSettings={(patch) => onUpdateDisplaySettings?.(patch)}
          onRefreshDisplays={() => onRefreshDisplays?.()}
          onRefreshAudio={() => onRefreshAudio?.()}
          onStartProjection={(target) => onAutoPlaceDisplays?.(target)}
          onStopProjection={(target) => onStopProjection?.(target)}
          onToggleFullscreen={() => onToggleAudienceFullscreen?.()}
          onOpenWindowsDisplaySettings={() => onOpenWindowsDisplaySettings?.()}
          onLaunchWindowsCast={() => onLaunchWindowsCast?.()}
          onStartBrowserCast={() => onStartBrowserCast?.()}
          onStopWirelessCast={() => onStopWirelessCast?.()}
          backgroundMedia={backgroundMedia}
          backgroundOverlayOpacity={backgroundOverlayOpacity}
          onSetBackgroundMedia={onSetBackgroundMedia}
          onChangeBackgroundOpacity={onChangeBackgroundOpacity}
          onUploadBackgroundImage={onUploadBackgroundImage}
        />
      )}

      {/* Shortcuts Tab */}
      {activeTab === 'shortcuts' && (
        <div className="flex-1 min-h-0 flex flex-col gap-3">
          {/* Search + Category Filter Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#6B6B76] dark:text-[#8B8B94] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search actions or keys..."
                aria-label="Search keyboard shortcuts"
                className="w-full h-9 pl-8 pr-8 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#121216] text-xs text-[#111114] dark:text-white placeholder-[#6B6B76] dark:placeholder-[#787882] focus:outline-none focus:ring-2 focus:ring-[#4D7C0F] dark:focus:ring-[#B5E635]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear shortcut search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B6B76] hover:text-[#111114] dark:hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EFEFF4] dark:bg-[#141418] border border-[#E6E6EB] dark:border-[#242429] overflow-x-auto max-w-full">
              {categories.map((cat) => {
                const active = categoryFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-white dark:bg-[#202026] text-[#111114] dark:text-white shadow-sm'
                        : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                    }`}
                  >
                    {SHORTCUT_CATEGORY_LABELS[cat]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Recording Banner */}
          {recordingId && (
            <div className="px-4 py-2 rounded-lg border border-[#4D7C0F]/40 dark:border-[#B5E635]/40 bg-[#ECFCCB]/60 dark:bg-[#B5E635]/10 flex items-center justify-between gap-2 text-xs text-[#3F6212] dark:text-[#B5E635] shrink-0">
              <span>
                Press any key combination to remap{' '}
                <strong>
                  {FREESHOW_SHORTCUTS.find((d) => d.id === recordingId)?.label}
                </strong>
                . Press Esc to cancel or Backspace to unbind.
              </span>
              <button
                type="button"
                onClick={() => setRecordingId(null)}
                className="font-semibold underline whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Dense Single-Elevation Table */}
          <div className="flex-1 min-h-0 rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#121216] overflow-hidden flex flex-col">
            <div className="hidden sm:grid grid-cols-[1fr_96px_220px_156px] items-center gap-3 px-4 py-2.5 border-b border-[#E6E6EB] dark:border-[#1F1F24] bg-[#F7F7FA] dark:bg-[#16161B] text-[11px] font-medium text-[#6B6B76] dark:text-[#8B8B94] shrink-0">
              <span>Action</span>
              <span>Category</span>
              <span>Binding</span>
              <span className="text-right">Customize</span>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-[#E6E6EB] dark:divide-[#1F1F24]">
              {filteredShortcuts.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <p className="text-sm font-medium text-[#111114] dark:text-white">
                    No shortcuts match &ldquo;{searchQuery}&rdquo;
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setCategoryFilter('all');
                    }}
                    className="text-xs font-medium text-[#4D7C0F] dark:text-[#B5E635] hover:underline"
                  >
                    Clear filters
                  </button>
                </div>
              ) : (
                filteredShortcuts.map((def) => {
                  const effective = getEffectiveCombo(def, shortcutOverrides);
                  const isCustom = Object.prototype.hasOwnProperty.call(
                    shortcutOverrides,
                    def.id,
                  );
                  const isRecording = recordingId === def.id;
                  const conflictLabels = conflicts.get(def.id);

                  return (
                    <div
                      key={def.id}
                      className={`px-4 py-2.5 flex flex-col sm:grid sm:grid-cols-[1fr_96px_220px_156px] sm:items-center gap-2 sm:gap-3 min-h-[42px] transition-colors ${
                        isRecording
                          ? 'bg-[#ECFCCB]/40 dark:bg-[#B5E635]/8'
                          : 'hover:bg-[#F7F7FA]/80 dark:hover:bg-[#17171C]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-medium text-[#111114] dark:text-white truncate">
                            {def.label}
                          </span>
                          {isCustom && (
                            <span className="text-[11px] text-[#4D7C0F] dark:text-[#B5E635] shrink-0">
                              · Custom
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94] truncate">
                          {def.description}
                        </p>
                        {conflictLabels && conflictLabels.length > 0 && (
                          <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-300">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>Conflicts with {conflictLabels.join(', ')}</span>
                          </p>
                        )}
                        {def.browserReservedNote && (
                          <p className="mt-0.5 text-[11px] text-[#6B6B76] dark:text-[#787882]">
                            {def.browserReservedNote}
                          </p>
                        )}
                      </div>

                      <span className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94] whitespace-nowrap">
                        {SHORTCUT_CATEGORY_LABELS[def.category]}
                      </span>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {manualEditId === def.id ? (
                          <div className="flex items-center gap-1 w-full">
                            <input
                              type="text"
                              autoFocus
                              data-shortcut-editor="true"
                              value={manualEditDraft}
                              onChange={(e) => setManualEditDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitManualEdit(def.id);
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setManualEditId(null);
                                  setManualEditDraft('');
                                }
                              }}
                              placeholder="e.g. Ctrl + >"
                              aria-label={`Manually edit shortcut for ${def.label}`}
                              className="w-full min-w-[110px] px-2 py-1 rounded-md border border-[#4D7C0F] dark:border-[#B5E635] bg-white dark:bg-[#0F0F12] text-[11px] font-mono-tabular text-[#111114] dark:text-[#F4F4F6] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => commitManualEdit(def.id)}
                              title="Save shortcut"
                              aria-label={`Save shortcut for ${def.label}`}
                              className="p-1 rounded-md bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] shrink-0"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setManualEditId(null);
                                setManualEditDraft('');
                              }}
                              title="Cancel edit"
                              aria-label="Cancel manual edit"
                              className="p-1 rounded-md border border-[#E6E6EB] dark:border-[#2A2A32] text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white shrink-0"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <KeycapCluster combo={effective} mac={mac} />
                            {def.altCombo && !isCustom && (
                              <>
                                <span className="text-[11px] text-[#6B6B76] dark:text-[#787882]">
                                  /
                                </span>
                                <KeycapCluster combo={def.altCombo} mac={mac} />
                              </>
                            )}
                          </>
                        )}
                      </div>

                      <div className="flex items-center sm:justify-end gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setRecordingId(null);
                            if (manualEditId === def.id) {
                              setManualEditId(null);
                              setManualEditDraft('');
                            } else {
                              setManualEditId(def.id);
                              setManualEditDraft(
                                effective ? formatComboTokens(effective, false).join(' + ') : '',
                              );
                            }
                          }}
                          title="Type shortcut manually"
                          aria-label={`Manually edit ${def.label} shortcut`}
                          className={`p-1.5 rounded-md border transition-colors shrink-0 ${
                            manualEditId === def.id
                              ? 'border-[#4D7C0F] dark:border-[#B5E635] bg-[#ECFCCB] dark:bg-[#B5E635]/20 text-[#3F6212] dark:text-[#B5E635]'
                              : 'border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                          }`}
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setManualEditId(null);
                            setManualEditDraft('');
                            setRecordingId((cur) => (cur === def.id ? null : def.id));
                          }}
                          className={`px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                            isRecording
                              ? 'border-[#4D7C0F] dark:border-[#B5E635] bg-[#ECFCCB] dark:bg-[#B5E635]/20 text-[#3F6212] dark:text-[#B5E635]'
                              : 'border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#222228]'
                          }`}
                        >
                          {isRecording ? 'Listening...' : 'Record'}
                        </button>
                        {isCustom && (
                          <button
                            type="button"
                            onClick={() => onResetOverride(def.id)}
                            title="Reset to default"
                            aria-label={`Reset ${def.label} shortcut`}
                            className="p-1.5 rounded-md border border-[#E6E6EB] dark:border-[#2A2A32] text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white"
                          >
                            <RotateCcw className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Footer Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 shrink-0 pt-1">
            <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] font-mono-tabular">
              {FREESHOW_SHORTCUTS.length} FreeShow commands · {modifiedCount} customized
              {conflicts.size > 0 ? ` · ${conflicts.size} conflict(s)` : ''}
            </p>

            <div className="flex items-center gap-2">
              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleImportFile(file);
                  e.target.value = '';
                }}
              />
              <CompactActionMenu
                label="Keymap actions"
                triggerLabel="Actions"
                triggerIcon={ChevronDown}
                align="right"
                items={[
                  {
                    id: 'export',
                    label: 'Export Keymap JSON',
                    icon: Download,
                    onClick: handleExportKeymap,
                  },
                  {
                    id: 'import',
                    label: 'Import Keymap JSON',
                    icon: Upload,
                    onClick: () => importInputRef.current?.click(),
                  },
                  {
                    id: 'reset',
                    label: 'Reset to Defaults',
                    icon: RotateCcw,
                    disabled: modifiedCount === 0,
                    danger: true,
                    onClick: onResetAllOverrides,
                  },
                ]}
              />
            </div>
          </div>
        </div>
      )}

      {/* History Tab */}
      {activeTab === 'history' && (
        <div className="flex-1 min-h-0 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3 shrink-0">
            <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
              Recent service edits ({undoStack.length} undo · {redoStack.length} redo)
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={undoStack.length === 0}
                onClick={onUndo}
                title="Undo"
                aria-label="Undo"
                className="p-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#141418] text-[#111114] dark:text-white disabled:opacity-40 shrink-0"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={redoStack.length === 0}
                onClick={onRedo}
                title="Redo"
                aria-label="Redo"
                className="p-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#141418] text-[#111114] dark:text-white disabled:opacity-40 shrink-0"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#121216] overflow-y-auto overscroll-contain divide-y divide-[#E6E6EB] dark:divide-[#1F1F24]">
            {undoStack.length === 0 && redoStack.length === 0 ? (
              <div className="py-16 text-center space-y-1.5">
                <History className="w-6 h-6 mx-auto text-[#6B6B76] dark:text-[#787882]" />
                <p className="text-sm font-medium text-[#111114] dark:text-white">
                  No recent edits yet
                </p>
                <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                  Add, duplicate, rename, cut, paste, or reorder segments to record reversible history.
                </p>
              </div>
            ) : (
              <>
                {undoStack.map((entry, idx) => (
                  <div
                    key={entry.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#111114] dark:text-white truncate">
                        {entry.label}
                        {idx === 0 && (
                          <span className="ml-2 text-[#4D7C0F] dark:text-[#B5E635]">
                            · Latest
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94] font-mono-tabular">
                        {entry.segmentCountBefore} → {entry.segmentCountAfter} segments
                      </p>
                    </div>
                    <span className="text-[11px] font-mono-tabular text-[#6B6B76] dark:text-[#787882] shrink-0">
                      {new Date(entry.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </div>
                ))}
                {redoStack.map((entry) => (
                  <div
                    key={`redo-${entry.id}`}
                    className="px-4 py-3 flex items-center justify-between gap-3 text-xs opacity-55"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#111114] dark:text-white truncate">
                        {entry.label} · Undone
                      </p>
                      <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94] font-mono-tabular">
                        {entry.segmentCountBefore} → {entry.segmentCountAfter} segments
                      </p>
                    </div>
                    <span className="text-[11px] font-mono-tabular text-[#6B6B76] dark:text-[#787882] shrink-0">
                      {new Date(entry.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
