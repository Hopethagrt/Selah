import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title="Install SelahCue for offline use"
        aria-label="Install App"
        className="inline-flex p-1.5 rounded-lg border border-[#4D7C0F]/35 dark:border-[#B5E635]/40 bg-[#ECFCCB]/60 dark:bg-[#191F10] text-[#3F6212] dark:text-[#B5E635] hover:opacity-90 transition-opacity shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Add SelahCue to Home Screen"
          aria-label="Install on iOS"
          className="inline-flex p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#131316] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] transition-colors shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
            <div className="w-full max-w-xs rounded-xl border border-[#E6E6EB] dark:border-white/[0.1] bg-white dark:bg-[#121216] p-4 shadow-xl space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#111114] dark:text-white">
                  Install SelahCue on iOS
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install guide"
                  className="p-1 rounded text-[#6B6B76] hover:text-[#111114] dark:hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <ol className="text-xs text-[#6B6B76] dark:text-[#A1A1AA] space-y-1.5 leading-relaxed">
                <li className="flex items-center gap-1.5">
                  <span>1. Tap</span>
                  <Share className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635] inline" />
                  <span>Share in Safari</span>
                </li>
                <li>2. Select <strong>Add to Home Screen</strong></li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-1.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
