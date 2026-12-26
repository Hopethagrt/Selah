import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Cast,
  ExternalLink,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  Monitor,
  Play,
  RefreshCw,
  Square,
  Tv,
  Upload,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AudioOutputDeviceInfo,
  DisplayAspectFitMode,
  DisplayErrorCode,
  DisplayProjectionMode,
  DisplaySettingsState,
  DisplayTopology,
  MediaSlideRef,
  WirelessCastStatus,
} from '../types';
import type { DesktopMonitorInfo } from '../utils/desktopBridge';
import { CompactActionMenu } from './CompactActionMenu';
import {
  formatConnectorLabel,
  formatOrientationLabel,
  getResolutionTierLabel,
  isAudioSinkRoutingSupported,
  isBrowserPresentationSupported,
} from '../utils/displayManager';

interface DisplaysSettingsPanelProps {
  isDesktop: boolean;
  monitors: DesktopMonitorInfo[];
  topology: DisplayTopology;
  settings: DisplaySettingsState;
  isProjectingAudience: boolean;
  isProjectingStage: boolean;
  isFullscreen: boolean;
  isScanning: boolean;
  audioDevices: AudioOutputDeviceInfo[];
  wirelessStatus: WirelessCastStatus;
  wirelessDeviceLabel: string | null;
  lastError: { code: DisplayErrorCode; message: string } | null;
  onDismissError: () => void;
  onUpdateSettings: (patch: Partial<DisplaySettingsState>) => void;
  onRefreshDisplays: () => void;
  onRefreshAudio: () => void;
  onStartProjection: (target: 'audience' | 'stage' | 'both') => void;
  onStopProjection: (target: 'audience' | 'stage' | 'both') => void;
  onToggleFullscreen: () => void;
  onOpenWindowsDisplaySettings: () => void;
  onLaunchWindowsCast: () => void;
  onStartBrowserCast: () => void;
  onStopWirelessCast: () => void;
  backgroundMedia?: MediaSlideRef | null;
  backgroundOverlayOpacity?: number;
  onSetBackgroundMedia?: (mediaRef: MediaSlideRef | null) => void;
  onChangeBackgroundOpacity?: (opacity: number) => void;
  onUploadBackgroundImage?: (file: File) => void;
}

export function DisplaysSettingsPanel({
  isDesktop,
  monitors,
  topology,
  settings,
  isProjectingAudience,
  isProjectingStage,
  isFullscreen,
  isScanning,
  audioDevices,
  wirelessStatus,
  wirelessDeviceLabel,
  lastError,
  onDismissError,
  onUpdateSettings,
  onRefreshDisplays,
  onRefreshAudio,
  onStartProjection,
  onStopProjection,
  onToggleFullscreen,
  onOpenWindowsDisplaySettings,
  onLaunchWindowsCast,
  onStartBrowserCast,
  onStopWirelessCast,
  backgroundMedia = null,
  backgroundOverlayOpacity = 0.45,
  onSetBackgroundMedia,
  onChangeBackgroundOpacity,
  onUploadBackgroundImage,
}: DisplaysSettingsPanelProps) {
  const [mapAssignTarget, setMapAssignTarget] = useState<'audience' | 'stage'>('audience');
  const [consentPromptOpen, setConsentPromptOpen] = useState<'windows' | 'browser' | null>(null);
  const bgUploadInputRef = useRef<HTMLInputElement | null>(null);

  const sinkSupported = useMemo(() => isAudioSinkRoutingSupported(), []);
  const presentationSupported = useMemo(() => isBrowserPresentationSupported(), []);

  const externalMonitors = useMemo(
    () => monitors.filter((m) => !m.isPrimary),
    [monitors],
  );

  const selectedAudience = useMemo(() => {
    if (settings.selectedAudienceDisplayId) {
      return (
        monitors.find(
          (m) =>
            m.id === settings.selectedAudienceDisplayId ||
            m.name === settings.selectedAudienceDisplayId,
        ) ?? null
      );
    }
    return externalMonitors[0] ?? monitors.find((m) => m.isPrimary) ?? monitors[0] ?? null;
  }, [externalMonitors, monitors, settings.selectedAudienceDisplayId]);

  const selectedStage = useMemo(() => {
    if (settings.selectedStageDisplayId) {
      return (
        monitors.find(
          (m) =>
            m.id === settings.selectedStageDisplayId ||
            m.name === settings.selectedStageDisplayId,
        ) ?? null
      );
    }
    return externalMonitors[1] ?? externalMonitors[0] ?? monitors[0] ?? null;
  }, [externalMonitors, monitors, settings.selectedStageDisplayId]);

  // Compute scaled layout rectangles for the visual topology canvas
  const topologyRects = useMemo(() => {
    if (monitors.length === 0) return [];
    const minX = Math.min(...monitors.map((m) => m.x));
    const minY = Math.min(...monitors.map((m) => m.y));
    const maxX = Math.max(...monitors.map((m) => m.x + Math.max(m.width, 640)));
    const maxY = Math.max(...monitors.map((m) => m.y + Math.max(m.height, 480)));
    const totalW = Math.max(maxX - minX, 1);
    const totalH = Math.max(maxY - minY, 1);

    return monitors.map((m, idx) => {
      const w = Math.max(m.width, 640);
      const h = Math.max(m.height, 480);
      const leftPct = ((m.x - minX) / totalW) * 100;
      const topPct = ((m.y - minY) / totalH) * 100;
      const widthPct = (w / totalW) * 100;
      const heightPct = (h / totalH) * 100;
      // Offset slightly when mirrored so stacked screens stay inspectable
      const offsetPx = m.isMirrored && idx > 0 ? idx * 8 : 0;
      return { monitor: m, leftPct, topPct, widthPct, heightPct, offsetPx };
    });
  }, [monitors]);

  const topologyLabel =
    topology === 'mirrored'
      ? 'Mirrored / Duplicate'
      : topology === 'extended'
        ? 'Extended Display'
        : 'Single Display';

  const triggerWirelessAction = (kind: 'windows' | 'browser') => {
    if (settings.wirelessConsentGranted) {
      if (kind === 'windows') onLaunchWindowsCast();
      else onStartBrowserCast();
    } else {
      setConsentPromptOpen(kind);
    }
  };

  const confirmWirelessConsent = () => {
    const kind = consentPromptOpen;
    setConsentPromptOpen(null);
    onUpdateSettings({ wirelessConsentGranted: true });
    if (kind === 'windows') onLaunchWindowsCast();
    else if (kind === 'browser') onStartBrowserCast();
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 pb-6">
      {/* Top Status & Primary Projection Action Strip */}
      <div className="rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#121216] px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2">
            <Monitor className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
            <p className="text-sm font-semibold text-[#111114] dark:text-white">
              External Display Management
            </p>
          </div>
          <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] font-mono-tabular">
            {externalMonitors.length > 0
              ? `Connected (${externalMonitors.length} external)`
              : 'No external display connected'}
            {' · '}
            {topologyLabel}
            {selectedAudience
              ? ` · Target: ${selectedAudience.friendlyName} (${selectedAudience.width}×${selectedAudience.height})`
              : ''}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onRefreshDisplays}
            disabled={isScanning}
            title="Detect Displays"
            aria-label="Detect Displays"
            className="p-2 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-[#111114] dark:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#222228] disabled:opacity-50 transition-colors shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
          </button>

          {isProjectingAudience && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              title={isFullscreen ? 'Exit Full Screen' : 'Enter Full Screen'}
              aria-label={isFullscreen ? 'Exit Full Screen' : 'Enter Full Screen'}
              className="p-2 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-[#111114] dark:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#222228] transition-colors shrink-0"
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          {isProjectingAudience ? (
            <button
              type="button"
              onClick={() => onStopProjection('audience')}
              title="Stop Projection"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs font-semibold hover:bg-rose-500/20 whitespace-nowrap shrink-0 transition-colors"
            >
              <Square className="w-3 h-3 fill-current" />
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onStartProjection('audience')}
              title="Start Projection"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold hover:opacity-90 whitespace-nowrap shrink-0 transition-opacity"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Project
            </button>
          )}

          <CompactActionMenu
            label="More display actions"
            size="md"
            items={[
              {
                id: 'stage-toggle',
                label: isProjectingStage ? 'Close Stage Monitor' : 'Open Stage Monitor',
                icon: Tv,
                onClick: () =>
                  isProjectingStage ? onStopProjection('stage') : onStartProjection('stage'),
              },
              {
                id: 'place-both',
                label: 'Place Audience & Stage',
                icon: Monitor,
                onClick: () => onStartProjection('both'),
              },
              {
                id: 'win-display',
                label: 'Windows Display Settings',
                icon: ExternalLink,
                onClick: onOpenWindowsDisplaySettings,
              },
              {
                id: 'win-cast',
                label: 'Windows Wireless Cast',
                icon: Cast,
                onClick: () => triggerWirelessAction('windows'),
              },
              ...(presentationSupported && wirelessStatus !== 'connected'
                ? [
                    {
                      id: 'browser-cast',
                      label: 'Browser Cast',
                      icon: Cast,
                      onClick: () => triggerWirelessAction('browser'),
                    },
                  ]
                : []),
              ...(wirelessStatus === 'connected'
                ? [
                    {
                      id: 'stop-wireless',
                      label: 'Stop Wireless Projection',
                      icon: WifiOff,
                      danger: true,
                      onClick: onStopWirelessCast,
                    },
                  ]
                : []),
            ]}
          />
        </div>
      </div>

      {/* Inline Error / Disconnect Notification */}
      {lastError && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 flex items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{lastError.message}</span>
          </div>
          <button
            type="button"
            onClick={onDismissError}
            className="text-xs font-semibold underline whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Two-Column Desktop Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Zone: Monitor Arrangement Map + Connected Display Table */}
        <div className="lg:col-span-7 space-y-4 min-w-0">
          {/* Scaled Arrangement Canvas */}
          <div className="rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#121216] overflow-hidden">
            <div className="px-5 py-3 border-b border-[#E6E6EB] dark:border-[#1F1F24] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-[#111114] dark:text-white">
                  Display Arrangement
                </h3>
                <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                  Click a monitor to assign it as the {mapAssignTarget === 'audience' ? 'Audience' : 'Stage'} screen
                </p>
              </div>
              <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#EFEFF4] dark:bg-[#18181D] border border-[#E6E6EB] dark:border-[#242429]">
                <button
                  type="button"
                  onClick={() => setMapAssignTarget('audience')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    mapAssignTarget === 'audience'
                      ? 'bg-white dark:bg-[#23232A] text-[#111114] dark:text-white shadow-sm'
                      : 'text-[#6B6B76] dark:text-[#8B8B94]'
                  }`}
                >
                  Audience
                </button>
                <button
                  type="button"
                  onClick={() => setMapAssignTarget('stage')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    mapAssignTarget === 'stage'
                      ? 'bg-white dark:bg-[#23232A] text-[#111114] dark:text-white shadow-sm'
                      : 'text-[#6B6B76] dark:text-[#8B8B94]'
                  }`}
                >
                  Stage
                </button>
              </div>
            </div>

            <div className="p-5 bg-[#FAFAFC] dark:bg-[#0D0D10]">
              {monitors.length === 0 ? (
                <div className="h-[168px] flex flex-col items-center justify-center gap-2 text-center">
                  <Monitor className="w-6 h-6 text-[#6B6B76]" />
                  <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                    No displays detected. Click Detect Displays to scan connected monitors.
                  </p>
                </div>
              ) : (
                <div className="relative w-full h-[176px]">
                  {topologyRects.map(({ monitor: m, leftPct, topPct, widthPct, heightPct, offsetPx }) => {
                    const isAudienceTarget = selectedAudience?.id === m.id;
                    const isStageTarget = selectedStage?.id === m.id && monitors.length > 1;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          if (mapAssignTarget === 'audience') {
                            onUpdateSettings({ selectedAudienceDisplayId: m.id });
                          } else {
                            onUpdateSettings({ selectedStageDisplayId: m.id });
                          }
                        }}
                        style={{
                          left: `calc(${leftPct}% + ${offsetPx}px)`,
                          top: `calc(${topPct}% + ${offsetPx}px)`,
                          width: `calc(${Math.max(widthPct, 22)}% - 6px)`,
                          height: `calc(${Math.max(heightPct, 42)}% - 6px)`,
                        }}
                        className={`absolute rounded-lg border p-2.5 flex flex-col justify-between text-left transition-colors overflow-hidden ${
                          isAudienceTarget
                            ? 'border-[#4D7C0F] dark:border-[#B5E635] bg-[#ECFCCB]/60 dark:bg-[#B5E635]/12'
                            : isStageTarget
                              ? 'border-sky-600/60 dark:border-sky-400/60 bg-sky-500/10'
                              : 'border-[#D4D4DD] dark:border-[#2C2C34] bg-white dark:bg-[#16161B] hover:border-[#8B8B94]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1 min-w-0">
                          <span className="text-sm font-mono-tabular font-semibold text-[#111114] dark:text-white leading-none">
                            {m.index + 1}
                          </span>
                          <span className="text-[10px] font-medium text-[#6B6B76] dark:text-[#9A9AA5] truncate">
                            {formatConnectorLabel(m.connectorType)}
                          </span>
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-[11px] font-medium text-[#111114] dark:text-white truncate">
                            {m.friendlyName}
                          </p>
                          <p className="text-[10px] font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94] truncate">
                            {m.width}×{m.height} · {isAudienceTarget ? 'Audience' : isStageTarget ? 'Stage' : m.isPrimary ? 'Primary' : 'External'}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Detailed Display List */}
          <div className="rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#121216] overflow-hidden">
            <div className="px-5 py-3 border-b border-[#E6E6EB] dark:border-[#1F1F24] flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#111114] dark:text-white">
                Available Displays
              </h3>
              <span className="text-[11px] font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94]">
                {monitors.length} total
              </span>
            </div>

            <div className="divide-y divide-[#E6E6EB] dark:divide-[#1F1F24]">
              {monitors.map((m) => {
                const isAud = selectedAudience?.id === m.id;
                const isStg = selectedStage?.id === m.id;
                return (
                  <div
                    key={m.id}
                    className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[#FAFAFC] dark:hover:bg-[#17171C] transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs font-semibold text-[#111114] dark:text-white truncate">
                        {m.index + 1}. {m.friendlyName}
                      </p>
                      <p className="text-[11px] font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94]">
                        {formatConnectorLabel(m.connectorType)}
                        {' · '}
                        {m.width}×{m.height} ({getResolutionTierLabel(m.width, m.height)})
                        {' · '}
                        {m.refreshRateHz} Hz
                        {' · '}
                        {m.aspectRatioLabel}
                        {' · '}
                        {formatOrientationLabel(m.orientation)}
                        {' · '}
                        {Math.round(m.scaleFactor * 100)}% DPI
                        {' · '}
                        {m.isPrimary ? 'Primary' : 'Secondary'}
                      </p>
                      <p className="text-[11px] text-[#6B6B76] dark:text-[#787882] font-mono-tabular truncate">
                        Device: {m.name}
                        {m.isMirrored ? ' · Mirrored in Windows' : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onUpdateSettings({ selectedAudienceDisplayId: m.id })}
                        title={isAud ? 'Audience target (selected)' : `Assign ${m.friendlyName} as Audience`}
                        aria-label={isAud ? 'Audience target' : `Assign ${m.friendlyName} as Audience`}
                        aria-pressed={isAud}
                        className={`p-2 rounded-lg border transition-colors shrink-0 ${
                          isAud
                            ? 'border-[#4D7C0F] dark:border-[#B5E635] bg-[#ECFCCB] dark:bg-[#B5E635]/15 text-[#3F6212] dark:text-[#B5E635]'
                            : 'border-[#E6E6EB] dark:border-[#2A2A32] text-[#6B6B76] dark:text-[#9A9AA5] hover:text-[#111114] dark:hover:text-white'
                        }`}
                      >
                        <Monitor className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateSettings({ selectedStageDisplayId: m.id })}
                        title={isStg ? 'Stage target (selected)' : `Assign ${m.friendlyName} as Stage`}
                        aria-label={isStg ? 'Stage target' : `Assign ${m.friendlyName} as Stage`}
                        aria-pressed={isStg}
                        className={`p-2 rounded-lg border transition-colors shrink-0 ${
                          isStg
                            ? 'border-sky-600/50 dark:border-sky-400/50 bg-sky-500/12 text-sky-700 dark:text-sky-300'
                            : 'border-[#E6E6EB] dark:border-[#2A2A32] text-[#6B6B76] dark:text-[#9A9AA5] hover:text-[#111114] dark:hover:text-white'
                        }`}
                      >
                        <Tv className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {externalMonitors.length === 0 && (
                <div className="px-5 py-4 text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                  Connect a projector, monitor, or TV via HDMI, DisplayPort, USB-C (DisplayPort Alt Mode / Thunderbolt), or a compatible VGA adapter—SelahCue updates automatically without restarting.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Zone: Projection Mode, Scaling, Audio Routing, Wireless Cast */}
        <div className="lg:col-span-5 space-y-4 min-w-0">
          {/* Projection Mode & Resolution Scaling */}
          <div className="rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#121216] divide-y divide-[#E6E6EB] dark:divide-[#1F1F24]">
            <div className="px-5 py-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#111114] dark:text-white">
                  Projection Mode
                </p>
                <span className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                  Windows: {topologyLabel}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#EFEFF4] dark:bg-[#18181D] border border-[#E6E6EB] dark:border-[#242429]">
                {(
                  [
                    { id: 'extended', label: 'Extended Display' },
                    { id: 'mirrored', label: 'Screen Mirroring' },
                  ] as Array<{ id: DisplayProjectionMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => onUpdateSettings({ projectionMode: mode.id })}
                    className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                      settings.projectionMode === mode.id
                        ? 'bg-white dark:bg-[#23232A] text-[#111114] dark:text-white shadow-sm'
                        : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94] leading-relaxed">
                SelahCue respects your Windows display topology and never changes resolution or mirroring silently.
              </p>
              <button
                type="button"
                onClick={onOpenWindowsDisplaySettings}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4D7C0F] dark:text-[#B5E635] hover:underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Windows Display Settings
              </button>
            </div>

            <div className="px-5 py-4 space-y-2.5">
              <p className="text-xs font-semibold text-[#111114] dark:text-white">
                Aspect Ratio &amp; Scaling
              </p>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#EFEFF4] dark:bg-[#18181D] border border-[#E6E6EB] dark:border-[#242429]">
                {(
                  [
                    { id: 'contain', label: 'Fit' },
                    { id: 'cover', label: 'Fill' },
                    { id: 'fill', label: 'Stretch' },
                  ] as Array<{ id: DisplayAspectFitMode; label: string }>
                ).map((fit) => (
                  <button
                    key={fit.id}
                    type="button"
                    onClick={() => onUpdateSettings({ aspectFitMode: fit.id })}
                    className={`px-2 py-1.5 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                      settings.aspectFitMode === fit.id
                        ? 'bg-white dark:bg-[#23232A] text-[#111114] dark:text-white shadow-sm'
                        : 'text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white'
                    }`}
                  >
                    {fit.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                Fit preserves original proportions across 720p, 1080p, 1440p, 4K UHD, 16:10, and 4:3 screens.
              </p>
            </div>

            <div className="px-5 py-3.5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-[#111114] dark:text-white">
                  Start external output in full screen
                </span>
                <button
                  type="button"
                  aria-pressed={settings.preferFullscreen}
                  onClick={() =>
                    onUpdateSettings({ preferFullscreen: !settings.preferFullscreen })
                  }
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    settings.preferFullscreen
                      ? 'border-[#4D7C0F]/40 dark:border-[#B5E635]/40 bg-[#ECFCCB] dark:bg-[#B5E635]/15 text-[#3F6212] dark:text-[#B5E635]'
                      : 'border-[#E6E6EB] dark:border-[#2A2A32] text-[#6B6B76] dark:text-[#8B8B94]'
                  }`}
                >
                  {settings.preferFullscreen ? 'On' : 'Off'}
                </button>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-[#111114] dark:text-white">
                  Auto-recover if display disconnects
                </span>
                <button
                  type="button"
                  aria-pressed={settings.autoRecoverOnDisconnect}
                  onClick={() =>
                    onUpdateSettings({
                      autoRecoverOnDisconnect: !settings.autoRecoverOnDisconnect,
                    })
                  }
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    settings.autoRecoverOnDisconnect
                      ? 'border-[#4D7C0F]/40 dark:border-[#B5E635]/40 bg-[#ECFCCB] dark:bg-[#B5E635]/15 text-[#3F6212] dark:text-[#B5E635]'
                      : 'border-[#E6E6EB] dark:border-[#2A2A32] text-[#6B6B76] dark:text-[#8B8B94]'
                  }`}
                >
                  {settings.autoRecoverOnDisconnect ? 'On' : 'Off'}
                </button>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    isProjectingStage ? onStopProjection('stage') : onStartProjection('stage')
                  }
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-xs font-medium text-[#111114] dark:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#222228] whitespace-nowrap"
                >
                  <Tv className="w-3.5 h-3.5" />
                  {isProjectingStage ? 'Close Stage' : 'Open Stage'}
                </button>
                <button
                  type="button"
                  onClick={() => onStartProjection('both')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-xs font-medium text-[#111114] dark:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#222228] whitespace-nowrap"
                >
                  <Monitor className="w-3.5 h-3.5" />
                  Place Both
                </button>
              </div>
            </div>
          </div>

          {/* HDMI & External Audio Output Routing */}
          <div className="rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#121216] px-5 py-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
                <h3 className="text-xs font-semibold text-[#111114] dark:text-white">
                  Audio Output (HDMI / System)
                </h3>
              </div>
              <button
                type="button"
                onClick={onRefreshAudio}
                title="Refresh audio devices"
                aria-label="Refresh audio devices"
                className="p-1 rounded-md text-[#6B6B76] hover:text-[#111114] dark:hover:text-white"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            <select
              value={settings.audioOutputDeviceId}
              aria-label="Select audio output device"
              onChange={(e) => onUpdateSettings({ audioOutputDeviceId: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#FAFAFC] dark:bg-[#16161B] text-xs text-[#111114] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#4D7C0F] dark:focus:ring-[#B5E635]"
            >
              {audioDevices.map((dev) => (
                <option key={dev.deviceId} value={dev.deviceId}>
                  {dev.label}
                  {dev.isDisplayAudio ? ' (Display Audio)' : ''}
                </option>
              ))}
            </select>

            <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94] leading-relaxed">
              {sinkSupported
                ? 'Routes video and audio slides to the chosen device and automatically falls back to Windows default if unplugged.'
                : 'This browser uses the Windows default audio device. Switch audio output in Windows Sound Settings for HDMI audio.'}
            </p>
          </div>

          {/* Wireless Display Projection */}
          <div className="rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#121216] px-5 py-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cast className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
                <h3 className="text-xs font-semibold text-[#111114] dark:text-white">
                  Wireless Display Projection
                </h3>
              </div>
              <span className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                {wirelessStatus === 'connected'
                  ? wirelessDeviceLabel || 'Connected'
                  : wirelessStatus === 'connecting'
                    ? 'Connecting...'
                    : wirelessStatus === 'error'
                      ? 'Unavailable'
                      : 'Idle'}
              </span>
            </div>

            <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94] leading-relaxed">
              Supports Miracast and Windows wireless receivers via Windows Cast ({isDesktop ? 'Settings' : 'Win + K'}), plus compatible Cast/AirPlay receivers when exposed by your browser.
            </p>

            {consentPromptOpen && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2.5">
                <p className="text-xs text-[#111114] dark:text-white leading-relaxed">
                  Confirm before casting: only connect to an authorized wireless display so confidential booth notes are never shared.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={confirmWirelessConsent}
                    className="px-3 py-1.5 rounded-md bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-[11px] font-semibold"
                  >
                    Allow &amp; Continue
                  </button>
                  <button
                    type="button"
                    onClick={() => setConsentPromptOpen(null)}
                    className="px-3 py-1.5 rounded-md border border-[#E6E6EB] dark:border-[#2A2A32] text-[11px] font-medium text-[#111114] dark:text-white"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => triggerWirelessAction('windows')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-xs font-medium text-[#111114] dark:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#222228] whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Windows Wireless Cast
              </button>

              {presentationSupported && wirelessStatus !== 'connected' && (
                <button
                  type="button"
                  onClick={() => triggerWirelessAction('browser')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-xs font-medium text-[#111114] dark:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#222228] whitespace-nowrap shrink-0"
                >
                  <Cast className="w-3.5 h-3.5" />
                  Browser Cast
                </button>
              )}

              {wirelessStatus === 'connected' && (
                <button
                  type="button"
                  onClick={onStopWirelessCast}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs font-medium whitespace-nowrap shrink-0"
                >
                  <WifiOff className="w-3.5 h-3.5" />
                  Stop Wireless
                </button>
              )}
            </div>
          </div>

          {(onUploadBackgroundImage || onSetBackgroundMedia) && (
            <div className="rounded-xl border border-[#E6E6EB] dark:border-[#1F1F24] bg-white dark:bg-[#111115] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <ImageIcon className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
                  <h3 className="text-xs font-semibold text-[#111114] dark:text-white truncate">
                    Text Slide Background
                  </h3>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {backgroundMedia && onSetBackgroundMedia && (
                    <button
                      type="button"
                      onClick={() => onSetBackgroundMedia(null)}
                      title="Clear background image"
                      aria-label="Clear background image"
                      className="p-1.5 rounded-md border border-[#E6E6EB] dark:border-[#2A2A32] text-[#6B6B76] dark:text-[#8B8B94] hover:text-rose-600 dark:hover:text-rose-400 hover:bg-[#F7F7FA] dark:hover:bg-[#18181D]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {onUploadBackgroundImage && (
                    <>
                      <input
                        ref={bgUploadInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) onUploadBackgroundImage(file);
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => bgUploadInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-[11px] font-medium text-[#111114] dark:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#222228] whitespace-nowrap"
                      >
                        <Upload className="w-3 h-3" />
                        Upload Image
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-[#6B6B76] dark:text-[#8B8B94] truncate">
                  {backgroundMedia ? backgroundMedia.name : 'None — solid dark backdrop'}
                </span>
                <span className="font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94] shrink-0">
                  Dim {Math.round(backgroundOverlayOpacity * 100)}%
                </span>
              </div>

              {onChangeBackgroundOpacity && (
                <input
                  type="range"
                  min={0}
                  max={0.85}
                  step={0.05}
                  value={backgroundOverlayOpacity}
                  onChange={(e) => onChangeBackgroundOpacity(Number(e.target.value))}
                  aria-label="Background overlay dimming"
                  className="w-full accent-[#4D7C0F] dark:accent-[#B5E635] cursor-pointer"
                />
              )}
              <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                Shown behind scriptures, lyrics, and text slides. Press F1 to temporarily hide or restore.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
