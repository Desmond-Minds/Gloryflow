import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  HardDrive,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import type {
  OfflineModelRegistryEntry,
  OfflineModelRole,
  OfflineModelType,
  ResourceHealthSnapshot,
  ServiceState,
  TranscriptionSupervisorStatus,
} from '../../shared/types.ts';

interface MultiModelRegistryCardProps {
  serviceState: ServiceState;
  onUpdateSettings: (patch: Record<string, unknown>) => Promise<void>;
}

const ROLE_OPTIONS: OfflineModelRole[] = ['primary', 'secondary', 'background', 'disabled'];

const STATUS_BADGE_CLASSES: Record<string, string> = {
  active: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30',
  ready: 'text-sky-300 bg-sky-500/15 border-sky-500/30',
  standby: 'text-amber-300 bg-amber-500/15 border-amber-500/30',
  loading: 'text-amber-200 bg-amber-500/10 border-amber-500/20',
  degraded: 'text-red-300 bg-red-500/15 border-red-500/30',
  not_installed: 'text-neutral-400 bg-white/5 border-white/10',
};

export function MultiModelRegistryCard({
  serviceState,
  onUpdateSettings,
}: MultiModelRegistryCardProps) {
  const [models, setModels] = useState<OfflineModelRegistryEntry[]>([]);
  const [supervisor, setSupervisor] = useState<TranscriptionSupervisorStatus | null>(null);
  const [resources, setResources] = useState<ResourceHealthSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<OfflineModelType>('stt');
  const [newRuntime, setNewRuntime] = useState('Local HTTP / Binary');
  const [newLocation, setNewLocation] = useState('desktop/models/');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/ai/models/registry');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = (await resp.json()) as {
        models: OfflineModelRegistryEntry[];
        supervisor: TranscriptionSupervisorStatus;
        resources: ResourceHealthSnapshot;
      };
      setModels(json.models || []);
      setSupervisor(json.supervisor || null);
      setResources(json.resources || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load model registry');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      void fetch('/api/supervisor/status')
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { supervisor?: TranscriptionSupervisorStatus; resources?: ResourceHealthSnapshot } | null) => {
          if (j?.supervisor) setSupervisor(j.supervisor);
          if (j?.resources) setResources(j.resources);
        })
        .catch(() => {});
    }, 6000);
    return () => clearInterval(timer);
  }, [refresh]);

  async function patchModel(id: string, patch: { enabled?: boolean; role?: OfflineModelRole }) {
    setSavingId(id);
    setError(null);
    try {
      const resp = await fetch(`/api/ai/models/registry/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!resp.ok) throw new Error(`Failed to update model (${resp.status})`);
      const json = (await resp.json()) as {
        models: OfflineModelRegistryEntry[];
        supervisor: TranscriptionSupervisorStatus;
      };
      setModels(json.models || []);
      setSupervisor(json.supervisor || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update model');
    } finally {
      setSavingId(null);
    }
  }

  async function handleAddModel(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setSavingId('new');
    try {
      const resp = await fetch('/api/ai/models/registry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName.trim(),
          type: newType,
          runtime: newRuntime.trim(),
          storageLocation: newLocation.trim(),
          enabled: true,
          role: 'secondary',
        }),
      });
      if (!resp.ok) throw new Error('Could not register model');
      setNewName('');
      setShowAdd(false);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register model');
    } finally {
      setSavingId(null);
    }
  }

  const thresholdPct = Math.round((serviceState.paraphraseAutoThreshold ?? 0.8) * 100);

  return (
    <section className="bg-[#12151D] border border-white/10 rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Cpu className="w-4 h-4 text-[#D4A853]" />
          <div>
            <h3 className="text-sm font-semibold text-white">
              Multi-Model AI &amp; Failover Supervisor (Online + Offline)
            </h3>
            <p className="text-xs text-neutral-400">
              Manage primary/secondary STT, rolling audio buffer failover, contextual correction, and projection thresholds.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="px-2.5 py-1.5 rounded text-xs bg-white/5 hover:bg-white/10 text-neutral-200 border border-white/10 inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Model
          </button>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={loading}
            className="px-2.5 py-1.5 rounded text-xs bg-white/5 hover:bg-white/10 text-neutral-200 border border-white/10 inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Live Supervisor & Resource Summary */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
        <div className="bg-[#0B0D11] border border-white/10 rounded-md p-2.5">
          <div className="text-[11px] text-neutral-400 flex items-center gap-1.5">
            <Activity className="w-3 h-3 text-emerald-400" />
            Active / Standby STT
          </div>
          <div className="text-xs font-semibold text-white mt-1 truncate">
            {supervisor?.activeEngine || serviceState.primaryOfflineSttModelId || 'faster-whisper-base'}
          </div>
          <div className="text-[11px] text-neutral-500 truncate">
            Standby: {supervisor?.standbyEngine || serviceState.secondaryOfflineSttModelId || 'windows-os-speech'}
          </div>
        </div>

        <div className="bg-[#0B0D11] border border-white/10 rounded-md p-2.5">
          <div className="text-[11px] text-neutral-400 flex items-center gap-1.5">
            <HardDrive className="w-3 h-3 text-[#D4A853]" />
            Rolling Audio Buffer
          </div>
          <div className="text-xs font-semibold text-white mt-1 font-mono-tabular">
            {supervisor ? `${supervisor.bufferDurationSec.toFixed(1)}s` : '0.0s'} ({supervisor?.bufferChunkCount ?? 0} chunks)
          </div>
          <div className="text-[11px] text-neutral-500">
            Failovers: {supervisor?.failoverCount ?? 0} · Avg latency: {supervisor?.avgLatencyMs ?? 0}ms
          </div>
        </div>

        <div className="bg-[#0B0D11] border border-white/10 rounded-md p-2.5">
          <div className="text-[11px] text-neutral-400 flex items-center gap-1.5">
            <ShieldCheck className="w-3 h-3 text-sky-400" />
            System Memory Health
          </div>
          <div className="text-xs font-semibold text-white mt-1 font-mono-tabular">
            {resources ? `${resources.rssMb} MB RSS · ${resources.freeSysMemMb} MB free` : 'Checking…'}
          </div>
          <div className="text-[11px] text-neutral-500">
            Pressure: {resources?.pressureLevel || 'normal'}
            {resources?.backgroundThrottled ? ' (bg throttled)' : ''}
          </div>
        </div>

        <div className="bg-[#0B0D11] border border-white/10 rounded-md p-2.5 space-y-1.5">
          <div className="text-[11px] text-neutral-400 flex items-center gap-1.5">
            <Sliders className="w-3 h-3 text-[#D4A853]" />
            Auto-Project Threshold: <span className="text-white font-semibold">{thresholdPct}%</span>
          </div>
          <input
            type="range"
            min={65}
            max={95}
            step={1}
            value={thresholdPct}
            onChange={(e) =>
              void onUpdateSettings({ paraphraseAutoThreshold: Number(e.target.value) / 100 })
            }
            className="w-full accent-[#D4A853]"
          />
          <div className="flex items-center justify-between text-[10px] text-neutral-400 gap-2">
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={serviceState.backgroundVerificationEnabled !== false}
                onChange={(e) =>
                  void onUpdateSettings({ backgroundVerificationEnabled: e.target.checked })
                }
                className="accent-[#D4A853]"
              />
              Verify
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={serviceState.contextualCorrectionEnabled !== false}
                onChange={(e) =>
                  void onUpdateSettings({ contextualCorrectionEnabled: e.target.checked })
                }
                className="accent-[#D4A853]"
              />
              Context Fix
            </label>
          </div>
        </div>
      </div>

      {supervisor?.lastFailoverReason && (
        <div className="text-xs text-amber-200 bg-amber-950/30 border border-amber-500/30 rounded px-3 py-1.5">
          Last Failover: {supervisor.lastFailoverReason} ({new Date(supervisor.lastFailoverAt || '').toLocaleTimeString()})
        </div>
      )}

      {error && (
        <div className="text-xs text-red-300 bg-red-950/40 border border-red-500/30 rounded px-3 py-2">
          {error}
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={(e) => void handleAddModel(e)}
          className="grid grid-cols-1 md:grid-cols-5 gap-2 bg-[#0B0D11] border border-white/10 rounded-md p-3"
        >
          <input
            type="text"
            placeholder="Model name (e.g. Whisper.cpp Small)"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="bg-[#12151D] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
            required
          />
          <select
            value={newType}
            onChange={(e) => setNewType(e.target.value as OfflineModelType)}
            className="bg-[#12151D] border border-white/10 rounded px-2.5 py-1.5 text-xs text-neutral-200"
          >
            <option value="stt">Speech-to-Text (STT)</option>
            <option value="contextual_llm">Contextual LLM</option>
            <option value="matcher">Bible/Hymn Matcher</option>
            <option value="summary">Summarizer</option>
            <option value="visual">Visual Generator</option>
          </select>
          <input
            type="text"
            placeholder="Runtime (e.g. whisper.cpp)"
            value={newRuntime}
            onChange={(e) => setNewRuntime(e.target.value)}
            className="bg-[#12151D] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
          />
          <input
            type="text"
            placeholder="Local path"
            value={newLocation}
            onChange={(e) => setNewLocation(e.target.value)}
            className="bg-[#12151D] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
          />
          <button
            type="submit"
            disabled={savingId === 'new'}
            className="px-3 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold disabled:opacity-50"
          >
            Register
          </button>
        </form>
      )}

      {/* Registry Table */}
      <div className="overflow-x-auto border border-white/10 rounded-md">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#0B0D11] text-neutral-400 border-b border-white/10">
              <th className="py-2 px-3 font-medium">Model</th>
              <th className="py-2 px-2 font-medium">Type</th>
              <th className="py-2 px-2 font-medium">Status</th>
              <th className="py-2 px-2 font-medium">Role</th>
              <th className="py-2 px-2 font-medium">Enabled</th>
              <th className="py-2 px-3 font-medium">Latency / Setup</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {models.map((m) => (
              <tr key={m.id} className="hover:bg-white/[0.02]">
                <td className="py-2 px-3 min-w-[220px]">
                  <div className="font-medium text-white">{m.name}</div>
                  <div className="text-[11px] text-neutral-500 truncate max-w-[300px]">
                    {m.hardwareRequirements}
                  </div>
                </td>
                <td className="py-2 px-2 text-neutral-300 uppercase text-[10px]">
                  {m.type.replace('_', ' ')}
                </td>
                <td className="py-2 px-2">
                  <span
                    className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-medium ${
                      STATUS_BADGE_CLASSES[m.status] || STATUS_BADGE_CLASSES.not_installed
                    }`}
                  >
                    {m.status.replace('_', ' ')}
                  </span>
                </td>
                <td className="py-2 px-2">
                  <select
                    value={m.role}
                    disabled={savingId === m.id}
                    onChange={(e) =>
                      void patchModel(m.id, { role: e.target.value as OfflineModelRole })
                    }
                    className="bg-[#0B0D11] border border-white/10 rounded px-1.5 py-1 text-[11px] text-neutral-200"
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="py-2 px-2">
                  <input
                    type="checkbox"
                    checked={m.enabled}
                    disabled={savingId === m.id}
                    onChange={(e) => void patchModel(m.id, { enabled: e.target.checked })}
                    className="accent-[#D4A853]"
                  />
                </td>
                <td className="py-2 px-3 text-[11px] text-neutral-400">
                  {m.avgLatencyMs ? `${m.avgLatencyMs}ms avg` : m.downloadCommand || m.runtime}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
