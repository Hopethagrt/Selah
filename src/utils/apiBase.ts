// Desktop runtime API base helper.
//
// In the installed desktop app, the UI is loaded from the bundled frontend origin
// (tauri://localhost or http://tauri.localhost on Windows), while the local Rust
// HTTP/WebSocket server listens on http://127.0.0.1:<port>. Keeping all windows on
// the bundled origin makes Tauri commands and cross-window projection sync work.
// This module sends root-relative /api and /ws requests to the local Rust server.

let apiBaseUrl = '';
let patched = false;

function isTauriAssetOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const proto = window.location.protocol;
  const host = window.location.hostname;
  return proto === 'tauri:' || host === 'tauri.localhost' || host === 'asset.localhost';
}

export function getDesktopServerBaseUrl(): string {
  return apiBaseUrl;
}

/** Prefix a server-relative path (for example /api/local-media/...) with the desktop API base. */
export function resolveApiUrl(path: string): string {
  if (!apiBaseUrl) return path;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(path)) return path;
  return `${apiBaseUrl}${path.startsWith('/') ? path : `/${path}`}`;
}

function rewriteTarget(raw: string): string | null {
  if (!apiBaseUrl) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw, window.location.href);
  } catch {
    return null;
  }
  if (parsed.origin !== window.location.origin) return null;
  const pathname = parsed.pathname;
  const isApi =
    pathname === '/api' ||
    pathname.startsWith('/api/') ||
    pathname === '/ws' ||
    pathname.startsWith('/ws/');
  if (!isApi) return null;
  return `${apiBaseUrl}${pathname}${parsed.search}${parsed.hash}`;
}

function patchFetch(): void {
  const nativeFetch = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === 'string') {
      return nativeFetch(rewriteTarget(input) ?? input, init);
    }
    if (typeof Request !== 'undefined' && input instanceof Request) {
      const target = rewriteTarget(input.url);
      if (target) {
        return nativeFetch(new Request(target, input), init);
      }
      return nativeFetch(input, init);
    }
    if (typeof URL !== 'undefined' && input instanceof URL) {
      const target = rewriteTarget(input.href);
      if (target) {
        return nativeFetch(target, init);
      }
    }
    return nativeFetch(input as RequestInfo, init);
  }) as typeof window.fetch;
}

function patchWebSocket(): void {
  const NativeWebSocket = window.WebSocket;
  if (typeof NativeWebSocket !== 'function') return;
  class PatchedWebSocket extends NativeWebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      const raw = typeof url === 'string' ? url : url.toString();
      const target = rewriteTarget(raw);
      if (target) {
        super(target.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:'), protocols);
      } else {
        super(url, protocols);
      }
    }
  }
  window.WebSocket = PatchedWebSocket as unknown as typeof WebSocket;
}

function patchEventSource(): void {
  const NativeEventSource = window.EventSource;
  if (typeof NativeEventSource !== 'function') return;
  class PatchedEventSource extends NativeEventSource {
    constructor(url: string | URL, init?: EventSourceInit) {
      const raw = typeof url === 'string' ? url : url.toString();
      super(rewriteTarget(raw) ?? raw, init);
    }
  }
  window.EventSource = PatchedEventSource as unknown as typeof EventSource;
}

/**
 * Resolve the local Rust server URL and route /api and /ws traffic to it when the
 * UI runs from the bundled desktop origin. Safe to call in normal browsers.
 */
export async function initDesktopApiBase(): Promise<void> {
  if (patched || typeof window === 'undefined') return;
  if (!isTauriAssetOrigin()) return;
  const internals = (
    window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
      };
    }
  ).__TAURI_INTERNALS__;
  if (!internals || typeof internals.invoke !== 'function') return;
  try {
    const info = await internals.invoke<{ serverUrl?: string; server_url?: string }>(
      'get_desktop_info',
    );
    const raw = (info?.serverUrl || info?.server_url || '').trim();
    if (!raw) return;
    apiBaseUrl = raw.replace(/\/+$/, '');
    patchFetch();
    patchWebSocket();
    patchEventSource();
    patched = true;
  } catch {
    // Keep relative URLs when desktop info is unavailable
  }
}
