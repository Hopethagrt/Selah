import type {
  DisplayConnectorType,
  DisplayModeInfo,
  DisplayOrientation,
  DisplayTopology,
  MediaFileKind,
  SlideItem,
} from '../types';
import { resolveApiUrl } from './apiBase';
import { computeAspectRatioLabel } from './displayManager';
import { classifyMediaFile, formatBytes, stripFileExtension } from './mediaStore';
import type { ShortcutActionId } from './shortcuts';

export interface DesktopMonitorInfo {
  id: string;
  index: number;
  name: string;
  friendlyName: string;
  connectorType: DisplayConnectorType;
  x: number;
  y: number;
  width: number;
  height: number;
  refreshRateHz: number;
  scaleFactor: number;
  orientation: DisplayOrientation;
  aspectRatioLabel: string;
  isPrimary: boolean;
  isMirrored: boolean;
  availableModes: DisplayModeInfo[];
}

export interface DisplayTopologyPayload {
  topology: DisplayTopology;
  monitors: DesktopMonitorInfo[];
}

export interface MountedLocalFolder {
  id: string;
  label: string;
  rootPath: string;
  addedAt: number;
  itemCount: number;
  source: 'rust-native' | 'browser-fs';
}

export interface LocalFolderMediaAsset {
  id: string;
  folderId: string;
  folderLabel: string;
  name: string;
  relativePath: string;
  kind: MediaFileKind | 'bible';
  mimeType: string;
  sizeBytes: number;
  streamUrl: string;
  source: 'rust-native' | 'browser-fs';
  file?: File;
}

export interface LocalFoldersSnapshot {
  revision: number;
  folders: MountedLocalFolder[];
  assets: LocalFolderMediaAsset[];
}

interface TauriInternals {
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  transformCallback: (cb: (payload: unknown) => void, once?: boolean) => number;
}

function getTauriInternals(): TauriInternals | null {
  if (typeof window === 'undefined') return null;
  const raw = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__;
  return raw && typeof raw.invoke === 'function' ? raw : null;
}

export function isTauriDesktop(): boolean {
  return getTauriInternals() !== null;
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const internals = getTauriInternals();
  if (!internals) {
    throw new Error('Desktop runtime unavailable');
  }
  return internals.invoke<T>(cmd, args);
}

function inferTopology(monitors: DesktopMonitorInfo[]): DisplayTopology {
  if (monitors.length <= 1) return 'single';
  if (monitors.some((m) => m.isMirrored)) return 'mirrored';
  return 'extended';
}

function normalizeMonitor(raw: Partial<DesktopMonitorInfo>, idx: number): DesktopMonitorInfo {
  const width = Math.max(0, Math.round(raw.width ?? 1920));
  const height = Math.max(0, Math.round(raw.height ?? 1080));
  const isPrimary = Boolean(raw.isPrimary ?? idx === 0);
  const name = raw.name || `Display ${idx + 1}`;
  const orientation: DisplayOrientation =
    raw.orientation || (height > width ? 'portrait' : 'landscape');
  const refreshRateHz = raw.refreshRateHz && raw.refreshRateHz > 0 ? raw.refreshRateHz : 60;
  return {
    id: raw.id || `display-${idx}-${raw.x ?? 0}-${raw.y ?? 0}`,
    index: raw.index ?? idx,
    name,
    friendlyName: raw.friendlyName || name,
    connectorType: raw.connectorType || (isPrimary ? 'internal' : 'unknown'),
    x: raw.x ?? 0,
    y: raw.y ?? 0,
    width,
    height,
    refreshRateHz,
    scaleFactor: raw.scaleFactor && raw.scaleFactor > 0 ? raw.scaleFactor : 1,
    orientation,
    aspectRatioLabel: raw.aspectRatioLabel || computeAspectRatioLabel(width, height),
    isPrimary,
    isMirrored: Boolean(raw.isMirrored),
    availableModes:
      raw.availableModes && raw.availableModes.length > 0
        ? raw.availableModes
        : [{ width, height, refreshRateHz }],
  };
}

interface BrowserScreenEntry {
  label?: string;
  availLeft?: number;
  availTop?: number;
  left?: number;
  top?: number;
  width?: number;
  height?: number;
  availWidth?: number;
  availHeight?: number;
  devicePixelRatio?: number;
  isPrimary?: boolean;
  isInternal?: boolean;
  orientation?: { type?: string };
}

function mapBrowserScreenToMonitor(s: BrowserScreenEntry, idx: number): DesktopMonitorInfo {
  const width = s.width ?? s.availWidth ?? window.screen?.width ?? 1920;
  const height = s.height ?? s.availHeight ?? window.screen?.height ?? 1080;
  const isPrimary = Boolean(s.isPrimary ?? idx === 0);
  const rawLabel = s.label?.trim() || (isPrimary ? 'Primary Display' : `External Display ${idx + 1}`);
  const lower = rawLabel.toLowerCase();
  let connectorType: DisplayConnectorType = s.isInternal || isPrimary ? 'internal' : 'unknown';
  if (/hdmi/.test(lower)) connectorType = 'hdmi';
  else if (/displayport|\bdp\b/.test(lower)) connectorType = 'displayport';
  else if (/usb-c|type-c|thunderbolt/.test(lower)) connectorType = 'usbc';
  else if (/vga/.test(lower)) connectorType = 'vga';
  else if (/miracast|airplay|cast|wireless/.test(lower)) connectorType = 'wireless';

  let orientation: DisplayOrientation = height > width ? 'portrait' : 'landscape';
  if (s.orientation?.type === 'portrait-primary') orientation = 'portrait';
  else if (s.orientation?.type === 'portrait-secondary') orientation = 'portrait-flipped';
  else if (s.orientation?.type === 'landscape-secondary') orientation = 'landscape-flipped';

  return normalizeMonitor(
    {
      id: `web-${idx}-${s.left ?? s.availLeft ?? 0}-${s.top ?? s.availTop ?? 0}-${rawLabel}`,
      index: idx,
      name: `DISPLAY${idx + 1}`,
      friendlyName: rawLabel,
      connectorType,
      x: s.left ?? s.availLeft ?? 0,
      y: s.top ?? s.availTop ?? 0,
      width,
      height,
      refreshRateHz: 60,
      scaleFactor: s.devicePixelRatio ?? window.devicePixelRatio ?? 1,
      orientation,
      isPrimary,
      isMirrored: false,
    },
    idx,
  );
}

export async function getDesktopRuntimeInfo(): Promise<{
  desktop: boolean;
  platform: string;
  topology: DisplayTopology;
  monitors: DesktopMonitorInfo[];
}> {
  if (isTauriDesktop()) {
    try {
      const info = await tauriInvoke<{
        desktop: boolean;
        platform: string;
        topology?: DisplayTopology;
        monitors: Partial<DesktopMonitorInfo>[];
      }>('get_desktop_info');
      const monitors = (info.monitors ?? []).map(normalizeMonitor);
      return {
        desktop: true,
        platform: info.platform,
        topology: info.topology || inferTopology(monitors),
        monitors,
      };
    } catch {
      // Fallback below
    }
  }

  // Browser Window Management API if available
  const monitors: DesktopMonitorInfo[] = [];
  if (typeof window !== 'undefined') {
    const winWithScreens = window as unknown as {
      getScreenDetails?: () => Promise<{ screens: BrowserScreenEntry[] }>;
    };
    if (typeof winWithScreens.getScreenDetails === 'function') {
      try {
        const perm = await navigator.permissions?.query?.({ name: 'window-management' as PermissionName });
        if (!perm || perm.state === 'granted') {
          const details = await winWithScreens.getScreenDetails();
          details.screens.forEach((s, idx) => {
            monitors.push(mapBrowserScreenToMonitor(s, idx));
          });
        }
      } catch {
        // Permission not granted yet
      }
    }
    if (monitors.length === 0 && window.screen) {
      monitors.push(
        normalizeMonitor(
          {
            id: 'web-primary-0',
            index: 0,
            name: 'DISPLAY1',
            friendlyName: 'Primary Display',
            connectorType: 'internal',
            x: 0,
            y: 0,
            width: window.screen.width,
            height: window.screen.height,
            refreshRateHz: 60,
            scaleFactor: window.devicePixelRatio || 1,
            orientation: window.screen.height > window.screen.width ? 'portrait' : 'landscape',
            isPrimary: true,
            isMirrored: false,
          },
          0,
        ),
      );
    }
  }

  // Mark overlapping browser coordinates as mirrored
  for (let i = 0; i < monitors.length; i++) {
    for (let j = i + 1; j < monitors.length; j++) {
      if (monitors[i].x === monitors[j].x && monitors[i].y === monitors[j].y) {
        monitors[i].isMirrored = true;
        monitors[j].isMirrored = true;
      }
    }
  }

  return {
    desktop: false,
    platform: typeof navigator !== 'undefined' ? navigator.platform : 'web',
    topology: inferTopology(monitors),
    monitors,
  };
}

export async function getDisplayTopology(): Promise<DisplayTopologyPayload> {
  if (isTauriDesktop()) {
    try {
      const payload = await tauriInvoke<{
        topology?: DisplayTopology;
        monitors: Partial<DesktopMonitorInfo>[];
      }>('get_display_topology');
      const monitors = (payload.monitors ?? []).map(normalizeMonitor);
      return {
        topology: payload.topology || inferTopology(monitors),
        monitors,
      };
    } catch {
      const list = await tauriInvoke<Partial<DesktopMonitorInfo>[]>('list_monitors').catch(() => []);
      const monitors = list.map(normalizeMonitor);
      return { topology: inferTopology(monitors), monitors };
    }
  }
  const info = await getDesktopRuntimeInfo();
  return { topology: info.topology, monitors: info.monitors };
}

export async function requestDisplayPermissionAndList(): Promise<DesktopMonitorInfo[]> {
  if (isTauriDesktop()) {
    const list = await tauriInvoke<Partial<DesktopMonitorInfo>[]>('list_monitors');
    return list.map(normalizeMonitor);
  }
  const winWithScreens = window as unknown as {
    getScreenDetails?: () => Promise<{ screens: BrowserScreenEntry[] }>;
  };
  if (typeof winWithScreens.getScreenDetails === 'function') {
    const details = await winWithScreens.getScreenDetails();
    const monitors = details.screens.map(mapBrowserScreenToMonitor);
    for (let i = 0; i < monitors.length; i++) {
      for (let j = i + 1; j < monitors.length; j++) {
        if (monitors[i].x === monitors[j].x && monitors[i].y === monitors[j].y) {
          monitors[i].isMirrored = true;
          monitors[j].isMirrored = true;
        }
      }
    }
    return monitors;
  }
  return (await getDesktopRuntimeInfo()).monitors;
}

export function subscribeDisplaysChanged(
  onChange: (payload: DisplayTopologyPayload) => void,
): () => void {
  let active = true;
  let unlistenId: number | null = null;
  let lastSig = '';
  const internals = getTauriInternals();

  const emitIfChanged = (payload: DisplayTopologyPayload) => {
    if (!active) return;
    const sig = JSON.stringify({
      topology: payload.topology,
      monitors: payload.monitors.map((m) => [m.id, m.x, m.y, m.width, m.height, m.refreshRateHz, m.isPrimary, m.isMirrored, m.connectorType]),
    });
    if (sig !== lastSig) {
      lastSig = sig;
      onChange(payload);
    }
  };

  // 1. Native Win32 WM_DISPLAYCHANGE / Tauri hot-plug event
  if (internals) {
    try {
      const callbackId = internals.transformCallback((event: unknown) => {
        if (!active) return;
        const raw = (event as { payload?: { topology?: DisplayTopology; monitors?: Partial<DesktopMonitorInfo>[] } })?.payload;
        if (raw?.monitors) {
          const monitors = raw.monitors.map(normalizeMonitor);
          emitIfChanged({
            topology: raw.topology || inferTopology(monitors),
            monitors,
          });
        }
      });
      void internals
        .invoke<number>('plugin:event|listen', {
          event: 'selahcue://displays-changed',
          target: { kind: 'Any' },
          handler: callbackId,
        })
        .then((id) => {
          if (!active) {
            void internals.invoke('plugin:event|unlisten', {
              event: 'selahcue://displays-changed',
              eventId: id,
            });
          } else {
            unlistenId = id;
          }
        })
        .catch(() => {});
    } catch {
      // Ignore if plugin:event unavailable
    }
  }

  // 2. Browser screenschange event + periodic polling fallback (4s)
  let screenDetailsCleanup: (() => void) | null = null;
  if (typeof window !== 'undefined') {
    const winWithScreens = window as unknown as {
      getScreenDetails?: () => Promise<{
        screens: BrowserScreenEntry[];
        addEventListener?: (name: string, fn: () => void) => void;
        removeEventListener?: (name: string, fn: () => void) => void;
      }>;
    };
    if (!internals && typeof winWithScreens.getScreenDetails === 'function') {
      void navigator.permissions
        ?.query?.({ name: 'window-management' as PermissionName })
        .then(async (perm) => {
          if (!active || (perm && perm.state !== 'granted')) return;
          try {
            const details = await winWithScreens.getScreenDetails!();
            const onScreensChange = () => {
              void getDisplayTopology().then(emitIfChanged).catch(() => {});
            };
            details.addEventListener?.('screenschange', onScreensChange);
            screenDetailsCleanup = () => {
              details.removeEventListener?.('screenschange', onScreensChange);
            };
          } catch {
            // Ignore permission issues
          }
        })
        .catch(() => {});
    }
  }

  const pollId =
    typeof window !== 'undefined'
      ? window.setInterval(() => {
          void getDisplayTopology().then(emitIfChanged).catch(() => {});
        }, 4000)
      : null;

  return () => {
    active = false;
    if (pollId !== null) window.clearInterval(pollId);
    screenDetailsCleanup?.();
    if (internals && unlistenId !== null) {
      void internals
        .invoke('plugin:event|unlisten', {
          event: 'selahcue://displays-changed',
          eventId: unlistenId,
        })
        .catch(() => {});
    }
  };
}

export async function openProjectionDisplays(
  target: 'audience' | 'stage' | 'both',
  options?: { displayId?: string | null; fullscreen?: boolean },
): Promise<{
  placed: boolean;
  topology: DisplayTopology;
  monitors: DesktopMonitorInfo[];
  note: string;
}> {
  if (isTauriDesktop()) {
    const res = await tauriInvoke<{
      topology?: DisplayTopology;
      monitors?: Partial<DesktopMonitorInfo>[];
    }>('open_projection_displays', {
      target,
      displayId: options?.displayId ?? null,
      fullscreen: typeof options?.fullscreen === 'boolean' ? options.fullscreen : null,
    });
    const monitors = (res?.monitors ?? []).map(normalizeMonitor);
    const chosen = options?.displayId
      ? monitors.find((m) => m.id === options.displayId || m.name === options.displayId)
      : monitors.find((m) => !m.isPrimary);
    return {
      placed: true,
      topology: res?.topology || inferTopology(monitors),
      monitors,
      note: chosen
        ? `Projecting ${target === 'both' ? 'Audience & Stage' : target} on ${chosen.friendlyName} (${chosen.width}×${chosen.height})`
        : `Opened ${target === 'both' ? 'Audience & Stage' : target} projection window`,
    };
  }

  // Browser / PWA Window Management check (native window placement happens in Tauri desktop)
  const monitors = await requestDisplayPermissionAndList().catch(() => []);
  const chosen = options?.displayId
    ? monitors.find((m) => m.id === options.displayId || m.name === options.displayId)
    : monitors.find((m) => !m.isPrimary);
  const externals = monitors.filter((m) => !m.isPrimary);

  return {
    placed: false,
    topology: inferTopology(monitors),
    monitors,
    note:
      chosen && !chosen.isPrimary
        ? `Ready for ${chosen.friendlyName} (${chosen.width}×${chosen.height}). Open Audience view in a new tab and drag it onto that screen, then press F for fullscreen.`
        : externals.length > 0
          ? `Detected ${externals.length} external display(s) (${externals.map((e) => e.friendlyName).join(', ')}).`
          : 'Only 1 browser screen detected. Use Open Audience View to launch projection.',
  };
}

export async function setProjectionWindowFullscreen(
  label: 'audience' | 'stage',
  fullscreen: boolean,
): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  try {
    return await tauriInvoke<boolean>('set_projection_window_fullscreen', { label, fullscreen });
  } catch {
    return false;
  }
}

export async function closeProjectionDisplay(
  target: 'audience' | 'stage' | 'both',
): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  try {
    return await tauriInvoke<boolean>('close_projection_display', { target });
  } catch {
    return false;
  }
}

export async function openWindowsDisplaySettings(
  section: 'display' | 'cast',
): Promise<{ ok: boolean; error?: string }> {
  if (!isTauriDesktop()) {
    return {
      ok: false,
      error:
        section === 'cast'
          ? 'Press Win + K on Windows to open the Wireless Cast panel.'
          : 'Open Windows Display Settings to switch between Extend and Duplicate.',
    };
  }
  try {
    await tauriInvoke('open_windows_settings', { section });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to open Windows settings.',
    };
  }
}

export async function registerDesktopGlobalHotkeys(
  bindings: Array<[string, ShortcutActionId]>,
): Promise<number> {
  if (!isTauriDesktop()) return 0;
  const formatted = bindings.map(([combo, action]) => [
    combo.replace(/^Mod\+/i, 'CommandOrControl+'),
    action,
  ]);
  try {
    return await tauriInvoke<number>('register_global_hotkeys', { bindings: formatted });
  } catch {
    return 0;
  }
}

export function subscribeDesktopShortcuts(
  onAction: (action: ShortcutActionId) => void,
): () => void {
  const internals = getTauriInternals();
  if (!internals) return () => {};

  let unlistenId: number | null = null;
  let active = true;

  try {
    const callbackId = internals.transformCallback((event: unknown) => {
      if (!active) return;
      const payload = (event as { payload?: { action?: string } })?.payload;
      if (payload?.action) {
        onAction(payload.action as ShortcutActionId);
      }
    });
    void internals
      .invoke<number>('plugin:event|listen', {
        event: 'selahcue://shortcut',
        target: { kind: 'Any' },
        handler: callbackId,
      })
      .then((id) => {
        if (!active) {
          void internals.invoke('plugin:event|unlisten', {
            event: 'selahcue://shortcut',
            eventId: id,
          });
        } else {
          unlistenId = id;
        }
      })
      .catch(() => {});
  } catch {
    // Ignore if plugin:event is unavailable
  }

  return () => {
    active = false;
    if (unlistenId !== null) {
      void internals
        .invoke('plugin:event|unlisten', {
          event: 'selahcue://shortcut',
          eventId: unlistenId,
        })
        .catch(() => {});
    }
  };
}

// =========================================================================
// Direct Local Watch Folder Access (Rust native FS on Desktop / FS Access API on Browser)
// =========================================================================

const LOCAL_FOLDER_EVENT = 'selahcue:local-folders-updated';
const browserMountedFolders: MountedLocalFolder[] = [];
const browserMountedAssets: LocalFolderMediaAsset[] = [];
let browserRevision = 1;

function emitLocalFoldersUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LOCAL_FOLDER_EVENT));
  }
}

export function subscribeLocalFolders(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => cb();
  window.addEventListener(LOCAL_FOLDER_EVENT, handler);
  return () => window.removeEventListener(LOCAL_FOLDER_EVENT, handler);
}

async function isRustServerAvailable(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const res = await fetch('/api/health');
    if (!res.ok) return false;
    const data = (await res.json()) as { engine?: string };
    return data?.engine === 'rust-axum';
  } catch {
    return false;
  }
}

interface ServerLocalFoldersSnapshot {
  revision: number;
  folders: Array<{ id: string; label: string; rootPath: string; addedAt: number; itemCount: number }>;
  assets: Array<{
    id: string;
    folderId: string;
    folderLabel: string;
    name: string;
    relativePath: string;
    kind: MediaFileKind | 'bible';
    mimeType: string;
    sizeBytes: number;
    streamUrl: string;
  }>;
}

function mapServerLocalFolders(data: ServerLocalFoldersSnapshot): LocalFoldersSnapshot {
  return {
    revision: data.revision,
    folders: data.folders.map((f) => ({ ...f, source: 'rust-native' as const })),
    // Rust returns server-relative media URLs (/api/local-media/...). Resolve them
    // against the desktop API base when the UI runs from the bundled app origin.
    assets: data.assets.map((a) => ({
      ...a,
      streamUrl: resolveApiUrl(a.streamUrl),
      source: 'rust-native' as const,
    })),
  };
}

export async function listLocalFoldersSnapshot(): Promise<LocalFoldersSnapshot> {
  if (await isRustServerAvailable()) {
    try {
      const res = await fetch('/api/local-folders');
      if (res.ok) {
        const data = (await res.json()) as ServerLocalFoldersSnapshot;
        return mapServerLocalFolders(data);
      }
    } catch {
      // Fallback to browser snapshot
    }
  }

  return {
    revision: browserRevision,
    folders: [...browserMountedFolders],
    assets: [...browserMountedAssets],
  };
}

export async function pickAndMountLocalFolder(): Promise<LocalFoldersSnapshot | null> {
  if (isTauriDesktop() && (await isRustServerAvailable())) {
    const chosenPath = await tauriInvoke<string | null>('pick_local_folder');
    if (!chosenPath) return null;
    const res = await fetch('/api/local-folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: chosenPath }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error || 'Could not mount local folder.');
    }
    const snap = mapServerLocalFolders((await res.json()) as ServerLocalFoldersSnapshot);
    emitLocalFoldersUpdated();
    return snap;
  }

  // Browser / PWA File System Access API (zero-copy direct read without IndexedDB duplication)
  const winPicker = window as unknown as {
    showDirectoryPicker?: (opts?: { mode?: 'read' }) => Promise<FileSystemDirectoryHandle>;
  };

  if (typeof winPicker.showDirectoryPicker === 'function') {
    const dirHandle = await winPicker.showDirectoryPicker({ mode: 'read' });
    const folderId = `bfld-${Date.now().toString(36)}`;
    const nextAssets: LocalFolderMediaAsset[] = [];

    const walk = async (handle: FileSystemDirectoryHandle, prefix: string, depth: number) => {
      if (depth > 4 || nextAssets.length >= 1000) return;
      const iter = (handle as unknown as { values: () => AsyncIterable<FileSystemHandle> }).values();
      for await (const entry of iter) {
        if (nextAssets.length >= 1000) break;
        if (entry.kind === 'directory') {
          await walk(entry as FileSystemDirectoryHandle, `${prefix}${entry.name}/`, depth + 1);
        } else if (entry.kind === 'file') {
          const file = await (entry as FileSystemFileHandle).getFile();
          if (file.size === 0) continue;
          const isBibleJson = /\.(json|xml|osis|usfx)$/i.test(file.name);
          const kind: MediaFileKind | 'bible' = isBibleJson ? 'bible' : classifyMediaFile(file);
          if (kind === 'other') continue;
          nextAssets.push({
            id: `${folderId}-${nextAssets.length}`,
            folderId,
            folderLabel: dirHandle.name,
            name: stripFileExtension(file.name),
            relativePath: `${prefix}${file.name}`,
            kind,
            mimeType: file.type || (kind === 'bible' ? 'application/json' : 'application/octet-stream'),
            sizeBytes: file.size,
            streamUrl: URL.createObjectURL(file),
            source: 'browser-fs',
            file,
          });
        }
      }
    };

    await walk(dirHandle, '', 0);
    browserMountedFolders.push({
      id: folderId,
      label: dirHandle.name,
      rootPath: dirHandle.name,
      addedAt: Date.now(),
      itemCount: nextAssets.length,
      source: 'browser-fs',
    });
    browserMountedAssets.push(...nextAssets);
    browserRevision += 1;
    emitLocalFoldersUpdated();
    return listLocalFoldersSnapshot();
  }

  // Fallback for Firefox/Safari or embedded iframes blocking showDirectoryPicker:
  return mountFilesFromDirectoryInput();
}

function mountFilesFromDirectoryInput(): Promise<LocalFoldersSnapshot | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    (input as unknown as { webkitdirectory?: boolean }).webkitdirectory = true;
    input.multiple = true;
    input.onchange = () => {
      const files = Array.from(input.files ?? []);
      if (files.length === 0) {
        resolve(null);
        return;
      }
      const firstRel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath || files[0].name;
      const folderName = firstRel.includes('/') ? firstRel.split('/')[0] : 'Local Folder';
      const folderId = `bfld-${Date.now().toString(36)}`;
      const nextAssets: LocalFolderMediaAsset[] = [];

      for (const file of files.slice(0, 1000)) {
        if (file.size === 0) continue;
        const isBibleJson = /\.(json|xml|osis|usfx)$/i.test(file.name);
        const kind: MediaFileKind | 'bible' = isBibleJson ? 'bible' : classifyMediaFile(file);
        if (kind === 'other') continue;
        const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
        nextAssets.push({
          id: `${folderId}-${nextAssets.length}`,
          folderId,
          folderLabel: folderName,
          name: stripFileExtension(file.name),
          relativePath: rel,
          kind,
          mimeType: file.type || (kind === 'bible' ? 'application/json' : 'application/octet-stream'),
          sizeBytes: file.size,
          streamUrl: URL.createObjectURL(file),
          source: 'browser-fs',
          file,
        });
      }

      browserMountedFolders.push({
        id: folderId,
        label: folderName,
        rootPath: folderName,
        addedAt: Date.now(),
        itemCount: nextAssets.length,
        source: 'browser-fs',
      });
      browserMountedAssets.push(...nextAssets);
      browserRevision += 1;
      emitLocalFoldersUpdated();
      void listLocalFoldersSnapshot().then(resolve);
    };
    input.click();
  });
}

export async function unmountLocalFolder(folderId: string): Promise<LocalFoldersSnapshot> {
  if (folderId.startsWith('bfld-')) {
    const idx = browserMountedFolders.findIndex((f) => f.id === folderId);
    if (idx >= 0) browserMountedFolders.splice(idx, 1);
    for (let i = browserMountedAssets.length - 1; i >= 0; i--) {
      if (browserMountedAssets[i].folderId === folderId) {
        if (browserMountedAssets[i].streamUrl.startsWith('blob:')) {
          URL.revokeObjectURL(browserMountedAssets[i].streamUrl);
        }
        browserMountedAssets.splice(i, 1);
      }
    }
    browserRevision += 1;
    emitLocalFoldersUpdated();
    return listLocalFoldersSnapshot();
  }

  if (await isRustServerAvailable()) {
    await fetch(`/api/local-folders/${encodeURIComponent(folderId)}`, { method: 'DELETE' });
    emitLocalFoldersUpdated();
  }
  return listLocalFoldersSnapshot();
}

export async function rescanLocalFolders(): Promise<LocalFoldersSnapshot> {
  if (await isRustServerAvailable()) {
    const res = await fetch('/api/local-folders/scan', { method: 'POST' });
    if (res.ok) {
      emitLocalFoldersUpdated();
      return mapServerLocalFolders((await res.json()) as ServerLocalFoldersSnapshot);
    }
  }
  return listLocalFoldersSnapshot();
}

export function createSlideForLocalFolderAsset(asset: LocalFolderMediaAsset): SlideItem {
  const kind: MediaFileKind = asset.kind === 'bible' ? 'other' : asset.kind;
  return {
    id: `local-${asset.id}`,
    label: asset.folderLabel,
    heading: asset.name,
    body: asset.streamUrl,
    footer: `Local Folder · ${formatBytes(asset.sizeBytes)}`,
    mediaRef: {
      id: `local-${asset.id}`,
      kind,
      mimeType: asset.mimeType,
      name: asset.name,
      streamUrl: asset.streamUrl,
    },
  };
}
