import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { MediaFileKind, SlideItem, StoredMediaMeta, StoredMediaRecord } from '../types';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const DB_NAME = 'selahcue_media_library_v1';
const DB_VERSION = 1;
const STORE_NAME = 'files';
const MEDIA_EVENT = 'selahcue:media-updated';

export const MAX_MEDIA_FILE_BYTES = 150 * 1024 * 1024; // 150 MB per file

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif', 'bmp', 'ico']);
const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv', 'mkv', 'avi']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus']);
const PDF_EXTS = new Set(['pdf']);

export function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx < 0) return '';
  return name.slice(idx + 1).toLowerCase();
}

export function stripFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx <= 0) return name.trim() || 'Untitled Media';
  return name.slice(0, idx).trim() || name.trim() || 'Untitled Media';
}

export function classifyMediaFile(file: Pick<File, 'name' | 'type'>): MediaFileKind {
  const mime = (file.type || '').toLowerCase();
  const ext = getFileExtension(file.name || '');

  if (mime === 'application/pdf' || PDF_EXTS.has(ext)) return 'pdf';
  if (mime.startsWith('image/') || IMAGE_EXTS.has(ext)) return 'image';
  if (mime.startsWith('video/') || VIDEO_EXTS.has(ext)) return 'video';
  if (mime.startsWith('audio/') || AUDIO_EXTS.has(ext)) return 'audio';
  return 'other';
}

export function inferMimeType(file: File, kind: MediaFileKind): string {
  if (file.type && file.type.trim()) return file.type.trim();
  const ext = getFileExtension(file.name);
  if (kind === 'pdf') return 'application/pdf';
  if (kind === 'image') {
    if (ext === 'svg') return 'image/svg+xml';
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    return `image/${ext || 'png'}`;
  }
  if (kind === 'video') {
    if (ext === 'mov') return 'video/quicktime';
    return `video/${ext || 'mp4'}`;
  }
  if (kind === 'audio') {
    if (ext === 'mp3') return 'audio/mpeg';
    return `audio/${ext || 'mpeg'}`;
  }
  return 'application/octet-stream';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function formatShortDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const total = Math.round(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

function emitMediaUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MEDIA_EVENT));
  }
}

export function subscribeMediaUpdates(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => callback();
  window.addEventListener(MEDIA_EVENT, handler);
  return () => window.removeEventListener(MEDIA_EVENT, handler);
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openMediaDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Offline IndexedDB storage is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
        store.createIndex('kind', 'kind', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Failed to open offline media database.'));
    };
  });
  return dbPromise;
}

function stripBlob(record: StoredMediaRecord): StoredMediaMeta {
  const { blob: _blob, ...meta } = record;
  return meta;
}

function makeMediaId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `med-${crypto.randomUUID()}`;
  }
  return `med-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

async function extractImageMeta(
  blob: Blob,
): Promise<{ width?: number; height?: number; thumbnailDataUrl?: string }> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.decoding = 'async';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = url;
    });
    const width = img.naturalWidth || img.width || undefined;
    const height = img.naturalHeight || img.height || undefined;

    let thumbnailDataUrl: string | undefined;
    if (width && height) {
      const maxEdge = 280;
      const scale = Math.min(1, maxEdge / Math.max(width, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        thumbnailDataUrl = canvas.toDataURL('image/jpeg', 0.78);
      }
    }
    return { width, height, thumbnailDataUrl };
  } catch {
    return {};
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function extractVideoMeta(
  blob: Blob,
): Promise<{ width?: number; height?: number; durationSec?: number; thumbnailDataUrl?: string }> {
  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Video metadata timeout')), 5000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Video metadata failed'));
      };
      video.src = url;
    });

    const width = video.videoWidth || undefined;
    const height = video.videoHeight || undefined;
    const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined;

    let thumbnailDataUrl: string | undefined;
    try {
      const targetTime = durationSec ? Math.min(0.8, durationSec * 0.15) : 0;
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('Frame seek timeout')), 3000);
        video.onseeked = () => {
          window.clearTimeout(timer);
          resolve();
        };
        video.currentTime = targetTime;
      });
      if (video.videoWidth && video.videoHeight) {
        const maxEdge = 280;
        const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          thumbnailDataUrl = canvas.toDataURL('image/jpeg', 0.72);
        }
      }
    } catch {
      // Frame thumbnail optional
    }

    return { width, height, durationSec, thumbnailDataUrl };
  } catch {
    return {};
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

async function extractPdfMeta(
  blob: Blob,
): Promise<{ pageCount?: number; thumbnailDataUrl?: string }> {
  try {
    const buffer = await blob.arrayBuffer();
    const loadingTask = getDocument({ data: buffer });
    const pdf = await loadingTask.promise;
    const pageCount = pdf.numPages || undefined;
    let thumbnailDataUrl: string | undefined;
    try {
      const page = await pdf.getPage(1);
      const viewport = page.getViewport({ scale: 1 });
      const targetWidth = 240;
      const scale = Math.min(1.5, targetWidth / Math.max(1, viewport.width));
      const scaled = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(scaled.width));
      canvas.height = Math.max(1, Math.round(scaled.height));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport: scaled }).promise;
        thumbnailDataUrl = canvas.toDataURL('image/jpeg', 0.78);
      }
      page.cleanup();
    } catch {
      // Thumbnail optional
    }
    await loadingTask.destroy();
    return { pageCount, thumbnailDataUrl };
  } catch {
    return {};
  }
}

export async function listMediaMeta(): Promise<StoredMediaMeta[]> {
  const db = await openMediaDb();
  return new Promise<StoredMediaMeta[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const rows = (req.result as StoredMediaRecord[] | undefined) ?? [];
      rows.sort((a, b) => b.createdAt - a.createdAt);
      resolve(rows.map(stripBlob));
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to load saved media files.'));
  });
}

export async function getMediaRecord(id: string): Promise<StoredMediaRecord | null> {
  if (!id) return null;
  const db = await openMediaDb();
  return new Promise<StoredMediaRecord | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);
    req.onsuccess = () => resolve((req.result as StoredMediaRecord | undefined) ?? null);
    req.onerror = () => reject(req.error ?? new Error('Failed to read media file.'));
  });
}

export interface SaveMediaResult {
  saved: StoredMediaMeta[];
  rejected: Array<{ name: string; reason: string }>;
}

export async function saveMediaFiles(files: File[] | FileList): Promise<SaveMediaResult> {
  const list = Array.from(files);
  const saved: StoredMediaMeta[] = [];
  const rejected: Array<{ name: string; reason: string }> = [];
  if (list.length === 0) return { saved, rejected };

  const db = await openMediaDb();

  for (const file of list) {
    if (file.size === 0) {
      rejected.push({ name: file.name, reason: 'File is empty.' });
      continue;
    }
    if (file.size > MAX_MEDIA_FILE_BYTES) {
      rejected.push({
        name: file.name,
        reason: `Exceeds the ${formatBytes(MAX_MEDIA_FILE_BYTES)} per-file limit.`,
      });
      continue;
    }

    const kind = classifyMediaFile(file);
    const mimeType = inferMimeType(file, kind);
    const now = Date.now();
    const record: StoredMediaRecord = {
      id: makeMediaId(),
      name: stripFileExtension(file.name),
      originalName: file.name,
      kind,
      mimeType,
      sizeBytes: file.size,
      createdAt: now,
      updatedAt: now,
      blob: file,
    };

    if (kind === 'image') {
      Object.assign(record, await extractImageMeta(file));
    } else if (kind === 'video') {
      Object.assign(record, await extractVideoMeta(file));
    } else if (kind === 'pdf') {
      Object.assign(record, await extractPdfMeta(file));
    }

    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Storage write failed.'));
        tx.onabort = () => reject(tx.error ?? new Error('Browser storage quota exceeded.'));
        tx.objectStore(STORE_NAME).put(record);
      });
      saved.push(stripBlob(record));
    } catch (err) {
      const message =
        err instanceof Error && err.message.toLowerCase().includes('quota')
          ? 'Browser offline storage is full. Delete unused files and try again.'
          : err instanceof Error
            ? err.message
            : 'Could not save file locally.';
      rejected.push({ name: file.name, reason: message });
    }
  }

  if (saved.length > 0) emitMediaUpdated();
  return { saved, rejected };
}

export async function renameMediaFile(id: string, nextName: string): Promise<StoredMediaMeta | null> {
  const cleaned = nextName.trim();
  if (!cleaned) throw new Error('File name cannot be empty.');
  const db = await openMediaDb();
  const existing = await getMediaRecord(id);
  if (!existing) return null;
  const updated: StoredMediaRecord = {
    ...existing,
    name: cleaned,
    updatedAt: Date.now(),
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Rename failed.'));
    tx.objectStore(STORE_NAME).put(updated);
  });
  emitMediaUpdated();
  return stripBlob(updated);
}

export async function updateMediaMetaPatch(
  id: string,
  patch: Partial<Pick<StoredMediaRecord, 'pageCount' | 'durationSec' | 'width' | 'height' | 'thumbnailDataUrl'>>,
): Promise<void> {
  const existing = await getMediaRecord(id);
  if (!existing) return;
  const db = await openMediaDb();
  const updated: StoredMediaRecord = {
    ...existing,
    ...patch,
    updatedAt: Date.now(),
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Metadata update failed.'));
    tx.objectStore(STORE_NAME).put(updated);
  });
  emitMediaUpdated();
}

export async function deleteMediaFile(id: string): Promise<void> {
  const db = await openMediaDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Delete failed.'));
    tx.objectStore(STORE_NAME).delete(id);
  });
  emitMediaUpdated();
}

export function createSlideForMedia(
  meta: StoredMediaMeta,
  pdfPage?: number,
): SlideItem {
  const page = meta.kind === 'pdf' ? Math.max(1, pdfPage ?? 1) : undefined;
  const totalPages = meta.kind === 'pdf' ? meta.pageCount : undefined;
  const label =
    meta.kind === 'pdf'
      ? `Page ${page}${totalPages ? ` / ${totalPages}` : ''}`
      : meta.kind.toUpperCase();

  return {
    id: `${meta.id}${page ? `-p${page}` : ''}`,
    label,
    heading: meta.name,
    body:
      meta.kind === 'image'
        ? 'Projected Image'
        : meta.kind === 'video'
          ? 'Projected Video'
          : meta.kind === 'pdf'
            ? `PDF Page ${page}${totalPages ? ` of ${totalPages}` : ''}`
            : meta.kind === 'audio'
              ? 'Audio Track'
              : meta.originalName,
    footer: `${meta.kind.toUpperCase()} · ${formatBytes(meta.sizeBytes)}`,
    mediaRef: {
      id: meta.id,
      kind: meta.kind,
      mimeType: meta.mimeType,
      name: meta.name,
      pdfPage: page,
      pdfTotalPages: totalPages,
      durationSec: meta.durationSec,
    },
  };
}

export function createSlidesForPdf(meta: StoredMediaMeta, totalPages?: number): SlideItem[] {
  const count = Math.max(1, Math.min(totalPages ?? meta.pageCount ?? 1, 200));
  return Array.from({ length: count }, (_, idx) => createSlideForMedia({ ...meta, pageCount: count }, idx + 1));
}
