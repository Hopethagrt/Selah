import React, { useEffect, useRef, useState } from 'react';
import {
  Clock,
  Download,
  Film,
  Layers,
  X,
} from 'lucide-react';

interface TrailerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SCENE_MARKERS = [
  { name: 'Hook', timeSec: 0, label: '00:00 · The Hook' },
  { name: 'Auto-Cue', timeSec: 3.2, label: '03:06 · AI Auto-Cue' },
  { name: 'Translation', timeSec: 7.4, label: '07:12 · Live Translation' },
  { name: 'Command Booth', timeSec: 11.6, label: '11:18 · Dual Screen Sync' },
  { name: 'Outro', timeSec: 15.8, label: '15:24 · Outro & CTA' },
];

export const TrailerModal: React.FC<TrailerModalProps> = ({
  isOpen,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [activeMarker, setActiveMarker] = useState<number>(0);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const seekToScene = (timeSec: number, idx: number) => {
    setActiveMarker(idx);
    const video = videoRef.current;
    if (video) {
      video.currentTime = timeSec;
      void video.play().catch(() => {});
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="SelahCue Official Software Trailer"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 md:p-8 bg-black/85 backdrop-blur-xl animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-5xl rounded-2xl border border-white/10 bg-[#0C0C10] shadow-2xl overflow-hidden flex flex-col max-h-[95vh]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.08] bg-[#111116]/80">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#B5E635]/15 border border-[#B5E635]/30 flex items-center justify-center text-[#B5E635]">
              <Film className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white tracking-tight">
                SelahCue — Official Software Trailer
              </h3>
              <p className="text-xs text-[#8B8B94]">
                Hardware-accelerated 1080p HD preview · 30FPS
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="/trailer.mp4"
              download="SelahCue-Official-Trailer.mp4"
              className="px-3 py-1.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              title="Download Master MP4"
            >
              <Download className="w-3.5 h-3.5 text-[#B5E635]" />
              <span className="hidden sm:inline">Download MP4</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-[#8B8B94] hover:text-white flex items-center justify-center transition-colors"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative bg-black flex items-center justify-center overflow-hidden">
          <div className="w-full aspect-video max-h-[64vh] flex items-center justify-center bg-[#09090C]">
            <video
              ref={videoRef}
              src="/trailer.mp4"
              controls
              autoPlay
              loop
              playsInline
              preload="metadata"
              onTimeUpdate={(e) => {
                const t = e.currentTarget.currentTime;
                let found = 0;
                for (let i = 0; i < SCENE_MARKERS.length; i++) {
                  if (t >= SCENE_MARKERS[i].timeSec) found = i;
                }
                setActiveMarker(found);
              }}
              className="w-full h-full max-h-[64vh] object-contain bg-[#09090C]"
            />
          </div>
        </div>

        <div className="px-5 py-3 border-t border-white/[0.08] bg-[#111116] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-mono text-[#8B8B94] mr-1 hidden md:inline">
              SCENES:
            </span>
            {SCENE_MARKERS.map((marker, idx) => (
              <button
                key={marker.name}
                type="button"
                onClick={() => seekToScene(marker.timeSec, idx)}
                className={`px-2.5 py-1 rounded-md text-xs font-mono transition-all whitespace-nowrap shrink-0 ${
                  activeMarker === idx
                    ? 'bg-[#B5E635] text-[#09090C] font-bold shadow-sm'
                    : 'bg-white/5 hover:bg-white/10 text-[#A1A1AA] hover:text-white border border-white/5'
                }`}
              >
                {marker.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-[11px] font-mono text-[#6B6B76] ml-auto">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3 text-[#B5E635]" />
              20.0s
            </span>
            <span>·</span>
            <span>1920×1080 (16:9)</span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              <Layers className="w-3 h-3 text-[#38BDF8]" />
              5-Layer Composite
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
