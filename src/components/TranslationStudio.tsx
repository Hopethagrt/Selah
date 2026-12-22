import { ExternalLink, Languages, Mic, MicOff, Upload, Volume2, VolumeX } from 'lucide-react';
import { ResizableHeightBox, SplitPane } from './ResizablePanels';

export const TRANSLATION_LANGUAGES = [
  { code: 'es', label: 'Spanish (Español)' },
  { code: 'en', label: 'English' },
  { code: 'pt', label: 'Portuguese (Português)' },
  { code: 'fr', label: 'French (Français)' },
  { code: 'ko', label: 'Korean (한국어)' },
  { code: 'de', label: 'German (Deutsch)' },
  { code: 'zh', label: 'Mandarin Chinese (中文)' },
  { code: 'ja', label: 'Japanese (日本語)' },
];

export const TRANSLATION_VOICES = [
  { id: '', label: 'Mirror Speaker Voice (Default)' },
  { id: 'Kore', label: 'Kore · Warm & Clear' },
  { id: 'Zephyr', label: 'Zephyr · Calm & Natural' },
  { id: 'Puck', label: 'Puck · Bright & Energetic' },
  { id: 'Charon', label: 'Charon · Deep & Steady' },
  { id: 'Fenrir', label: 'Fenrir · Rich Baritone' },
];

interface Props {
  isTranslating: boolean;
  connecting: boolean;
  targetLang: string;
  onChangeTargetLang: (lang: string) => void;
  voice: string;
  onChangeVoice: (voice: string) => void;
  playAudio: boolean;
  onTogglePlayAudio: () => void;
  mirrorCaptions: boolean;
  onToggleMirrorCaptions: () => void;
  onToggleTranslate: () => void;
  onStreamAudioFile: (file: File) => void;
  translationPairs: Array<{ id: string; source: string; translated: string; timestamp: string }>;
  error: string | null;
}

export function TranslationStudio({
  isTranslating,
  connecting,
  targetLang,
  onChangeTargetLang,
  voice,
  onChangeVoice,
  playAudio,
  onTogglePlayAudio,
  mirrorCaptions,
  onToggleMirrorCaptions,
  onToggleTranslate,
  onStreamAudioFile,
  translationPairs,
  error,
}: Props) {
  const selectedLangLabel =
    TRANSLATION_LANGUAGES.find((l) => l.code === targetLang)?.label ?? targetLang;

  return (
    <div className="space-y-4">
      <div className="glow-outline-card rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl overflow-hidden">
        <div className="glow-outline-border" aria-hidden="true" />
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 border-b border-[#E6E6EB] dark:border-[#1F1F24]">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-[#111114] dark:text-[#F4F4F6]">
              Live Speech-to-Speech Translation
            </h2>
            <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
              Real-time pulpit interpretation to {selectedLangLabel} with live sanctuary captions
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onTogglePlayAudio}
              className="px-3 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1F1F24] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              {playAudio ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              {playAudio ? 'Audio Output On' : 'Audio Muted'}
            </button>

            <button
              type="button"
              onClick={onToggleMirrorCaptions}
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mirrorCaptions
                  ? 'border-[#4D7C0F]/30 dark:border-[#B5E635]/30 bg-[#ECFCCB] dark:bg-[#B5E635]/10 text-[#3F6212] dark:text-[#B5E635]'
                  : 'border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-[#6B6B76] dark:text-[#8B8B94]'
              }`}
            >
              {mirrorCaptions ? 'Audience Captions On' : 'Captions Booth-Only'}
            </button>

            <button
              type="button"
              onClick={onToggleTranslate}
              disabled={connecting}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-opacity whitespace-nowrap shrink-0 ${
                isTranslating
                  ? 'bg-rose-500 text-white'
                  : 'bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D]'
              }`}
            >
              {isTranslating ? (
                <>
                  <MicOff className="w-3.5 h-3.5" />
                  Stop Translation
                </>
              ) : (
                <>
                  <Mic className="w-3.5 h-3.5" />
                  {connecting ? 'Connecting...' : 'Start Live Translation'}
                </>
              )}
            </button>
          </div>
        </div>

        <SplitPane
          storageKey="translate.selectors.split"
          axis="x"
          defaultRatio={50}
          minFirstPx={180}
          minSecondPx={180}
          collapseBelow="md"
          showLine
          className="border-t border-[#E6E6EB] dark:border-[#1F1F24]"
          first={
            <label className="p-5 space-y-2 block h-full">
              <span className="text-xs font-medium text-[#6B6B76] dark:text-[#8B8B94] block">
                Target Congregation Language
              </span>
              <select
                value={targetLang}
                onChange={(e) => onChangeTargetLang(e.target.value)}
                disabled={isTranslating}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-sm text-[#111114] dark:text-[#F4F4F6] disabled:opacity-60 focus:outline-none"
              >
                {TRANSLATION_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </label>
          }
          second={
            <label className="p-5 space-y-2 block h-full border-t md:border-t-0 border-[#E6E6EB] dark:border-[#1F1F24]">
              <span className="text-xs font-medium text-[#6B6B76] dark:text-[#8B8B94] block">
                Interpreter Voice Persona
              </span>
              <select
                value={voice}
                onChange={(e) => onChangeVoice(e.target.value)}
                disabled={isTranslating}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-sm text-[#111114] dark:text-[#F4F4F6] disabled:opacity-60 focus:outline-none"
              >
                {TRANSLATION_VOICES.map((v) => (
                  <option key={v.id || 'mirror'} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
          }
        />

        {error && (
          <div className="mx-5 mb-5 p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 space-y-3">
            <p className="text-xs text-rose-600 dark:text-rose-300 leading-relaxed">{error}</p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onToggleTranslate}
                className="px-3 py-1.5 rounded-lg bg-[#141417] dark:bg-white text-white dark:text-[#0B0B0D] text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Retry Microphone
              </button>
              <a
                href="/"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#131316] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                Open in New Tab
                <ExternalLink className="w-3 h-3" />
              </a>
              <label className="px-3 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#131316] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] whitespace-nowrap shrink-0">
                <Upload className="w-3.5 h-3.5" />
                Stream Audio Clip
                <input
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) onStreamAudioFile(file);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Live Bilingual Transcript Feed */}
      <ResizableHeightBox
        storageKey="translate.stream.height"
        defaultHeightPx={380}
        minHeightPx={210}
        maxHeightPx={760}
      >
        <div className="glow-outline-card h-full rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl p-5 flex flex-col gap-4 overflow-hidden">
          <div className="glow-outline-border" aria-hidden="true" />
          <div className="flex items-center justify-between shrink-0">
            <h3 className="text-sm font-semibold text-[#111114] dark:text-[#F4F4F6]">
              Live Bilingual Caption Stream
            </h3>
            <span className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
              {isTranslating ? 'Streaming live audio' : 'Standby'}
            </span>
          </div>

          {translationPairs.length === 0 ? (
            <div className="flex-1 min-h-0 rounded-xl border border-[#E6E6EB] dark:border-[#1E1E22] bg-[#F7F7FA] dark:bg-[#0F0F12] py-12 px-4 text-center flex flex-col items-center justify-center space-y-2.5">
              <div className="w-9 h-9 mx-auto rounded-lg bg-white dark:bg-[#1B1B20] border border-[#E6E6EB] dark:border-[#26262C] flex items-center justify-center">
                <Languages className="w-4 h-4 text-[#6B6B76] dark:text-[#8B8B94]" />
              </div>
              <p className="text-xs font-medium text-[#111114] dark:text-[#F4F4F6]">
                No live translation captions yet
              </p>
              <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] max-w-md mx-auto">
                Start Live Translation and speak into your microphone to hear real-time translated audio and stream bilingual captions to the Audience display.
              </p>
            </div>
          ) : (
            <div className="flex-1 min-h-0 space-y-2.5 overflow-y-auto overscroll-contain pr-1">
              {translationPairs.map((pair) => (
                <div
                  key={pair.id}
                  className="p-4 rounded-xl border border-[#E6E6EB] dark:border-[#1E1E22] bg-[#F7F7FA] dark:bg-[#0F0F12] space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                    <span>Translated · {selectedLangLabel}</span>
                    <span className="font-mono-tabular">{pair.timestamp}</span>
                  </div>
                  <p className="text-sm font-medium text-[#111114] dark:text-[#F4F4F6]">
                    {pair.translated}
                  </p>
                  {pair.source && (
                    <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                      Original: {pair.source}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </ResizableHeightBox>
    </div>
  );
}
