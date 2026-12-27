import { useCallback, useEffect, useState } from 'react';
import { Maximize2, Minimize2, Radio } from 'lucide-react';
import type { ActiveProjectionPayload } from '../types';
import {
  publishAudienceCommand,
  subscribeProjectionUpdates,
} from '../utils/projectionChannel';
import { MediaProjectionSurface } from './MediaProjectionSurface';
import { APP_VERSION } from '../version';

export function AudienceView() {
  const [payload, setPayload] = useState<ActiveProjectionPayload | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    return subscribeProjectionUpdates(setPayload);
  }, []);

  useEffect(() => {
    const syncFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', syncFs);
    return () => document.removeEventListener('fullscreenchange', syncFs);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.();
    } else {
      void document.exitFullscreen?.();
    }
  }, []);

  // Keyboard navigation inside the dedicated Audience projection window
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        publishAudienceCommand('next-slide');
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        publishAudienceCommand('prev-slide');
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === 'Escape' && document.fullscreenElement) {
        void document.exitFullscreen?.();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [toggleFullscreen]);

  const screenMode = payload?.screenMode ?? 'live';
  const layers = payload?.outputLayers;
  const clearBg = Boolean(layers?.clearBackground);
  const clearText = Boolean(layers?.clearSlideText);
  const clearOverlays = Boolean(layers?.clearOverlays);
  const aspectFitMode = payload?.aspectFitMode ?? 'contain';
  const audioOutputDeviceId = payload?.audioOutputDeviceId;
  const effectiveMediaSync = payload?.mediaSync
    ? {
        ...payload.mediaSync,
        muted: Boolean(payload.mediaSync.muted || layers?.audioMuted),
      }
    : undefined;
  const slide = payload?.slide;
  const hasVisualMedia =
    !clearBg &&
    screenMode === 'live' &&
    slide?.mediaRef &&
    (slide.mediaRef.kind === 'image' ||
      slide.mediaRef.kind === 'video' ||
      slide.mediaRef.kind === 'pdf');
  const bgMedia =
    !clearBg &&
    screenMode !== 'black' &&
    !hasVisualMedia &&
    payload?.backgroundMedia?.kind === 'image'
      ? payload.backgroundMedia
      : null;
  const bgOverlayOpacity =
    typeof payload?.backgroundOverlayOpacity === 'number'
      ? Math.max(0, Math.min(0.85, payload.backgroundOverlayOpacity))
      : 0.45;

  return (
    <div
      style={{ backgroundColor: screenMode === 'black' || clearBg ? '#000000' : '#09090B' }}
      className={`min-h-screen w-full text-[#F4F4F6] relative overflow-hidden flex flex-col justify-between select-none ${
        screenMode === 'black' || clearBg ? 'bg-black' : 'bg-[#09090B]'
      }`}
    >
      {/* Full-bleed projected visual media (Image / Video / PDF Canvas) */}
      {hasVisualMedia && slide?.mediaRef && (
        <div className="absolute inset-0 z-0 flex items-center justify-center bg-black">
          <MediaProjectionSurface
            mediaRef={slide.mediaRef}
            mediaSync={effectiveMediaSync}
            mode="audience"
            aspectFitMode={aspectFitMode}
            audioOutputDeviceId={audioOutputDeviceId}
          />
        </div>
      )}

      {/* Persistent image background rendered behind displayed text slides */}
      {bgMedia && (
        <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-black">
          <MediaProjectionSurface
            mediaRef={bgMedia}
            mode="audience"
            aspectFitMode="cover"
          />
          <div
            className="absolute inset-0 bg-black transition-opacity duration-200"
            style={{ opacity: bgOverlayOpacity }}
          />
        </div>
      )}

      {/* Subtle sanctuary atmospheric backdrop */}
      {screenMode !== 'black' && !clearBg && !hasVisualMedia && !bgMedia && (
        <div
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            background:
              'radial-gradient(circle at 50% 35%, rgba(163, 230, 53, 0.08), rgba(15, 23, 42, 0.25) 45%, #09090B 80%)',
          }}
        />
      )}

      {/* Subtle corner controls visible on hover */}
      <div
        className={`relative z-20 flex items-center justify-between px-8 pt-6 transition-opacity duration-200 ${
          screenMode === 'black' || hasVisualMedia || bgMedia
            ? 'opacity-0 hover:opacity-100'
            : 'opacity-20 hover:opacity-100'
        }`}
      >
        <span className="text-xs font-medium tracking-wide text-[#8E8E98]">
          SelahCue Audience Output · v{APP_VERSION}
        </span>
        <button
          type="button"
          onClick={toggleFullscreen}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-white/10 bg-white/5 text-xs font-medium text-[#F4F4F6] hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
        >
          {isFullscreen ? (
            <>
              <Minimize2 className="w-3.5 h-3.5" />
              Exit Fullscreen
            </>
          ) : (
            <>
              <Maximize2 className="w-3.5 h-3.5" />
              Fullscreen
            </>
          )}
        </button>
      </div>

      {/* Main Projection Stage */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-12 py-10">
        {screenMode === 'black' ? (
          <div className="flex-1 self-stretch w-full" aria-label="Screen blacked out" />
        ) : screenMode === 'logo' ? (
          <div className="text-center space-y-4 transition-opacity duration-300">
            <div className="w-16 h-16 mx-auto rounded-2xl border border-white/15 bg-white/5 backdrop-blur-sm flex items-center justify-center">
              <Radio className="w-8 h-8 text-[#A3E635]" />
            </div>
            <h1 className="text-4xl md:text-5xl font-semibold tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.65)]">
              {payload?.serviceTitle || 'Sunday Morning Gathering'}
            </h1>
            <p className="text-lg text-[#D4D4D8] drop-shadow-[0_1px_8px_rgba(0,0,0,0.65)]">
              Welcome to Worship
            </p>
          </div>
        ) : screenMode === 'clear' || clearText || !slide ? (
          <div className="text-center text-[#8E8E98] text-sm">
            {!payload ? 'Waiting for live cue from SelahCue booth...' : ''}
          </div>
        ) : hasVisualMedia ? (
          <div className="flex-1 self-stretch w-full" aria-label={slide.mediaRef?.name} />
        ) : slide.mediaRef ? (
          <div className="max-w-3xl w-full flex items-center justify-center">
            <MediaProjectionSurface
              mediaRef={slide.mediaRef}
              mediaSync={effectiveMediaSync}
              mode="audience"
              aspectFitMode={aspectFitMode}
              audioOutputDeviceId={audioOutputDeviceId}
            />
          </div>
        ) : (
          <div
            key={`${payload?.segmentId}-${slide.id}`}
            className="max-w-5xl w-full text-center space-y-8 animate-[fadeIn_200ms_ease-out]"
          >
            {slide.heading && (
              <p
                className={`text-xl md:text-2xl font-medium text-[#A3E635] tracking-tight ${
                  bgMedia ? 'drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]' : ''
                }`}
              >
                {slide.heading}
              </p>
            )}
            <h1
              className={`text-4xl sm:text-5xl md:text-6xl font-semibold leading-[1.22] tracking-tight text-white whitespace-pre-line text-balance ${
                bgMedia ? 'drop-shadow-[0_3px_18px_rgba(0,0,0,0.85)]' : ''
              }`}
            >
              {slide.body}
            </h1>
            {slide.footer && (
              <p
                className={`text-base md:text-lg text-[#E4E4E7] font-normal ${
                  bgMedia ? 'drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]' : 'text-[#A1A1AA]'
                }`}
              >
                {slide.footer}
              </p>
            )}
          </div>
        )}
      </main>

      {/* Optional Live Translated Captions Footer */}
      <footer className="relative z-20 px-10 pb-8 min-h-[84px] flex items-end justify-center">
        {!clearOverlays &&
          payload?.showTranslatedCaptions &&
          (payload.translatedCaption || payload.sourceCaption) &&
          screenMode !== 'black' && (
            <div className="max-w-4xl w-full rounded-2xl bg-black/75 backdrop-blur-md border border-white/10 px-6 py-4 text-center space-y-1">
              {payload.translatedCaption && (
                <p className="text-xl md:text-2xl font-medium text-white leading-snug">
                  {payload.translatedCaption}
                </p>
              )}
              {payload.sourceCaption && (
                <p className="text-xs md:text-sm text-[#A1A1AA]">{payload.sourceCaption}</p>
              )}
            </div>
          )}
      </footer>
    </div>
  );
}
