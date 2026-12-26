import { useEffect } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Monitor,
  Pause,
  Play,
  RefreshCw,
  Settings,
  Square,
  Tv,
  X,
} from 'lucide-react';
import type {
  DisplayErrorCode,
  DisplaySettingsState,
  DisplayTopology,
} from '../types';
import type { DesktopMonitorInfo } from '../utils/desktopBridge';
import { formatConnectorLabel } from '../utils/displayManager';

interface DisplayQuickDrawerProps {
  open: boolean;
  onClose: () => void;
  monitors: DesktopMonitorInfo[];
  topology: DisplayTopology;
  settings: DisplaySettingsState;
  isProjectingAudience: boolean;
  isProjectingStage: boolean;
  isFullscreen: boolean;
  isServiceRunning: boolean;
  isScanning: boolean;
  lastError: { code: DisplayErrorCode; message: string } | null;
  onUpdateSettings: (patch: Partial<DisplaySettingsState>) => void;
  onRefreshDisplays: () => void;
  onStartProjection: (target: 'audience' | 'stage' | 'both') => void;
  onStopProjection: (target: 'audience' | 'stage' | 'both') => void;
  onToggleFullscreen: () => void;
  onPrevSlide: () => void;
  onNextSlide: () => void;
  onTogglePause: () => void;
  onOpenFullSettings: () => void;
}

export function DisplayQuickDrawer({
  open,
  onClose,
  monitors,
  topology,
  settings,
  isProjectingAudience,
  isProjectingStage,
  isFullscreen,
  isServiceRunning,
  isScanning,
  lastError,
  onUpdateSettings,
  onRefreshDisplays,
  onStartProjection,
  onStopProjection,
  onToggleFullscreen,
  onPrevSlide,
  onNextSlide,
  onTogglePause,
  onOpenFullSettings,
}: DisplayQuickDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const externalCount = monitors.filter((m) => !m.isPrimary).length;
  const selectedAudience =
    monitors.find(
      (m) =>
        m.id === settings.selectedAudienceDisplayId ||
        m.name === settings.selectedAudienceDisplayId,
    ) ??
    monitors.find((m) => !m.isPrimary) ??
    monitors[0] ??
    null;

  const topologyLabel =
    topology === 'mirrored'
      ? 'Mirrored'
      : topology === 'extended'
        ? 'Extended Display'
        : 'Single Display';

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="External Display Quick Controls"
    >
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[1px] transition-opacity duration-150"
        onClick={onClose}
      />

      <aside className="relative z-10 w-full max-w-[360px] h-full border-l border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#101014] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E6E6EB] dark:border-[#1F1F24] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Monitor className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
            <h2 className="text-sm font-semibold text-[#111114] dark:text-white truncate">
              External Displays
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close display drawer"
            className="p-1.5 rounded-lg text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C22]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-5">
          {/* Status Summary */}
          <div className="space-y-1">
            <p className="text-xs font-medium text-[#111114] dark:text-white">
              {externalCount > 0
                ? `${externalCount} external display${externalCount === 1 ? '' : 's'} connected`
                : 'No external display detected'}
            </p>
            <p className="text-xs font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94]">
              {topologyLabel}
              {selectedAudience
                ? ` · ${selectedAudience.width}×${selectedAudience.height} · ${formatConnectorLabel(selectedAudience.connectorType)}`
                : ''}
            </p>
          </div>

          {lastError && (
            <div
              role="alert"
              className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 flex items-start gap-2 text-xs text-amber-800 dark:text-amber-200"
            >
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>{lastError.message}</span>
            </div>
          )}

          {/* Display Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="quick-audience-display"
                className="text-xs font-medium text-[#111114] dark:text-white"
              >
                Audience Screen
              </label>
              <button
                type="button"
                onClick={onRefreshDisplays}
                disabled={isScanning}
                title="Detect connected displays"
                aria-label="Detect connected displays"
                className="p-1.5 rounded-md text-[#4D7C0F] dark:text-[#B5E635] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C22] disabled:opacity-50 inline-flex items-center justify-center shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
              </button>
            </div>
            <select
              id="quick-audience-display"
              value={selectedAudience?.id ?? ''}
              onChange={(e) =>
                onUpdateSettings({ selectedAudienceDisplayId: e.target.value || null })
              }
              className="w-full h-9 px-3 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#FAFAFC] dark:bg-[#16161B] text-xs text-[#111114] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#4D7C0F] dark:focus:ring-[#B5E635]"
            >
              {monitors.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.index + 1}. {m.friendlyName} ({m.width}×{m.height} · {formatConnectorLabel(m.connectorType)})
                </option>
              ))}
            </select>
          </div>

          {/* Projection Actions */}
          <div className="space-y-2">
            {isProjectingAudience ? (
              <button
                type="button"
                onClick={() => onStopProjection('audience')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs font-semibold hover:bg-rose-500/20 transition-colors"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop Projection
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onStartProjection('audience')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold hover:opacity-90 transition-opacity"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Start Projection
              </button>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onToggleFullscreen}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-xs font-medium text-[#111114] dark:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#222228] whitespace-nowrap"
              >
                {isFullscreen ? (
                  <>
                    <Minimize2 className="w-3.5 h-3.5" />
                    Exit Full
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3.5 h-3.5" />
                    Full Screen
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  isProjectingStage ? onStopProjection('stage') : onStartProjection('stage')
                }
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-xs font-medium text-[#111114] dark:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#222228] whitespace-nowrap"
              >
                <Tv className="w-3.5 h-3.5" />
                {isProjectingStage ? 'Stop Stage' : 'Open Stage'}
              </button>
            </div>
          </div>

          {/* Live Presentation Controls */}
          <div className="pt-4 border-t border-[#E6E6EB] dark:border-[#1F1F24] space-y-2.5">
            <p className="text-xs font-medium text-[#111114] dark:text-white">
              Presentation Controls
            </p>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={onPrevSlide}
                title="Previous slide"
                aria-label="Previous slide"
                className="inline-flex items-center justify-center p-2.5 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-[#111114] dark:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#222228]"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onTogglePause}
                title={isServiceRunning ? 'Pause service timer' : 'Resume service timer'}
                aria-label={isServiceRunning ? 'Pause service timer' : 'Resume service timer'}
                className="inline-flex items-center justify-center p-2.5 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-[#111114] dark:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#222228]"
              >
                {isServiceRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onNextSlide}
                title="Next slide"
                aria-label="Next slide"
                className="inline-flex items-center justify-center p-2.5 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-[#111114] dark:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#222228]"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="p-4 border-t border-[#E6E6EB] dark:border-[#1F1F24] shrink-0">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenFullSettings();
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-xs font-medium text-[#111114] dark:text-white hover:bg-[#EFEFF4] dark:hover:bg-[#222228] transition-colors"
          >
            <Settings className="w-3.5 h-3.5" />
            Display Settings
          </button>
        </div>
      </aside>
    </div>
  );
}
