import type { MediaFileKind, SlideItem } from '../types';
import { classifyMediaFile, formatBytes, stripFileExtension } from './mediaStore';
import type { ShortcutActionId } from './shortcuts';

export interface DesktopMonitorInfo {
  index: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor: number;
  isPrimary: boolean;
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

export async function getDesktopRuntimeInfo(): Promise<{
  desktop: boolean;
  platform: string;
  monitors: DesktopMonitorInfo[];
}> {
  if (isTauriDesktop()) {
    try {
      const info = await tauriInvoke<{
        desktop: boolean;
        platform: string;
        monitors: DesktopMonitorInfo[];
      }>('get_desktop_info');
      return info;
    } catch {
      // Fallback below
    }
  }

  // Browser Window Management API if available
  const monitors: DesktopMonitorInfo[] = [];
  if (typeof window !== 'undefined') {
    const winWithScreens = window as unknown as {
      getScreenDetails?: () => Promise<{
        screens: Array<{
          label?: string;
          availLeft: number;
          availTop: number;
          availWidth: number;
          availHeight: number;
          devicePixelRatio?: number;
          isPrimary?: boolean;
        }>;
      }>;
    };
    if (typeof winWithScreens.getScreenDetails === 'function') {
      try {
        const perm = await navigator.permissions?.query?.({ name: 'window-management' as PermissionName });
        if (!perm || perm.state === 'granted') {
          const details = await winWithScreens.getScreenDetails();
          details.screens.forEach((s, idx) => {
            monitors.push({
              index: idx,
              name: s.label || `Display ${idx + 1}`,
              x: s.availLeft,
              y: s.availTop,
              width: s.availWidth,
              height: s.availHeight,
              scaleFactor: s.devicePixelRatio ?? 1,
              isPrimary: Boolean(s.isPrimary ?? idx === 0),
            });
          });
        }
      } catch {
        // Permission not granted yet
      }
    }
    if (monitors.length === 0 && window.screen) {
      monitors.push({
        index: 0,
        name: 'Primary Display',
        x: 0,
        y: 0,
        width: window.screen.width,
        height: window.screen.height,
        scaleFactor: window.devicePixelRatio || 1,
        isPrimary: true,
      });
    }
  }

  return {
    desktop: false,
    platform: typeof navigator !== 'undefined' ? navigator.platform : 'web',
    monitors,
  };
}

export async function requestDisplayPermissionAndList(): Promise<DesktopMonitorInfo[]> {
  if (isTauriDesktop()) {
    return tauriInvoke<DesktopMonitorInfo[]>('list_monitors');
  }
  const winWithScreens = window as unknown as {
    getScreenDetails?: () => Promise<{
      screens: Array<{
        label?: string;
        availLeft: number;
        availTop: number;
        availWidth: number;
        availHeight: number;
        devicePixelRatio?: number;
        isPrimary?: boolean;
      }>;
    }>;
  };
  if (typeof winWithScreens.getScreenDetails === 'function') {
    const details = await winWithScreens.getScreenDetails();
    return details.screens.map((s, idx) => ({
      index: idx,
      name: s.label || `Display ${idx + 1}`,
      x: s.availLeft,
      y: s.availTop,
      width: s.availWidth,
      height: s.availHeight,
      scaleFactor: s.devicePixelRatio ?? 1,
      isPrimary: Boolean(s.isPrimary ?? idx === 0),
    }));
  }
  return (await getDesktopRuntimeInfo()).monitors;
}

export async function openProjectionDisplays(
  target: 'audience' | 'stage' | 'both',
): Promise<{ placed: boolean; monitors: DesktopMonitorInfo[]; note: string }> {
  if (isTauriDesktop()) {
    const monitors = await tauriInvoke<DesktopMonitorInfo[]>('open_projection_displays', { target });
    const externals = monitors.filter((m) => !m.isPrimary);
    return {
      placed: true,
      monitors,
      note:
        externals.length > 0
          ? `Placed ${target === 'both' ? 'Audience & Stage' : target} onto ${externals.map((e) => e.name).join(' / ')}`
          : `Opened ${target === 'both' ? 'Audience & Stage' : target} window`,
    };
  }

  // Browser / PWA Window Management check
  const monitors = await requestDisplayPermissionAndList().catch(() => []);
  const externals = monitors.filter((m) => !m.isPrimary);
  return {
    placed: false,
    monitors,
    note:
      externals.length > 0
        ? `Detected ${externals.length} external display(s) (${externals.map((e) => e.name).join(', ')}). Open Stage/Audience links onto those screens.`
        : 'Only 1 browser screen detected. Use the Stage / Audience header links to open projection views.',
  };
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

export async function listLocalFoldersSnapshot(): Promise<LocalFoldersSnapshot> {
  if (await isRustServerAvailable()) {
    try {
      const res = await fetch('/api/local-folders');
      if (res.ok) {
        const data = (await res.json()) as {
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
        };
        return {
          revision: data.revision,
          folders: data.folders.map((f) => ({ ...f, source: 'rust-native' as const })),
          assets: data.assets.map((a) => ({ ...a, source: 'rust-native' as const })),
        };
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
    const snap = (await res.json()) as LocalFoldersSnapshot;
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
      return (await res.json()) as LocalFoldersSnapshot;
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
