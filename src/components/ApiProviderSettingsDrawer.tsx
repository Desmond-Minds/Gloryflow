import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Cloud,
  Cpu,
  KeyRound,
  Loader2,
  Power,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import type {
  AnnouncementAutomationPolicy,
  CloudProviderId,
  ManagedProviderInfo,
  ProviderConnectionStatus,
  ProviderFailoverRecord,
  ServiceState,
  SttProviderId,
} from '../../shared/types.ts';
import { HotStandbyDashboardPanel } from './HotStandbyDashboardPanel.tsx';
import { UniversalAiKeyManagerPanel } from './UniversalAiKeyManagerPanel.tsx';

interface ApiProviderSettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  serviceState: ServiceState;
  onUpdateSettings: (patch: Record<string, unknown>) => Promise<void>;
  onProvidersChanged?: () => void;
}

interface ProviderStatusResponse {
  activeSttProviderId: SttProviderId;
  standbySttProviderId: SttProviderId | null;
  priority: SttProviderId[];
  providers: ManagedProviderInfo[];
  failoverHistory: ProviderFailoverRecord[];
  envSummary?: {
    envFilePath: string;
    envFileExists: boolean;
    isDesktopDataDir: boolean;
  };
}

function statusMeta(status: ProviderConnectionStatus): { label: string; className: string } {
  switch (status) {
    case 'active':
      return { label: 'Active', className: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' };
    case 'standby':
      return { label: 'Standby', className: 'bg-sky-500/15 text-sky-300 border-sky-500/35' };
    case 'available':
      return { label: 'Available', className: 'bg-teal-500/15 text-teal-300 border-teal-500/35' };
    case 'connecting':
    case 'reconnecting':
      return { label: 'Connecting', className: 'bg-amber-500/15 text-amber-300 border-amber-500/35' };
    case 'offline_fallback':
      return { label: 'Offline Fallback', className: 'bg-amber-500/20 text-amber-200 border-amber-500/40' };
    case 'auth_error':
      return { label: 'Auth Error', className: 'bg-red-500/20 text-red-300 border-red-500/40' };
    case 'rate_limited':
      return { label: 'Rate Limited', className: 'bg-orange-500/20 text-orange-300 border-orange-500/40' };
    case 'connection_failed':
      return { label: 'Conn Failed', className: 'bg-red-500/15 text-red-300 border-red-500/35' };
    case 'disabled':
      return { label: 'Disabled', className: 'bg-neutral-800 text-neutral-400 border-white/10' };
    default:
      return { label: 'Not Configured', className: 'bg-neutral-800/80 text-neutral-400 border-white/10' };
  }
}

export function ApiProviderSettingsDrawer({
  open,
  onClose,
  serviceState,
  onUpdateSettings,
  onProvidersChanged,
}: ApiProviderSettingsDrawerProps) {
  const [snapshot, setSnapshot] = useState<ProviderStatusResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [testingId, setTestingId] = useState<CloudProviderId | null>(null);
  const [testMessages, setTestMessages] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [reloadingEnv, setReloadingEnv] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/providers/status');
      if (res.ok) {
        const data = (await res.json()) as ProviderStatusResponse;
        setSnapshot(data);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void fetchStatus();
    }
  }, [open, fetchStatus]);

  if (!open) return null;

  const isDesktop = Boolean(typeof window !== 'undefined' && window.gloryflowDesktop);

  const patchProviderConfig = async (patch: Record<string, unknown>) => {
    const res = await fetch('/api/providers/config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const next = (await res.json()) as ProviderStatusResponse;
      setSnapshot((prev) => ({ ...prev, ...next }));
      onProvidersChanged?.();
    }
  };

  const handleToggleProvider = async (provider: ManagedProviderInfo) => {
    if (!snapshot) return;
    const currentlyDisabled = snapshot.providers.filter((p) => !p.enabled).map((p) => p.id);
    const nextDisabled = provider.enabled
      ? Array.from(new Set([...currentlyDisabled, provider.id]))
      : currentlyDisabled.filter((id) => id !== provider.id);
    await patchProviderConfig({ disabled: nextDisabled });
  };

  const handleMovePriority = async (id: SttProviderId, delta: -1 | 1) => {
    if (!snapshot) return;
    const list = [...snapshot.priority];
    const idx = list.indexOf(id);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= list.length) return;
    const [moved] = list.splice(idx, 1);
    list.splice(target, 0, moved);
    await patchProviderConfig({ priority: list });
  };

  const handleTestProvider = async (providerId: CloudProviderId) => {
    setTestingId(providerId);
    try {
      const res = await fetch('/api/providers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId }),
      });
      const data = (await res.json()) as {
        result?: { ok: boolean; message: string; latencyMs: number };
        snapshot?: ProviderStatusResponse;
      };
      if (data.result) {
        setTestMessages((prev) => ({
          ...prev,
          [providerId]: { ok: data.result!.ok, text: data.result!.message },
        }));
      }
      if (data.snapshot) {
        setSnapshot((prev) => ({ ...prev, ...data.snapshot! }));
      }
    } catch {
      setTestMessages((prev) => ({
        ...prev,
        [providerId]: { ok: false, text: 'Network error while testing provider.' },
      }));
    } finally {
      setTestingId(null);
    }
  };

  const handleReloadEnv = async () => {
    setReloadingEnv(true);
    setBanner(null);
    try {
      const res = await fetch('/api/settings/reload-env', { method: 'POST' });
      if (res.ok) {
        await fetchStatus();
        setBanner('Reloaded server environment keys & refreshed cloud provider readiness.');
        onProvidersChanged?.();
      }
    } finally {
      setReloadingEnv(false);
    }
  };

  const handleOpenDesktopEnv = async () => {
    try {
      await window.gloryflowDesktop?.openEnvFile?.();
    } catch {
      // ignore
    }
  };

  const sttProviders = (snapshot?.providers || []).filter((p) => p.role !== 'visuals');
  const visualProviders = (snapshot?.providers || []).filter((p) => p.role === 'visuals');

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs">
      <div className="w-full max-w-2xl h-full bg-[#0E1118] border-l border-white/10 flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 bg-[#121620]">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Cloud className="w-4 h-4 text-[#D4A853]" />
              Cloud STT, AI Providers &amp; 3-Agent Engine Settings
            </h2>
            <p className="text-[11px] text-neutral-400 mt-0.5">
              Zero-lag cloud-first transcription with automatic failover, latency tests &amp; 1 dormant offline fallback.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10"
            aria-label="Close Provider Settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Server-Side Secret Keys Notice (Zero browser secret inputs) */}
          <div className="rounded-lg bg-[#151A25] border border-white/10 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-amber-200">
                <KeyRound className="w-3.5 h-3.5 text-[#D4A853]" />
                <span>API Keys Managed Securely Server-Side</span>
              </div>
              <div className="flex items-center gap-1.5">
                {isDesktop && (
                  <button
                    type="button"
                    onClick={() => void handleOpenDesktopEnv()}
                    className="px-2.5 py-1 rounded text-[11px] font-medium bg-white/10 hover:bg-white/15 text-neutral-200"
                  >
                    Open .env File
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleReloadEnv()}
                  disabled={reloadingEnv}
                  className="px-2.5 py-1 rounded text-[11px] font-medium bg-[#D4A853]/20 hover:bg-[#D4A853]/30 text-[#F2D28B] border border-[#D4A853]/30 inline-flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${reloadingEnv ? 'animate-spin' : ''}`} />
                  Reload Config
                </button>
              </div>
            </div>
            <p className="text-[11px] text-neutral-400 leading-relaxed">
              For security, API keys (<code className="text-neutral-300">GEMINI_API_KEY</code>,{' '}
              <code className="text-neutral-300">DEEPGRAM_API_KEY</code>,{' '}
              <code className="text-neutral-300">ASSEMBLYAI_API_KEY</code>,{' '}
              <code className="text-neutral-300">GROQ_API_KEY</code>,{' '}
              <code className="text-neutral-300">CLOUDFLARE_API_TOKEN</code> +{' '}
              <code className="text-neutral-300">CLOUDFLARE_ACCOUNT_ID</code>,{' '}
              <code className="text-neutral-300">MISTRAL_API_KEY</code>) are loaded exclusively from{' '}
              <span className="text-neutral-200">Settings &gt; Secrets</span> or your local server <code className="text-neutral-300">.env</code> file — never stored in browser storage.
            </p>
            {banner && <div className="text-[11px] text-emerald-300">{banner}</div>}
          </div>

          {/* Agent 3 Schedule & Announcement Policy */}
          <div className="rounded-lg bg-[#141821] border border-white/10 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Sparkles className="w-3.5 h-3.5 text-[#D4A853]" />
              Agent 3 Schedule &amp; Contextual Announcements Policy
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">
                  Sermon Intelligence Interval
                </label>
                <select
                  value={serviceState.agent3IntervalMin ?? 5}
                  onChange={(e) =>
                    void onUpdateSettings({ agent3IntervalMin: Number(e.target.value) as 0 | 3 | 5 | 10 })
                  }
                  className="w-full bg-[#0B0E14] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
                >
                  <option value={3}>Every 3 minutes</option>
                  <option value={5}>Every 5 minutes (Recommended)</option>
                  <option value={10}>Every 10 minutes</option>
                  <option value={0}>Manual only</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">
                  Announcement Broadcast Policy
                </label>
                <select
                  value={serviceState.announcementPolicy || 'approval_required'}
                  onChange={(e) =>
                    void onUpdateSettings({
                      announcementPolicy: e.target.value as AnnouncementAutomationPolicy,
                    })
                  }
                  className="w-full bg-[#0B0E14] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="approval_required">Operator Approval Required (Recommended)</option>
                  <option value="detection_only">Detection Only (Queue Drafts)</option>
                  <option value="approved_auto_project">Approved Announcements Auto-Project</option>
                  <option value="scheduled_auto_display">Scheduled Display</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section 4.7 Hot-Standby Readiness & Failover Dashboard */}
          <HotStandbyDashboardPanel
            onStatusChanged={() => {
              void fetchStatus();
              onProvidersChanged?.();
            }}
          />

          {/* Universal AI API Key Manager & Auto-Detection */}
          <UniversalAiKeyManagerPanel
            compact
            onKeysChanged={() => {
              void fetchStatus();
              onProvidersChanged?.();
            }}
          />

          {/* Speech-to-Text Priority & Failover Chain */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-300 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-emerald-400" />
                Cloud STT Providers &amp; Failover Order
              </h3>
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-neutral-400" />}
            </div>

            {sttProviders.map((prov, index) => {
              const badge = statusMeta(prov.status);
              const isOffline = prov.id === 'offline-fallback';
              const testRes = testMessages[prov.id];
              return (
                <div
                  key={prov.id}
                  className={`rounded-lg border p-3.5 transition-colors ${
                    prov.status === 'active'
                      ? 'bg-emerald-950/20 border-emerald-500/35'
                      : 'bg-[#141821] border-white/10'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10px] font-mono text-neutral-500">#{index + 1}</span>
                        {isOffline ? (
                          <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                        ) : (
                          <Zap className="w-3.5 h-3.5 text-[#D4A853]" />
                        )}
                        <span className="text-xs font-semibold text-white">{prov.name}</span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        {typeof prov.latencyMs === 'number' && (
                          <span className="text-[10px] font-mono text-neutral-400">
                            {prov.latencyMs} ms
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-neutral-400 mt-1">{prov.notes}</p>
                      <div className="flex flex-wrap items-center gap-2 mt-2">
                        <select
                          value={prov.model}
                          onChange={(e) =>
                            void patchProviderConfig({ models: { [prov.id]: e.target.value } })
                          }
                          className="bg-[#0B0E14] border border-white/10 rounded px-2 py-1 text-[11px] text-neutral-200 font-mono"
                        >
                          {prov.availableModels.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                        {prov.envVars.length > 0 && (
                          <span className="text-[10px] text-neutral-500 font-mono">
                            {prov.configured ? 'Key OK:' : 'Needs:'} {prov.envVars.join(' + ')}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Controls */}
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleMovePriority(prov.id as SttProviderId, -1)}
                        disabled={index === 0}
                        title="Move higher in failover priority"
                        className="p-1.5 rounded bg-white/5 hover:bg-white/10 disabled:opacity-30 text-neutral-300"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleMovePriority(prov.id as SttProviderId, 1)}
                        disabled={index === sttProviders.length - 1}
                        title="Move lower in failover priority"
                        className="p-1.5 rounded bg-white/5 hover:bg-white/10 disabled:opacity-30 text-neutral-300"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      {prov.enabled && prov.configured && prov.status !== 'active' && (
                        <button
                          type="button"
                          onClick={() => void patchProviderConfig({ activeProvider: prov.id })}
                          className="px-2 py-1 rounded text-[11px] font-medium bg-[#D4A853]/15 hover:bg-[#D4A853]/25 text-[#F2D28B] border border-[#D4A853]/30"
                        >
                          Use Now
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleTestProvider(prov.id)}
                        disabled={testingId === prov.id}
                        className="px-2 py-1 rounded text-[11px] font-medium bg-white/8 hover:bg-white/15 text-neutral-200 inline-flex items-center gap-1"
                      >
                        {testingId === prov.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                        )}
                        Test
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleProvider(prov)}
                        title={prov.enabled ? 'Disable provider' : 'Enable provider'}
                        className={`p-1.5 rounded border ${
                          prov.enabled
                            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                            : 'bg-neutral-800 border-white/10 text-neutral-500'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {(testRes || prov.lastError) && (
                    <div
                      className={`mt-2 text-[11px] px-2.5 py-1.5 rounded border flex items-center gap-1.5 ${
                        testRes?.ok
                          ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-300'
                          : 'bg-red-950/30 border-red-500/30 text-red-300'
                      }`}
                    >
                      {testRes?.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{testRes ? testRes.text : prov.lastError}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Cloud AI Visuals & Sermon Intelligence */}
          {visualProviders.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-300 flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-[#D4A853]" />
                Sermon Intelligence &amp; Visuals Engine
              </h3>
              {visualProviders.map((prov) => {
                const badge = statusMeta(prov.status);
                const testRes = testMessages[prov.id];
                return (
                  <div
                    key={prov.id}
                    className="rounded-lg border border-white/10 bg-[#141821] p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-white">{prov.name}</span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleTestProvider(prov.id)}
                        disabled={testingId === prov.id}
                        className="px-2.5 py-1 rounded text-[11px] font-medium bg-white/8 hover:bg-white/15 text-neutral-200 inline-flex items-center gap-1"
                      >
                        {testingId === prov.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                        )}
                        Test Connection
                      </button>
                    </div>
                    <p className="text-[11px] text-neutral-400">{prov.notes}</p>
                    {testRes && (
                      <div
                        className={`text-[11px] px-2.5 py-1.5 rounded border ${
                          testRes.ok
                            ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-300'
                            : 'bg-red-950/30 border-red-500/30 text-red-300'
                        }`}
                      >
                        {testRes.text}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Failover History */}
          {snapshot && snapshot.failoverHistory.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                Recent Failover &amp; Switch History
              </h3>
              <div className="rounded-lg border border-white/10 bg-[#11151E] divide-y divide-white/5">
                {snapshot.failoverHistory.slice(0, 6).map((item) => (
                  <div key={item.id} className="px-3 py-2 text-[11px] flex items-center justify-between gap-2">
                    <span className="text-neutral-300">
                      <span className="font-mono text-neutral-400">{item.fromProvider}</span>
                      {' → '}
                      <span className="font-mono text-emerald-300">{item.toProvider}</span>
                      <span className="text-neutral-500"> · {item.reason}</span>
                    </span>
                    <span className="text-[10px] font-mono text-neutral-500 shrink-0">
                      {item.timestamp.slice(11, 19)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
