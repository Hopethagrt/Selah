import type {
  AudioOutputDeviceInfo,
  DisplayAspectFitMode,
  DisplayConnectorType,
  DisplayErrorCode,
  DisplayOrientation,
  DisplaySettingsState,
} from '../types';

const STORAGE_KEY = 'selahcue_display_settings_v1';

export const DEFAULT_DISPLAY_SETTINGS: DisplaySettingsState = {
  selectedAudienceDisplayId: null,
  selectedStageDisplayId: null,
  projectionMode: 'extended',
  aspectFitMode: 'contain',
  preferFullscreen: true,
  audioOutputDeviceId: 'default',
  autoRecoverOnDisconnect: true,
  wirelessConsentGranted: false,
};

export const DISPLAY_ERROR_MESSAGES: Record<DisplayErrorCode, string> = {
  'no-external-display':
    'No external display detected. Connect a compatible display and try again.',
  'unsupported-resolution': 'The selected display mode is not supported.',
  'display-disconnected': 'The projection display has been disconnected.',
  'projection-failure': 'Unable to start projection on the selected display.',
  'wireless-failure': 'Unable to connect to the wireless display.',
  'audio-unavailable': 'The selected display does not expose a compatible audio output.',
  'display-unavailable': 'The selected display is no longer available.',
};

export function loadDisplaySettings(): DisplaySettingsState {
  if (typeof window === 'undefined') return { ...DEFAULT_DISPLAY_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DISPLAY_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<DisplaySettingsState>;
    return {
      ...DEFAULT_DISPLAY_SETTINGS,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_DISPLAY_SETTINGS };
  }
}

export function saveDisplaySettings(settings: DisplaySettingsState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function computeAspectRatioLabel(width: number, height: number): string {
  if (!width || !height) return '—';
  const ratio = width / height;
  if (Math.abs(ratio - 16 / 9) < 0.06) return '16:9';
  if (Math.abs(ratio - 16 / 10) < 0.05) return '16:10';
  if (Math.abs(ratio - 4 / 3) < 0.05) return '4:3';
  if (Math.abs(ratio - 5 / 4) < 0.04) return '5:4';
  if (Math.abs(ratio - 21 / 9) < 0.08) return '21:9';
  if (Math.abs(ratio - 32 / 9) < 0.1) return '32:9';
  if (Math.abs(ratio - 3 / 2) < 0.05) return '3:2';
  if (Math.abs(ratio - 9 / 16) < 0.05) return '9:16';
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const d = gcd(Math.round(width), Math.round(height)) || 1;
  const rw = Math.round(width) / d;
  const rh = Math.round(height) / d;
  if (rw <= 32 && rh <= 32) return `${rw}:${rh}`;
  return `${ratio.toFixed(2)}:1`;
}

export function getResolutionTierLabel(width: number, height: number): string {
  const maxDim = Math.max(width, height);
  const minDim = Math.min(width, height);
  if (maxDim >= 3800 && minDim >= 2100) return '4K UHD';
  if (maxDim >= 2500 && minDim >= 1400) return 'QHD';
  if (maxDim >= 1900 && minDim >= 1060) return 'Full HD';
  if (maxDim >= 1260 && minDim >= 700) return 'HD';
  return 'Standard';
}

export function formatConnectorLabel(connector: DisplayConnectorType): string {
  switch (connector) {
    case 'hdmi':
      return 'HDMI';
    case 'displayport':
      return 'DisplayPort';
    case 'usbc':
      return 'USB-C';
    case 'vga':
      return 'VGA';
    case 'dvi':
      return 'DVI';
    case 'internal':
      return 'Built-in';
    case 'wireless':
      return 'Wireless';
    default:
      return 'External';
  }
}

export function formatOrientationLabel(orientation: DisplayOrientation): string {
  switch (orientation) {
    case 'portrait':
      return 'Portrait';
    case 'landscape-flipped':
      return 'Landscape (Flipped)';
    case 'portrait-flipped':
      return 'Portrait (Flipped)';
    default:
      return 'Landscape';
  }
}

export function getAspectFitObjectClass(fitMode: DisplayAspectFitMode = 'contain'): string {
  switch (fitMode) {
    case 'cover':
      return 'object-cover';
    case 'fill':
      return 'object-fill';
    default:
      return 'object-contain';
  }
}

// Audio Output Routing (HDMI/DP sinks exposed by OS/Browser)
const DISPLAY_AUDIO_HINT = /\b(hdmi|displayport|dp\b|nvidia high|amd high|intel\(r\) display|lg tv|samsung|sony|epson|benq|projector|tv|monitor|airplay|cast)\b/i;

export async function listAudioOutputDevices(): Promise<AudioOutputDeviceInfo[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [
      {
        deviceId: 'default',
        label: 'System Default Audio Output',
        isDefault: true,
        isDisplayAudio: false,
      },
    ];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const outputs = devices.filter((d) => d.kind === 'audiooutput');
    if (outputs.length === 0) {
      return [
        {
          deviceId: 'default',
          label: 'System Default Audio Output',
          isDefault: true,
          isDisplayAudio: false,
        },
      ];
    }
    const mapped: AudioOutputDeviceInfo[] = outputs.map((d, idx) => {
      const label = d.label?.trim() || (d.deviceId === 'default' ? 'System Default Audio Output' : `Audio Output ${idx + 1}`);
      return {
        deviceId: d.deviceId || `output-${idx}`,
        label,
        isDefault: d.deviceId === 'default' || idx === 0,
        isDisplayAudio: DISPLAY_AUDIO_HINT.test(label),
      };
    });
    if (!mapped.some((d) => d.deviceId === 'default')) {
      mapped.unshift({
        deviceId: 'default',
        label: 'System Default Audio Output',
        isDefault: true,
        isDisplayAudio: false,
      });
    }
    return mapped;
  } catch {
    return [
      {
        deviceId: 'default',
        label: 'System Default Audio Output',
        isDefault: true,
        isDisplayAudio: false,
      },
    ];
  }
}

export function isAudioSinkRoutingSupported(): boolean {
  if (typeof HTMLMediaElement === 'undefined') return false;
  return typeof (HTMLMediaElement.prototype as unknown as { setSinkId?: unknown }).setSinkId === 'function';
}

export async function applyMediaAudioSink(
  el: HTMLMediaElement | null,
  deviceId: string | undefined,
): Promise<{ applied: boolean; fallbackReason?: string }> {
  if (!el) return { applied: false };
  const sinkable = el as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
  if (typeof sinkable.setSinkId !== 'function') {
    if (deviceId && deviceId !== 'default') {
      return { applied: false, fallbackReason: DISPLAY_ERROR_MESSAGES['audio-unavailable'] };
    }
    return { applied: true };
  }
  const targetId = deviceId && deviceId !== 'default' ? deviceId : '';
  try {
    await sinkable.setSinkId(targetId);
    return { applied: true };
  } catch {
    // Gracefully revert to OS default device
    try {
      await sinkable.setSinkId('');
    } catch {
      // Ignore fallback error
    }
    return { applied: false, fallbackReason: DISPLAY_ERROR_MESSAGES['audio-unavailable'] };
  }
}

export function subscribeAudioDeviceChanges(cb: () => void): () => void {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener) {
    return () => {};
  }
  const handler = () => cb();
  navigator.mediaDevices.addEventListener('devicechange', handler);
  return () => navigator.mediaDevices.removeEventListener('devicechange', handler);
}

// Browser Presentation API (Cast / Wireless Receiver Fallback)
interface BrowserPresentationConnection {
  id?: string;
  state: 'connecting' | 'connected' | 'closed' | 'terminated';
  terminate: () => void;
  close: () => void;
  onterminate?: (() => void) | null;
  onclose?: (() => void) | null;
  onconnect?: (() => void) | null;
}

interface BrowserPresentationRequest {
  start: () => Promise<BrowserPresentationConnection>;
}

let activePresentationConn: BrowserPresentationConnection | null = null;

export function isBrowserPresentationSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof (window as unknown as { PresentationRequest?: unknown }).PresentationRequest === 'function';
}

export async function startBrowserWirelessCast(
  audienceUrl: string,
  onStateChange: (state: 'connecting' | 'connected' | 'closed') => void,
): Promise<{ ok: boolean; deviceLabel?: string; error?: string }> {
  if (!isBrowserPresentationSupported()) {
    return {
      ok: false,
      error: DISPLAY_ERROR_MESSAGES['wireless-failure'],
    };
  }
  try {
    const Ctor = (window as unknown as {
      PresentationRequest: new (urls: string[]) => BrowserPresentationRequest;
    }).PresentationRequest;
    const req = new Ctor([audienceUrl]);
    onStateChange('connecting');
    const conn = await req.start();
    activePresentationConn = conn;
    conn.onclose = () => {
      activePresentationConn = null;
      onStateChange('closed');
    };
    conn.onterminate = () => {
      activePresentationConn = null;
      onStateChange('closed');
    };
    onStateChange('connected');
    return { ok: true, deviceLabel: conn.id ? `Wireless Receiver (${conn.id.slice(0, 6)})` : 'Wireless Receiver' };
  } catch {
    onStateChange('closed');
    return { ok: false, error: DISPLAY_ERROR_MESSAGES['wireless-failure'] };
  }
}

export function stopBrowserWirelessCast(): void {
  if (!activePresentationConn) return;
  try {
    activePresentationConn.terminate();
  } catch {
    try {
      activePresentationConn.close();
    } catch {
      // Ignore close errors
    }
  }
  activePresentationConn = null;
}
