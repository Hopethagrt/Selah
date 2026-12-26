import { useEffect, useRef, useState } from 'react';
import { FileText, Music2 } from 'lucide-react';
import type { DisplayAspectFitMode, MediaPlaybackSync, MediaSlideRef } from '../types';
import { getMediaRecord } from '../utils/mediaStore';
import { applyMediaAudioSink, getAspectFitObjectClass } from '../utils/displayManager';
import { PdfCanvasRenderer } from './PdfCanvasRenderer';

interface MediaProjectionSurfaceProps {
  mediaRef: MediaSlideRef;
  mediaSync?: MediaPlaybackSync;
  mode?: 'audience' | 'monitor' | 'thumbnail';
  aspectFitMode?: DisplayAspectFitMode;
  audioOutputDeviceId?: string;
  className?: string;
}

export function MediaProjectionSurface({
  mediaRef,
  mediaSync,
  mode = 'audience',
  aspectFitMode = 'contain',
  audioOutputDeviceId,
  className = '',
}: MediaProjectionSurfaceProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const objectFitClass = getAspectFitObjectClass(aspectFitMode);

  useEffect(() => {
    if (mediaRef.kind === 'pdf') {
      setObjectUrl(null);
      setMissing(false);
      return;
    }

    if (mediaRef.streamUrl) {
      setObjectUrl(mediaRef.streamUrl);
      setMissing(false);
      return;
    }

    let cancelled = false;
    let activeUrl: string | null = null;
    setMissing(false);

    const load = async () => {
      try {
        const rec = await getMediaRecord(mediaRef.id);
        if (cancelled) return;
        if (!rec) {
          setObjectUrl(null);
          setMissing(true);
          return;
        }
        activeUrl = URL.createObjectURL(rec.blob);
        setObjectUrl(activeUrl);
      } catch {
        if (!cancelled) {
          setObjectUrl(null);
          setMissing(true);
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
      if (activeUrl) {
        URL.revokeObjectURL(activeUrl);
      }
    };
  }, [mediaRef.id, mediaRef.kind, mediaRef.streamUrl]);

  // Apply selected HDMI / system audio output sink on Audience media elements
  useEffect(() => {
    if (mode !== 'audience') return;
    const el = mediaRef.kind === 'video' ? videoRef.current : mediaRef.kind === 'audio' ? audioRef.current : null;
    if (!el) return;
    void applyMediaAudioSink(el, audioOutputDeviceId);
  }, [audioOutputDeviceId, mediaRef.kind, mode, objectUrl]);

  // Apply live playback sync from booth preview modal on the Audience video element
  useEffect(() => {
    const video = videoRef.current;
    if (!video || mediaRef.kind !== 'video') return;

    const isAudience = mode === 'audience';
    const syncMatches = mediaSync && mediaSync.mediaId === mediaRef.id;

    video.loop = syncMatches ? mediaSync.loop : true;
    video.muted = isAudience ? (syncMatches ? mediaSync.muted : false) : true;

    if (syncMatches && typeof mediaSync.seekSec === 'number' && Number.isFinite(mediaSync.seekSec)) {
      if (Math.abs(video.currentTime - mediaSync.seekSec) > 0.75) {
        try {
          video.currentTime = mediaSync.seekSec;
        } catch {
          // Ignore seek before metadata ready
        }
      }
    }

    if (isAudience) {
      if (!syncMatches || mediaSync.playing) {
        const p = video.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            // Browser autoplay policy fallback: retry muted
            video.muted = true;
            void video.play().catch(() => {});
          });
        }
      } else {
        video.pause();
      }
    } else {
      void video.play().catch(() => {});
    }
  }, [mediaRef.id, mediaRef.kind, mediaSync, mode, objectUrl]);

  if (mediaRef.kind === 'pdf') {
    return (
      <div className={`w-full h-full flex items-center justify-center ${className}`}>
        <PdfCanvasRenderer
          mediaId={mediaRef.id}
          streamUrl={mediaRef.streamUrl}
          pageNumber={mediaRef.pdfPage ?? 1}
          fallbackLabel={`${mediaRef.name} page ${mediaRef.pdfPage ?? 1}`}
        />
      </div>
    );
  }

  if (missing) {
    return (
      <div className={`w-full h-full flex flex-col items-center justify-center gap-2 text-center p-4 ${className}`}>
        <FileText className="w-6 h-6 text-[#8B8B94]" />
        <p className="text-xs text-[#A1A1AA]">
          “{mediaRef.name}” was removed from local offline storage.
        </p>
      </div>
    );
  }

  if (mediaRef.kind === 'image' && objectUrl) {
    return (
      <div className={`w-full h-full flex items-center justify-center overflow-hidden ${className}`}>
        <img
          src={objectUrl}
          alt={mediaRef.name}
          className={`max-w-full max-h-full w-full h-full ${objectFitClass}`}
        />
      </div>
    );
  }

  if (mediaRef.kind === 'video' && objectUrl) {
    return (
      <div className={`w-full h-full flex items-center justify-center overflow-hidden bg-black ${className}`}>
        <video
          ref={videoRef}
          src={objectUrl}
          playsInline
          autoPlay
          loop={mediaSync?.mediaId === mediaRef.id ? mediaSync.loop : true}
          muted={mode !== 'audience' ? true : (mediaSync?.mediaId === mediaRef.id ? mediaSync.muted : false)}
          className={`max-w-full max-h-full w-full h-full ${objectFitClass}`}
        />
      </div>
    );
  }

  if (mediaRef.kind === 'audio') {
    return (
      <div className={`w-full h-full flex flex-col items-center justify-center gap-2 text-center p-4 ${className}`}>
        <div className="w-10 h-10 rounded-xl border border-white/15 bg-white/5 flex items-center justify-center">
          <Music2 className="w-5 h-5 text-[#B5E635]" />
        </div>
        <p className="text-sm font-semibold text-white truncate max-w-full">{mediaRef.name}</p>
        {mode === 'audience' && objectUrl && (
          <audio ref={audioRef} src={objectUrl} controls autoPlay className="max-w-sm w-full mt-2" />
        )}
      </div>
    );
  }

  return (
    <div className={`w-full h-full flex flex-col items-center justify-center gap-1.5 text-center p-4 ${className}`}>
      <FileText className="w-6 h-6 text-[#B5E635]" />
      <p className="text-xs font-medium text-white truncate max-w-full">{mediaRef.name}</p>
    </div>
  );
}
