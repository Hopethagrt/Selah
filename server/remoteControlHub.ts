import crypto from 'crypto';
import os from 'os';
import type express from 'express';
import type http from 'http';
import { WebSocket, WebSocketServer } from 'ws';

export type RemotePermissionMode = 'full' | 'limited';
export type RemoteDeviceStatus = 'pending' | 'approved' | 'rejected' | 'disconnected';
export type RemoteDeviceKind = 'iphone' | 'android' | 'tablet' | 'browser';

export interface RemoteNetworkAddress {
  interfaceName: string;
  address: string;
  url: string;
}

export interface RemoteNetworkInfo {
  port: number;
  preferredOrigin: string;
  lanAddresses: RemoteNetworkAddress[];
}

export interface RemoteDeviceRecord {
  id: string;
  name: string;
  deviceType: RemoteDeviceKind;
  userAgent: string;
  ipAddress: string;
  status: RemoteDeviceStatus;
  permission: RemotePermissionMode;
  online: boolean;
  pairedAt: number;
  lastSeenAt: number;
}

interface InternalDeviceSession extends RemoteDeviceRecord {
  token: string;
  ws: WebSocket | null;
}

interface RemoteHostSession {
  hostId: string;
  hostToken: string;
  pairToken: string;
  pairPin: string;
  pairExpiresAt: number;
  requireApproval: boolean;
  defaultPermission: RemotePermissionMode;
  hostWs: WebSocket | null;
  hostOnline: boolean;
  latestState: Record<string, unknown> | null;
  devices: Map<string, InternalDeviceSession>;
  deviceTokenIndex: Map<string, string>;
}

const PIN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LIMITED_RESTRICTED_ACTIONS = new Set([
  'output:mode',
  'output:toggle_hide',
  'service:play',
  'service:pause',
  'service:end',
  'queue:reorder',
  'queue:remove',
]);

function generatePairPin(): string {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += PIN_ALPHABET[crypto.randomInt(0, PIN_ALPHABET.length)];
  }
  return out;
}

function generateSecureToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString('hex');
}

function detectDeviceKind(ua: string, requested?: string): RemoteDeviceKind {
  if (requested === 'iphone' || requested === 'android' || requested === 'tablet' || requested === 'browser') {
    return requested;
  }
  const lower = ua.toLowerCase();
  if (lower.includes('ipad') || (lower.includes('android') && !lower.includes('mobile')) || lower.includes('tablet')) {
    return 'tablet';
  }
  if (lower.includes('iphone') || lower.includes('ipod')) {
    return 'iphone';
  }
  if (lower.includes('android')) {
    return 'android';
  }
  return 'browser';
}

function sanitizeDeviceName(raw: unknown, kind: RemoteDeviceKind): string {
  const cleaned = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ').slice(0, 48) : '';
  if (cleaned) return cleaned;
  switch (kind) {
    case 'iphone':
      return 'iPhone Remote';
    case 'android':
      return 'Android Remote';
    case 'tablet':
      return 'Tablet Remote';
    default:
      return 'Mobile Browser';
  }
}

function getClientIp(req: http.IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || '127.0.0.1';
}

function isPrivateLanIpv4(ip: string): boolean {
  if (ip.startsWith('192.168.') || ip.startsWith('10.')) return true;
  if (ip.startsWith('172.')) {
    const second = Number(ip.split('.')[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

function discoverLanAddresses(port: number): RemoteNetworkAddress[] {
  const ifaces = os.networkInterfaces();
  const list: RemoteNetworkAddress[] = [];
  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal && !info.address.startsWith('169.254.')) {
        list.push({
          interfaceName: name,
          address: info.address,
          url: `http://${info.address}:${port}`,
        });
      }
    }
  }
  list.sort((a, b) => {
    const aLan = isPrivateLanIpv4(a.address) ? 0 : 1;
    const bLan = isPrivateLanIpv4(b.address) ? 0 : 1;
    if (aLan !== bLan) return aLan - bLan;
    const aPref = a.address.startsWith('192.168.') ? 0 : a.address.startsWith('10.') ? 1 : 2;
    const bPref = b.address.startsWith('192.168.') ? 0 : b.address.startsWith('10.') ? 1 : 2;
    return aPref - bPref;
  });
  return list;
}

function toPublicDevice(d: InternalDeviceSession): RemoteDeviceRecord {
  return {
    id: d.id,
    name: d.name,
    deviceType: d.deviceType,
    userAgent: d.userAgent,
    ipAddress: d.ipAddress,
    status: d.status,
    permission: d.permission,
    online: d.online,
    pairedAt: d.pairedAt,
    lastSeenAt: d.lastSeenAt,
  };
}

export function attachRemoteControlHub(
  app: express.Express,
  getPort: () => number,
) {
  const remoteWss = new WebSocketServer({ noServer: true });
  const hosts = new Map<string, RemoteHostSession>();
  const DEFAULT_PAIR_TTL_MS = 30 * 60 * 1000;

  let activePrimaryHostId: string | null = null;

  function getOrCreateHostSession(requestedHostId?: string): RemoteHostSession {
    if (requestedHostId && hosts.has(requestedHostId)) {
      return hosts.get(requestedHostId)!;
    }
    const hostId = requestedHostId && /^[a-zA-Z0-9_-]{4,64}$/.test(requestedHostId)
      ? requestedHostId
      : `booth-${generateSecureToken(4)}`;
    const session: RemoteHostSession = {
      hostId,
      hostToken: generateSecureToken(24),
      pairToken: generateSecureToken(16),
      pairPin: generatePairPin(),
      pairExpiresAt: Date.now() + DEFAULT_PAIR_TTL_MS,
      requireApproval: true,
      defaultPermission: 'full',
      hostWs: null,
      hostOnline: false,
      latestState: null,
      devices: new Map(),
      deviceTokenIndex: new Map(),
    };
    hosts.set(hostId, session);
    activePrimaryHostId = hostId;
    return session;
  }

  function safeSend(ws: WebSocket | null, payload: Record<string, unknown>) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function getHostSnapshot(session: RemoteHostSession) {
    const devices = Array.from(session.devices.values())
      .map(toPublicDevice)
      .sort((a, b) => b.pairedAt - a.pairedAt);
    return {
      hostId: session.hostId,
      pairToken: session.pairToken,
      pairPin: session.pairPin,
      pairExpiresAt: session.pairExpiresAt,
      requireApproval: session.requireApproval,
      defaultPermission: session.defaultPermission,
      hostOnline: session.hostOnline,
      devices,
    };
  }

  function notifyHostDevicesChanged(session: RemoteHostSession) {
    safeSend(session.hostWs, {
      type: 'host:devices',
      ...getHostSnapshot(session),
    });
  }

  function authenticateHostRequest(req: express.Request): RemoteHostSession | null {
    const hostId = String(req.body?.hostId || req.query?.hostId || '').trim();
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const session = hosts.get(hostId);
    if (!session || !bearer) return null;
    const expected = Buffer.from(session.hostToken);
    const actual = Buffer.from(bearer);
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      return null;
    }
    return session;
  }

  function findHostByPairingCredential(credential: string): RemoteHostSession | null {
    const clean = credential.trim();
    if (!clean) return null;
    const now = Date.now();
    for (const session of hosts.values()) {
      if (session.pairExpiresAt < now) continue;
      if (session.pairToken === clean) return session;
      if (session.pairPin === clean.toUpperCase()) return session;
    }
    return null;
  }

  // Expose real local Wi-Fi network addresses so Desktop QR codes work offline on church LAN
  app.get('/api/remote/network-info', (req, res) => {
    const port = getPort();
    const lanAddresses = discoverLanAddresses(port);
    const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
    const proto = forwardedProto || req.protocol || 'http';
    const hostHeader = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() || req.headers.host || `localhost:${port}`;
    const preferredOrigin = `${proto}://${hostHeader}`;
    res.json({
      port,
      preferredOrigin,
      lanAddresses,
    } satisfies RemoteNetworkInfo);
  });

  // Desktop Booth bootstrap: initializes or restores host room credentials (requires existing hostToken if room exists)
  app.post('/api/remote/host/bootstrap', (req, res) => {
    const requestedHostId = typeof req.body?.hostId === 'string' ? req.body.hostId.trim() : '';
    const existingToken = typeof req.body?.hostToken === 'string' ? req.body.hostToken.trim() : '';

    if (requestedHostId && hosts.has(requestedHostId)) {
      const existing = hosts.get(requestedHostId)!;
      const expected = Buffer.from(existing.hostToken);
      const actual = Buffer.from(existingToken);
      if (existingToken && expected.length === actual.length && crypto.timingSafeEqual(expected, actual)) {
        activePrimaryHostId = existing.hostId;
        if (existing.pairExpiresAt < Date.now()) {
          existing.pairToken = generateSecureToken(16);
          existing.pairPin = generatePairPin();
          existing.pairExpiresAt = Date.now() + DEFAULT_PAIR_TTL_MS;
        }
        return res.json({
          ...getHostSnapshot(existing),
          hostToken: existing.hostToken,
        });
      }
    }

    const session = getOrCreateHostSession();
    res.json({
      ...getHostSnapshot(session),
      hostToken: session.hostToken,
    });
  });

  app.post('/api/remote/host/rotate', (req, res) => {
    const session = authenticateHostRequest(req);
    if (!session) return res.status(401).json({ error: 'Unauthorized desktop booth session.' });
    session.pairToken = generateSecureToken(16);
    session.pairPin = generatePairPin();
    session.pairExpiresAt = Date.now() + DEFAULT_PAIR_TTL_MS;
    notifyHostDevicesChanged(session);
    res.json(getHostSnapshot(session));
  });

  app.post('/api/remote/host/settings', (req, res) => {
    const session = authenticateHostRequest(req);
    if (!session) return res.status(401).json({ error: 'Unauthorized desktop booth session.' });
    if (typeof req.body?.requireApproval === 'boolean') {
      session.requireApproval = req.body.requireApproval;
    }
    if (req.body?.defaultPermission === 'full' || req.body?.defaultPermission === 'limited') {
      session.defaultPermission = req.body.defaultPermission;
    }
    notifyHostDevicesChanged(session);
    res.json(getHostSnapshot(session));
  });

  app.post('/api/remote/host/approve', (req, res) => {
    const session = authenticateHostRequest(req);
    if (!session) return res.status(401).json({ error: 'Unauthorized desktop booth session.' });
    const deviceId = String(req.body?.deviceId || '');
    const device = session.devices.get(deviceId);
    if (!device) return res.status(404).json({ error: 'Device request not found.' });

    const perm: RemotePermissionMode =
      req.body?.permission === 'limited' || req.body?.permission === 'full'
        ? req.body.permission
        : session.defaultPermission;
    device.status = 'approved';
    device.permission = perm;
    device.lastSeenAt = Date.now();

    safeSend(device.ws, {
      type: 'auth:status',
      status: 'approved',
      permission: device.permission,
      deviceId: device.id,
      deviceName: device.name,
      hostOnline: session.hostOnline,
    });
    if (session.latestState) {
      safeSend(device.ws, {
        type: 'state:sync',
        state: session.latestState,
      });
    }
    notifyHostDevicesChanged(session);
    res.json(getHostSnapshot(session));
  });

  app.post('/api/remote/host/reject', (req, res) => {
    const session = authenticateHostRequest(req);
    if (!session) return res.status(401).json({ error: 'Unauthorized desktop booth session.' });
    const deviceId = String(req.body?.deviceId || '');
    const device = session.devices.get(deviceId);
    if (!device) return res.status(404).json({ error: 'Device not found.' });

    device.status = 'rejected';
    device.online = false;
    session.deviceTokenIndex.delete(device.token);
    safeSend(device.ws, {
      type: 'auth:status',
      status: 'rejected',
      reason: 'Connection request was declined by the Desktop Booth operator.',
    });
    try {
      device.ws?.close(4003, 'Connection declined by operator');
    } catch {
      // Ignore close error
    }
    session.devices.delete(deviceId);
    notifyHostDevicesChanged(session);
    res.json(getHostSnapshot(session));
  });

  app.post('/api/remote/host/permission', (req, res) => {
    const session = authenticateHostRequest(req);
    if (!session) return res.status(401).json({ error: 'Unauthorized desktop booth session.' });
    const deviceId = String(req.body?.deviceId || '');
    const perm = req.body?.permission === 'limited' ? 'limited' : 'full';
    const device = session.devices.get(deviceId);
    if (!device) return res.status(404).json({ error: 'Device not found.' });

    device.permission = perm;
    safeSend(device.ws, {
      type: 'auth:status',
      status: device.status,
      permission: device.permission,
      deviceId: device.id,
      deviceName: device.name,
      hostOnline: session.hostOnline,
    });
    notifyHostDevicesChanged(session);
    res.json(getHostSnapshot(session));
  });

  app.post('/api/remote/host/disconnect', (req, res) => {
    const session = authenticateHostRequest(req);
    if (!session) return res.status(401).json({ error: 'Unauthorized desktop booth session.' });
    const deviceId = String(req.body?.deviceId || '');
    const device = session.devices.get(deviceId);
    if (!device) return res.status(404).json({ error: 'Device not found.' });

    session.deviceTokenIndex.delete(device.token);
    safeSend(device.ws, {
      type: 'auth:status',
      status: 'disconnected',
      reason: 'Disconnected by Desktop Booth operator.',
    });
    try {
      device.ws?.close(4001, 'Disconnected by operator');
    } catch {
      // Ignore close error
    }
    session.devices.delete(deviceId);
    notifyHostDevicesChanged(session);
    res.json(getHostSnapshot(session));
  });

  app.post('/api/remote/host/revoke-all', (req, res) => {
    const session = authenticateHostRequest(req);
    if (!session) return res.status(401).json({ error: 'Unauthorized desktop booth session.' });

    for (const device of session.devices.values()) {
      safeSend(device.ws, {
        type: 'auth:status',
        status: 'disconnected',
        reason: 'All remote sessions were revoked by the Desktop Booth operator.',
      });
      try {
        device.ws?.close(4001, 'All sessions revoked');
      } catch {
        // Ignore close error
      }
    }
    session.devices.clear();
    session.deviceTokenIndex.clear();
    session.pairToken = generateSecureToken(16);
    session.pairPin = generatePairPin();
    session.pairExpiresAt = Date.now() + DEFAULT_PAIR_TTL_MS;
    notifyHostDevicesChanged(session);
    res.json(getHostSnapshot(session));
  });

  // Mobile Pairing Endpoint (works offline over local Wi-Fi)
  app.post('/api/remote/pair', (req, res) => {
    const credential = String(req.body?.pairToken || req.body?.pin || '').trim();
    if (!credential) {
      return res.status(400).json({ error: 'Pairing code or QR token is required.' });
    }
    const session = findHostByPairingCredential(credential);
    if (!session) {
      return res.status(401).json({
        error: 'Invalid or expired pairing code. Scan the current QR code on the Desktop Booth.',
      });
    }

    const ua = String(req.headers['user-agent'] || '');
    const kind = detectDeviceKind(ua, typeof req.body?.deviceType === 'string' ? req.body.deviceType : undefined);
    const deviceName = sanitizeDeviceName(req.body?.deviceName, kind);
    const deviceId = `dev-${generateSecureToken(5)}`;
    const deviceToken = generateSecureToken(24);
    const now = Date.now();
    const initialStatus: RemoteDeviceStatus = session.requireApproval ? 'pending' : 'approved';

    const device: InternalDeviceSession = {
      id: deviceId,
      name: deviceName,
      deviceType: kind,
      userAgent: ua.slice(0, 120),
      ipAddress: getClientIp(req),
      status: initialStatus,
      permission: session.defaultPermission,
      online: false,
      pairedAt: now,
      lastSeenAt: now,
      token: deviceToken,
      ws: null,
    };

    session.devices.set(deviceId, device);
    session.deviceTokenIndex.set(deviceToken, deviceId);
    notifyHostDevicesChanged(session);

    res.json({
      hostId: session.hostId,
      deviceId: device.id,
      deviceName: device.name,
      deviceToken: device.token,
      status: device.status,
      permission: device.permission,
      hostOnline: session.hostOnline,
    });
  });

  // Mobile session verification / resume check
  app.get('/api/remote/device/status', (req, res) => {
    const hostId = String(req.query?.hostId || activePrimaryHostId || '');
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const session = hosts.get(hostId);
    if (!session || !token) {
      return res.status(401).json({ error: 'Unauthorized or expired remote session.' });
    }
    const deviceId = session.deviceTokenIndex.get(token);
    const device = deviceId ? session.devices.get(deviceId) : undefined;
    if (!device || device.status === 'rejected' || device.status === 'disconnected') {
      return res.status(401).json({ error: 'Session is no longer active.' });
    }
    res.json({
      hostId: session.hostId,
      deviceId: device.id,
      deviceName: device.name,
      status: device.status,
      permission: device.permission,
      hostOnline: session.hostOnline,
    });
  });

  function findDeviceByToken(hostId: string, token: string): {
    session: RemoteHostSession;
    device: InternalDeviceSession;
  } | null {
    const session = hosts.get(hostId);
    if (!session || !token) return null;
    const deviceId = session.deviceTokenIndex.get(token);
    if (!deviceId) return null;
    const device = session.devices.get(deviceId);
    if (!device) return null;
    return { session, device };
  }

  remoteWss.on('connection', (ws: WebSocket, _req: http.IncomingMessage, reqUrl: URL) => {
    const role = reqUrl.searchParams.get('role');
    const hostId = reqUrl.searchParams.get('hostId') || '';
    const token = reqUrl.searchParams.get('token') || '';

    if (role === 'host') {
      const session = hosts.get(hostId);
      if (!session || !token) {
        safeSend(ws, { type: 'error', error: 'Invalid host credentials.' });
        ws.close(4001, 'Unauthorized host');
        return;
      }
      const expected = Buffer.from(session.hostToken);
      const actual = Buffer.from(token);
      if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
        safeSend(ws, { type: 'error', error: 'Unauthorized host token.' });
        ws.close(4001, 'Unauthorized host');
        return;
      }

      session.hostWs = ws;
      session.hostOnline = true;
      safeSend(ws, { type: 'host:ready', ...getHostSnapshot(session) });

      for (const dev of session.devices.values()) {
        if (dev.status === 'approved') {
          safeSend(dev.ws, { type: 'host:status', online: true });
        }
      }

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'state:sync' && msg.state && typeof msg.state === 'object') {
            session.latestState = msg.state;
            for (const dev of session.devices.values()) {
              if (dev.status === 'approved' && dev.ws) {
                safeSend(dev.ws, { type: 'state:sync', state: msg.state });
              }
            }
          } else if (msg.type === 'scripture:response' && msg.targetDeviceId) {
            const dev = session.devices.get(String(msg.targetDeviceId));
            if (dev && dev.status === 'approved' && dev.ws) {
              safeSend(dev.ws, {
                type: 'scripture:response',
                requestId: msg.requestId,
                data: msg.data,
                error: msg.error,
              });
            }
          } else if (msg.type === 'ping') {
            safeSend(ws, { type: 'pong', ts: Date.now() });
          }
        } catch {
          // Ignore malformed host frames
        }
      });

      ws.on('close', () => {
        if (session.hostWs === ws) {
          session.hostWs = null;
          session.hostOnline = false;
          for (const dev of session.devices.values()) {
            safeSend(dev.ws, { type: 'host:status', online: false });
          }
        }
      });
      return;
    }

    if (role === 'mobile') {
      const found = findDeviceByToken(hostId, token);
      if (!found || found.device.status === 'rejected' || found.device.status === 'disconnected') {
        safeSend(ws, { type: 'auth:status', status: 'disconnected', reason: 'Unauthorized or expired token.' });
        ws.close(4001, 'Unauthorized mobile token');
        return;
      }

      const { session, device } = found;
      device.ws = ws;
      device.online = true;
      device.lastSeenAt = Date.now();
      notifyHostDevicesChanged(session);

      safeSend(ws, {
        type: 'auth:status',
        status: device.status,
        permission: device.permission,
        deviceId: device.id,
        deviceName: device.name,
        hostOnline: session.hostOnline,
      });

      if (device.status === 'approved' && session.latestState) {
        safeSend(ws, { type: 'state:sync', state: session.latestState });
      }

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          device.lastSeenAt = Date.now();

          if (msg.type === 'ping') {
            safeSend(ws, { type: 'pong', ts: Date.now() });
            return;
          }

          if (device.status !== 'approved') {
            safeSend(ws, {
              type: 'command:rejected',
              reason: 'Waiting for Desktop Booth approval before controlling presentation.',
            });
            return;
          }

          if (msg.type === 'state:request') {
            if (session.latestState) {
              safeSend(ws, { type: 'state:sync', state: session.latestState });
            }
            return;
          }

          if (msg.type === 'scripture:request') {
            if (!session.hostOnline || !session.hostWs) {
              safeSend(ws, {
                type: 'scripture:response',
                requestId: msg.requestId,
                error: 'Desktop Booth is offline.',
              });
              return;
            }
            safeSend(session.hostWs, {
              type: 'scripture:request',
              requestId: msg.requestId,
              targetDeviceId: device.id,
              action: msg.action,
              payload: msg.payload,
            });
            return;
          }

          if (msg.type === 'command') {
            const action = String(msg.action || '');
            if (device.permission === 'limited' && LIMITED_RESTRICTED_ACTIONS.has(action)) {
              safeSend(ws, {
                type: 'command:rejected',
                action,
                reason: 'Limited Control mode: this action requires Full Control from the Desktop Booth.',
              });
              return;
            }
            if (!session.hostOnline || !session.hostWs) {
              safeSend(ws, {
                type: 'command:rejected',
                action,
                reason: 'Desktop Booth is disconnected.',
              });
              return;
            }
            safeSend(session.hostWs, {
              type: 'remote:command',
              deviceId: device.id,
              deviceName: device.name,
              action,
              payload: msg.payload ?? {},
            });
          }
        } catch {
          // Ignore malformed mobile frames
        }
      });

      ws.on('close', () => {
        if (device.ws === ws) {
          device.ws = null;
          device.online = false;
          device.lastSeenAt = Date.now();
          notifyHostDevicesChanged(session);
        }
      });
      return;
    }

    ws.close(4000, 'Invalid remote WebSocket role');
  });

  function handleUpgrade(request: http.IncomingMessage, socket: any, head: Buffer, reqUrl: URL): boolean {
    if (reqUrl.pathname === '/ws/remote') {
      remoteWss.handleUpgrade(request, socket, head, (ws) => {
        remoteWss.emit('connection', ws, request, reqUrl);
      });
      return true;
    }
    return false;
  }

  return { handleUpgrade };
}
