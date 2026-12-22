import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Laptop,
  Lock,
  QrCode,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  Trash2,
  UserCheck,
  UserX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { SplitPane } from './ResizablePanels';
import type {
  RemoteDeviceKind,
  RemoteDeviceRecord,
  RemoteNetworkInfo,
  RemotePermissionMode,
} from '../types';

interface MobileControlViewProps {
  session: {
    hostId: string;
    pairToken: string;
    pairPin: string;
    pairExpiresAt: number;
    requireApproval: boolean;
    defaultPermission: RemotePermissionMode;
  } | null;
  devices: RemoteDeviceRecord[];
  pendingDevices: RemoteDeviceRecord[];
  approvedDevices: RemoteDeviceRecord[];
  onlineApprovedCount: number;
  networkInfo: RemoteNetworkInfo | null;
  wsConnected: boolean;
  hostError: string | null;
  lastRemoteCommand: { deviceName: string; action: string; at: number } | null;
  onRefreshNetwork: () => Promise<void>;
  onRotateQr: () => Promise<unknown>;
  onUpdateSettings: (settings: {
    requireApproval?: boolean;
    defaultPermission?: RemotePermissionMode;
  }) => Promise<unknown>;
  onApproveDevice: (deviceId: string, permission?: RemotePermissionMode) => Promise<unknown>;
  onRejectDevice: (deviceId: string) => Promise<unknown>;
  onSetDevicePermission: (deviceId: string, permission: RemotePermissionMode) => Promise<unknown>;
  onDisconnectDevice: (deviceId: string) => Promise<unknown>;
  onRevokeAll: () => Promise<unknown>;
}

function DeviceKindIcon({ kind, className }: { kind: RemoteDeviceKind; className?: string }) {
  if (kind === 'tablet') return <Tablet className={className} />;
  if (kind === 'iphone' || kind === 'android') return <Smartphone className={className} />;
  return <Laptop className={className} />;
}

function formatDeviceKindLabel(kind: RemoteDeviceKind): string {
  switch (kind) {
    case 'iphone':
      return 'iPhone';
    case 'android':
      return 'Android Phone';
    case 'tablet':
      return 'Tablet';
    default:
      return 'Mobile Browser';
  }
}

export function MobileControlView({
  session,
  pendingDevices,
  approvedDevices,
  onlineApprovedCount,
  networkInfo,
  wsConnected,
  hostError,
  lastRemoteCommand,
  onRefreshNetwork,
  onRotateQr,
  onUpdateSettings,
  onApproveDevice,
  onRejectDevice,
  onSetDevicePermission,
  onDisconnectDevice,
  onRevokeAll,
}: MobileControlViewProps) {
  const [selectedOrigin, setSelectedOrigin] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedField, setCopiedField] = useState<'url' | 'pin' | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const originOptions = useMemo(() => {
    const opts: Array<{ label: string; origin: string }> = [];
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const isLocalHost =
      currentOrigin.includes('localhost') || currentOrigin.includes('127.0.0.1');

    if (networkInfo?.lanAddresses?.length) {
      for (const lan of networkInfo.lanAddresses) {
        opts.push({
          label: `Wi-Fi LAN (${lan.interfaceName}) · ${lan.address}:${networkInfo.port}`,
          origin: lan.url,
        });
      }
    }
    if (currentOrigin && !opts.some((o) => o.origin === currentOrigin)) {
      opts.unshift({
        label: isLocalHost ? `This Computer · ${currentOrigin}` : `Current Network Address · ${currentOrigin}`,
        origin: currentOrigin,
      });
    }
    return opts;
  }, [networkInfo]);

  useEffect(() => {
    if (!selectedOrigin && originOptions.length > 0) {
      const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
      const isLocalHost =
        currentOrigin.includes('localhost') || currentOrigin.includes('127.0.0.1');
      if (isLocalHost && networkInfo?.lanAddresses?.[0]?.url) {
        setSelectedOrigin(networkInfo.lanAddresses[0].url);
      } else {
        setSelectedOrigin(originOptions[0].origin);
      }
    }
  }, [originOptions, selectedOrigin, networkInfo]);

  const effectiveOrigin = selectedOrigin || originOptions[0]?.origin || '';
  const manualBaseUrl = effectiveOrigin ? `${effectiveOrigin}/remote` : '/remote';
  const qrConnectUrl =
    session && effectiveOrigin
      ? `${effectiveOrigin}/remote?pair=${encodeURIComponent(session.pairToken)}`
      : '';

  useEffect(() => {
    if (!qrConnectUrl) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(qrConnectUrl, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0B0B0D',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [qrConnectUrl]);

  const copyText = async (value: string, field: 'url' | 'pin') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const runAction = async (key: string, fn: () => Promise<unknown>) => {
    setBusyAction(key);
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to complete remote action.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Status Strip */}
      <section className="glow-outline-card rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl px-4 sm:px-5 py-4 flex flex-wrap items-center justify-between gap-4 overflow-hidden">
        <div className="glow-outline-border" aria-hidden="true" />
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-base font-semibold text-[#111114] dark:text-white">
              Mobile Remote Control
            </h1>
            <span className="text-xs text-[#6B6B76] dark:text-[#8B8B94] inline-flex items-center gap-1.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  wsConnected ? 'bg-[#4D7C0F] dark:bg-[#B5E635]' : 'bg-amber-500'
                }`}
              />
              {wsConnected ? 'Local WebSocket Hub Ready' : 'Connecting Local Hub'}
            </span>
          </div>
          <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
            Scan the QR code from any smartphone or tablet browser over church Wi-Fi — works offline with zero app install.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
          <a
            href={qrConnectUrl || '/remote'}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1F1F24] inline-flex items-center gap-1.5 whitespace-nowrap max-w-full min-w-0"
          >
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Open Mobile View</span>
          </a>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void runAction('rotate', onRotateQr)}
            className="px-3.5 py-2 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap max-w-full min-w-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${busyAction === 'rotate' ? 'animate-spin' : ''}`} />
            <span className="truncate">New QR & Code</span>
          </button>
        </div>
      </section>

      {(hostError || actionError) && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {actionError || hostError}
        </div>
      )}

      {/* Main Two-Column Resizable Workspace: QR Pairing (Left) + Devices & Security (Right) */}
      <SplitPane
        storageKey="remote.view.split"
        axis="x"
        defaultRatio={44}
        minFirstPx={250}
        minSecondPx={280}
        collapseBelow="md"
        className="items-stretch min-h-[520px]"
        first={
          <section className="@container glow-outline-card h-full rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl p-4 @[340px]:p-5 flex flex-col gap-5 overflow-hidden">
            <div className="glow-outline-border" aria-hidden="true" />

            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[#111114] dark:text-white truncate">
                  Pair Smartphone or Tablet
                </h2>
                <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                  Connect directly via local Wi-Fi camera scan or manual PIN
                </p>
              </div>
              <QrCode className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
            </div>

            {/* QR Frame */}
            <div className="rounded-xl border border-[#E6E6EB] dark:border-[#1E1E22] bg-[#F7F7FA] dark:bg-[#0D0D10] p-4 flex flex-col items-center gap-4 text-center overflow-hidden">
              <div className="w-full max-w-[216px] aspect-square rounded-xl bg-white p-2.5 border border-[#E6E6EB] flex items-center justify-center shadow-2xs">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt="QR code to connect mobile remote to SelahCue"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="text-xs text-[#6B6B76] flex flex-col items-center gap-2">
                    <QrCode className="w-8 h-8 opacity-40" />
                    <span>Generating QR...</span>
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <p className="text-xs font-medium text-[#6B6B76] dark:text-[#8B8B94]">
                  Manual Pairing Code
                </p>
                <div className="inline-flex items-center gap-2">
                  <span
                    data-testid="remote-pair-pin"
                    className="text-2xl font-mono-tabular font-bold tracking-[0.22em] text-[#111114] dark:text-[#B5E635]"
                  >
                    {session?.pairPin || '------'}
                  </span>
                  {session?.pairPin && (
                    <button
                      type="button"
                      onClick={() => void copyText(session.pairPin, 'pin')}
                      aria-label="Copy pairing code"
                      className="p-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-[#6B6B76] hover:text-[#111114] dark:text-[#8B8B94] dark:hover:text-white"
                    >
                      {copiedField === 'pin' ? <Check className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635]" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Network / Wi-Fi Address Selector */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="remote-lan-select"
                  className="text-xs font-medium text-[#111114] dark:text-[#F4F4F6] inline-flex items-center gap-1.5"
                >
                  <Globe className="w-3.5 h-3.5 text-[#6B6B76] dark:text-[#8B8B94]" />
                  Local Wi-Fi Address
                </label>
                <button
                  type="button"
                  onClick={() => void onRefreshNetwork()}
                  className="text-xs font-medium text-[#4D7C0F] dark:text-[#B5E635] hover:underline"
                >
                  Refresh IPs
                </button>
              </div>

              <select
                id="remote-lan-select"
                value={effectiveOrigin}
                onChange={(e) => setSelectedOrigin(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#0F0F12] text-xs text-[#111114] dark:text-[#F4F4F6] focus:outline-none focus:ring-2 focus:ring-[#141417] dark:focus:ring-[#B5E635]"
              >
                {originOptions.map((opt) => (
                  <option key={opt.origin} value={opt.origin}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={manualBaseUrl}
                  aria-label="Manual mobile connection URL"
                  className="min-w-0 flex-1 px-3 py-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-xs font-mono-tabular text-[#111114] dark:text-[#F4F4F6]"
                />
                <button
                  type="button"
                  onClick={() => void copyText(qrConnectUrl || manualBaseUrl, 'url')}
                  className="px-3 py-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1C1C21] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  {copiedField === 'url' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy Link
                    </>
                  )}
                </button>
              </div>
              <p className="text-[11px] text-[#6B6B76] dark:text-[#787882]">
                Both the booth computer and smartphone must be on the same church Wi-Fi network for offline LAN control.
              </p>
            </div>
          </section>
        }
        second={
          <div className="@container h-full min-w-0 flex flex-col gap-4 overflow-hidden">
            {/* Pending Connection Requests */}
            {pendingDevices.length > 0 && (
              <section className="glow-outline-card rounded-xl border border-[#4D7C0F]/40 dark:border-[#B5E635]/40 bg-[#ECFCCB]/50 dark:bg-[#181C11]/90 backdrop-blur-xl p-5 space-y-3">
                <div className="glow-outline-border" aria-hidden="true" />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635]" />
                    <h2 className="text-sm font-semibold text-[#111114] dark:text-white">
                      Pending Approval Requests · {pendingDevices.length}
                    </h2>
                  </div>
                  <span className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                    Approve or decline before device can control output
                  </span>
                </div>

                <div className="divide-y divide-[#E6E6EB] dark:divide-[#252B1B]">
                  {pendingDevices.map((dev) => (
                    <div
                      key={dev.id}
                      className="py-3 first:pt-1 last:pb-0 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-white dark:bg-[#121216] border border-[#E6E6EB] dark:border-[#242429] flex items-center justify-center shrink-0">
                          <DeviceKindIcon kind={dev.deviceType} className="w-4 h-4 text-[#111114] dark:text-[#B5E635]" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">
                            {dev.name}
                          </p>
                          <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] truncate">
                            {formatDeviceKindLabel(dev.deviceType)} · {dev.ipAddress}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void runAction(`approve-full-${dev.id}`, () => onApproveDevice(dev.id, 'full'))}
                          className="px-3 py-1.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold hover:opacity-90 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          Approve Full
                        </button>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void runAction(`approve-lim-${dev.id}`, () => onApproveDevice(dev.id, 'limited'))}
                          className="px-3 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1C1C21] whitespace-nowrap shrink-0"
                        >
                          Approve Limited
                        </button>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void runAction(`reject-${dev.id}`, () => onRejectDevice(dev.id))}
                          className="px-3 py-1.5 rounded-lg border border-rose-500/30 bg-white dark:bg-[#16161A] text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Security & Permission Controls */}
            <section className="glow-outline-card rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl p-4 @[420px]:p-5 space-y-4 overflow-hidden">
              <div className="glow-outline-border" aria-hidden="true" />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldCheck className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-[#111114] dark:text-white truncate">
                      Security & Session Permissions
                    </h2>
                    <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                      Control pairing approval and operator privileges
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busyAction !== null || (approvedDevices.length === 0 && pendingDevices.length === 0)}
                  onClick={() => void runAction('revoke-all', onRevokeAll)}
                  className="px-3 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/8 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/15 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Lock className="w-3.5 h-3.5" />
                  Revoke All Sessions
                </button>
              </div>

              <div className="grid grid-cols-1 @[520px]:grid-cols-2 gap-3 pt-1">
                <div className="rounded-lg border border-[#E6E6EB] dark:border-[#1E1E22] bg-[#F7F7FA] dark:bg-[#0F0F12] px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 min-w-0">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#111114] dark:text-white">
                      Require Operator Approval
                    </p>
                    <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                      Hold new scans until approved here
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={session?.requireApproval ?? true}
                    onClick={() =>
                      void runAction('toggle-approval', () =>
                        onUpdateSettings({ requireApproval: !(session?.requireApproval ?? true) }),
                      )
                    }
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      (session?.requireApproval ?? true)
                        ? 'bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D]'
                        : 'border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-[#6B6B76] dark:text-[#8B8B94]'
                    }`}
                  >
                    {(session?.requireApproval ?? true) ? 'Approval On' : 'Auto-Approve'}
                  </button>
                </div>

                <div className="rounded-lg border border-[#E6E6EB] dark:border-[#1E1E22] bg-[#F7F7FA] dark:bg-[#0F0F12] px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 min-w-0">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#111114] dark:text-white">
                      Default Access Level
                    </p>
                    <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                      Full booth or slides-only control
                    </p>
                  </div>
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-white dark:bg-[#16161A] border border-[#E6E6EB] dark:border-[#242429] shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void runAction('default-full', () =>
                          onUpdateSettings({ defaultPermission: 'full' }),
                        )
                      }
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        (session?.defaultPermission ?? 'full') === 'full'
                          ? 'bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D]'
                          : 'text-[#6B6B76] dark:text-[#8B8B94]'
                      }`}
                    >
                      Full
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runAction('default-limited', () =>
                          onUpdateSettings({ defaultPermission: 'limited' }),
                        )
                      }
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        session?.defaultPermission === 'limited'
                          ? 'bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D]'
                          : 'text-[#6B6B76] dark:text-[#8B8B94]'
                      }`}
                    >
                      Limited
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* Connected Devices Registry */}
            <section className="glow-outline-card flex-1 rounded-xl border border-[#E6E6EB] dark:border-white/[0.08] bg-white/90 dark:bg-[#121216]/90 backdrop-blur-xl overflow-hidden flex flex-col">
              <div className="glow-outline-border" aria-hidden="true" />
              <div className="px-5 py-3.5 border-b border-[#E6E6EB] dark:border-[#1F1F24] flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div>
                  <h2 className="text-sm font-semibold text-[#111114] dark:text-white">
                    Connected Mobile Devices
                  </h2>
                  <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                    {onlineApprovedCount} active now · {approvedDevices.length} paired total
                    {lastRemoteCommand ? ` · Last command: ${lastRemoteCommand.action} (${lastRemoteCommand.deviceName})` : ''}
                  </p>
                </div>
              </div>

              {approvedDevices.length === 0 ? (
                <div className="flex-1 py-12 px-5 text-center flex flex-col items-center justify-center space-y-2.5">
                  <div className="w-10 h-10 rounded-xl bg-[#F7F7FA] dark:bg-[#1B1B20] border border-[#E6E6EB] dark:border-[#26262C] flex items-center justify-center">
                    <Smartphone className="w-5 h-5 text-[#6B6B76] dark:text-[#8B8B94]" />
                  </div>
                  <p className="text-sm font-medium text-[#111114] dark:text-white">
                    No mobile remotes connected yet
                  </p>
                  <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] max-w-sm">
                    Point a phone or tablet camera at the QR code or enter the pairing code on <span className="font-mono-tabular">/remote</span>.
                  </p>
                </div>
              ) : (
                <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#E6E6EB] dark:divide-[#1F1F24]">
                  {approvedDevices.map((dev) => (
                    <div
                      key={dev.id}
                      className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#131316]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-[#F7F7FA] dark:bg-[#1A1A20] border border-[#E6E6EB] dark:border-[#242429] flex items-center justify-center shrink-0">
                          <DeviceKindIcon
                            kind={dev.deviceType}
                            className={`w-4 h-4 ${
                              dev.online
                                ? 'text-[#4D7C0F] dark:text-[#B5E635]'
                                : 'text-[#6B6B76] dark:text-[#8B8B94]'
                            }`}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">
                              {dev.name}
                            </p>
                            <span className="inline-flex items-center gap-1 text-xs text-[#6B6B76] dark:text-[#8B8B94]">
                              {dev.online ? (
                                <>
                                  <Wifi className="w-3 h-3 text-[#4D7C0F] dark:text-[#B5E635]" />
                                  <span className="text-[#4D7C0F] dark:text-[#B5E635] font-medium">Live</span>
                                </>
                              ) : (
                                <>
                                  <WifiOff className="w-3 h-3" />
                                  <span>Offline</span>
                                </>
                              )}
                            </span>
                          </div>
                          <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] truncate">
                            {formatDeviceKindLabel(dev.deviceType)} · {dev.ipAddress} · Paired{' '}
                            {new Date(dev.pairedAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
                        <div className="inline-flex items-center p-0.5 rounded-lg bg-[#F5F5F7] dark:bg-[#0F0F12] border border-[#E6E6EB] dark:border-[#242429]">
                          <button
                            type="button"
                            onClick={() =>
                              void runAction(`perm-full-${dev.id}`, () =>
                                onSetDevicePermission(dev.id, 'full'),
                              )
                            }
                            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                              dev.permission === 'full'
                                ? 'bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D]'
                                : 'text-[#6B6B76] dark:text-[#8B8B94]'
                            }`}
                          >
                            <Shield className="w-3 h-3 inline mr-1" />
                            Full
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void runAction(`perm-lim-${dev.id}`, () =>
                                onSetDevicePermission(dev.id, 'limited'),
                              )
                            }
                            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                              dev.permission === 'limited'
                                ? 'bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D]'
                                : 'text-[#6B6B76] dark:text-[#8B8B94]'
                            }`}
                          >
                            Limited
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() =>
                            void runAction(`disconnect-${dev.id}`, () => onDisconnectDevice(dev.id))
                          }
                          aria-label={`Disconnect ${dev.name}`}
                          className="px-2.5 py-1.5 rounded-lg border border-rose-500/30 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Disconnect
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        }
      />
    </div>
  );
}
