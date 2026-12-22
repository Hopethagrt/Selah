import { extractScriptureReferences, parseScriptureReference } from '../data/bibleCanon';
import { normalizeSpokenCue as normalizeTs } from './spokenRefNormalizer';

export interface WasmCueRecordPayload {
  id: string;
  source: string;
  segmentType: string;
  title: string;
  subtitle: string;
  reason: string;
  segmentId?: string;
  slideIndex: number;
  baseBoost: number;
  searchableText: string;
}

export interface WasmCueSearchHit {
  id: string;
  source: string;
  segmentType: string;
  title: string;
  subtitle: string;
  reason: string;
  segmentId?: string;
  slideIndex: number;
  confidence: number;
}

interface SelahCueWasmExports {
  default: (moduleOrPath?: string | URL | RequestInfo) => Promise<unknown>;
  normalize_spoken_cue: (raw: string) => string;
  parse_scripture_ref: (input: string) => unknown;
  extract_scripture_refs: (input: string) => unknown;
  WasmCueIndex: new () => {
    clear: () => void;
    len: () => number;
    add_entries_json: (json: string) => number;
    search: (query: string, limit: number) => WasmCueSearchHit[];
  };
}

let wasmExports: SelahCueWasmExports | null = null;
let wasmInitAttempted = false;
let wasmInitPromise: Promise<boolean> | null = null;

export type CueEngineBackend = 'rust-wasm' | 'ts-fallback';

export function getCueEngineBackend(): CueEngineBackend {
  return wasmExports ? 'rust-wasm' : 'ts-fallback';
}

export async function initRustWasmEngine(): Promise<boolean> {
  if (wasmExports) return true;
  if (wasmInitPromise) return wasmInitPromise;
  if (wasmInitAttempted || typeof window === 'undefined') return false;

  wasmInitAttempted = true;
  wasmInitPromise = (async () => {
    try {
      const wasmJsUrl = `${window.location.origin}/wasm/selahcue_wasm.js`;
      const probe = await fetch(wasmJsUrl, { method: 'HEAD' });
      if (!probe.ok) return false;
      const mod = (await import(/* @vite-ignore */ wasmJsUrl)) as SelahCueWasmExports;
      await mod.default(`${window.location.origin}/wasm/selahcue_wasm_bg.wasm`);
      wasmExports = mod;
      return true;
    } catch {
      return false;
    }
  })();

  return wasmInitPromise;
}

export function normalizeSpokenCueFast(raw: string): string {
  if (wasmExports) {
    try {
      return wasmExports.normalize_spoken_cue(raw);
    } catch {
      // Fallback to TypeScript normalizer
    }
  }
  return normalizeTs(raw);
}

export function createRustCueIndexInstance() {
  if (!wasmExports) return null;
  try {
    return new wasmExports.WasmCueIndex();
  } catch {
    return null;
  }
}

export function extractRefsFast(input: string) {
  if (wasmExports) {
    try {
      const parsed = wasmExports.extract_scripture_refs(input);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // Fallback below
    }
  }
  return extractScriptureReferences(input);
}

export function parseRefFast(input: string) {
  if (wasmExports) {
    try {
      const parsed = wasmExports.parse_scripture_ref(input);
      if (parsed) return parsed;
    } catch {
      // Fallback below
    }
  }
  return parseScriptureReference(input);
}
