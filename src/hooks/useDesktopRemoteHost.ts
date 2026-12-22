import { useCallback, useEffect, useRef, useState } from 'react';
import { buildScriptureSlides, getBookByNumber } from '../data/bibleCanon';
import type {
  RemoteCommandAction,
  RemoteDeviceRecord,
  RemoteNetworkInfo,
  RemotePermissionMode,
  RemoteSyncedState,
  SegmentType,
  SlideItem,
} from '../types';
import { bibleClient } from '../utils/bibleClient';

export interface DesktopRemoteHostCallbacks {
  onNextSlide: () => void;
  onPrevSlide: () => void;
  onGoToSlide: (slideIndex: number, segmentIndex?: number) => void;
  onPlayService: () => void;
  onPauseService: () => void;
  onEndService: () => void;
  onSetScreenMode: (mode: 'live' | 'clear' | 'black' | 'logo') => void;
  onToggleHideContent: () => void;
  onSelectQueueSegment: (segmentIndex: number) => void;
  onReorderQueueSegment: (fromIndex: number, toIndex: number) => void | Promise<void>;
  onRemoveQueueSegment: (segmentId: string) => void | Promise<void>;
  onProjectScripture: (slides: SlideItem[], title: string, slideIndex?: number) => void;
  onQueueScripture: (title: string, slides: SlideItem[]) => void | Promise<void>;
  onSelectBibleTranslation: (code: string) => void;
  biblePrefs: {
    versesPerSlide: 1 | 2 | 3 | 4;
    includeTranslationInSlide: boolean;
    showVerseNumbers: boolean;
  };
}

interface HostSessionState {
  hostId: string;
  hostToken: string;
  pairToken: string;
  pairPin: string;
  pairExpiresAt: number;
  requireApproval: boolean;
  defaultPermission: RemotePermissionMode;
}

export function useDesktopRemoteHost(
  syncedState: RemoteSyncedState,
  callbacks: DesktopRemoteHostCallbacks,
) {
  const [session, setSession] = useState<HostSessionState | null>(null);
  const [devices, setDevices] = useState<RemoteDeviceRecord[]>([]);
  const [networkInfo, setNetworkInfo] = useState<RemoteNetworkInfo | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [hostError, setHostError] = useState<string | null>(null);
  const [lastRemoteCommand, setLastRemoteCommand] = useState<{
    deviceName: string;
    action: string;
    at: number;
  } | null>(null);

  const sessionRef = useRef<HostSessionState | null>(null);
  sessionRef.current = session;
  const wsRef = useRef<WebSocket | null>(null);
  const latestStateRef = useRef<RemoteSyncedState>(syncedState);
  latestStateRef.current = syncedState;
  const callbacksRef = useRef<DesktopRemoteHostCallbacks>(callbacks);
  callbacksRef.current = callbacks;

  const applyServerSnapshot = useCallback((data: any) => {
    setSession((prev) => ({
      hostId: data.hostId ?? prev?.hostId ?? '',
      hostToken: data.hostToken ?? prev?.hostToken ?? '',
      pairToken: data.pairToken ?? prev?.pairToken ?? '',
      pairPin: data.pairPin ?? prev?.pairPin ?? '',
      pairExpiresAt: typeof data.pairExpiresAt === 'number' ? data.pairExpiresAt : (prev?.pairExpiresAt ?? Date.now()),
      requireApproval: typeof data.requireApproval === 'boolean' ? data.requireApproval : (prev?.requireApproval ?? true),
      defaultPermission: data.defaultPermission === 'limited' ? 'limited' : (prev?.defaultPermission ?? 'full'),
    }));
    if (Array.isArray(data.devices)) {
      setDevices(data.devices as RemoteDeviceRecord[]);
    }
  }, []);

  const refreshNetworkInfo = useCallback(async () => {
    try {
      const res = await fetch('/api/remote/network-info');
      if (res.ok) {
        const info = (await res.json()) as RemoteNetworkInfo;
        setNetworkInfo(info);
      }
    } catch {
      // Ignore network discovery error
    }
  }, []);

  // Bootstrap desktop booth room & local Wi-Fi addresses
  useEffect(() => {
    let active = true;
    const boot = async () => {
      try {
        await refreshNetworkInfo();
        const res = await fetch('/api/remote/host/bootstrap', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            sessionRef.current
              ? { hostId: sessionRef.current.hostId, hostToken: sessionRef.current.hostToken }
              : {},
          ),
        });
        if (!res.ok) throw new Error('Unable to initialize Mobile Remote Hub.');
        const data = await res.json();
        if (!active) return;
        applyServerSnapshot(data);
        setHostError(null);
      } catch (err) {
        if (!active) return;
        setHostError(err instanceof Error ? err.message : 'Unable to start Mobile Control Hub.');
      }
    };
    void boot();
    return () => {
      active = false;
    };
  }, [applyServerSnapshot, refreshNetworkInfo]);

  const handleIncomingCommand = useCallback(
    async (action: RemoteCommandAction, payload: Record<string, any>, deviceName: string) => {
      const cb = callbacksRef.current;
      setLastRemoteCommand({ deviceName, action, at: Date.now() });

      switch (action) {
        case 'slide:next':
          cb.onNextSlide();
          break;
        case 'slide:prev':
          cb.onPrevSlide();
          break;
        case 'slide:goto':
          cb.onGoToSlide(
            typeof payload.slideIndex === 'number' ? payload.slideIndex : 0,
            typeof payload.segmentIndex === 'number' ? payload.segmentIndex : undefined,
          );
          break;
        case 'service:play':
          cb.onPlayService();
          break;
        case 'service:pause':
          cb.onPauseService();
          break;
        case 'service:end':
          cb.onEndService();
          break;
        case 'output:mode':
          if (
            payload.mode === 'live' ||
            payload.mode === 'clear' ||
            payload.mode === 'black' ||
            payload.mode === 'logo'
          ) {
            cb.onSetScreenMode(payload.mode);
          }
          break;
        case 'output:toggle_hide':
          cb.onToggleHideContent();
          break;
        case 'queue:select':
          if (typeof payload.segmentIndex === 'number') {
            cb.onSelectQueueSegment(payload.segmentIndex);
          }
          break;
        case 'queue:reorder':
          if (typeof payload.fromIndex === 'number' && typeof payload.toIndex === 'number') {
            await cb.onReorderQueueSegment(payload.fromIndex, payload.toIndex);
          }
          break;
        case 'queue:remove':
          if (typeof payload.segmentId === 'string' && payload.segmentId) {
            await cb.onRemoveQueueSegment(payload.segmentId);
          }
          break;
        case 'scripture:project':
          if (Array.isArray(payload.slides) && payload.slides.length > 0) {
            cb.onProjectScripture(
              payload.slides as SlideItem[],
              typeof payload.title === 'string' ? payload.title : 'Scripture',
              typeof payload.slideIndex === 'number' ? payload.slideIndex : 0,
            );
          }
          break;
        case 'scripture:queue':
          if (Array.isArray(payload.slides) && payload.slides.length > 0) {
            await cb.onQueueScripture(
              typeof payload.title === 'string' ? payload.title : 'Scripture Reading',
              payload.slides as SlideItem[],
            );
          }
          break;
        default:
          break;
      }
    },
    [],
  );

  const handleScriptureRequest = useCallback(
    async (ws: WebSocket, msg: { requestId: string; targetDeviceId: string; action: string; payload?: any }) => {
      const { requestId, targetDeviceId, action, payload = {} } = msg;
      try {
        let data: unknown = null;
        if (action === 'get_chapter') {
          const translationId = String(payload.translationCode || latestStateRef.current.activeBibleTranslation || 'KJV');
          const bookNumber = Number(payload.bookNumber || 43);
          const chapterNumber = Number(payload.chapterNumber || 3);
          const verses = await bibleClient.getChapter(translationId, bookNumber, chapterNumber);
          const book = getBookByNumber(bookNumber);
          const built = book
            ? buildScriptureSlides({
                book,
                chapterNumber,
                verses,
                translationCode: translationId,
                versesPerSlide: callbacksRef.current.biblePrefs.versesPerSlide,
                includeTranslation: callbacksRef.current.biblePrefs.includeTranslationInSlide,
                showVerseNumbers: callbacksRef.current.biblePrefs.showVerseNumbers,
              })
            : { title: `${translationId} ${bookNumber}:${chapterNumber}`, slides: [] };
          data = { verses, slides: built.slides, title: built.title };
        } else if (action === 'search') {
          const query = String(payload.query || '').trim();
          const translationId = String(payload.translationCode || latestStateRef.current.activeBibleTranslation || 'KJV');
          const testamentScope =
            payload.testamentScope === 'OT' || payload.testamentScope === 'NT'
              ? payload.testamentScope
              : 'ALL';
          const bookNumber = typeof payload.bookNumber === 'number' ? payload.bookNumber : null;
          const hits = query
            ? await bibleClient.search({
                query,
                translationId,
                testamentScope,
                bookNumber,
                limit: 60,
                spokenMatch: false,
              })
            : [];
          data = { hits };
        } else if (action === 'build_passage') {
          const translationId = String(payload.translationCode || latestStateRef.current.activeBibleTranslation || 'KJV');
          const bookNumber = Number(payload.bookNumber || 43);
          const chapterNumber = Number(payload.chapterNumber || 3);
          const verseNumbers: number[] = Array.isArray(payload.verseNumbers) ? payload.verseNumbers : [];
          const allVerses = await bibleClient.getChapter(translationId, bookNumber, chapterNumber);
          const filtered =
            verseNumbers.length > 0
              ? allVerses.filter((v) => verseNumbers.includes(v.verseNumber))
              : allVerses;
          const book = getBookByNumber(bookNumber);
          if (book && filtered.length > 0) {
            const built = buildScriptureSlides({
              book,
              chapterNumber,
              verses: filtered,
              translationCode: translationId,
              versesPerSlide: callbacksRef.current.biblePrefs.versesPerSlide,
              includeTranslation: callbacksRef.current.biblePrefs.includeTranslationInSlide,
              showVerseNumbers: callbacksRef.current.biblePrefs.showVerseNumbers,
            });
            data = { title: built.title, slides: built.slides };
          } else {
            data = { title: 'Scripture', slides: [] };
          }
        } else if (action === 'set_translation') {
          const code = String(payload.translationCode || 'KJV');
          callbacksRef.current.onSelectBibleTranslation(code);
          data = { translationCode: code };
        }

        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'scripture:response',
              requestId,
              targetDeviceId,
              data,
            }),
          );
        }
      } catch (err) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'scripture:response',
              requestId,
              targetDeviceId,
              error: err instanceof Error ? err.message : 'Unable to query offline Bible.',
            }),
          );
        }
      }
    },
    [],
  );

  // Connect & maintain persistent WebSocket host channel with automatic reconnect
  useEffect(() => {
    if (!session?.hostId || !session?.hostToken) return;
    let disposed = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws/remote?role=host&hostId=${encodeURIComponent(
        session.hostId,
      )}&token=${encodeURIComponent(session.hostToken)}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        setWsConnected(true);
        setHostError(null);
        ws.send(JSON.stringify({ type: 'state:sync', state: latestStateRef.current }));
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'host:ready' || msg.type === 'host:devices') {
            applyServerSnapshot(msg);
          } else if (msg.type === 'remote:command') {
            void handleIncomingCommand(msg.action, msg.payload || {}, msg.deviceName || 'Mobile Remote');
          } else if (msg.type === 'scripture:request') {
            void handleScriptureRequest(ws, msg);
          }
        } catch {
          // Ignore malformed server payload
        }
      };

      ws.onclose = () => {
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        setWsConnected(false);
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
    };
  }, [session?.hostId, session?.hostToken, applyServerSnapshot, handleIncomingCommand, handleScriptureRequest]);

  // Push live state updates immediately to all connected mobile controllers
  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'state:sync', state: syncedState }));
    }
  }, [syncedState]);

  const callHostApi = useCallback(async (endpoint: string, body: Record<string, unknown> = {}) => {
    const cur = sessionRef.current;
    if (!cur) return;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cur.hostToken}`,
      },
      body: JSON.stringify({ hostId: cur.hostId, ...body }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Remote control request failed.');
    }
    applyServerSnapshot(data);
    return data;
  }, [applyServerSnapshot]);

  const rotateQrCode = useCallback(() => callHostApi('/api/remote/host/rotate'), [callHostApi]);

  const updateSettings = useCallback(
    (settings: { requireApproval?: boolean; defaultPermission?: RemotePermissionMode }) =>
      callHostApi('/api/remote/host/settings', settings),
    [callHostApi],
  );

  const approveDevice = useCallback(
    (deviceId: string, permission?: RemotePermissionMode) =>
      callHostApi('/api/remote/host/approve', { deviceId, permission }),
    [callHostApi],
  );

  const rejectDevice = useCallback(
    (deviceId: string) => callHostApi('/api/remote/host/reject', { deviceId }),
    [callHostApi],
  );

  const setDevicePermission = useCallback(
    (deviceId: string, permission: RemotePermissionMode) =>
      callHostApi('/api/remote/host/permission', { deviceId, permission }),
    [callHostApi],
  );

  const disconnectDevice = useCallback(
    (deviceId: string) => callHostApi('/api/remote/host/disconnect', { deviceId }),
    [callHostApi],
  );

  const revokeAllDevices = useCallback(
    () => callHostApi('/api/remote/host/revoke-all'),
    [callHostApi],
  );

  const pendingDevices = devices.filter((d) => d.status === 'pending');
  const approvedDevices = devices.filter((d) => d.status === 'approved');
  const onlineApprovedCount = approvedDevices.filter((d) => d.online).length;

  return {
    session,
    devices,
    pendingDevices,
    approvedDevices,
    onlineApprovedCount,
    networkInfo,
    wsConnected,
    hostError,
    lastRemoteCommand,
    refreshNetworkInfo,
    rotateQrCode,
    updateSettings,
    approveDevice,
    rejectDevice,
    setDevicePermission,
    disconnectDevice,
    revokeAllDevices,
  };
}
