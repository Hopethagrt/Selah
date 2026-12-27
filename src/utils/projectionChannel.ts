import type { ActiveProjectionPayload, AudienceControlCommand } from '../types';

const CHANNEL_NAME = 'selahcue_projection_v1';
const SNAPSHOT_KEY = 'selahcue_projection_snapshot_v1';

// Singleton BroadcastChannel avoids creating/closing a channel on every slide advance
let sharedChannel: BroadcastChannel | null = null;
let pendingSnapshot: ActiveProjectionPayload | null = null;
let snapshotScheduled = false;

function getSharedChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return sharedChannel;
}

function flushSnapshot(): void {
  snapshotScheduled = false;
  const payload = pendingSnapshot;
  pendingSnapshot = null;
  if (!payload) return;
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function publishProjectionState(payload: ActiveProjectionPayload): void {
  // 1. Dispatch immediately to open /stage and /audience windows (<5ms)
  const channel = getSharedChannel();
  if (channel) {
    try {
      channel.postMessage({ type: 'PROJECTION_UPDATE', payload });
    } catch {
      // Re-create once if channel was closed unexpectedly
      sharedChannel = null;
      const retry = getSharedChannel();
      try {
        retry?.postMessage({ type: 'PROJECTION_UPDATE', payload });
      } catch {
        // Ignore postMessage failure
      }
    }
  }

  // 2. Persist snapshot asynchronously so JSON serialization never blocks projection
  pendingSnapshot = payload;
  if (!snapshotScheduled) {
    snapshotScheduled = true;
    queueMicrotask(flushSnapshot);
  }
}

export function publishAudienceCommand(command: AudienceControlCommand): void {
  const channel = getSharedChannel();
  if (!channel) return;
  try {
    channel.postMessage({ type: 'AUDIENCE_COMMAND', command, ts: Date.now() });
  } catch {
    // Ignore postMessage error
  }
}

export function subscribeAudienceCommands(
  onCommand: (command: AudienceControlCommand) => void,
): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channel = new BroadcastChannel(CHANNEL_NAME);
  channel.onmessage = (event) => {
    if (event.data?.type === 'AUDIENCE_COMMAND' && typeof event.data?.command === 'string') {
      onCommand(event.data.command as AudienceControlCommand);
    }
  };
  return () => {
    channel.close();
  };
}

export function readProjectionSnapshot(): ActiveProjectionPayload | null {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ActiveProjectionPayload;
  } catch {
    return null;
  }
}

export function subscribeProjectionUpdates(
  onUpdate: (payload: ActiveProjectionPayload) => void,
): () => void {
  const initial = readProjectionSnapshot();
  let lastStamp = 0;
  if (initial) {
    lastStamp = initial.updatedAtMs ?? 0;
    onUpdate(initial);
  }
  const accept = (payload: ActiveProjectionPayload) => {
    const stamp = payload.updatedAtMs ?? 0;
    if (stamp && stamp < lastStamp) return;
    lastStamp = Math.max(lastStamp, stamp);
    onUpdate(payload);
  };

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (event) => {
      if (event.data?.type === 'PROJECTION_UPDATE' && event.data?.payload) {
        accept(event.data.payload as ActiveProjectionPayload);
      }
    };
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === SNAPSHOT_KEY && event.newValue) {
      try {
        accept(JSON.parse(event.newValue) as ActiveProjectionPayload);
      } catch {
        // Ignore parse issues
      }
    }
  };
  window.addEventListener('storage', handleStorage);

  // Poll the shared snapshot as a last-resort sync path when neither
  // BroadcastChannel nor storage events arrive in this window.
  const pollId = window.setInterval(() => {
    const snap = readProjectionSnapshot();
    if (snap && (snap.updatedAtMs ?? 0) > lastStamp) {
      accept(snap);
    }
  }, 500);

  return () => {
    channel?.close();
    window.removeEventListener('storage', handleStorage);
    window.clearInterval(pollId);
  };
}
