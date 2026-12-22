import { Activity, Clock, Sparkles } from 'lucide-react';
import { formatDurationClock } from '../utils/audioPcm';

interface ServiceOverviewFooterProps {
  dateLabel: string;
  segmentsCount: number;
  activeSegmentTitle: string;
  segmentRemainingSec: number;
  hasActiveSegment: boolean;
  actualVarianceSec: number;
  varianceDisplay: string;
  serviceElapsedSec: number;
  serviceProgressRatio: number;
  filledBars: number;
  targetEndTime: string;
  isRunning: boolean;
}

export function ServiceOverviewFooter({
  dateLabel,
  segmentsCount,
  activeSegmentTitle,
  segmentRemainingSec,
  hasActiveSegment,
  actualVarianceSec,
  varianceDisplay,
  serviceElapsedSec,
  serviceProgressRatio,
  filledBars,
  targetEndTime,
  isRunning,
}: ServiceOverviewFooterProps) {
  const remainingUrgent = segmentRemainingSec <= 60 && hasActiveSegment;
  const paceColor =
    actualVarianceSec < -30
      ? 'text-rose-600 dark:text-rose-400'
      : actualVarianceSec > 30
        ? 'text-[#4D7C0F] dark:text-[#B5E635]'
        : 'text-[#111114] dark:text-white';

  return (
    <footer
      id="booth-overview-footer"
      aria-label="Service Overview"
      className="shrink-0 z-20 border-t border-[#E6E6EB] dark:border-white/[0.08] bg-white/95 dark:bg-[#101014]/95 backdrop-blur-xl px-3 sm:px-5 py-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1.5 min-w-0">
        {/* Brand label + live status + date/segments */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <Sparkles className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635]" />
            <span className="text-[11px] font-semibold text-[#111114] dark:text-[#F4F4F6] whitespace-nowrap">
              Service Overview
            </span>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 text-[10px] font-medium whitespace-nowrap ${
              isRunning
                ? 'text-[#4D7C0F] dark:text-[#B5E635]'
                : 'text-[#6B6B76] dark:text-[#8B8B94]'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isRunning
                  ? 'bg-[#4D7C0F] dark:bg-[#B5E635]'
                  : 'bg-[#A1A1AA] dark:bg-[#52525B]'
              }`}
              aria-hidden="true"
            />
            {isRunning ? 'Live' : 'Standby'}
          </span>
          <span className="hidden lg:inline text-[11px] text-[#6B6B76] dark:text-[#787882] whitespace-nowrap">
            {dateLabel} · {segmentsCount} segments
          </span>
        </div>

        {/* Key Stats Row */}
        <div className="flex flex-wrap items-center gap-x-4 sm:gap-x-5 gap-y-1 min-w-0">
          {/* Segment Remaining */}
          <div className="flex items-center gap-1.5 min-w-0">
            <Clock className="w-3 h-3 text-[#6B6B76] dark:text-[#8B8B94] shrink-0" />
            <span className="text-[10px] text-[#6B6B76] dark:text-[#8B8B94] hidden sm:inline whitespace-nowrap">
              Remaining
            </span>
            <span
              className={`text-xs font-mono-tabular font-semibold whitespace-nowrap ${
                remainingUrgent
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-[#111114] dark:text-white'
              }`}
            >
              {formatDurationClock(segmentRemainingSec)}
            </span>
            <span className="hidden xl:inline text-[11px] text-[#6B6B76] dark:text-[#787882] truncate max-w-[140px]">
              · {activeSegmentTitle}
            </span>
          </div>

          {/* Schedule Pace */}
          <div className="flex items-center gap-1.5 shrink-0">
            <Activity className="w-3 h-3 text-[#6B6B76] dark:text-[#8B8B94] shrink-0" />
            <span className="text-[10px] text-[#6B6B76] dark:text-[#8B8B94] hidden sm:inline whitespace-nowrap">
              Pace
            </span>
            <span className={`text-xs font-mono-tabular font-semibold whitespace-nowrap ${paceColor}`}>
              {varianceDisplay}
            </span>
          </div>

          {/* Elapsed */}
          <div className="hidden md:flex items-center gap-1.5 shrink-0 text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
            <span>Elapsed</span>
            <span className="font-mono-tabular font-medium text-[#111114] dark:text-[#E4E4E7]">
              {formatDurationClock(serviceElapsedSec)}
            </span>
          </div>

          {/* Service Momentum 12-Bar Meter */}
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline text-[10px] text-[#6B6B76] dark:text-[#8B8B94] whitespace-nowrap">
              Momentum
            </span>
            <div
              className="flex items-center gap-0.5 w-20 sm:w-24"
              aria-label="Service progress bars"
            >
              {Array.from({ length: 12 }).map((_, idx) => (
                <span
                  key={idx}
                  className={`flex-1 h-2.5 rounded-[1px] transition-colors ${
                    idx < filledBars
                      ? 'bg-[#141417] dark:bg-[#B5E635]'
                      : 'bg-[#E6E6EB] dark:bg-[#1F1F24]'
                  }`}
                />
              ))}
            </div>
            <span className="text-[11px] font-mono-tabular font-medium text-[#111114] dark:text-[#E4E4E7] w-8 text-right">
              {Math.round(serviceProgressRatio * 100)}%
            </span>
          </div>

          {/* Target End Time */}
          <div className="hidden sm:flex items-center gap-1 shrink-0 text-[11px] text-[#6B6B76] dark:text-[#8B8B94] whitespace-nowrap">
            <span>Target</span>
            <span className="font-mono-tabular font-medium text-[#111114] dark:text-[#E4E4E7]">
              {targetEndTime}
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
