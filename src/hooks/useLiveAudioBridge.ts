import { useCallback, useEffect, useRef, useState } from 'react';
import type { KaldiRecognizer, Model } from 'vosk-browser';
import {
  downsampleTo16k,
  float32ToBase64Pcm16,
  Pcm24kPlaybackQueue,
  StreamingResampler16k,
} from '../utils/audioPcm';

export type LiveBridgeMode = 'off' | 'transcribe' | 'translate';
export type LiveModeTarget = 'transcribe' | 'translate';
export type MicErrorKind =
  | 'system_permission'
  | 'browser_permission'
  | 'no_device'
  | 'connection'
  | null;
export type SpeechModelStatus = 'idle' | 'checking' | 'downloading' | 'ready' | 'error';

interface UseLiveAudioBridgeOptions {
  onPartialTranscript?: (text: string) => void;
  onFinalTranscript?: (text: string) => void;
  onTranslationCaptions?: (source: string, translated: string) => void;
}

interface LiveConfig {
  targetLang?: string;
  voice?: string;
}

// Fast streaming Vosk small English acoustic model (~41 MB, chunked same-origin proxy + fallback, cached permanently in Cache API)
const VOSK_CACHE_NAME = 'selahcue-vosk-models-v1';
const VOSK_PROXY_URL = '/api/vosk-model';
const VOSK_STATUS_URL = '/api/vosk-model/status';
const VOSK_FALLBACK_URL =
  'https://ccoreilly.github.io/vosk-browser/models/vosk-model-small-en-us-0.15.tar.gz';
const VOSK_MIN_MODEL_BYTES = 10_000_000;
const VOSK_EXPECTED_BYTES = 41_184_862;
const VOSK_DEFAULT_CHUNK_BYTES = 4 * 1024 * 1024;
const SAMPLE_RATE = 16000;
const CAPTURE_BUFFER_SIZE = 2048; // ~43ms at 48 kHz for snappy streaming partials

function classifyAudioError(err: unknown): { kind: MicErrorKind; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  const name = err instanceof DOMException ? err.name : '';

  if (lower.includes('permission denied by system') || lower.includes('system')) {
    return {
      kind: 'system_permission',
      message:
        'Microphone access was blocked by your operating system. Enable mic privacy permission or upload an audio clip.',
    };
  }
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || lower.includes('permission')) {
    return {
      kind: 'browser_permission',
      message: 'Browser microphone permission was denied. Allow mic access in site settings.',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      kind: 'no_device',
      message: 'No active microphone input device was found. Connect a mic or load an audio clip.',
    };
  }
  return { kind: 'connection', message: msg || 'Microphone or offline speech setup failed.' };
}

function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    sumSq += samples[i] * samples[i];
  }
  return Math.sqrt(sumSq / samples.length);
}

async function readCachedVoskBlob(): Promise<Blob | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(VOSK_CACHE_NAME);
    for (const key of [VOSK_PROXY_URL, VOSK_FALLBACK_URL]) {
      const hit = await cache.match(key);
      if (!hit) continue;
      const blob = await hit.blob();
      if (blob.size >= VOSK_MIN_MODEL_BYTES) {
        return blob;
      }
      await cache.delete(key);
    }
  } catch {
    // Ignore cache access issues
  }
  return null;
}

async function isVoskModelCached(): Promise<boolean> {
  const blob = await readCachedVoskBlob();
  return blob !== null;
}

async function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchWithTimeout(
  url: string,
  parentSignal: AbortSignal,
  timeoutMs: number,
): Promise<{ res: Response; timedOut: () => boolean; clear: () => void }> {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  parentSignal.addEventListener('abort', onParentAbort, { once: true });
  let didTimeout = false;
  const timer = window.setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, timeoutMs);
  const clear = () => {
    window.clearTimeout(timer);
    parentSignal.removeEventListener('abort', onParentAbort);
  };
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
    });
    return { res, timedOut: () => didTimeout, clear };
  } catch (err) {
    clear();
    if (didTimeout) {
      throw new Error('Speech model download timed out.');
    }
    throw err;
  }
}

async function downloadViaSameOriginChunks(
  signal: AbortSignal,
  onProgress: (pct: number, cached: boolean) => void,
): Promise<Blob> {
  // 1. Ensure server has the model warmed on disk (short status polls avoid any proxy request timeout)
  const warmupDeadline = Date.now() + 150_000;
  let totalBytes = VOSK_EXPECTED_BYTES;
  let chunkSize = VOSK_DEFAULT_CHUNK_BYTES;
  let ready = false;

  while (!signal.aborted && Date.now() < warmupDeadline) {
    const { res, clear } = await fetchWithTimeout(VOSK_STATUS_URL, signal, 15_000);
    let data: {
      ready?: boolean;
      downloadedBytes?: number;
      totalBytes?: number;
      chunkSize?: number;
      error?: string | null;
    };
    try {
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      data = (await res.json()) as typeof data;
    } finally {
      clear();
    }

    if (typeof data.totalBytes === 'number' && data.totalBytes >= VOSK_MIN_MODEL_BYTES) {
      totalBytes = data.totalBytes;
    }
    if (typeof data.chunkSize === 'number' && data.chunkSize >= 512 * 1024) {
      chunkSize = data.chunkSize;
    }

    if (data.ready) {
      ready = true;
      break;
    }
    if (data.error) {
      throw new Error(data.error);
    }

    const serverBytes = typeof data.downloadedBytes === 'number' ? data.downloadedBytes : 0;
    const prepPct = Math.min(35, Math.max(1, Math.round((serverBytes / totalBytes) * 35)));
    onProgress(prepPct, false);
    await sleepWithAbort(450, signal);
  }

  if (!ready) {
    throw new Error(
      signal.aborted ? 'Model download canceled.' : 'Server speech cache timed out.',
    );
  }

  onProgress(36, false);

  // 2. Fetch model in small ~4 MiB slices so no response ever approaches proxy/gateway limits
  const parts: ArrayBuffer[] = [];
  let offset = 0;

  while (offset < totalBytes) {
    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const end = Math.min(totalBytes - 1, offset + chunkSize - 1);
    const expectedLen = end - offset + 1;
    let sliceBuf: ArrayBuffer | null = null;
    let chunkErr: unknown = null;

    for (let attempt = 0; attempt < 3; attempt++) {
      if (signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const { res, timedOut, clear } = await fetchWithTimeout(
        `${VOSK_PROXY_URL}?start=${offset}&end=${end}`,
        signal,
        35_000,
      );
      try {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const buf = await res.arrayBuffer();
        if (buf.byteLength !== expectedLen) {
          throw new Error(`Incomplete slice (${buf.byteLength}/${expectedLen} bytes).`);
        }
        sliceBuf = buf;
        break;
      } catch (err) {
        chunkErr = timedOut() ? new Error('Speech model chunk download timed out.') : err;
        if (signal.aborted) throw chunkErr;
        if (attempt < 2) {
          await sleepWithAbort(500 * (attempt + 1), signal);
        }
      } finally {
        clear();
      }
    }

    if (!sliceBuf) {
      throw chunkErr instanceof Error ? chunkErr : new Error('Failed to download model slice.');
    }

    parts.push(sliceBuf);
    offset = end + 1;
    const pct = Math.min(98, Math.max(36, 36 + Math.round((offset / totalBytes) * 62)));
    onProgress(pct, false);
  }

  const blob = new Blob(parts, { type: 'application/gzip' });
  if (blob.size < VOSK_MIN_MODEL_BYTES || blob.size !== totalBytes) {
    throw new Error('Downloaded speech model is incomplete.');
  }
  return blob;
}

async function downloadModelFromUrl(
  url: string,
  signal: AbortSignal,
  onProgress: (pct: number, cached: boolean) => void,
  stallTimeoutMs = 90_000,
): Promise<Blob> {
  const attemptController = new AbortController();
  const onParentAbort = () => attemptController.abort();
  signal.addEventListener('abort', onParentAbort, { once: true });

  // Stall timer: abort only if connection or chunk stream stops advancing for stallTimeoutMs
  let stallTimer: number | null = null;
  let timedOut = false;
  const resetStallTimer = () => {
    if (stallTimer !== null) window.clearTimeout(stallTimer);
    stallTimer = window.setTimeout(() => {
      timedOut = true;
      attemptController.abort();
    }, stallTimeoutMs);
  };

  resetStallTimer();
  try {
    const res = await fetch(url, {
      signal: attemptController.signal,
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const headerBytes = Number(res.headers.get('content-length') || 0);
    const denom = headerBytes > 0 ? headerBytes : VOSK_EXPECTED_BYTES;

    if (!res.body) {
      const blob = await res.blob();
      if (blob.size < VOSK_MIN_MODEL_BYTES) {
        throw new Error('Downloaded speech model is incomplete.');
      }
      return blob;
    }

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    let lastPct = -1;

    while (true) {
      const { done, value } = await reader.read();
      resetStallTimer();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        loaded += value.byteLength;
        const pct = Math.min(98, Math.max(1, Math.round((loaded / denom) * 98)));
        if (pct !== lastPct) {
          lastPct = pct;
          onProgress(pct, false);
        }
      }
    }

    const blob = new Blob(chunks as BlobPart[], { type: 'application/gzip' });
    if (blob.size < VOSK_MIN_MODEL_BYTES) {
      throw new Error('Downloaded speech model is incomplete.');
    }
    return blob;
  } catch (err) {
    if (timedOut) {
      throw new Error('Speech model download timed out.');
    }
    throw err;
  } finally {
    if (stallTimer !== null) window.clearTimeout(stallTimer);
    signal.removeEventListener('abort', onParentAbort);
  }
}

async function fetchVoskModelBlob(
  signal: AbortSignal,
  onProgress: (pct: number, cached: boolean) => void,
): Promise<Blob> {
  const cachedBlob = await readCachedVoskBlob();
  if (cachedBlob) {
    onProgress(100, true);
    return cachedBlob;
  }

  let blob: Blob | null = null;
  let lastError: unknown = null;

  try {
    blob = await downloadViaSameOriginChunks(signal, onProgress);
  } catch (err) {
    lastError = err;
    if (signal.aborted) throw err;
  }

  if (!blob && !signal.aborted) {
    try {
      blob = await downloadModelFromUrl(VOSK_FALLBACK_URL, signal, onProgress, 90_000);
    } catch (err) {
      lastError = err;
      if (signal.aborted) throw err;
    }
  }

  if (!blob) {
    const rawMsg = lastError instanceof Error ? lastError.message : String(lastError || '');
    const friendly =
      rawMsg.toLowerCase().includes('failed to fetch') || !rawMsg
        ? 'Unable to download offline speech model (network blocked or offline). Check your connection and retry.'
        : `Unable to download offline speech model (${rawMsg}).`;
    throw new Error(friendly);
  }

  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(VOSK_CACHE_NAME);
      await cache.put(
        VOSK_PROXY_URL,
        new Response(blob.slice(), {
          headers: { 'Content-Type': 'application/gzip' },
        }),
      );
    } catch {
      // Ignore cache quota errors; model still runs from memory for this session
    }
  }

  onProgress(98, false);
  return blob;
}

export function useLiveAudioBridge(options: UseLiveAudioBridgeOptions) {
  const [mode, setMode] = useState<LiveBridgeMode>('off');
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<MicErrorKind>(null);
  const [errorMode, setErrorMode] = useState<LiveModeTarget | null>(null);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [transcriptHistory, setTranscriptHistory] = useState<string[]>([]);
  const [translationPairs, setTranslationPairs] = useState<
    Array<{ id: string; source: string; translated: string; timestamp: string }>
  >([]);
  const [playTranslatedAudio, setPlayTranslatedAudio] = useState(true);

  // Offline Vosk streaming model state (reuses existing UI properties with zero layout changes)
  const [whisperStatus, setWhisperStatus] = useState<SpeechModelStatus>('checking');
  const [whisperProgress, setWhisperProgress] = useState(0);
  const [whisperCached, setWhisperCached] = useState(false);
  const [whisperTranscribing, setWhisperTranscribing] = useState(false);
  const [whisperError, setWhisperError] = useState<string | null>(null);

  const voskModelRef = useRef<Model | null>(null);
  const voskRecognizerRef = useRef<KaldiRecognizer | null>(null);
  const modelBlobUrlRef = useRef<string | null>(null);
  const modelLoadPromiseRef = useRef<Promise<Model> | null>(null);
  const downloadAbortRef = useRef<AbortController | null>(null);

  // Live translation (cloud WebSocket/SSE) refs
  const wsRef = useRef<WebSocket | null>(null);
  const wsReadyRef = useRef(false);
  const httpSessionIdRef = useRef<string | null>(null);
  const sseRef = useRef<EventSource | null>(null);
  const httpBufferRef = useRef<string[]>([]);
  const httpFlushTimerRef = useRef<number | null>(null);
  const fallingBackRef = useRef(false);
  const intentionalCloseRef = useRef(false);

  // Shared audio refs
  const inputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const fileLevelRef = useRef(0);
  const fileTimerRef = useRef<number | null>(null);
  const playbackRef = useRef<Pcm24kPlaybackQueue | null>(null);
  const latestSourceRef = useRef('');
  const latestTranslatedRef = useRef('');
  const lastPartialRef = useRef('');

  const playAudioRef = useRef(playTranslatedAudio);
  playAudioRef.current = playTranslatedAudio;
  const onPartialRef = useRef(options.onPartialTranscript);
  onPartialRef.current = options.onPartialTranscript;
  const onFinalRef = useRef(options.onFinalTranscript);
  onFinalRef.current = options.onFinalTranscript;
  const onCaptionRef = useRef(options.onTranslationCaptions);
  onCaptionRef.current = options.onTranslationCaptions;

  // Check local Cache API instantly on mount (zero network request)
  useEffect(() => {
    let active = true;
    void isVoskModelCached().then((cached) => {
      if (!active) return;
      setWhisperCached(cached);
      if (!voskModelRef.current) setWhisperStatus('idle');
    });
    return () => {
      active = false;
      downloadAbortRef.current?.abort();
      try {
        voskRecognizerRef.current?.remove();
      } catch {
        // Ignore cleanup errors
      }
      voskRecognizerRef.current = null;
      try {
        voskModelRef.current?.terminate();
      } catch {
        // Ignore cleanup errors
      }
      voskModelRef.current = null;
      if (modelBlobUrlRef.current) {
        URL.revokeObjectURL(modelBlobUrlRef.current);
        modelBlobUrlRef.current = null;
      }
    };
  }, []);

  const ensureVoskModel = useCallback(async (): Promise<Model> => {
    if (voskModelRef.current && voskModelRef.current.ready) {
      setWhisperStatus('ready');
      setWhisperCached(true);
      setWhisperProgress(100);
      return voskModelRef.current;
    }
    if (modelLoadPromiseRef.current) return modelLoadPromiseRef.current;

    const controller = new AbortController();
    downloadAbortRef.current = controller;
    setWhisperError(null);
    setWhisperStatus('downloading');
    setWhisperProgress(1);

    const promise = (async () => {
      try {
        const blob = await fetchVoskModelBlob(controller.signal, (pct, wasCached) => {
          if (wasCached) setWhisperCached(true);
          setWhisperProgress(pct);
        });

        if (controller.signal.aborted) {
          throw new Error('Model download canceled.');
        }

        if (modelBlobUrlRef.current) {
          URL.revokeObjectURL(modelBlobUrlRef.current);
        }
        const blobUrl = URL.createObjectURL(blob);
        modelBlobUrlRef.current = blobUrl;

        setWhisperCached(true);
        setWhisperProgress(99);

        // Lazy-load vosk-browser so initial page load avoids parsing ~5.8MB WASM wrapper until needed
        const { createModel } = await import('vosk-browser');
        // logLevel -1 suppresses verbose Kaldi console output
        const model = await createModel(blobUrl, -1);

        if (controller.signal.aborted) {
          model.terminate();
          throw new Error('Model download canceled.');
        }

        voskModelRef.current = model;
        setWhisperCached(true);
        setWhisperProgress(100);
        setWhisperError(null);
        setWhisperStatus('ready');
        return model;
      } catch (err) {
        const msg =
          controller.signal.aborted
            ? 'Model download canceled.'
            : err instanceof Error
              ? err.message
              : 'Unable to load offline Vosk speech model.';
        if (!controller.signal.aborted) {
          setWhisperStatus('error');
          setWhisperError(msg);
        } else {
          setWhisperStatus('idle');
          setWhisperProgress(0);
        }
        throw new Error(msg);
      } finally {
        if (downloadAbortRef.current === controller) {
          downloadAbortRef.current = null;
        }
        modelLoadPromiseRef.current = null;
      }
    })();

    modelLoadPromiseRef.current = promise;
    return promise;
  }, []);

  const preloadWhisper = useCallback(async () => {
    await ensureVoskModel();
  }, [ensureVoskModel]);

  const cancelWhisperDownload = useCallback(() => {
    downloadAbortRef.current?.abort();
    downloadAbortRef.current = null;
    modelLoadPromiseRef.current = null;
    setWhisperStatus('idle');
    setWhisperProgress(0);
    setWhisperError(null);
    setConnecting(false);
  }, []);

  const attachRecognizerListeners = useCallback((recognizer: KaldiRecognizer) => {
    lastPartialRef.current = '';
    recognizer.on('partialresult', (msg) => {
      if (msg.event !== 'partialresult') return;
      const partial = String(msg.result?.partial ?? '').trim();
      if (!partial || partial === lastPartialRef.current) return;
      lastPartialRef.current = partial;
      setWhisperTranscribing(true);
      setInterimTranscript(partial);
      onPartialRef.current?.(partial);
    });

    recognizer.on('result', (msg) => {
      if (msg.event !== 'result') return;
      const text = String(msg.result?.text ?? '').trim();
      lastPartialRef.current = '';
      setWhisperTranscribing(false);
      setInterimTranscript('');
      if (text) {
        setTranscriptHistory((prev) => [...prev.slice(-29), text]);
        onFinalRef.current?.(text);
      }
    });

    recognizer.on('error', (msg) => {
      if (msg.event !== 'error') return;
      setWhisperError(String(msg.error || 'Offline recognizer error.'));
    });
  }, []);

  const stopSession = useCallback(() => {
    intentionalCloseRef.current = true;
    fallingBackRef.current = false;
    wsReadyRef.current = false;

    if (fileTimerRef.current !== null) window.clearInterval(fileTimerRef.current);
    fileTimerRef.current = null;

    if (voskRecognizerRef.current) {
      const rec = voskRecognizerRef.current;
      voskRecognizerRef.current = null;
      try {
        rec.retrieveFinalResult();
      } catch {
        // Ignore final flush error
      }
      try {
        rec.remove();
      } catch {
        // Ignore removal error
      }
    }

    if (httpFlushTimerRef.current !== null) window.clearInterval(httpFlushTimerRef.current);
    httpFlushTimerRef.current = null;
    httpBufferRef.current = [];

    if (sseRef.current) {
      const sse = sseRef.current;
      sseRef.current = null;
      sse.onmessage = sse.onerror = null;
      sse.close();
    }

    if (httpSessionIdRef.current) {
      const id = httpSessionIdRef.current;
      httpSessionIdRef.current = null;
      void fetch(`/api/live-session/${id}/stop`, { method: 'POST' }).catch(() => {});
    }

    try {
      processorRef.current?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    processorRef.current = null;
    try {
      analyserRef.current?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    analyserRef.current = null;
    fileLevelRef.current = 0;

    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;

    if (inputCtxRef.current && inputCtxRef.current.state !== 'closed') {
      void inputCtxRef.current.close();
    }
    inputCtxRef.current = null;

    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      ws.onmessage = ws.onerror = ws.onclose = null;
      try {
        ws.close();
      } catch {
        // Ignore close errors
      }
    }

    playbackRef.current?.close();
    playbackRef.current = null;
    lastPartialRef.current = '';
    setWhisperTranscribing(false);
    setConnecting(false);
    setInterimTranscript('');
    setMode('off');
  }, []);

  useEffect(() => stopSession, [stopSession]);

  const failSession = useCallback(
    (targetMode: LiveModeTarget, kind: MicErrorKind, message: string) => {
      setErrorKind(kind);
      setErrorMode(targetMode);
      setError(message);
      stopSession();
    },
    [stopSession],
  );

  // Cloud translation payload handler (used only when targetMode === 'translate')
  const handleServerPayload = useCallback(
    (msg: Record<string, unknown>, targetMode: LiveModeTarget) => {
      if (msg.ready) {
        setConnecting(false);
        setMode(targetMode);
      }
      if (msg.error) {
        failSession(targetMode, 'connection', String(msg.error));
        return;
      }
      if (msg.interimTranscript) setInterimTranscript(String(msg.interimTranscript));
      if (msg.transcript) {
        const text = String(msg.transcript).trim();
        if (text) {
          setInterimTranscript('');
          setTranscriptHistory((prev) => [...prev.slice(-29), text]);
          onFinalRef.current?.(text);
        }
      }
      if (msg.inputTranscript) {
        const srcText = String(msg.inputTranscript).trim();
        if (srcText) {
          latestSourceRef.current = srcText;
          onCaptionRef.current?.(srcText, latestTranslatedRef.current);
        }
      }
      if (msg.outputTranscript) {
        const outText = String(msg.outputTranscript).trim();
        if (outText) {
          latestTranslatedRef.current = outText;
          onCaptionRef.current?.(latestSourceRef.current, outText);
          setTranslationPairs((prev) => [
            ...prev.slice(-24),
            {
              id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              source: latestSourceRef.current,
              translated: outText,
              timestamp: new Date().toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              }),
            },
          ]);
        }
      }
      if (msg.audio && playAudioRef.current) playbackRef.current?.enqueueBase64(String(msg.audio));
      if (msg.interrupted) playbackRef.current?.interrupt();
    },
    [failSession],
  );

  const sendPcmChunk = useCallback((base64Pcm: string) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && wsReadyRef.current) {
      ws.send(JSON.stringify({ audio: base64Pcm }));
      return;
    }
    if (httpBufferRef.current.length < 40) httpBufferRef.current.push(base64Pcm);
  }, []);

  const startHttpFallback = useCallback(
    async (targetMode: LiveModeTarget, config?: LiveConfig) => {
      if (fallingBackRef.current || intentionalCloseRef.current) return;
      fallingBackRef.current = true;

      try {
        const res = await fetch('/api/live-session/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: targetMode,
            targetLang: config?.targetLang || 'es',
            voice: config?.voice || '',
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.sessionId) {
          throw new Error(data.error || 'Could not start live translation session.');
        }

        const sessionId = String(data.sessionId);
        if (intentionalCloseRef.current) {
          void fetch(`/api/live-session/${sessionId}/stop`, { method: 'POST' }).catch(() => {});
          return;
        }
        httpSessionIdRef.current = sessionId;

        const sse = new EventSource(`/api/live-session/${sessionId}/events`);
        sseRef.current = sse;

        sse.onmessage = (event) => {
          if (sseRef.current !== sse) return;
          try {
            handleServerPayload(JSON.parse(event.data), targetMode);
          } catch {
            // Ignore malformed SSE event
          }
        };

        sse.onerror = () => {
          if (sseRef.current === sse && !intentionalCloseRef.current) {
            failSession(targetMode, 'connection', 'Live translation stream disconnected.');
          }
        };

        httpFlushTimerRef.current = window.setInterval(async () => {
          const id = httpSessionIdRef.current;
          if (!id || httpBufferRef.current.length === 0) return;
          const chunks = httpBufferRef.current.splice(0, 12);
          try {
            const flushRes = await fetch(`/api/live-session/${id}/audio`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ chunks }),
            });
            if (!flushRes.ok && httpSessionIdRef.current === id && !intentionalCloseRef.current) {
              const errBody = await flushRes.json().catch(() => ({}));
              failSession(targetMode, 'connection', errBody.error || 'Live stream closed.');
            }
          } catch {
            // Transient network hiccup
          }
        }, 250);

        setConnecting(false);
        setMode(targetMode);
      } catch (err) {
        failSession(
          targetMode,
          'connection',
          err instanceof Error ? err.message : 'Unable to establish live translation stream.',
        );
      } finally {
        fallingBackRef.current = false;
      }
    },
    [failSession, handleServerPayload],
  );

  const openTranslateTransport = useCallback(
    (config?: LiveConfig) => {
      intentionalCloseRef.current = false;
      wsReadyRef.current = false;
      playbackRef.current = new Pcm24kPlaybackQueue();

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const params = new URLSearchParams();
      if (config?.targetLang) params.set('targetLang', config.targetLang);
      if (config?.voice) params.set('voice', config.voice);
      const query = params.toString();
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/translate${query ? `?${query}` : ''}`);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        if (wsRef.current !== ws) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.ready) {
            wsReadyRef.current = true;
            for (const c of httpBufferRef.current.splice(0)) ws.send(JSON.stringify({ audio: c }));
          }
          handleServerPayload(msg, 'translate');
        } catch {
          // Ignore malformed message
        }
      };

      const fallbackOrDisconnect = (msg: string) => {
        if (wsRef.current !== ws) return;
        if (!wsReadyRef.current && !intentionalCloseRef.current) {
          wsRef.current = null;
          void startHttpFallback('translate', config);
        } else if (!intentionalCloseRef.current) {
          failSession('translate', 'connection', msg);
        }
      };

      ws.onerror = () => fallbackOrDisconnect('Live translation connection interrupted.');
      ws.onclose = () => {
        if (wsRef.current !== ws) return;
        if (!wsReadyRef.current && !intentionalCloseRef.current) {
          wsRef.current = null;
          void startHttpFallback('translate', config);
        } else if (!fallingBackRef.current && !httpSessionIdRef.current) {
          setConnecting(false);
          setMode('off');
        }
      };
    },
    [failSession, handleServerPayload, startHttpFallback],
  );

  const beginSession = useCallback(
    (targetMode: LiveModeTarget) => {
      stopSession();
      setError(null);
      setErrorKind(null);
      setErrorMode(null);
      setConnecting(true);
      intentionalCloseRef.current = false;
      latestSourceRef.current = '';
      latestTranslatedRef.current = '';
      if (targetMode === 'transcribe') setInterimTranscript('');
    },
    [stopSession],
  );

  const startSession = useCallback(
    async (targetMode: LiveModeTarget, config?: LiveConfig) => {
      beginSession(targetMode);
      try {
        let model: Model | null = null;
        if (targetMode === 'transcribe') {
          model = await ensureVoskModel();
          if (intentionalCloseRef.current) return;
        }

        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(
            'Microphone API is unavailable in this browser context. Upload an audio clip instead.',
          );
        }
        // Capture at the device's native rate and resample to 16 kHz in JS.
        // Asking getUserMedia or a non-default AudioContext for 16 kHz is unreliable:
        // some browsers ignore the constraint or resample the stream badly, and Vosk
        // then receives audio at the wrong rate (wrong or nonsense words).
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });
        if (intentionalCloseRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        if (targetMode === 'translate') {
          openTranslateTransport(config);
        }

        const inputCtx = new AudioContext();
        if (inputCtx.state === 'suspended') await inputCtx.resume();
        inputCtxRef.current = inputCtx;

        const source = inputCtx.createMediaStreamSource(stream);
        const analyser = inputCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.55;
        analyserRef.current = analyser;
        source.connect(analyser);

        const processor = inputCtx.createScriptProcessor(
          targetMode === 'transcribe' ? CAPTURE_BUFFER_SIZE : 4096,
          1,
          1,
        );
        processorRef.current = processor;
        source.connect(processor);
        processor.connect(inputCtx.destination);

        const sourceSampleRate = inputCtx.sampleRate;
        const resampler = new StreamingResampler16k(sourceSampleRate);

        if (targetMode === 'transcribe' && model) {
          const recognizer = new model.KaldiRecognizer(SAMPLE_RATE);
          recognizer.setWords(false);
          attachRecognizerListeners(recognizer);
          voskRecognizerRef.current = recognizer;

          processor.onaudioprocess = (event) => {
            const rec = voskRecognizerRef.current;
            if (!rec) return;
            const pcm16k = resampler.push(event.inputBuffer.getChannelData(0));
            if (pcm16k.length === 0) return;
            try {
              rec.acceptWaveformFloat(pcm16k, SAMPLE_RATE);
            } catch {
              // Ignore transient frame failure
            }
          };

          setConnecting(false);
          setMode('transcribe');
          return;
        }

        processor.onaudioprocess = (event) => {
          const pcm16k = resampler.push(event.inputBuffer.getChannelData(0));
          if (pcm16k.length > 0) sendPcmChunk(float32ToBase64Pcm16(pcm16k));
        };
      } catch (err) {
        if (intentionalCloseRef.current) return;
        const classified = classifyAudioError(err);
        failSession(targetMode, classified.kind, classified.message);
      }
    },
    [
      attachRecognizerListeners,
      beginSession,
      ensureVoskModel,
      failSession,
      openTranslateTransport,
      sendPcmChunk,
    ],
  );

  const streamAudioFile = useCallback(
    async (file: File, targetMode: LiveModeTarget, config?: LiveConfig) => {
      beginSession(targetMode);
      try {
        let model: Model | null = null;
        if (targetMode === 'transcribe') {
          model = await ensureVoskModel();
          if (intentionalCloseRef.current) return;
        }

        const decodeCtx = new AudioContext();
        const audioBuffer = await decodeCtx.decodeAudioData(await file.arrayBuffer());
        void decodeCtx.close();

        const pcm16k = downsampleTo16k(audioBuffer.getChannelData(0), audioBuffer.sampleRate);
        if (pcm16k.length === 0) throw new Error('Audio clip contains no playable samples.');

        if (targetMode === 'transcribe' && model) {
          const recognizer = new model.KaldiRecognizer(SAMPLE_RATE);
          recognizer.setWords(false);
          attachRecognizerListeners(recognizer);
          voskRecognizerRef.current = recognizer;

          setConnecting(false);
          setMode('transcribe');
          setInterimTranscript('Transcribing...');

          const chunkSamples = 4096;
          let offset = 0;

          // Stream rapidly at ~4x real-time (64ms interval for 256ms audio)
          fileTimerRef.current = window.setInterval(() => {
            if (intentionalCloseRef.current) {
              if (fileTimerRef.current !== null) window.clearInterval(fileTimerRef.current);
              fileTimerRef.current = null;
              return;
            }
            if (offset >= pcm16k.length) {
              if (fileTimerRef.current !== null) window.clearInterval(fileTimerRef.current);
              fileTimerRef.current = null;
              fileLevelRef.current = 0;
              try {
                voskRecognizerRef.current?.retrieveFinalResult();
              } catch {
                // Ignore
              }
              return;
            }
            const slice = pcm16k.subarray(offset, offset + chunkSamples);
            fileLevelRef.current = Math.min(1, computeRms(slice) * 3.2);
            try {
              voskRecognizerRef.current?.acceptWaveformFloat(slice, SAMPLE_RATE);
            } catch {
              // Ignore
            }
            offset += chunkSamples;
          }, 64);
          return;
        }

        openTranslateTransport(config);
        const chunkSamples = 4096;
        let offset = 0;

        fileTimerRef.current = window.setInterval(() => {
          if (intentionalCloseRef.current || offset >= pcm16k.length) {
            if (fileTimerRef.current !== null) window.clearInterval(fileTimerRef.current);
            fileTimerRef.current = null;
            fileLevelRef.current = 0;
            return;
          }
          const chunk = pcm16k.subarray(offset, offset + chunkSamples);
          fileLevelRef.current = Math.min(1, computeRms(chunk) * 3.2);
          sendPcmChunk(float32ToBase64Pcm16(chunk));
          offset += chunkSamples;
        }, 240);
      } catch (err) {
        if (intentionalCloseRef.current) return;
        failSession(
          targetMode,
          'connection',
          err instanceof Error ? err.message : 'Unable to decode and transcribe audio clip.',
        );
      }
    },
    [
      attachRecognizerListeners,
      beginSession,
      ensureVoskModel,
      failSession,
      openTranslateTransport,
      sendPcmChunk,
    ],
  );

  return {
    mode,
    connecting,
    error,
    errorKind,
    errorMode,
    setError,
    interimTranscript,
    transcriptHistory,
    translationPairs,
    playTranslatedAudio,
    setPlayTranslatedAudio,
    startSession,
    streamAudioFile,
    stopSession,
    // Offline Vosk model status (keeps existing UI contract unchanged)
    whisperStatus,
    whisperProgress,
    whisperCached,
    whisperBackend: 'wasm' as const,
    whisperTranscribing,
    whisperError,
    preloadWhisper,
    cancelWhisperDownload,
    getMicAnalyser: () => analyserRef.current,
    getAudioLevel: () => fileLevelRef.current,
    clearTranscripts: () => {
      setTranscriptHistory([]);
      setTranslationPairs([]);
    },
  };
}
