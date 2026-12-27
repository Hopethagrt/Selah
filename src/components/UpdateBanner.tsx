import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';

interface UpdateInfo {
  version: string;
  body?: string;
  downloadAndInstall: (
    onEvent?: (event: {
      event: string;
      data?: { contentLength?: number; chunkLength?: number };
    }) => void,
  ) => Promise<void>;
  close?: () => Promise<void>;
}

function isTauriDesktop(): boolean {
  if (typeof window === 'undefined') return false;
  const raw = (window as unknown as { __TAURI_INTERNALS__?: { invoke?: unknown } })
    .__TAURI_INTERNALS__;
  return Boolean(raw && typeof raw.invoke === 'function');
}

/**
 * Checks for a newer desktop release once at startup. When one exists, shows a
 * small banner with an Install button. On Windows, installing exits SelahCue
 * and starts the new installer.
 */
export function UpdateBanner() {
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const updateRef = useRef<UpdateInfo | null>(null);

  useEffect(() => {
    if (!isTauriDesktop()) return;
    let cancelled = false;

    void (async () => {
      try {
        const { check } = await import('@tauri-apps/plugin-updater');
        const found = (await check({ timeout: 15000 })) as unknown as UpdateInfo | null;
        if (cancelled) {
          if (found?.close) void found.close().catch(() => {});
          return;
        }
        if (found) {
          updateRef.current = found;
          setUpdate(found);
        }
      } catch {
        // Offline, no release yet, or no signing key configured. Stay quiet.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleInstall = useCallback(async () => {
    const target = updateRef.current;
    if (!target || installing) return;
    setInstalling(true);
    setMessage(null);
    let total = 0;
    let downloaded = 0;
    try {
      await target.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          total = event.data?.contentLength ?? 0;
          setProgress(total > 0 ? 0 : null);
        } else if (event.event === 'Progress') {
          downloaded += event.data?.chunkLength ?? 0;
          if (total > 0) {
            setProgress(Math.min(100, Math.round((downloaded / total) * 100)));
          }
        } else if (event.event === 'Finished') {
          setProgress(100);
        }
      });
      setMessage('Update installed. SelahCue will restart now.');
    } catch (err) {
      setInstalling(false);
      setMessage(
        err instanceof Error ? `Update failed: ${err.message}` : 'Update failed. Try again later.',
      );
    }
  }, [installing]);

  if (!update || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-3 right-4 z-[100] flex max-w-md items-center gap-3 rounded-xl border border-[#E6E6EB] bg-white px-3.5 py-2.5 text-xs text-[#141417] shadow-xl dark:border-white/[0.12] dark:bg-[#1A1A22] dark:text-white"
    >
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#4D7C0F]/10 text-[#4D7C0F] dark:bg-[#B5E635]/15 dark:text-[#B5E635]">
        <Download className="h-3.5 w-3.5" />
      </span>
      <div className="min-w-0">
        <div className="font-semibold">Update available · v{update.version}</div>
        <div className="mt-0.5 text-[11px] text-[#6B6B76] dark:text-[#A1A1AA]">
          {installing
            ? progress !== null
              ? `Downloading update… ${progress}%`
              : 'Downloading update…'
            : message ?? 'A newer version of SelahCue is ready.'}
        </div>
      </div>
      <button
        type="button"
        onClick={() => void handleInstall()}
        disabled={installing}
        className="shrink-0 rounded-lg bg-[#4D7C0F] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#3F660C] disabled:cursor-default disabled:opacity-60 dark:bg-[#B5E635] dark:text-[#0D0D0F] dark:hover:bg-[#C7F04A]"
      >
        {installing ? 'Installing…' : 'Install update'}
      </button>
      <button
        type="button"
        aria-label="Hide update banner"
        onClick={() => {
          setDismissed(true);
          if (updateRef.current?.close) void updateRef.current.close().catch(() => {});
        }}
        disabled={installing}
        className="shrink-0 rounded-md p-1 text-[#8B8B94] hover:bg-black/5 hover:text-[#141417] disabled:opacity-40 dark:hover:bg-white/10 dark:hover:text-white"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
