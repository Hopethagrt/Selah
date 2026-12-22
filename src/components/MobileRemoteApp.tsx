import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Layers,
  ListMusic,
  Monitor,
  MonitorOff,
  Moon,
  Pause,
  Play,
  Plus,
  Radio,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Smartphone,
  Square,
  Sun,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { BIBLE_BOOKS, getBookByNumber } from '../data/bibleCanon';
import type {
  BibleSearchHit,
  BibleTestamentId,
  BibleVerseRecord,
  RemoteCommandAction,
  RemoteDeviceStatus,
  RemotePermissionMode,
  RemoteSyncedState,
  ScreenMode,
  SlideItem,
  ThemeMode,
} from '../types';
import { formatDurationClock } from '../utils/audioPcm';

type MobileTab = 'control' | 'queue' | 'scripture' | 'device';

interface PairedCredentials {
  hostId: string;
  deviceId: string;
  deviceName: string;
  deviceToken: string;
  status: RemoteDeviceStatus;
  permission: RemotePermissionMode;
}

const THEME_STORAGE_KEY = 'selahcue_theme';

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  return window.localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark';
}

function defaultFriendlyDeviceName(): string {
  if (typeof navigator === 'undefined') return 'Mobile Remote';
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('ipad')) return 'Sanctuary iPad';
  if (ua.includes('iphone')) return 'iPhone Remote';
  if (ua.includes('android') && !ua.includes('mobile')) return 'Android Tablet';
  if (ua.includes('android')) return 'Android Remote';
  return 'Mobile Browser';
}

export function MobileRemoteApp() {
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [tab, setTab] = useState<MobileTab>('control');

  // Credentials stored strictly in JS/React state (never persisted as auth secrets in storage)
  const [creds, setCreds] = useState<PairedCredentials | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [deviceNameInput, setDeviceNameInput] = useState(defaultFriendlyDeviceName);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [pairingError, setPairingError] = useState<string | null>(null);
  const [statusReason, setStatusReason] = useState<string | null>(null);

  const [wsConnected, setWsConnected] = useState(false);
  const [hostOnline, setHostOnline] = useState(true);
  const [syncedState, setSyncedState] = useState<RemoteSyncedState | null>(null);
  const [lastHiddenModeBackup, setLastHiddenModeBackup] = useState<ScreenMode>('live');
  const [commandNotice, setCommandNotice] = useState<string | null>(null);
  const [expandedQueueSegId, setExpandedQueueSegId] = useState<string | null>(null);

  // Offline Scripture control state
  const [selectedTestament, setSelectedTestament] = useState<BibleTestamentId>('NT');
  const [selectedBookNum, setSelectedBookNum] = useState(43); // John
  const [selectedChapterNum, setSelectedChapterNum] = useState(3);
  const [chapterVerses, setChapterVerses] = useState<BibleVerseRecord[]>([]);
  const [selectedVerses, setSelectedVerses] = useState<number[]>([16]);
  const [bibleLoading, setBibleLoading] = useState(false);
  const [bibleSearchQuery, setBibleSearchQuery] = useState('');
  const [bibleSearchScope, setBibleSearchScope] = useState<'ALL' | 'OT' | 'NT'>('ALL');
  const [bibleSearchHits, setBibleSearchHits] = useState<BibleSearchHit[] | null>(null);
  const [bibleError, setBibleError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pendingScriptureReqs = useRef<
    Map<string, { resolve: (d: any) => void; reject: (err: Error) => void }>
  >(new Map());
  const autoPairedQueryRef = useRef(false);

  // Apply Dark/Light theme class
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage quota errors
    }
  }, [theme]);

  const showNotice = useCallback((msg: string) => {
    setCommandNotice(msg);
    window.setTimeout(() => {
      setCommandNotice((cur) => (cur === msg ? null : cur));
    }, 3200);
  }, []);

  const submitPairing = useCallback(
    async (credential: string, nameOverride?: string) => {
      const clean = credential.trim();
      if (!clean) {
        setPairingError('Enter the 6-character pairing code shown on the Desktop Booth.');
        return;
      }
      setPairingBusy(true);
      setPairingError(null);
      setStatusReason(null);
      try {
        const res = await fetch('/api/remote/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pairToken: clean,
            deviceName: (nameOverride ?? deviceNameInput).trim() || defaultFriendlyDeviceName(),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Pairing failed. Verify code and try again.');
        }
        setCreds({
          hostId: data.hostId,
          deviceId: data.deviceId,
          deviceName: data.deviceName,
          deviceToken: data.deviceToken,
          status: data.status,
          permission: data.permission,
        });
        setHostOnline(Boolean(data.hostOnline));
      } catch (err) {
        setPairingError(err instanceof Error ? err.message : 'Unable to pair with Desktop Booth.');
      } finally {
        setPairingBusy(false);
      }
    },
    [deviceNameInput],
  );

  // Auto-pair when opened via QR code URL (/remote?pair=...)
  useEffect(() => {
    if (autoPairedQueryRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const pairToken = params.get('pair');
    if (pairToken && pairToken.trim()) {
      autoPairedQueryRef.current = true;
      void submitPairing(pairToken.trim());
    }
  }, [submitPairing]);

  // Persistent WebSocket connection with exponential backoff auto-reconnect
  useEffect(() => {
    if (!creds || creds.status === 'rejected' || creds.status === 'disconnected') return;
    let disposed = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws/remote?role=mobile&hostId=${encodeURIComponent(
        creds.hostId,
      )}&token=${encodeURIComponent(creds.deviceToken)}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        setWsConnected(true);
        ws.send(JSON.stringify({ type: 'state:request' }));
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'auth:status') {
            setCreds((prev) =>
              prev
                ? {
                    ...prev,
                    status: msg.status ?? prev.status,
                    permission: msg.permission ?? prev.permission,
                    deviceName: msg.deviceName ?? prev.deviceName,
                  }
                : prev,
            );
            if (typeof msg.hostOnline === 'boolean') {
              setHostOnline(msg.hostOnline);
            }
            if (msg.reason) {
              setStatusReason(String(msg.reason));
            }
          } else if (msg.type === 'host:status') {
            setHostOnline(Boolean(msg.online));
          } else if (msg.type === 'state:sync' && msg.state) {
            setSyncedState(msg.state as RemoteSyncedState);
            setHostOnline(true);
          } else if (msg.type === 'command:rejected') {
            showNotice(msg.reason || 'Command was not permitted.');
          } else if (msg.type === 'scripture:response' && msg.requestId) {
            const job = pendingScriptureReqs.current.get(msg.requestId);
            if (job) {
              pendingScriptureReqs.current.delete(msg.requestId);
              if (msg.error) job.reject(new Error(msg.error));
              else job.resolve(msg.data);
            }
          }
        } catch {
          // Ignore malformed payload
        }
      };

      ws.onclose = (ev) => {
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        setWsConnected(false);

        if (ev.code === 4001 || ev.code === 4003) {
          setCreds((prev) =>
            prev
              ? {
                  ...prev,
                  status: ev.code === 4003 ? 'rejected' : 'disconnected',
                }
              : prev,
          );
          if (ev.reason) setStatusReason(ev.reason);
          return;
        }

        if (!disposed) {
          const delay = Math.min(5000, 600 * Math.pow(1.6, attempt++));
          reconnectTimer = window.setTimeout(connect, delay);
        }
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (pingTimer !== null) window.clearInterval(pingTimer);
      wsRef.current?.close();
      wsRef.current = null;
      for (const job of pendingScriptureReqs.current.values()) {
        job.reject(new Error('Connection closed.'));
      }
      pendingScriptureReqs.current.clear();
    };
  }, [creds?.hostId, creds?.deviceToken, creds?.status, showNotice]);

  const sendCommand = useCallback(
    (action: RemoteCommandAction, payload: Record<string, unknown> = {}) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        showNotice('Reconnecting to Desktop Booth...');
        return;
      }
      ws.send(JSON.stringify({ type: 'command', action, payload }));
    },
    [showNotice],
  );

  const requestScripture = useCallback(
    <T = any>(action: string, payload: Record<string, unknown>): Promise<T> => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        return Promise.reject(new Error('Not connected to Desktop Booth.'));
      }
      const requestId = `scr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      return new Promise<T>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          if (pendingScriptureReqs.current.has(requestId)) {
            pendingScriptureReqs.current.delete(requestId);
            reject(new Error('Scripture request timed out.'));
          }
        }, 8000);
        pendingScriptureReqs.current.set(requestId, {
          resolve: (d) => {
            window.clearTimeout(timer);
            resolve(d);
          },
          reject: (err) => {
            window.clearTimeout(timer);
            reject(err);
          },
        });
        ws.send(JSON.stringify({ type: 'scripture:request', requestId, action, payload }));
      });
    },
    [],
  );

  const activeTranslationCode = syncedState?.activeBibleTranslation || 'KJV';

  const loadChapter = useCallback(
    async (bookNumber: number, chapterNumber: number, translationCode = activeTranslationCode) => {
      setBibleLoading(true);
      setBibleError(null);
      try {
        const res = await requestScripture<{ verses: BibleVerseRecord[] }>('get_chapter', {
          bookNumber,
          chapterNumber,
          translationCode,
        });
        const rows = Array.isArray(res?.verses) ? res.verses : [];
        setChapterVerses(rows);
        setSelectedVerses((prev) => {
          const valid = prev.filter((vn) => rows.some((r) => r.verseNumber === vn));
          if (valid.length > 0) return valid;
          return rows[0] ? [rows[0].verseNumber] : [];
        });
      } catch (err) {
        setBibleError(err instanceof Error ? err.message : 'Could not load Scripture chapter.');
      } finally {
        setBibleLoading(false);
      }
    },
    [activeTranslationCode, requestScripture],
  );

  // Load current chapter when entering Scripture tab or when translation/book/chapter changes
  useEffect(() => {
    if (tab !== 'scripture' || creds?.status !== 'approved' || !wsConnected || !hostOnline) return;
    void loadChapter(selectedBookNum, selectedChapterNum, activeTranslationCode);
  }, [tab, creds?.status, wsConnected, hostOnline, selectedBookNum, selectedChapterNum, activeTranslationCode, loadChapter]);

  const handleBibleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = bibleSearchQuery.trim();
    if (!q) {
      setBibleSearchHits(null);
      return;
    }
    setBibleLoading(true);
    setBibleError(null);
    try {
      const res = await requestScripture<{ hits: BibleSearchHit[] }>('search', {
        query: q,
        translationCode: activeTranslationCode,
        testamentScope: bibleSearchScope,
      });
      setBibleSearchHits(Array.isArray(res?.hits) ? res.hits : []);
    } catch (err) {
      setBibleError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setBibleLoading(false);
    }
  };

  const handleProjectVerses = async (
    verseNums = selectedVerses,
    bookNum = selectedBookNum,
    chNum = selectedChapterNum,
    queueInstead = false,
  ) => {
    setBibleError(null);
    try {
      const built = await requestScripture<{ title: string; slides: SlideItem[] }>('build_passage', {
        translationCode: activeTranslationCode,
        bookNumber: bookNum,
        chapterNumber: chNum,
        verseNumbers: verseNums,
      });
      if (!built?.slides?.length) {
        showNotice('Select at least one verse first.');
        return;
      }
      if (queueInstead) {
        sendCommand('scripture:queue', { title: built.title, slides: built.slides });
        showNotice(`Queued ${built.title}`);
      } else {
        sendCommand('scripture:project', { title: built.title, slides: built.slides, slideIndex: 0 });
        showNotice(`Now projecting ${built.title}`);
      }
    } catch (err) {
      setBibleError(err instanceof Error ? err.message : 'Unable to send Scripture.');
    }
  };

  const filteredBooks = useMemo(
    () => BIBLE_BOOKS.filter((b) => b.testament === selectedTestament),
    [selectedTestament],
  );
  const currentBook = getBookByNumber(selectedBookNum) ?? BIBLE_BOOKS[42];

  const isApproved = creds?.status === 'approved';
  const isFullControl = creds?.permission === 'full';
  const activeSlide = syncedState?.activeSlide ?? null;
  const nextSlide = syncedState?.nextSlide ?? null;
  const activeSegment = syncedState?.segments?.[syncedState.activeSegmentIdx] ?? null;
  const activeSlidesList = syncedState?.isAdHoc
    ? syncedState.adHocSlides
    : activeSegment?.slides ?? [];
  const activeSlidePosition = syncedState?.isAdHoc
    ? syncedState.adHocSlideIndex
    : syncedState?.activeSlideIdx ?? 0;

  const isContentHidden = syncedState?.screenMode === 'clear' || syncedState?.screenMode === 'black';

  // Reset pairing UI to join cleanly again
  const resetPairing = () => {
    wsRef.current?.close();
    wsRef.current = null;
    setCreds(null);
    setSyncedState(null);
    setStatusReason(null);
    setPairingError(null);
    if (window.location.search.includes('pair=')) {
      window.history.replaceState({}, '', '/remote');
    }
  };

  // --- PAIRING / PENDING / REJECTED GATE ---
  if (!isApproved) {
    return (
      <div className="min-h-screen bg-[#F6F6F8] dark:bg-[#070709] text-[#111114] dark:text-[#F4F4F6] flex flex-col justify-between p-4 sm:p-6">
        <header className="flex items-center justify-between max-w-lg w-full mx-auto pt-1">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-full border border-[#E6E6EB] dark:border-[#26262C] bg-white dark:bg-[#16161A] flex items-center justify-center shrink-0">
              <span className="w-4 h-4 rounded-full border-2 border-[#4D7C0F] dark:border-[#B5E635] relative overflow-hidden">
                <span className="absolute inset-y-0 left-0 w-1/2 bg-[#4D7C0F] dark:bg-[#B5E635]" />
              </span>
            </span>
            <span className="text-sm font-semibold tracking-tight">SelahCue Remote</span>
          </div>

          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            aria-label="Toggle theme"
            className="min-h-[44px] min-w-[44px] rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#131316] flex items-center justify-center"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </header>

        <main className="max-w-lg w-full mx-auto my-auto py-6">
          <div className="rounded-2xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white dark:bg-[#121216] p-6 space-y-5 shadow-sm">
            {creds?.status === 'pending' ? (
              <div className="text-center space-y-4 py-2">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-[#ECFCCB] dark:bg-[#B5E635]/15 border border-[#4D7C0F]/25 dark:border-[#B5E635]/30 flex items-center justify-center">
                  <Shield className="w-6 h-6 text-[#4D7C0F] dark:text-[#B5E635]" />
                </div>
                <div className="space-y-1.5">
                  <h1 className="text-lg font-semibold">Waiting for Booth Approval</h1>
                  <p className="text-sm text-[#6B6B76] dark:text-[#8B8B94]">
                    Paired as <span className="font-medium text-[#111114] dark:text-white">{creds.deviceName}</span>. Tap <span className="font-medium">Approve</span> on the SelahCue Desktop Booth to unlock controls.
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                  <span className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-[#4D7C0F] dark:bg-[#B5E635]' : 'bg-amber-500'}`} />
                  <span>{wsConnected ? 'Connected · Listening for approval' : 'Connecting to booth...'}</span>
                </div>
                <button
                  type="button"
                  onClick={resetPairing}
                  className="w-full min-h-[44px] rounded-xl border border-[#E6E6EB] dark:border-[#242429] text-sm font-medium hover:bg-[#F7F7FA] dark:hover:bg-[#1A1A20]"
                >
                  Cancel Request
                </button>
              </div>
            ) : creds?.status === 'rejected' || creds?.status === 'disconnected' ? (
              <div className="text-center space-y-4 py-2">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-center">
                  <WifiOff className="w-6 h-6 text-rose-500" />
                </div>
                <div className="space-y-1.5">
                  <h1 className="text-lg font-semibold">
                    {creds.status === 'rejected' ? 'Connection Declined' : 'Remote Disconnected'}
                  </h1>
                  <p className="text-sm text-[#6B6B76] dark:text-[#8B8B94]">
                    {statusReason || 'Your remote session ended. Scan the QR code or enter a new pairing code to reconnect.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={resetPairing}
                  className="w-full min-h-[48px] rounded-xl bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-sm font-semibold"
                >
                  Reconnect Remote
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitPairing(pinInput);
                }}
                className="space-y-4"
              >
                <div className="space-y-1">
                  <h1 className="text-lg font-semibold">Connect to Desktop Booth</h1>
                  <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                    Enter the 6-character pairing code shown in SelahCue Mobile Control or scan the booth QR code.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="mobile-pin-input" className="text-xs font-medium text-[#6B6B76] dark:text-[#8B8B94]">
                    Pairing Code
                  </label>
                  <input
                    id="mobile-pin-input"
                    type="text"
                    autoCapitalize="characters"
                    autoComplete="off"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.toUpperCase())}
                    placeholder="e.g. K7M9P2"
                    className="w-full min-h-[48px] px-4 rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0B0B0E] text-base font-mono-tabular font-semibold tracking-widest text-center focus:outline-none focus:ring-2 focus:ring-[#141417] dark:focus:ring-[#B5E635]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="mobile-device-name" className="text-xs font-medium text-[#6B6B76] dark:text-[#8B8B94]">
                    Device Label
                  </label>
                  <input
                    id="mobile-device-name"
                    type="text"
                    value={deviceNameInput}
                    onChange={(e) => setDeviceNameInput(e.target.value)}
                    placeholder="Pastor's Phone"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0B0B0E] text-sm focus:outline-none focus:ring-2 focus:ring-[#141417] dark:focus:ring-[#B5E635]"
                  />
                </div>

                {pairingError && (
                  <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2.5">
                    {pairingError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={pairingBusy}
                  className="w-full min-h-[48px] rounded-xl bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-sm font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  {pairingBusy ? 'Pairing...' : 'Connect to Booth'}
                </button>
              </form>
            )}
          </div>
        </main>

        <footer className="text-center text-xs text-[#6B6B76] dark:text-[#787882] pb-2">
          Local Wi-Fi Remote · Works without internet
        </footer>
      </div>
    );
  }

  // --- APPROVED MOBILE REMOTE DASHBOARD ---
  return (
    <div className="min-h-screen bg-[#F6F6F8] dark:bg-[#070709] text-[#111114] dark:text-[#F4F4F6] flex flex-col pb-20">
      {/* Compact Sticky Top App Bar (<= 52px) */}
      <header className="sticky top-0 z-30 h-[52px] px-3 sm:px-5 border-b border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#0D0D10]/90 backdrop-blur-md flex items-center justify-between gap-3">
        <div className="min-w-0 flex items-center gap-2.5">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              wsConnected && hostOnline ? 'bg-[#4D7C0F] dark:bg-[#B5E635]' : 'bg-rose-500'
            }`}
            title={wsConnected && hostOnline ? 'Live connection active' : 'Disconnected'}
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate leading-tight">
              {syncedState?.serviceTitle || 'SelahCue Remote'}
            </p>
            <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94] truncate leading-tight">
              {!wsConnected
                ? 'Reconnecting Wi-Fi...'
                : !hostOnline
                  ? 'Desktop Booth Disconnected'
                  : `${isFullControl ? 'Full Control' : 'Limited Slides'} · ${
                      syncedState?.screenMode ? syncedState.screenMode.toUpperCase() : 'LIVE'
                    }`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {syncedState && (
            <span className="hidden xs:inline text-xs font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94] px-2">
              {formatDurationClock(syncedState.segmentRemainingSec)}
            </span>
          )}
          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            aria-label="Toggle theme"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Disconnected / Notice Banners */}
      {(!wsConnected || !hostOnline) && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-2 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-center gap-2 text-center">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>
            {!wsConnected
              ? 'Local Wi-Fi socket interrupted — attempting automatic reconnection...'
              : 'Desktop Booth window closed or disconnected — waiting for booth to resume.'}
          </span>
        </div>
      )}

      {commandNotice && (
        <div className="sticky top-[52px] z-20 mx-3 mt-2 rounded-xl border border-[#4D7C0F]/30 dark:border-[#B5E635]/30 bg-white dark:bg-[#161A10] px-4 py-2.5 text-xs font-medium shadow-md text-center">
          {commandNotice}
        </div>
      )}

      {/* Main Scrollable Remote Content (responsive for Portrait Phones & Landscape/Tablets) */}
      <main className="flex-1 w-full max-w-6xl mx-auto p-3 sm:p-5 space-y-4">
        {tab === 'control' && (
          <div className="space-y-4">
            {/* Live + Next Slide Previews (2 columns on tablet/landscape, stacked cleanly on portrait phone) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
              {/* Now Live Card */}
              <section className="rounded-2xl border border-[#E6E6EB] dark:border-white/[0.08] bg-[#0B0B0E] text-white p-4 sm:p-5 flex flex-col justify-between min-h-[168px]">
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#8B8B94]">
                  <span className="font-semibold text-[#B5E635] truncate">
                    Now Live · {syncedState?.isAdHoc ? syncedState.adHocTitle : activeSegment?.title || 'Standby'}
                  </span>
                  <span className="font-mono-tabular shrink-0">
                    {activeSlidesList.length > 0
                      ? `${activeSlidePosition + 1}/${activeSlidesList.length}`
                      : '0/0'}
                  </span>
                </div>

                {syncedState?.screenMode === 'black' ? (
                  <p className="text-sm text-[#8B8B94] text-center my-auto">Screen Blacked Out</p>
                ) : syncedState?.screenMode === 'clear' ? (
                  <p className="text-sm text-[#8B8B94] text-center my-auto">Output Text Cleared</p>
                ) : syncedState?.screenMode === 'logo' ? (
                  <div className="my-auto text-center space-y-1">
                    <Radio className="w-6 h-6 text-[#B5E635] mx-auto" />
                    <p className="text-sm font-semibold">{syncedState.serviceTitle}</p>
                  </div>
                ) : activeSlide ? (
                  <div className="my-auto py-2 space-y-1 text-center">
                    {activeSlide.heading && (
                      <p className="text-xs font-medium text-[#B5E635] truncate">
                        {activeSlide.heading}
                      </p>
                    )}
                    <p className="text-base sm:text-lg font-semibold leading-snug whitespace-pre-line line-clamp-4">
                      {activeSlide.body}
                    </p>
                  </div>
                ) : (
                  <p className="text-sm text-[#8B8B94] text-center my-auto">No active slide</p>
                )}

                <p className="text-[11px] text-[#787882] truncate text-center">
                  {syncedState?.activeScriptureRef
                    ? `Scripture · ${syncedState.activeScriptureRef}`
                    : activeSlide?.footer || 'Main Audience Output'}
                </p>
              </section>

              {/* Next Slide Preview Card */}
              <section className="rounded-2xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white dark:bg-[#121216] p-4 sm:p-5 flex flex-col justify-between min-h-[140px]">
                <div className="flex items-center justify-between gap-2 text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                  <span className="font-medium truncate">
                    Up Next {syncedState?.nextSegmentTitle ? `· ${syncedState.nextSegmentTitle}` : ''}
                  </span>
                  {nextSlide?.label && <span className="truncate">{nextSlide.label}</span>}
                </div>

                {nextSlide ? (
                  <div className="my-auto py-2 space-y-1">
                    {nextSlide.heading && (
                      <p className="text-xs font-semibold text-[#4D7C0F] dark:text-[#B5E635] truncate">
                        {nextSlide.heading}
                      </p>
                    )}
                    <p className="text-sm text-[#111114] dark:text-[#E4E4E9] whitespace-pre-line line-clamp-3">
                      {nextSlide.body}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-[#6B6B76] dark:text-[#787882] my-auto">
                    End of current presentation
                  </p>
                )}

                <p className="text-[11px] text-[#6B6B76] dark:text-[#787882] truncate">
                  {nextSlide?.footer || 'Tap Next Slide to advance'}
                </p>
              </section>
            </div>

            {/* Primary Slide Navigation (Big Thumb-Friendly Buttons) */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => sendCommand('slide:prev')}
                className="min-h-[60px] rounded-2xl border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#131316] text-base font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
              >
                <ChevronLeft className="w-5 h-5" />
                Previous
              </button>
              <button
                type="button"
                onClick={() => sendCommand('slide:next')}
                className="min-h-[60px] rounded-2xl bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-base font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
              >
                Next Slide
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            {/* Specific Slide Jump Strip */}
            {activeSlidesList.length > 0 && (
              <section className="rounded-2xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white dark:bg-[#121216] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold text-[#6B6B76] dark:text-[#8B8B94]">
                    Go to Specific Slide
                  </h2>
                  <span className="text-xs font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94]">
                    {activeSlidesList.length} slides
                  </span>
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {activeSlidesList.map((sl, idx) => {
                    const active = idx === activeSlidePosition;
                    return (
                      <button
                        key={sl.id || idx}
                        type="button"
                        onClick={() => sendCommand('slide:goto', { slideIndex: idx })}
                        className={`min-h-[52px] min-w-[128px] max-w-[168px] px-3 py-2 rounded-xl border text-left shrink-0 transition-colors ${
                          active
                            ? 'border-[#141417] dark:border-[#B5E635] bg-[#EFEFF4] dark:bg-[#1C2113]'
                            : 'border-[#E6E6EB] dark:border-[#222228] bg-[#F7F7FA] dark:bg-[#0D0D10]'
                        }`}
                      >
                        <p className="text-[11px] font-semibold text-[#4D7C0F] dark:text-[#B5E635] truncate">
                          {idx + 1}. {sl.label}
                        </p>
                        <p className="text-xs truncate text-[#111114] dark:text-[#F4F4F6]">
                          {sl.body.split('\n')[0]}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Live Output & Service Playback Controls (2-col on landscape/tablet) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
              {/* Live Output Controls */}
              <section className="rounded-2xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white dark:bg-[#121216] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold text-[#6B6B76] dark:text-[#8B8B94]">
                    Live Output Display
                  </h2>
                  {!isFullControl && (
                    <span className="text-[11px] text-amber-600 dark:text-amber-400">
                      Limited Access
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'live', label: 'Live', icon: Monitor },
                      { id: 'clear', label: 'Clear', icon: EyeOff },
                      { id: 'black', label: 'Black', icon: MonitorOff },
                      { id: 'logo', label: 'Logo', icon: Radio },
                    ] as const
                  ).map((m) => {
                    const Icon = m.icon;
                    const active = syncedState?.screenMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        disabled={!isFullControl}
                        onClick={() => sendCommand('output:mode', { mode: m.id })}
                        className={`min-h-[46px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45 ${
                          active
                            ? 'bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] border-transparent'
                            : 'border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        {m.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={!isFullControl}
                  onClick={() => {
                    if (!isContentHidden && syncedState?.screenMode) {
                      setLastHiddenModeBackup(syncedState.screenMode);
                      sendCommand('output:mode', { mode: 'clear' });
                    } else {
                      sendCommand('output:mode', { mode: lastHiddenModeBackup || 'live' });
                    }
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-45"
                >
                  {isContentHidden ? (
                    <>
                      <Eye className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635]" />
                      Restore Live Display
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-4 h-4" />
                      Hide Screen Content
                    </>
                  )}
                </button>
              </section>

              {/* Service Playback Controls */}
              <section className="@container rounded-2xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white dark:bg-[#121216] p-4 space-y-3 overflow-hidden">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold text-[#6B6B76] dark:text-[#8B8B94]">
                    Presentation Playback
                  </h2>
                  <span className="text-xs font-mono-tabular text-[#6B6B76] dark:text-[#8B8B94]">
                    {syncedState ? formatDurationClock(syncedState.segmentRemainingSec) : '00:00'}
                  </span>
                </div>

                <div className="grid grid-cols-1 @[280px]:grid-cols-3 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={!isFullControl}
                    onClick={() => sendCommand('service:play')}
                    className={`min-h-[48px] px-2.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-45 ${
                      syncedState?.isServiceRunning
                        ? 'bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] border-transparent'
                        : 'border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12]'
                    }`}
                  >
                    <Play className="w-3.5 h-3.5 shrink-0" />
                    Play
                  </button>
                  <button
                    type="button"
                    disabled={!isFullControl}
                    onClick={() => sendCommand('service:pause')}
                    className="min-h-[48px] px-2.5 rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-45"
                  >
                    <Pause className="w-3.5 h-3.5 shrink-0" />
                    Pause
                  </button>
                  <button
                    type="button"
                    disabled={!isFullControl}
                    onClick={() => sendCommand('service:end')}
                    className="min-h-[48px] px-2.5 rounded-xl border border-rose-500/30 bg-rose-500/8 text-xs font-semibold text-rose-600 dark:text-rose-400 inline-flex items-center justify-center gap-1.5 disabled:opacity-45"
                  >
                    <Square className="w-3.5 h-3.5 shrink-0" />
                    End
                  </button>
                </div>
              </section>
            </div>
          </div>
        )}

        {tab === 'queue' && (
          <section className="rounded-2xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white dark:bg-[#121216] overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[#E6E6EB] dark:border-[#1F1F24] flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Presentation Queue</h2>
                <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                  {syncedState?.segments.length ?? 0} queued segments · Tap to preview slides or go live
                </p>
              </div>
              {!isFullControl && (
                <span className="text-xs text-amber-600 dark:text-amber-400">
                  Reordering locked
                </span>
              )}
            </div>

            {!syncedState || syncedState.segments.length === 0 ? (
              <div className="py-12 px-4 text-center text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                No segments queued in the active service.
              </div>
            ) : (
              <div className="divide-y divide-[#E6E6EB] dark:divide-[#1F1F24]">
                {syncedState.segments.map((seg, idx) => {
                  const isLive = !syncedState.isAdHoc && idx === syncedState.activeSegmentIdx;
                  const isExpanded = expandedQueueSegId === seg.id;
                  return (
                    <div
                      key={seg.id}
                      className={isLive ? 'bg-[#F7F7FA] dark:bg-[#181B14]' : ''}
                    >
                      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedQueueSegId((cur) => (cur === seg.id ? null : seg.id))
                          }
                          className="min-w-[140px] flex-1 flex items-center gap-3 text-left min-h-[44px]"
                        >
                          <span
                            className={`w-7 h-7 rounded-lg text-xs font-mono-tabular font-semibold flex items-center justify-center shrink-0 ${
                              isLive
                                ? 'bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D]'
                                : 'bg-[#EFEFF4] dark:bg-[#1D1D22] text-[#6B6B76] dark:text-[#8B8B94]'
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">{seg.title}</p>
                            <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] truncate">
                              <span className="capitalize">{seg.type}</span> · {seg.slides.length} slides ·{' '}
                              {formatDurationClock(seg.plannedDurationSec)}
                            </p>
                          </div>
                        </button>

                        <div className="flex flex-wrap items-center gap-1 shrink-0 max-w-full">
                          <button
                            type="button"
                            onClick={() => sendCommand('queue:select', { segmentIndex: idx })}
                            className="min-h-[44px] px-3 rounded-xl bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold whitespace-nowrap shrink-0"
                          >
                            Go Live
                          </button>

                          {isFullControl && (
                            <>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() =>
                                  sendCommand('queue:reorder', {
                                    fromIndex: idx,
                                    toIndex: idx - 1,
                                  })
                                }
                                aria-label={`Move ${seg.title} up`}
                                className="min-h-[44px] min-w-[44px] rounded-xl border border-[#E6E6EB] dark:border-[#242429] flex items-center justify-center disabled:opacity-35"
                              >
                                <ArrowUp className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === syncedState.segments.length - 1}
                                onClick={() =>
                                  sendCommand('queue:reorder', {
                                    fromIndex: idx,
                                    toIndex: idx + 1,
                                  })
                                }
                                aria-label={`Move ${seg.title} down`}
                                className="min-h-[44px] min-w-[44px] rounded-xl border border-[#E6E6EB] dark:border-[#242429] flex items-center justify-center disabled:opacity-35"
                              >
                                <ArrowDown className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => sendCommand('queue:remove', { segmentId: seg.id })}
                                aria-label={`Remove ${seg.title}`}
                                className="min-h-[44px] min-w-[44px] rounded-xl text-rose-500 flex items-center justify-center"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {isExpanded && seg.slides.length > 0 && (
                        <div className="px-4 pb-3 flex items-center gap-2 overflow-x-auto">
                          {seg.slides.map((sl, sIdx) => (
                            <button
                              key={sl.id || sIdx}
                              type="button"
                              onClick={() =>
                                sendCommand('slide:goto', {
                                  segmentIndex: idx,
                                  slideIndex: sIdx,
                                })
                              }
                              className="min-h-[48px] min-w-[140px] max-w-[180px] px-3 py-2 rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#0D0D10] text-left shrink-0"
                            >
                              <p className="text-[11px] font-semibold text-[#4D7C0F] dark:text-[#B5E635] truncate">
                                {sl.label}
                              </p>
                              <p className="text-xs truncate">{sl.body.split('\n')[0]}</p>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {tab === 'scripture' && (
          <div className="space-y-4">
            {/* Currently Displayed Scripture Banner + Quick Slide Controls */}
            {syncedState?.activeScriptureRef && (
              <section className="rounded-2xl border border-[#4D7C0F]/30 dark:border-[#B5E635]/30 bg-[#ECFCCB]/50 dark:bg-[#181E10] p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#4D7C0F] dark:text-[#B5E635]">
                    Displayed Scripture Reference
                  </p>
                  <p className="text-sm font-semibold truncate">{syncedState.activeScriptureRef}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => sendCommand('slide:prev')}
                    className="min-h-[44px] px-3.5 rounded-xl border border-[#E6E6EB] dark:border-[#2A3022] bg-white dark:bg-[#121216] text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Prev Slide
                  </button>
                  <button
                    type="button"
                    onClick={() => sendCommand('slide:next')}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold inline-flex items-center gap-1"
                  >
                    Next Slide
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </section>
            )}

            {/* Offline Translation Selector & Search */}
            <section className="rounded-2xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white dark:bg-[#121216] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635]" />
                  <h2 className="text-sm font-semibold">Offline Scripture Remote</h2>
                </div>
                <select
                  aria-label="Bible translation"
                  value={activeTranslationCode}
                  onChange={(e) => {
                    void requestScripture('set_translation', { translationCode: e.target.value });
                  }}
                  className="min-h-[44px] max-w-full min-w-0 px-3 rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0B0B0E] text-xs font-semibold"
                >
                  {(syncedState?.bibleTranslations?.length
                    ? syncedState.bibleTranslations
                    : [{ code: 'KJV', name: 'King James Version', language: 'en', isDefault: true, verseCount: 0 }]
                  ).map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.code} — {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <form onSubmit={(e) => void handleBibleSearch(e)} className="flex flex-wrap gap-2 min-w-0">
                <div className="relative flex-1 min-w-[140px]">
                  <Search className="w-4 h-4 text-[#6B6B76] dark:text-[#8B8B94] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={bibleSearchQuery}
                    onChange={(e) => setBibleSearchQuery(e.target.value)}
                    placeholder="Reference (John 3:16) or phrase..."
                    className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0B0B0E] text-sm"
                  />
                </div>
                <select
                  aria-label="Search scope"
                  value={bibleSearchScope}
                  onChange={(e) => setBibleSearchScope(e.target.value as 'ALL' | 'OT' | 'NT')}
                  className="min-h-[44px] px-3 rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0B0B0E] text-xs font-medium"
                >
                  <option value="ALL">All Books</option>
                  <option value="OT">Old Testament</option>
                  <option value="NT">New Testament</option>
                </select>
                <button
                  type="submit"
                  className="min-h-[44px] px-4 rounded-xl bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold"
                >
                  Search
                </button>
              </form>

              {bibleError && (
                <p className="text-xs text-rose-600 dark:text-rose-400">{bibleError}</p>
              )}
            </section>

            {/* Search Hits OR Book/Chapter Reader */}
            {bibleSearchHits !== null ? (
              <section className="rounded-2xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white dark:bg-[#121216] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E6E6EB] dark:border-[#1F1F24] flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">
                    {bibleSearchHits.length} search matches ({activeTranslationCode})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setBibleSearchHits(null);
                      setBibleSearchQuery('');
                    }}
                    className="min-h-[44px] px-3 rounded-xl text-xs font-semibold text-[#4D7C0F] dark:text-[#B5E635]"
                  >
                    Back to Reader
                  </button>
                </div>

                {bibleSearchHits.length === 0 ? (
                  <p className="py-10 px-4 text-center text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                    No matching verses found in {activeTranslationCode}.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E6E6EB] dark:divide-[#1F1F24] max-h-[460px] overflow-y-auto">
                    {bibleSearchHits.map((hit) => (
                      <div
                        key={`${hit.refKey}-${hit.verseNumber}`}
                        className="p-4 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-xs font-semibold text-[#4D7C0F] dark:text-[#B5E635]">
                            {hit.bookName} {hit.chapterNumber}:{hit.verseNumber} · {hit.translationCode}
                          </p>
                          <p className="text-sm leading-snug">{hit.text}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTestament(hit.testamentId);
                              setSelectedBookNum(hit.bookNumber);
                              setSelectedChapterNum(hit.chapterNumber);
                              setSelectedVerses([hit.verseNumber]);
                              setBibleSearchHits(null);
                            }}
                            className="min-h-[44px] px-3 rounded-xl border border-[#E6E6EB] dark:border-[#242429] text-xs font-medium"
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleProjectVerses(
                                [hit.verseNumber],
                                hit.bookNumber,
                                hit.chapterNumber,
                                false,
                              )
                            }
                            className="min-h-[44px] px-3.5 rounded-xl bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold"
                          >
                            Project
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            ) : (
              <section className="rounded-2xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white dark:bg-[#121216] p-4 space-y-4">
                {/* Book & Chapter Controls */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  <div className="inline-flex p-1 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0B0E] border border-[#E6E6EB] dark:border-[#242429]">
                    {(['OT', 'NT'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setSelectedTestament(t);
                          const first = BIBLE_BOOKS.find((b) => b.testament === t);
                          if (first) {
                            setSelectedBookNum(first.bookNumber);
                            setSelectedChapterNum(1);
                          }
                        }}
                        className={`flex-1 min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
                          selectedTestament === t
                            ? 'bg-white dark:bg-[#1D1D22] shadow-2xs'
                            : 'text-[#6B6B76] dark:text-[#8B8B94]'
                        }`}
                      >
                        {t === 'OT' ? 'Old Testament' : 'New Testament'}
                      </button>
                    ))}
                  </div>

                  <select
                    aria-label="Bible book"
                    value={selectedBookNum}
                    onChange={(e) => {
                      setSelectedBookNum(Number(e.target.value));
                      setSelectedChapterNum(1);
                    }}
                    className="min-h-[48px] max-w-full min-w-0 px-3 rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0B0B0E] text-sm font-medium"
                  >
                    {filteredBooks.map((b) => (
                      <option key={b.bookNumber} value={b.bookNumber}>
                        {b.name}
                      </option>
                    ))}
                  </select>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={selectedChapterNum <= 1}
                      onClick={() => setSelectedChapterNum((c) => Math.max(1, c - 1))}
                      aria-label="Previous chapter"
                      className="min-h-[48px] min-w-[48px] rounded-xl border border-[#E6E6EB] dark:border-[#242429] flex items-center justify-center disabled:opacity-35"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <select
                      aria-label="Bible chapter"
                      value={selectedChapterNum}
                      onChange={(e) => setSelectedChapterNum(Number(e.target.value))}
                      className="flex-1 min-w-0 min-h-[48px] px-3 rounded-xl border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0B0B0E] text-sm font-mono-tabular font-semibold"
                    >
                      {Array.from({ length: currentBook.chaptersCount }, (_, i) => i + 1).map((c) => (
                        <option key={c} value={c}>
                          Chapter {c}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={selectedChapterNum >= currentBook.chaptersCount}
                      onClick={() =>
                        setSelectedChapterNum((c) => Math.min(currentBook.chaptersCount, c + 1))
                      }
                      aria-label="Next chapter"
                      className="min-h-[48px] min-w-[48px] rounded-xl border border-[#E6E6EB] dark:border-[#242429] flex items-center justify-center disabled:opacity-35"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Verses List */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <p className="text-xs font-medium text-[#6B6B76] dark:text-[#8B8B94]">
                    {currentBook.name} {selectedChapterNum} · {selectedVerses.length} selected
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={selectedVerses.length === 0}
                      onClick={() => void handleProjectVerses(selectedVerses, selectedBookNum, selectedChapterNum, true)}
                      className="min-h-[44px] px-3.5 rounded-xl border border-[#E6E6EB] dark:border-[#242429] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Queue
                    </button>
                    <button
                      type="button"
                      disabled={selectedVerses.length === 0}
                      onClick={() => void handleProjectVerses(selectedVerses, selectedBookNum, selectedChapterNum, false)}
                      className="min-h-[44px] px-4 rounded-xl bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      Display Live
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-[#E6E6EB] dark:divide-[#1F1F24] max-h-[380px] overflow-y-auto rounded-xl border border-[#E6E6EB] dark:border-[#1E1E22]">
                  {bibleLoading && chapterVerses.length === 0 ? (
                    <p className="py-10 text-center text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                      Loading {currentBook.name} {selectedChapterNum}...
                    </p>
                  ) : (
                    chapterVerses.map((v) => {
                      const picked = selectedVerses.includes(v.verseNumber);
                      return (
                        <button
                          key={v.verseNumber}
                          type="button"
                          onClick={() =>
                            setSelectedVerses((prev) =>
                              prev.includes(v.verseNumber)
                                ? prev.length > 1
                                  ? prev.filter((n) => n !== v.verseNumber)
                                  : prev
                                : [...prev, v.verseNumber].sort((a, b) => a - b),
                            )
                          }
                          className={`w-full px-4 py-3 text-left flex items-start gap-3 transition-colors ${
                            picked
                              ? 'bg-[#ECFCCB]/60 dark:bg-[#1B2212]'
                              : 'hover:bg-[#F7F7FA] dark:hover:bg-[#17171B]'
                          }`}
                        >
                          <span
                            className={`w-6 h-6 rounded-md text-xs font-mono-tabular font-semibold flex items-center justify-center shrink-0 mt-0.5 ${
                              picked
                                ? 'bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D]'
                                : 'bg-[#EFEFF4] dark:bg-[#1D1D22] text-[#6B6B76] dark:text-[#8B8B94]'
                            }`}
                          >
                            {picked ? <Check className="w-3.5 h-3.5" /> : v.verseNumber}
                          </span>
                          <span className="text-sm leading-relaxed">{v.text}</span>
                        </button>
                      );
                    })
                  )}
                </div>
              </section>
            )}
          </div>
        )}

        {tab === 'device' && (
          <section className="rounded-2xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white dark:bg-[#121216] p-5 space-y-4 max-w-2xl mx-auto">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#F7F7FA] dark:bg-[#18181D] border border-[#E6E6EB] dark:border-[#242429] flex items-center justify-center shrink-0">
                <Smartphone className="w-5 h-5 text-[#4D7C0F] dark:text-[#B5E635]" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-semibold truncate">{creds.deviceName}</h2>
                <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                  {wsConnected ? 'Connected to local Wi-Fi WebSocket hub' : 'Reconnecting...'}
                </p>
              </div>
            </div>

            <div className="divide-y divide-[#E6E6EB] dark:divide-[#1F1F24] border border-[#E6E6EB] dark:border-[#1E1E22] rounded-xl">
              <div className="px-4 py-3 flex items-center justify-between gap-2 text-sm">
                <span className="text-[#6B6B76] dark:text-[#8B8B94]">Desktop Booth</span>
                <span className="font-semibold inline-flex items-center gap-1.5">
                  {hostOnline ? (
                    <>
                      <Wifi className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635]" />
                      Online
                    </>
                  ) : (
                    <>
                      <WifiOff className="w-4 h-4 text-rose-500" />
                      Disconnected
                    </>
                  )}
                </span>
              </div>
              <div className="px-4 py-3 flex items-center justify-between gap-2 text-sm">
                <span className="text-[#6B6B76] dark:text-[#8B8B94]">Permission Level</span>
                <span className="font-semibold">
                  {isFullControl ? 'Full Control' : 'Limited (Slides & Scripture)'}
                </span>
              </div>
              <div className="px-4 py-3 flex items-center justify-between gap-2 text-sm">
                <span className="text-[#6B6B76] dark:text-[#8B8B94]">Appearance</span>
                <button
                  type="button"
                  onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                  className="min-h-[44px] px-3.5 rounded-xl border border-[#E6E6EB] dark:border-[#242429] text-xs font-semibold inline-flex items-center gap-2"
                >
                  {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                  {theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={resetPairing}
              className="w-full min-h-[48px] rounded-xl border border-rose-500/30 bg-rose-500/8 text-sm font-semibold text-rose-600 dark:text-rose-400"
            >
              Disconnect This Remote
            </button>
          </section>
        )}
      </main>

      {/* Fixed Bottom Thumb Navigation Bar (56px height) */}
      <nav
        aria-label="Mobile remote navigation"
        className="fixed bottom-0 inset-x-0 z-40 h-[56px] border-t border-[#E6E6EB] dark:border-white/[0.08] bg-white/95 dark:bg-[#0D0D10]/95 backdrop-blur-md grid grid-cols-4 items-center"
      >
        {(
          [
            { id: 'control', label: 'Control', icon: SlidersHorizontal },
            { id: 'queue', label: 'Queue', icon: ListMusic },
            { id: 'scripture', label: 'Scripture', icon: BookOpen },
            { id: 'device', label: 'Device', icon: Settings },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[48px] h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                active
                  ? 'text-[#4D7C0F] dark:text-[#B5E635]'
                  : 'text-[#6B6B76] dark:text-[#8B8B94]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
