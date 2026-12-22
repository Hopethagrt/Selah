import { useEffect, useState, type ChangeEvent } from 'react';
import { FileAudio, Play, Plus, Upload, X } from 'lucide-react';
import type { SlideItem } from '../types';
import { SplitPane } from './ResizablePanels';

interface Props {
  open: boolean;
  onClose: () => void;
  onAddSlidesToService: (title: string, type: 'scripture' | 'sermon', slides: SlideItem[]) => void;
  onProjectSlide: (slide: SlideItem, title: string) => void;
}

export function AudioUploadModal({
  open,
  onClose,
  onAddSlidesToService,
  onProjectSlide,
}: Props) {
  const [fileName, setFileName] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState('');
  const [extractedSlides, setExtractedSlides] = useState<SlideItem[]>([]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      setError('Please select an audio file under 15 MB.');
      return;
    }

    setFileName(file.name);
    setError(null);
    setLoading(true);
    setTranscript('');
    setExtractedSlides([]);

    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result ?? '');
          const commaIdx = result.indexOf(',');
          resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
        };
        reader.onerror = () => reject(new Error('Failed to read audio file.'));
        reader.readAsDataURL(file);
      });

      const res = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: base64,
          mimeType: file.type || 'audio/mp3',
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Audio transcription failed.');
      }

      setTranscript(data.transcript ?? '');
      setExtractedSlides(data.extractedSlides ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to transcribe audio.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Transcribe Sermon or Rehearsal Audio"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
    >
      <div className="w-full max-w-2xl rounded-xl border border-[#E6E6EB] dark:border-[#1F1F24] bg-white dark:bg-[#131316] shadow-2xl overflow-hidden flex flex-col max-h-[85vh] animate-scale-in">
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-4 border-b border-[#E6E6EB] dark:border-[#1F1F24]">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[#111114] dark:text-[#F4F4F6]">
              Transcribe Sermon or Rehearsal Audio
            </h2>
            <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
              Upload a recording to generate a full transcript and extract ready-to-project slides
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close audio upload"
            className="p-2 rounded-lg text-[#6B6B76] hover:text-[#111114] dark:text-[#8B8B94] dark:hover:text-white hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto overscroll-contain space-y-5">
          <label className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#D4D4DD] dark:border-[#2C2C34] bg-[#F7F7FA] dark:bg-[#0F0F12] py-8 px-4 cursor-pointer hover:border-[#141417] dark:hover:border-[#B5E635] transition-colors text-center">
            <div className="w-9 h-9 rounded-lg bg-white dark:bg-[#1B1B20] border border-[#E6E6EB] dark:border-[#26262C] flex items-center justify-center">
              <Upload className="w-4 h-4 text-[#6B6B76] dark:text-[#8B8B94]" />
            </div>
            <span className="text-sm font-medium text-[#111114] dark:text-[#F4F4F6] max-w-full truncate px-2">
              {fileName || 'Choose an audio file (.mp3, .wav, .m4a, .webm)'}
            </span>
            <span className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
              Maximum size 15 MB
            </span>
            <input
              type="file"
              accept="audio/*"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          {error && (
            <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300">
              {error}
            </div>
          )}

          {loading && (
            <div className="p-4 rounded-xl border border-[#E6E6EB] dark:border-[#1F1F24] bg-[#F7F7FA] dark:bg-[#0F0F12] flex items-center gap-3 text-sm text-[#6B6B76] dark:text-[#8B8B94]">
              <FileAudio className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635]" />
              <span>Transcribing audio and extracting Scripture & slide cues...</span>
            </div>
          )}

          {transcript && extractedSlides.length > 0 ? (
            <SplitPane
              storageKey="audio.modal.split"
              axis="y"
              defaultRatio={42}
              minFirstPx={95}
              minSecondPx={125}
              collapseBelow="never"
              className="h-[380px]"
              first={
                <div className="h-full flex flex-col gap-2">
                  <h3 className="text-xs font-semibold text-[#6B6B76] dark:text-[#8B8B94] shrink-0">
                    Transcript
                  </h3>
                  <div className="flex-1 min-h-0 p-4 rounded-xl border border-[#E6E6EB] dark:border-[#1F1F24] bg-[#F7F7FA] dark:bg-[#0F0F12] text-sm text-[#111114] dark:text-[#F4F4F6] leading-relaxed overflow-y-auto whitespace-pre-wrap">
                    {transcript}
                  </div>
                </div>
              }
              second={
                <div className="h-full flex flex-col gap-3">
                  <div className="flex items-center justify-between shrink-0">
                    <h3 className="text-xs font-semibold text-[#6B6B76] dark:text-[#8B8B94]">
                      Extracted Slides ({extractedSlides.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        onAddSlidesToService(
                          fileName ? `Audio Notes · ${fileName}` : 'Transcribed Sermon Slides',
                          'sermon',
                          extractedSlides,
                        );
                        onClose();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add All to Service
                    </button>
                  </div>

                  <div className="flex-1 min-h-0 space-y-2 overflow-y-auto overscroll-contain pr-0.5">
                    {extractedSlides.map((slide, idx) => (
                      <div
                        key={slide.id || idx}
                        className="p-3.5 rounded-xl border border-[#E6E6EB] dark:border-[#1F1F24] bg-[#F7F7FA] dark:bg-[#0F0F12] flex items-start justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <p className="text-xs font-medium text-[#4D7C0F] dark:text-[#B5E635]">
                            {slide.heading}
                          </p>
                          <p className="text-sm text-[#111114] dark:text-[#F4F4F6] whitespace-pre-line">
                            {slide.body}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onProjectSlide(slide, slide.heading || 'Transcribed Cue');
                            onClose();
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] hover:bg-white dark:hover:bg-[#1C1C21] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <Play className="w-3 h-3" />
                          Project
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              }
            />
          ) : (
            <>
              {transcript && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#6B6B76] dark:text-[#8B8B94]">
                    Transcript
                  </h3>
                  <div className="p-4 rounded-xl border border-[#E6E6EB] dark:border-[#1F1F24] bg-[#F7F7FA] dark:bg-[#0F0F12] text-sm text-[#111114] dark:text-[#F4F4F6] leading-relaxed max-h-44 overflow-y-auto whitespace-pre-wrap">
                    {transcript}
                  </div>
                </div>
              )}

              {extractedSlides.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-[#6B6B76] dark:text-[#8B8B94]">
                      Extracted Slides ({extractedSlides.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        onAddSlidesToService(
                          fileName ? `Audio Notes · ${fileName}` : 'Transcribed Sermon Slides',
                          'sermon',
                          extractedSlides,
                        );
                        onClose();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add All to Service
                    </button>
                  </div>

                  <div className="space-y-2">
                    {extractedSlides.map((slide, idx) => (
                      <div
                        key={slide.id || idx}
                        className="p-3.5 rounded-xl border border-[#E6E6EB] dark:border-[#1F1F24] bg-[#F7F7FA] dark:bg-[#0F0F12] flex items-start justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <p className="text-xs font-medium text-[#4D7C0F] dark:text-[#B5E635]">
                            {slide.heading}
                          </p>
                          <p className="text-sm text-[#111114] dark:text-[#F4F4F6] whitespace-pre-line">
                            {slide.body}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onProjectSlide(slide, slide.heading || 'Transcribed Cue');
                            onClose();
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] hover:bg-white dark:hover:bg-[#1C1C21] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <Play className="w-3 h-3" />
                          Project
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
