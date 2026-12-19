import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  OfflineModelRegistryEntry,
  OfflineModelRole,
  OfflineModelType,
  ResourceHealthSnapshot,
  ServiceState,
  TranscriptionSupervisorStatus,
} from '../../shared/types.ts';
import '../desktopBridge.ts';

interface ModelDownloadProgress {
  modelId: string;
  status: 'downloading' | 'completed' | 'error';
  percent: number;
  bytesDownloaded: number;
  totalBytes: number;
  currentFile: string;
  filesCompleted: number;
  totalFiles: number;
  error?: string;
  updatedAt: string;
}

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

const UNIVERSAL_ACCEPT =
  '.bin,.gguf,.ggml,.onnx,.safetensors,.ckpt,.pt,.pth,.tflite,.pb,.zip,.tar,.gz,.7z,.json,.txt,.vocab,.tiktoken,.model,.modelfile';

function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function MultiModelRegistryCard({
  serviceState,
  onUpdateSettings,
}: MultiModelRegistryCardProps) {
  const isDesktopApp = Boolean(typeof window !== 'undefined' && window.gloryflowDesktop?.isDesktop);

  const [models, setModels] = useState<OfflineModelRegistryEntry[]>([]);
  const [downloads, setDownloads] = useState<Record<string, ModelDownloadProgress>>({});
  const [modelsRoot, setModelsRoot] = useState<string>('');
  const [supervisor, setSupervisor] = useState<TranscriptionSupervisorStatus | null>(null);
  const [resources, setResources] = useState<ResourceHealthSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [restartingSidecar, setRestartingSidecar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<OfflineModelType>('stt');
  const [newRuntime, setNewRuntime] = useState('Local Offline Model');
  const [newDownloadUrl, setNewDownloadUrl] = useState('');
  const [newTargetSlot, setNewTargetSlot] = useState('custom');
  const [isDraggingCustom, setIsDraggingCustom] = useState(false);

  const rowFileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingRowModelIdRef = useRef<string>('custom');
  const customFileInputRef = useRef<HTMLInputElement | null>(null);
  const completedDownloadsRef = useRef<Set<string>>(new Set());

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/ai/models/registry');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = (await resp.json()) as {
        models: OfflineModelRegistryEntry[];
        downloads?: Record<string, ModelDownloadProgress>;
        modelsRoot?: string;
        supervisor: TranscriptionSupervisorStatus;
        resources: ResourceHealthSnapshot;
      };
      setModels(json.models || []);
      if (json.downloads) setDownloads(json.downloads);
      if (json.modelsRoot) setModelsRoot(json.modelsRoot);
      setSupervisor(json.supervisor || null);
      setResources(json.resources || null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('gloryflow:models-updated'));
      }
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

  const hasActiveDownload = Object.values(downloads).some((d) => d.status === 'downloading');

  useEffect(() => {
    if (!hasActiveDownload) return;
    const poll = setInterval(() => {
      void fetch('/api/ai/models/download-status')
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (j: {
            downloads?: Record<string, ModelDownloadProgress>;
            models?: OfflineModelRegistryEntry[];
          } | null) => {
            if (!j) return;
            if (j.downloads) {
              setDownloads(j.downloads);
              for (const [id, dl] of Object.entries(j.downloads)) {
                if (dl.status === 'completed' && !completedDownloadsRef.current.has(id)) {
                  completedDownloadsRef.current.add(id);
                  setNotice(`Downloaded ${id} successfully! Ready for offline use.`);
                  if (isDesktopApp && id.includes('whisper') && window.gloryflowDesktop?.restartWhisperSidecar) {
                    void window.gloryflowDesktop.restartWhisperSidecar().catch(() => {});
                  }
                } else if (dl.status === 'error' && dl.error) {
                  setError(`Download failed for ${id}: ${dl.error}`);
                }
              }
            }
            if (j.models) setModels(j.models);
          }
        )
        .catch(() => {});
    }, 1500);
    return () => clearInterval(poll);
  }, [hasActiveDownload, isDesktopApp]);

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

  async function handleStartDownload(modelId: string) {
    setError(null);
    setNotice(null);
    completedDownloadsRef.current.delete(modelId);
    try {
      const resp = await fetch(`/api/ai/models/${encodeURIComponent(modelId)}/download`, {
        method: 'POST',
      });
      const json = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        downloads?: Record<string, ModelDownloadProgress>;
        models?: OfflineModelRegistryEntry[];
      };
      if (!resp.ok || !json.ok) {
        setError(json.error || 'Could not start model download.');
        return;
      }
      if (json.downloads) setDownloads(json.downloads);
      if (json.models) setModels(json.models);
      setNotice(`Downloading ${modelId} directly into GLORYFLOW AI…`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download request failed.');
    }
  }

  function uploadFileViaHttp(
    modelId: string,
    file: File,
    opts?: { customName?: string; customType?: OfflineModelType; customRuntime?: string; downloadUrl?: string }
  ): Promise<{ ok: boolean; error?: string; message?: string; models?: OfflineModelRegistryEntry[]; modelId?: string }> {
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      const params = new URLSearchParams({
        modelId,
        filename: file.name,
      });
      if (opts?.customName) params.set('customName', opts.customName);
      if (opts?.customType) params.set('customType', opts.customType);
      if (opts?.customRuntime) params.set('customRuntime', opts.customRuntime);
      if (opts?.downloadUrl) params.set('downloadUrl', opts.downloadUrl);

      xhr.open('POST', `/api/ai/models/upload?${params.toString()}`);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && evt.total > 0) {
          setUploadPct(Math.min(100, Math.round((evt.loaded / evt.total) * 100)));
        }
      };
      xhr.onload = () => {
        try {
          const json = JSON.parse(xhr.responseText || '{}') as {
            ok?: boolean;
            error?: string;
            message?: string;
            models?: OfflineModelRegistryEntry[];
            modelId?: string;
          };
          if (xhr.status >= 200 && xhr.status < 300 && json.ok) {
            resolve({ ok: true, message: json.message, models: json.models, modelId: json.modelId });
          } else {
            resolve({ ok: false, error: json.error || `Upload failed (${xhr.status})` });
          }
        } catch {
          resolve({ ok: false, error: `Upload failed (${xhr.status})` });
        }
      };
      xhr.onerror = () => resolve({ ok: false, error: 'Network error during model upload.' });
      xhr.onabort = () => resolve({ ok: false, error: 'Upload cancelled.' });
      xhr.send(file);
    });
  }

  async function importDesktopPathsForModel(
    modelId: string,
    paths: string[],
    customMeta?: { name?: string; type?: OfflineModelType; runtime?: string; downloadUrl?: string }
  ) {
    const bridge = window.gloryflowDesktop;
    if (!bridge?.importOfflineModelPath || paths.length === 0) return;

    let effectiveModelId = modelId;
    if (modelId === 'custom') {
      const firstBase = paths[0].split(/[\\/]/).pop() || 'custom-model';
      const createdResp = await fetch('/api/ai/models/registry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: (customMeta?.name || firstBase.replace(/\.[^.]+$/, '')).trim(),
          type: customMeta?.type || 'stt',
          runtime: customMeta?.runtime || 'Local Offline Model',
          downloadUrl: customMeta?.downloadUrl || undefined,
          enabled: true,
          role: 'secondary',
        }),
      });
      if (!createdResp.ok) {
        setError('Could not register custom model entry.');
        return;
      }
      const createdJson = (await createdResp.json()) as { model?: OfflineModelRegistryEntry };
      if (createdJson.model?.id) {
        effectiveModelId = createdJson.model.id;
      }
    }

    setUploadingId(effectiveModelId);
    setError(null);
    setNotice(null);
    try {
      const res = await bridge.importOfflineModelPath(effectiveModelId, paths);
      if (!res.ok) {
        setError(res.error || 'Could not import selected model.');
        return;
      }
      setNotice(res.message || `Imported into ${effectiveModelId}.`);
      await refresh();
    } finally {
      setUploadingId(null);
    }
  }

  async function handleFilesUpload(
    modelId: string,
    files: FileList | File[],
    customMeta?: { name?: string; type?: OfflineModelType; runtime?: string; downloadUrl?: string }
  ) {
    const list = Array.from(files);
    if (list.length === 0) return;

    if (isDesktopApp && window.gloryflowDesktop?.getPathForFile && window.gloryflowDesktop?.importOfflineModelPath) {
      const diskPaths = list
        .map((f) => window.gloryflowDesktop?.getPathForFile?.(f) || '')
        .filter(Boolean);
      if (diskPaths.length > 0) {
        await importDesktopPathsForModel(modelId, diskPaths, customMeta);
        return;
      }
    }

    setUploadingId(modelId);
    setUploadPct(0);
    setError(null);
    setNotice(null);
    try {
      let activeSlotId = modelId;
      let lastMsg = '';
      for (let i = 0; i < list.length; i++) {
        const file = list[i];
        setUploadPct(0);
        const res = await uploadFileViaHttp(
          activeSlotId,
          file,
          i === 0 && modelId === 'custom'
            ? {
                customName: customMeta?.name || undefined,
                customType: customMeta?.type || 'stt',
                customRuntime: customMeta?.runtime || undefined,
                downloadUrl: customMeta?.downloadUrl || undefined,
              }
            : undefined
        );
        if (!res.ok) {
          setError(res.error || `Failed uploading ${file.name}.`);
          return;
        }
        if (i === 0 && modelId === 'custom' && res.modelId) {
          activeSlotId = res.modelId;
        }
        if (res.models) setModels(res.models);
        lastMsg = res.message || `Uploaded ${file.name}.`;
      }
      setNotice(
        list.length > 1 ? `Uploaded ${list.length} model files (${lastMsg})` : lastMsg
      );
      if (isDesktopApp && activeSlotId.includes('whisper') && window.gloryflowDesktop?.restartWhisperSidecar) {
        await window.gloryflowDesktop.restartWhisperSidecar().catch(() => {});
      }
      await refresh();
    } finally {
      setUploadingId(null);
      setUploadPct(null);
    }
  }

  async function handleRowUploadClick(modelId: string, mode: 'file' | 'folder') {
    setError(null);
    if (isDesktopApp && window.gloryflowDesktop?.selectOfflineModelPath) {
      const pick = await window.gloryflowDesktop.selectOfflineModelPath(mode);
      if (pick.ok && pick.paths && pick.paths.length > 0) {
        await importDesktopPathsForModel(modelId, pick.paths);
      } else if (!pick.canceled && pick.error) {
        setError(pick.error);
      }
      return;
    }
    pendingRowModelIdRef.current = modelId;
    rowFileInputRef.current?.click();
  }

  async function handleCustomBrowse(mode: 'file' | 'folder') {
    setError(null);
    const meta = {
      name: newName.trim() || undefined,
      type: newType,
      runtime: newRuntime.trim() || undefined,
      downloadUrl: newDownloadUrl.trim() || undefined,
    };
    if (isDesktopApp && window.gloryflowDesktop?.selectOfflineModelPath) {
      const pick = await window.gloryflowDesktop.selectOfflineModelPath(mode);
      if (pick.ok && pick.paths && pick.paths.length > 0) {
        await importDesktopPathsForModel(newTargetSlot, pick.paths, meta);
        setNewName('');
        setNewDownloadUrl('');
        setShowAdd(false);
      } else if (!pick.canceled && pick.error) {
        setError(pick.error);
      }
      return;
    }
    customFileInputRef.current?.click();
  }

  async function handleAddModel(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setSavingId('new');
    setError(null);
    try {
      const resp = await fetch('/api/ai/models/registry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName.trim(),
          type: newType,
          runtime: newRuntime.trim() || 'Local Offline Model',
          downloadUrl: newDownloadUrl.trim() || undefined,
          enabled: true,
          role: 'secondary',
        }),
      });
      if (!resp.ok) throw new Error('Could not register model');
      setNewName('');
      setNewDownloadUrl('');
      setShowAdd(false);
      setNotice('Registered custom offline model. You can now attach or upload its files below.');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register model');
    } finally {
      setSavingId(null);
    }
  }

  async function handleDeleteCustomModel(id: string, name: string) {
    setSavingId(id);
    setError(null);
    try {
      const resp = await fetch(`/api/ai/models/registry/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!resp.ok) throw new Error('Could not delete custom model.');
      const json = (await resp.json()) as { models?: OfflineModelRegistryEntry[] };
      if (json.models) setModels(json.models);
      setNotice(`Removed custom model "${name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete custom model.');
    } finally {
      setSavingId(null);
    }
  }

  async function handleRestartWhisper() {
    if (!window.gloryflowDesktop?.restartWhisperSidecar) return;
    setRestartingSidecar(true);
    setError(null);
    try {
      const res = await window.gloryflowDesktop.restartWhisperSidecar();
      if (res.ok) {
        setNotice(res.message || 'Offline Whisper sidecar restarted.');
        await refresh();
      } else {
        setError(res.error || 'Could not restart Whisper sidecar.');
      }
    } finally {
      setRestartingSidecar(false);
    }
  }

  async function handleOpenModelsFolder(modelId?: string) {
    if (!window.gloryflowDesktop?.openOfflineModelsFolder) return;
    const res = await window.gloryflowDesktop.openOfflineModelsFolder(modelId);
    if (!res.ok && res.error) setError(res.error);
  }

  const thresholdPct = Math.round((serviceState.paraphraseAutoThreshold ?? 0.8) * 100);

  return (
    <section className="bg-[#12151D] border border-white/10 rounded-lg p-5 space-y-4">
      {/* Hidden input for per-row browser uploads */}
      <input
        ref={rowFileInputRef}
        type="file"
        multiple
        accept={UNIVERSAL_ACCEPT}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleFilesUpload(pendingRowModelIdRef.current, e.target.files);
          }
          e.target.value = '';
        }}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Cpu className="w-4 h-4 text-[#D4A853]" />
          <div>
            <h3 className="text-sm font-semibold text-white">
              Multi-Model AI &amp; Failover Supervisor (Online + Offline)
            </h3>
            <p className="text-xs text-neutral-400">
              Download offline Whisper/Vosk/LLM models directly, upload any custom AI model file or folder, and manage failover priority.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="px-2.5 py-1.5 rounded text-xs bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            Upload / Add Any Model
          </button>
          {isDesktopApp && (
            <>
              <button
                type="button"
                onClick={() => void handleOpenModelsFolder()}
                className="px-2.5 py-1.5 rounded text-xs bg-white/5 hover:bg-white/10 text-neutral-200 border border-white/10 inline-flex items-center gap-1.5"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Models Folder
              </button>
              <button
                type="button"
                disabled={restartingSidecar}
                onClick={() => void handleRestartWhisper()}
                className="px-2.5 py-1.5 rounded text-xs bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${restartingSidecar ? 'animate-spin' : ''}`} />
                Restart Whisper
              </button>
            </>
          )}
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

      {notice && (
        <div className="text-xs text-emerald-300 bg-emerald-950/30 border border-emerald-500/30 rounded px-3 py-2 flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="text-xs text-red-300 bg-red-950/40 border border-red-500/30 rounded px-3 py-2">
          {error}
        </div>
      )}

      {uploadingId && (
        <div className="bg-[#0B0D11] border border-[#D4A853]/30 rounded-md p-2.5 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#D4A853] font-medium">
              Uploading / importing model into <span className="font-mono">{uploadingId}</span>…
            </span>
            <span className="text-neutral-300 font-mono-tabular">
              {uploadPct !== null ? `${uploadPct}%` : 'Copying…'}
            </span>
          </div>
          {uploadPct !== null && (
            <progress
              value={uploadPct}
              max={100}
              className="w-full h-1.5 rounded overflow-hidden [&::-webkit-progress-bar]:bg-white/10 [&::-webkit-progress-value]:bg-[#D4A853] [&::-moz-progress-bar]:bg-[#D4A853]"
            />
          )}
        </div>
      )}

      {/* Upload / Register Any Offline Model Panel */}
      {showAdd && (
        <div className="bg-[#0B0D11] border border-[#D4A853]/30 rounded-md p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-white">
                Upload or Register Any Offline AI Model
              </h4>
              <p className="text-[11px] text-neutral-400">
                Attach a Whisper CTranslate2 folder/zip, Whisper.cpp .bin, Vosk .zip, Ollama .gguf, Stable Diffusion .safetensors, ONNX/PyTorch weights, or any custom model.
              </p>
            </div>
            {modelsRoot && (
              <span className="text-[10px] text-neutral-500 font-mono truncate max-w-[300px]" title={modelsRoot}>
                Saved to: {modelsRoot}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
            <select
              aria-label="Target Model Slot"
              value={newTargetSlot}
              onChange={(e) => setNewTargetSlot(e.target.value)}
              className="bg-[#12151D] border border-white/10 rounded px-2.5 py-1.5 text-xs text-neutral-200"
            >
              <option value="custom">New Custom Model (Any Model)</option>
              <option value="faster-whisper-base">Faster-Whisper Base (Fast)</option>
              <option value="faster-whisper-small">Faster-Whisper Small</option>
              <option value="faster-whisper-large-v3-turbo">Faster-Whisper Large-v3-Turbo</option>
              <option value="faster-whisper-medium">Faster-Whisper Medium</option>
              <option value="whisper-cpp-standby">Whisper.cpp (GGML .bin)</option>
              <option value="vosk-lightweight-stt">Vosk Offline Speech</option>
            </select>

            <input
              type="text"
              placeholder="Model name (e.g. Distil-Whisper Large)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              disabled={newTargetSlot !== 'custom'}
              className="bg-[#12151D] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white disabled:opacity-40"
            />

            <select
              aria-label="Custom Model Type"
              value={newType}
              onChange={(e) => setNewType(e.target.value as OfflineModelType)}
              disabled={newTargetSlot !== 'custom'}
              className="bg-[#12151D] border border-white/10 rounded px-2.5 py-1.5 text-xs text-neutral-200 disabled:opacity-40"
            >
              <option value="stt">Speech-to-Text (STT)</option>
              <option value="contextual_llm">Contextual LLM</option>
              <option value="matcher">Bible/Hymn Matcher</option>
              <option value="summary">Summarizer</option>
              <option value="visual">Visual Generator</option>
            </select>

            <input
              type="url"
              placeholder="Optional download link URL"
              value={newDownloadUrl}
              onChange={(e) => setNewDownloadUrl(e.target.value)}
              disabled={newTargetSlot !== 'custom'}
              className="bg-[#12151D] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white disabled:opacity-40"
            />
          </div>

          {/* Drag-and-drop / Upload box */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingCustom(true);
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
              setIsDraggingCustom(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingCustom(false);
              if (e.dataTransfer?.files?.length) {
                void handleFilesUpload(newTargetSlot, e.dataTransfer.files, {
                  name: newName.trim() || undefined,
                  type: newType,
                  runtime: newRuntime.trim() || undefined,
                  downloadUrl: newDownloadUrl.trim() || undefined,
                });
              }
            }}
            className={`rounded-md border border-dashed p-3.5 text-center transition-colors space-y-2 ${
              isDraggingCustom
                ? 'border-[#D4A853] bg-[#D4A853]/10'
                : 'border-white/15 bg-[#12151D]/80 hover:border-white/30'
            }`}
          >
            <input
              ref={customFileInputRef}
              type="file"
              multiple
              accept={UNIVERSAL_ACCEPT}
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void handleFilesUpload(newTargetSlot, e.target.files, {
                    name: newName.trim() || undefined,
                    type: newType,
                    runtime: newRuntime.trim() || undefined,
                    downloadUrl: newDownloadUrl.trim() || undefined,
                  });
                }
                e.target.value = '';
              }}
            />
            <div className="flex flex-col items-center gap-1">
              <Upload className="w-4 h-4 text-[#D4A853]" />
              <p className="text-xs font-medium text-neutral-200">
                Drop model file(s) or .zip archive here (auto-extracts .zip)
              </p>
              <p className="text-[10px] text-neutral-400">
                Supports Faster-Whisper (model.bin + config.json + tokenizer.json + vocabulary.txt), .zip, .gguf, .onnx, .safetensors, .ckpt, .pt, .tflite
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                disabled={Boolean(uploadingId)}
                onClick={() => void handleCustomBrowse('file')}
                className="px-3 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                {isDesktopApp ? 'Select Model File(s)' : 'Upload Model File(s)'}
              </button>
              {isDesktopApp && (
                <button
                  type="button"
                  disabled={Boolean(uploadingId)}
                  onClick={() => void handleCustomBrowse('folder')}
                  className="px-3 py-1.5 rounded bg-white/10 hover:bg-white/15 border border-white/10 text-neutral-100 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Select Model Folder
                </button>
              )}
              {newTargetSlot === 'custom' && newName.trim() && (
                <button
                  type="button"
                  disabled={savingId === 'new'}
                  onClick={(e) => void handleAddModel(e)}
                  className="px-3 py-1.5 rounded bg-white/5 hover:bg-white/10 border border-white/15 text-neutral-200 text-xs font-medium disabled:opacity-50"
                >
                  Register Entry Only
                </button>
              )}
            </div>
          </div>
        </div>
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
              <th className="py-2 px-3 font-medium">Download Links / Upload / Setup</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {models.map((m) => {
              const dl = downloads[m.id];
              const isDownloading = dl?.status === 'downloading';
              const isRowUploading = uploadingId === m.id;
              const sizeStr = formatBytes(m.installedSizeBytes);
              return (
                <tr key={m.id} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 px-3 min-w-[230px]">
                    <div className="font-medium text-white flex items-center gap-1.5">
                      <span>{m.name}</span>
                      {m.isCustom && (
                        <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-[#D4A853]/15 text-[#D4A853] border border-[#D4A853]/30">
                          Custom
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-neutral-500 truncate max-w-[320px]">
                      {m.hardwareRequirements}
                    </div>
                    {m.installedFilesCount ? (
                      <div
                        className="text-[10px] text-emerald-400/90 truncate max-w-[320px] mt-0.5"
                        title={m.resolvedPath || m.storageLocation}
                      >
                        Installed on disk · {sizeStr ? `${sizeStr} · ` : ''}
                        {m.installedFilesCount} file{m.installedFilesCount === 1 ? '' : 's'}
                      </div>
                    ) : null}
                  </td>
                  <td className="py-2.5 px-2 text-neutral-300 uppercase text-[10px] whitespace-nowrap">
                    {m.type.replace('_', ' ')}
                  </td>
                  <td className="py-2.5 px-2 min-w-[115px]">
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-medium whitespace-nowrap ${
                        STATUS_BADGE_CLASSES[m.status] || STATUS_BADGE_CLASSES.not_installed
                      }`}
                    >
                      {isDownloading ? `downloading ${dl.percent}%` : m.status.replace('_', ' ')}
                    </span>
                    {isDownloading && (
                      <div className="mt-1 space-y-0.5">
                        <progress
                          value={dl.percent}
                          max={100}
                          className="w-24 h-1 rounded overflow-hidden [&::-webkit-progress-bar]:bg-white/10 [&::-webkit-progress-value]:bg-[#D4A853] [&::-moz-progress-bar]:bg-[#D4A853]"
                        />
                        <div className="text-[9px] text-neutral-400 truncate max-w-[115px]" title={dl.currentFile}>
                          {dl.currentFile}
                        </div>
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-2">
                    <select
                      aria-label={`Role for ${m.name}`}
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
                  <td className="py-2.5 px-2">
                    <input
                      type="checkbox"
                      aria-label={`Enable ${m.name}`}
                      checked={m.enabled}
                      disabled={savingId === m.id}
                      onChange={(e) => void patchModel(m.id, { enabled: e.target.checked })}
                      className="accent-[#D4A853]"
                    />
                  </td>
                  <td className="py-2.5 px-3 text-[11px] text-neutral-400 min-w-[260px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {m.supportsDirectDownload && (
                        <button
                          type="button"
                          disabled={isDownloading}
                          onClick={() => void handleStartDownload(m.id)}
                          className="px-2 py-1 rounded bg-[#D4A853]/15 hover:bg-[#D4A853]/25 border border-[#D4A853]/35 text-[#D4A853] text-[10px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <Download className="w-3 h-3" />
                          {isDownloading
                            ? `${dl.percent}%`
                            : m.status === 'ready' || m.status === 'active'
                              ? 'Re-download'
                              : 'Download Here'}
                        </button>
                      )}

                      {m.supportsUpload && (
                        <>
                          <button
                            type="button"
                            disabled={isRowUploading}
                            onClick={() => void handleRowUploadClick(m.id, 'file')}
                            className="px-2 py-1 rounded bg-white/8 hover:bg-white/15 border border-white/15 text-neutral-200 text-[10px] font-medium inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <Upload className="w-3 h-3" />
                            {isRowUploading ? 'Uploading…' : 'Upload File'}
                          </button>
                          {isDesktopApp && (
                            <button
                              type="button"
                              disabled={isRowUploading}
                              onClick={() => void handleRowUploadClick(m.id, 'folder')}
                              className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 text-[10px] inline-flex items-center gap-1 disabled:opacity-50"
                              title="Attach a downloaded model folder from disk"
                            >
                              <FolderOpen className="w-3 h-3" />
                              Folder
                            </button>
                          )}
                        </>
                      )}

                      {m.downloadUrl && (
                        <a
                          href={m.downloadUrl}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="px-2 py-1 rounded bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/25 text-sky-300 text-[10px] font-medium inline-flex items-center gap-1"
                        >
                          <span>{m.downloadLabel || 'Download Link'}</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      )}

                      {m.isCustom && (
                        <button
                          type="button"
                          disabled={savingId === m.id}
                          onClick={() => void handleDeleteCustomModel(m.id, m.name)}
                          aria-label={`Delete ${m.name}`}
                          className="p-1 rounded text-neutral-500 hover:text-red-400 hover:bg-red-500/10"
                          title="Delete custom model"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {!m.supportsDirectDownload && !m.supportsUpload && !m.downloadUrl && (
                        <span>{m.avgLatencyMs ? `${m.avgLatencyMs}ms avg` : m.runtime}</span>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
