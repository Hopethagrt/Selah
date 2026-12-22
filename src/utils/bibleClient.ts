import type {
  BibleBookmarkRecord,
  BibleHighlightColor,
  BibleHighlightRecord,
  BibleSearchHit,
  BibleTestamentId,
  BibleVerseRecord,
  InstalledBibleTranslation,
} from '../types';
import type { ParsedCustomBiblePayload } from './bibleParsers';

type PendingCall = {
  resolve: (value: any) => void;
  reject: (err: Error) => void;
};

class BibleSqliteClient {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, PendingCall>();
  private searchCache = new Map<string, BibleSearchHit[]>();
  private readonly maxSearchCacheSize = 80;
  private backendMode: 'unknown' | 'rust-http' | 'wasm-worker' = 'unknown';
  private detectPromise: Promise<'rust-http' | 'wasm-worker'> | null = null;

  private async detectBackend(): Promise<'rust-http' | 'wasm-worker'> {
    if (this.backendMode !== 'unknown') return this.backendMode;
    if (this.detectPromise) return this.detectPromise;

    this.detectPromise = (async () => {
      if (typeof window === 'undefined' || !navigator.onLine) {
        this.backendMode = 'wasm-worker';
        return 'wasm-worker';
      }
      try {
        const res = await fetch('/api/health', { method: 'GET' });
        if (res.ok) {
          const data = (await res.json()) as { engine?: string };
          if (data?.engine === 'rust-axum') {
            this.backendMode = 'rust-http';
            return 'rust-http';
          }
        }
      } catch {
        // Offline or non-Rust server: use browser SQLite WASM worker
      }
      this.backendMode = 'wasm-worker';
      return 'wasm-worker';
    })();

    return this.detectPromise;
  }

  getEngineLabel(): 'rust-native' | 'sqlite-wasm' {
    return this.backendMode === 'rust-http' ? 'rust-native' : 'sqlite-wasm';
  }

  private async callRustHttp<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || `Bible server error (${res.status})`);
    }
    return data as T;
  }

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(
        new URL('../workers/bibleSqliteWorker.ts', import.meta.url),
        { type: 'module' },
      );
      this.worker.onmessage = (event: MessageEvent) => {
        const { id, ok, data, error } = event.data ?? {};
        const job = this.pending.get(id);
        if (!job) return;
        this.pending.delete(id);
        if (ok) job.resolve(data);
        else job.reject(new Error(error || 'Bible worker error'));
      };
      this.worker.onerror = (err) => {
        for (const job of this.pending.values()) {
          job.reject(new Error(err.message || 'Bible worker crashed'));
        }
        this.pending.clear();
      };
    }
    return this.worker;
  }

  private call<T>(type: string, payload?: unknown): Promise<T> {
    const worker = this.ensureWorker();
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ id, type, payload });
    });
  }

  async init() {
    const mode = await this.detectBackend();
    if (mode === 'rust-http') {
      return this.callRustHttp<{
        translations: InstalledBibleTranslation[];
        annotations: {
          bookmarks: BibleBookmarkRecord[];
          highlights: BibleHighlightRecord[];
        };
      }>('/api/bible/init');
    }
    return this.call<{
      translations: InstalledBibleTranslation[];
      annotations: {
        bookmarks: BibleBookmarkRecord[];
        highlights: BibleHighlightRecord[];
      };
    }>('INIT');
  }

  async getChapter(translationId: string, bookNumber: number, chapterNumber: number) {
    const mode = await this.detectBackend();
    if (mode === 'rust-http') {
      const params = new URLSearchParams({
        translationId,
        bookNumber: String(bookNumber),
        chapterNumber: String(chapterNumber),
      });
      return this.callRustHttp<BibleVerseRecord[]>(`/api/bible/chapter?${params.toString()}`);
    }
    return this.call<BibleVerseRecord[]>('GET_CHAPTER', {
      translationId,
      bookNumber,
      chapterNumber,
    });
  }

  async search(params: {
    query: string;
    translationId: string;
    testamentScope?: 'ALL' | BibleTestamentId;
    bookNumber?: number | null;
    limit?: number;
    spokenMatch?: boolean;
  }): Promise<BibleSearchHit[]> {
    const cacheKey = `${params.translationId.toUpperCase()}|${params.testamentScope ?? 'ALL'}|${params.bookNumber ?? ''}|${params.spokenMatch ? 1 : 0}|${params.limit ?? 60}|${params.query.trim().toLowerCase()}`;
    const cached = this.searchCache.get(cacheKey);
    if (cached) {
      this.searchCache.delete(cacheKey);
      this.searchCache.set(cacheKey, cached);
      return cached;
    }

    const mode = await this.detectBackend();
    const hits =
      mode === 'rust-http'
        ? await this.callRustHttp<BibleSearchHit[]>('/api/bible/search', {
            method: 'POST',
            body: JSON.stringify(params),
          })
        : await this.call<BibleSearchHit[]>('SEARCH', params);

    if (this.searchCache.size >= this.maxSearchCacheSize) {
      const oldestKey = this.searchCache.keys().next().value;
      if (oldestKey !== undefined) this.searchCache.delete(oldestKey);
    }
    this.searchCache.set(cacheKey, hits);
    return hits;
  }

  async installBundledTranslation(code: string, isDefault = false) {
    this.searchCache.clear();
    const mode = await this.detectBackend();
    if (mode === 'rust-http') {
      return this.callRustHttp<{
        installed: InstalledBibleTranslation;
        translations: InstalledBibleTranslation[];
      }>('/api/bible/install', {
        method: 'POST',
        body: JSON.stringify({ code, isDefault }),
      });
    }
    return this.call<{
      installed: InstalledBibleTranslation;
      translations: InstalledBibleTranslation[];
    }>('INSTALL_BUNDLED', { code, isDefault });
  }

  async importCustomTranslation(params: {
    code: string;
    name: string;
    language?: string;
    licenseNote?: string;
    isDefault?: boolean;
    verseTuples: ParsedCustomBiblePayload['verseTuples'];
  }) {
    this.searchCache.clear();
    const mode = await this.detectBackend();
    if (mode === 'rust-http') {
      return this.callRustHttp<{
        installed: InstalledBibleTranslation;
        translations: InstalledBibleTranslation[];
      }>('/api/bible/import', {
        method: 'POST',
        body: JSON.stringify(params),
      });
    }
    return this.call<{
      installed: InstalledBibleTranslation;
      translations: InstalledBibleTranslation[];
    }>('IMPORT_CUSTOM', params);
  }

  async setDefaultTranslation(code: string) {
    const mode = await this.detectBackend();
    if (mode === 'rust-http') {
      return this.callRustHttp<InstalledBibleTranslation[]>('/api/bible/default', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
    }
    return this.call<InstalledBibleTranslation[]>('SET_DEFAULT', { code });
  }

  async removeTranslation(code: string) {
    this.searchCache.clear();
    const mode = await this.detectBackend();
    if (mode === 'rust-http') {
      return this.callRustHttp<InstalledBibleTranslation[]>('/api/bible/remove', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
    }
    return this.call<InstalledBibleTranslation[]>('REMOVE_TRANSLATION', { code });
  }

  async toggleBookmark(params: {
    translationId: string;
    bookNumber: number;
    chapterNumber: number;
    verseNumber: number;
    refKey: string;
    label?: string;
  }) {
    const mode = await this.detectBackend();
    if (mode === 'rust-http') {
      return this.callRustHttp<{
        bookmarks: BibleBookmarkRecord[];
        highlights: BibleHighlightRecord[];
      }>('/api/bible/bookmark', {
        method: 'POST',
        body: JSON.stringify(params),
      });
    }
    return this.call<{
      bookmarks: BibleBookmarkRecord[];
      highlights: BibleHighlightRecord[];
    }>('TOGGLE_BOOKMARK', params);
  }

  async setHighlight(params: {
    translationId: string;
    bookNumber: number;
    chapterNumber: number;
    verseNumber: number;
    color: BibleHighlightColor | null;
  }) {
    const mode = await this.detectBackend();
    if (mode === 'rust-http') {
      return this.callRustHttp<{
        bookmarks: BibleBookmarkRecord[];
        highlights: BibleHighlightRecord[];
      }>('/api/bible/highlight', {
        method: 'POST',
        body: JSON.stringify(params),
      });
    }
    return this.call<{
      bookmarks: BibleBookmarkRecord[];
      highlights: BibleHighlightRecord[];
    }>('SET_HIGHLIGHT', params);
  }
}

export const bibleClient = new BibleSqliteClient();
