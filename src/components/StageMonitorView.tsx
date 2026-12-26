import { useEffect, useState } from 'react';
import { Clock, Maximize2 } from 'lucide-react';
import type { ActiveProjectionPayload } from '../types';
import { formatDurationClock } from '../utils/audioPcm';
import { subscribeProjectionUpdates } from '../utils/projectionChannel';
import { SplitPane } from './ResizablePanels';
import { MediaProjectionSurface } from './MediaProjectionSurface';

export function StageMonitorView() {
  const [payload, setPayload] = useState<ActiveProjectionPayload | null>(null);
  const [nowClock, setNowClock] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
  );

  useEffect(() => {
    const unsub = subscribeProjectionUpdates(setPayload);
    const id = window.setInterval(() => {
      setNowClock(
        new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      );
    }, 1000);
    return () => {
      unsub();
      window.clearInterval(id);
    };
  }, []);

  const variance = payload?.serviceVarianceSec ?? 0;
  const isBehind = variance < -30;
  const isAhead = variance > 30;
  const varianceLabel = isBehind
    ? `${formatDurationClock(Math.abs(variance))} Behind`
    : isAhead
      ? `${formatDurationClock(variance)} Ahead`
      : 'On Schedule';

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.();
    } else {
      void document.exitFullscreen?.();
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#0A0A0C] text-[#F4F4F6] p-6 md:p-8 flex flex-col gap-6">
      {/* Stage Top Telemetry Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#242429]">
        <div>
          <p className="text-xs text-[#8E8E98]">Stage Confidence Monitor</p>
          <h1 className="text-xl font-semibold text-white">
            {payload?.segmentTitle || 'Waiting for Active Segment'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-4 sm:gap-6">
          <div className="text-right">
            <p className="text-xs text-[#8E8E98]">Segment Remaining</p>
            <p
              className={`text-3xl md:text-4xl font-mono-tabular font-semibold ${
                (payload?.segmentRemainingSec ?? 0) <= 60 ? 'text-amber-400' : 'text-[#A3E635]'
              }`}
            >
              {formatDurationClock(payload?.segmentRemainingSec ?? 0)}
            </p>
          </div>

          <div className="text-right">
            <p className="text-xs text-[#8E8E98]">Service Pacing</p>
            <p
              className={`text-lg font-mono-tabular font-semibold ${
                isBehind ? 'text-rose-400' : isAhead ? 'text-[#A3E635]' : 'text-white'
              }`}
            >
              {varianceLabel}
            </p>
          </div>

          <div className="hidden sm:flex items-center gap-2 text-sm font-mono-tabular text-[#8E8E98]">
            <Clock className="w-4 h-4" />
            <span>{nowClock}</span>
          </div>

          <button
            type="button"
            onClick={toggleFullscreen}
            title="Toggle fullscreen"
            aria-label="Toggle fullscreen"
            className="p-2 rounded-lg border border-[#242429] bg-[#151518] text-white hover:bg-[#1C1C21] transition-colors inline-flex items-center justify-center shrink-0"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Split: Current Slide (Left) + Resizable Next Cue & Notes (Right) */}
      <SplitPane
        storageKey="stage.main.split"
        axis="x"
        defaultRatio={67}
        minFirstPx={320}
        minSecondPx={240}
        collapseBelow="md"
        className="flex-1 min-h-0 items-stretch"
        first={
          <section className="h-full rounded-2xl border border-[#242429] bg-[#151518] p-8 flex flex-col justify-between relative overflow-hidden">
            {!payload?.outputLayers?.clearBackground &&
              payload?.backgroundMedia?.kind === 'image' &&
              !(payload?.monitorPreview ? payload.monitorPreview.slide.mediaRef : payload?.slide?.mediaRef) && (
                <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-black">
                  <MediaProjectionSurface
                    mediaRef={payload.backgroundMedia}
                    mode="monitor"
                    aspectFitMode="cover"
                  />
                  <div
                    className="absolute inset-0 bg-black"
                    style={{ opacity: payload.backgroundOverlayOpacity ?? 0.45 }}
                  />
                </div>
              )}

            <div className="relative z-10 flex items-center justify-between text-xs text-[#8E8E98]">
              <span>
                {payload?.monitorPreview ? (
                  <>
                    Monitor Preview · <span className="text-[#A3E635]">{payload.monitorPreview.title}</span>
                  </>
                ) : (
                  <>
                    Current on Audience Screen · Slide {(payload?.slideIndex ?? 0) + 1} of{' '}
                    {payload?.totalSlides ?? 1}
                  </>
                )}
              </span>
              <span className="inline-flex items-center gap-2 font-medium">
                {payload?.outputLayers?.outputLocked && (
                  <span className="text-amber-400">Output Locked ·</span>
                )}
                {payload?.outputLayers?.clearBackground && (
                  <span className="text-[#A1A1AA]">No BG ·</span>
                )}
                {payload?.outputLayers?.clearSlideText && (
                  <span className="text-[#A1A1AA]">Text Cleared ·</span>
                )}
                {payload?.outputLayers?.audioMuted && (
                  <span className="text-rose-400">Muted ·</span>
                )}
                <span className="uppercase tracking-wide text-[#A3E635]">
                  {payload?.monitorPreview
                    ? 'Preview'
                    : payload?.screenMode === 'live'
                      ? 'Live Output'
                      : payload?.screenMode ?? 'Standby'}
                </span>
              </span>
            </div>

            <div className="relative z-10 my-auto py-4 space-y-4 flex-1 min-h-0 flex flex-col justify-center">
              {(() => {
                const displaySlide = payload?.monitorPreview?.slide ?? payload?.slide ?? null;
                if (displaySlide?.mediaRef) {
                  return (
                    <div className="flex-1 min-h-[200px] w-full flex flex-col gap-2 overflow-hidden">
                      <p className="text-sm font-medium text-[#A3E635] truncate">
                        {displaySlide.mediaRef.name}
                        {displaySlide.mediaRef.kind === 'pdf' && displaySlide.mediaRef.pdfPage
                          ? ` · Page ${displaySlide.mediaRef.pdfPage}${
                              displaySlide.mediaRef.pdfTotalPages
                                ? ` of ${displaySlide.mediaRef.pdfTotalPages}`
                                : ''
                            }`
                          : ''}
                      </p>
                      <div className="flex-1 min-h-0 rounded-xl overflow-hidden bg-black border border-[#242429]">
                        <MediaProjectionSurface
                          mediaRef={displaySlide.mediaRef}
                          mediaSync={payload?.mediaSync}
                          mode="monitor"
                        />
                      </div>
                    </div>
                  );
                }
                if (displaySlide) {
                  return (
                    <>
                      <p className="text-lg font-medium text-[#A3E635] drop-shadow-[0_1px_8px_rgba(0,0,0,0.75)]">
                        {displaySlide.heading}
                      </p>
                      <p className="text-3xl md:text-4xl font-semibold text-white leading-snug whitespace-pre-line drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)]">
                        {displaySlide.body}
                      </p>
                      {displaySlide.footer && (
                        <p className="text-sm text-[#D4D4D8] drop-shadow-[0_1px_6px_rgba(0,0,0,0.75)]">
                          {displaySlide.footer}
                        </p>
                      )}
                    </>
                  );
                }
                return <p className="text-xl text-[#8E8E98]">No slide currently projected.</p>;
              })()}
            </div>
          </section>
        }
        second={
          <aside className="h-full flex flex-col">
            <SplitPane
              storageKey="stage.aside.split"
              axis="y"
              defaultRatio={60}
              minFirstPx={130}
              minSecondPx={120}
              collapseBelow="md"
              className="flex-1 min-h-0"
              first={
                <div className="h-full rounded-2xl border border-[#242429] bg-[#151518] p-6 space-y-3 overflow-y-auto overscroll-contain">
                  <p className="text-xs font-medium text-[#8E8E98]">
                    Next Up {payload?.nextSegmentTitle ? `· ${payload.nextSegmentTitle}` : ''}
                  </p>
                  {payload?.nextSlide ? (
                    <div className="space-y-2">
                      <p className="text-sm font-semibold text-white">{payload.nextSlide.heading}</p>
                      <p className="text-lg text-[#D4D4D8] whitespace-pre-line leading-relaxed">
                        {payload.nextSlide.body}
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm text-[#8E8E98]">End of current segment.</p>
                  )}
                </div>
              }
              second={
                <div className="h-full rounded-2xl border border-[#242429] bg-[#151518] p-6 space-y-2 overflow-y-auto overscroll-contain">
                  <p className="text-xs font-medium text-[#8E8E98]">Booth Director Notes</p>
                  <p className="text-sm text-[#F4F4F6] leading-relaxed">
                    {payload?.stageNotes || 'No special stage cues for this segment.'}
                  </p>
                </div>
              }
            />
          </aside>
        }
      />
    </div>
  );
}
