import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  HardDrive,
  RefreshCw,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  OfflineAiFunction,
  OfflineModelRegistryEntry,
  ResourceHealthSnapshot,
  ServiceState,
} from '../../shared/types.ts';

interface OfflineFunctionOption {
  id: OfflineAiFunction;
  label: string;
  description: string;
}

const DEFAULT_FUNCTIONS: OfflineFunctionOption[] = [
  {
    id: 'speech_to_text',
    label: 'Speech-to-Text (Transcription)',
    description: 'Local offline audio transcription models (.onnx, .ggml, .bin, .tflite, .zip)',
  },
  {
    id: 'scripture_matching',
    label: 'Scripture Reference & Paraphrase Matching',
    description: 'Lightweight local embedding or language models for offline scripture ranking',
  },
  {
    id: 'contextual_correction',
    label: 'Contextual Transcript Correction',
    description: 'Lightweight local language models (.gguf, .onnx) for biblical term correction',
  },
  {
    id: 'sermon_summary',
    label: 'Sermon Key Points & Summary',
    description: 'Lightweight local language models (.gguf, .onnx) for offline sermon summaries',
  },
  {
    id: 'visual_generation',
    label: 'Stage Visual & Backdrop Generation',
    description: 'Local image generation weights (.safetensors, .ckpt, .onnx)',
  },
];

interface MultiModelRegistryCardProps {
  serviceState: ServiceState;
  onUpdateSettings: (patch: Record<string, unknown>) => Promise<void>;
}

const MODEL_FILE_ACCEPT =
  '.onnx,.gguf,.ggml,.bin,.tflite,.safetensors,.ckpt,.pt,.pth,.model,.zip';

function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

const AVAILABILITY_STYLES: Record<string, { label: string; cls: string }> = {
  available: {
    label: 'Available',
    cls: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30',
  },
  missing_file: {
    label: 'Missing File',
    cls: 'text-red-300 bg-red-500/15 border-red-500/30',
  },
  incompatible: {
    label: 'Incompatible',
    cls: 'text-amber-300 bg-amber-500/15 border-amber-500/30',
  },
};

export function MultiModelRegistryCard({
  serviceState,
  onUpdateSettings,
}: MultiModelRegistryCardProps) {
  const [models, setModels] = useState<OfflineModelRegistryEntry[]>([]);
  const [aiFunctions, setAiFunctions] = useState<OfflineFunctionOption[]>(DEFAULT_FUNCTIONS);
  const [resources, setResources] = useState<ResourceHealthSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);

  const [uploadName, setUploadName] = useState('');
  const [uploadTargetFn, setUploadTargetFn] = useState<OfflineAiFunction | ''>('');
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const replaceTargetRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/offline-models');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = (await resp.json()) as {
        models: OfflineModelRegistryEntry[];
        supportedFunctions?: OfflineFunctionOption[];
        resources?: ResourceHealthSnapshot;
      };
      setModels(Array.isArray(json.models) ? json.models : []);
      if (Array.isArray(json.supportedFunctions) && json.supportedFunctions.length > 0) {
        setAiFunctions(json.supportedFunctions);
      }
      if (json.resources) setResources(json.resources);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('gloryflow:models-updated'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load offline model library.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function uploadFile(
    file: File,
    opts?: { name?: string; assignedFunction?: OfflineAiFunction | ''; replaceId?: string }
  ): Promise<{
    ok: boolean;
    error?: string;
    message?: string;
    compatibilityWarning?: string;
    models?: OfflineModelRegistryEntry[];
  }> {
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      const params = new URLSearchParams({ filename: file.name });
      if (opts?.name) params.set('name', opts.name);
      if (opts?.assignedFunction) params.set('assignedFunction', opts.assignedFunction);
      if (opts?.replaceId) params.set('replaceId', opts.replaceId);

      xhr.open('POST', `/api/offline-models/upload?${params.toString()}`);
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
            compatibilityWarning?: string;
            models?: OfflineModelRegistryEntry[];
          };
          if (xhr.status >= 200 && xhr.status < 300 && json.ok) {
            resolve({
              ok: true,
              message: json.message,
              compatibilityWarning: json.compatibilityWarning,
              models: json.models,
            });
          } else {
            resolve({ ok: false, error: json.error || `Upload failed (${xhr.status})` });
          }
        } catch {
          resolve({ ok: false, error: `Upload failed (${xhr.status})` });
        }
      };
      xhr.onerror = () => resolve({ ok: false, error: 'Network error while uploading offline model.' });
      xhr.onabort = () => resolve({ ok: false, error: 'Upload cancelled.' });
      xhr.send(file);
    });
  }

  async function handleUploadNew(files: FileList | File[]) {
    const file = Array.from(files)[0];
    if (!file) return;
    setUploading(true);
    setUploadPct(0);
    setError(null);
    setNotice(null);
    setWarning(null);
    try {
      const res = await uploadFile(file, {
        name: uploadName.trim() || undefined,
        assignedFunction: uploadTargetFn || undefined,
      });
      if (!res.ok) {
        setError(res.error || 'Could not upload model file.');
        return;
      }
      if (res.models) setModels(res.models);
      setNotice(res.message || `Uploaded "${file.name}" to the offline model library.`);
      if (res.compatibilityWarning) setWarning(res.compatibilityWarning);
      setUploadName('');
      setUploadTargetFn('');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('gloryflow:models-updated'));
      }
    } finally {
      setUploading(false);
      setUploadPct(null);
    }
  }

  async function handleReplaceFile(modelId: string, file: File) {
    setReplacingId(modelId);
    setUploadPct(0);
    setError(null);
    setNotice(null);
    setWarning(null);
    try {
      const res = await uploadFile(file, { replaceId: modelId });
      if (!res.ok) {
        setError(res.error || 'Could not replace model file.');
        return;
      }
      if (res.models) setModels(res.models);
      setNotice(res.message || `Replaced model file with "${file.name}".`);
      if (res.compatibilityWarning) setWarning(res.compatibilityWarning);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('gloryflow:models-updated'));
      }
    } finally {
      setReplacingId(null);
      setUploadPct(null);
    }
  }

  async function handlePatchModel(
    id: string,
    patch: { assignedFunction?: OfflineAiFunction | null; enabled?: boolean; name?: string }
  ) {
    setSavingId(id);
    setError(null);
    setNotice(null);
    setWarning(null);
    try {
      const resp = await fetch(`/api/offline-models/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        models?: OfflineModelRegistryEntry[];
        model?: OfflineModelRegistryEntry;
      };
      if (!resp.ok || !json.ok) {
        setError(json.error || 'Could not update offline model assignment.');
        return;
      }
      if (json.models) setModels(json.models);
      setNotice(
        patch.enabled !== undefined
          ? `${json.model?.name || 'Model'} ${patch.enabled ? 'enabled' : 'disabled'}.`
          : `Updated assignment for ${json.model?.name || 'model'}.`
      );
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('gloryflow:models-updated'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update offline model.');
    } finally {
      setSavingId(null);
    }
  }

  async function handleRemoveModel(id: string, name: string) {
    setSavingId(id);
    setError(null);
    setNotice(null);
    setWarning(null);
    try {
      const resp = await fetch(`/api/offline-models/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const json = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        models?: OfflineModelRegistryEntry[];
      };
      if (!resp.ok || !json.ok) {
        setError(json.error || 'Could not remove offline model.');
        return;
      }
      if (json.models) setModels(json.models);
      setNotice(`Removed "${name}" from the offline model library.`);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('gloryflow:models-updated'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove offline model.');
    } finally {
      setSavingId(null);
    }
  }

  const fnLabel = (fnId: OfflineAiFunction) =>
    aiFunctions.find((f) => f.id === fnId)?.label || fnId;

  const thresholdPct = Math.round((serviceState.paraphraseAutoThreshold ?? 0.8) * 100);

  return (
    <section className="bg-[#12151D] border border-white/10 rounded-lg p-5 space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept={MODEL_FILE_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const targetId = replaceTargetRef.current;
          if (file && targetId) {
            void handleReplaceFile(targetId, file);
          }
          e.target.value = '';
        }}
      />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <HardDrive className="w-4 h-4 text-[#D4A853]" />
          <div>
            <h3 className="text-sm font-semibold text-white">
              Offline Model Upload &amp; Assignment
            </h3>
            <p className="text-xs text-neutral-400">
              Manually upload lightweight offline AI models, verify compatibility, and assign them to supported functions. No models are bundled or auto-downloaded.
            </p>
          </div>
        </div>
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

      {/* Compact Projection Threshold & System Memory Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        <div className="bg-[#0B0D11] border border-white/10 rounded-md p-2.5 flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] text-neutral-400 flex items-center gap-1.5">
              <Cpu className="w-3 h-3 text-sky-400" />
              Uploaded Offline Models
            </div>
            <div className="text-xs font-semibold text-white mt-0.5 font-mono-tabular">
              {models.length} uploaded · {models.filter((m) => m.enabled).length} active
            </div>
          </div>
          {resources && (
            <div className="text-right">
              <div className="text-[10px] text-neutral-400">Memory Health</div>
              <div className="text-[11px] text-neutral-200 font-mono-tabular">
                {resources.rssMb} MB RSS · {resources.freeSysMemMb} MB free
              </div>
            </div>
          )}
        </div>

        <div className="bg-[#0B0D11] border border-white/10 rounded-md p-2.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-neutral-400">
            <span className="inline-flex items-center gap-1.5">
              <Sliders className="w-3 h-3 text-[#D4A853]" />
              Auto-Project Paraphrase Threshold
            </span>
            <span className="text-white font-semibold font-mono-tabular">{thresholdPct}%</span>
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
        </div>
      </div>

      {notice && (
        <div className="text-xs text-emerald-300 bg-emerald-950/30 border border-emerald-500/30 rounded px-3 py-2 flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {warning && (
        <div className="text-xs text-amber-200 bg-amber-950/30 border border-amber-500/30 rounded px-3 py-2 flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
          <span>{warning}</span>
        </div>
      )}

      {error && (
        <div className="text-xs text-red-300 bg-red-950/40 border border-red-500/30 rounded px-3 py-2">
          {error}
        </div>
      )}

      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (e.dataTransfer?.files?.length) {
            void handleUploadNew(e.dataTransfer.files);
          }
        }}
        className={`rounded-md border border-dashed p-4 space-y-3 transition-colors ${
          isDragging
            ? 'border-[#D4A853] bg-[#D4A853]/10'
            : 'border-white/15 bg-[#0B0D11] hover:border-white/30'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={MODEL_FILE_ACCEPT}
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              void handleUploadNew(e.target.files);
            }
            e.target.value = '';
          }}
        />

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <input
            type="text"
            value={uploadName}
            onChange={(e) => setUploadName(e.target.value)}
            placeholder="Model name (optional — defaults to filename)"
            className="bg-[#12151D] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:border-[#D4A853] focus:outline-none"
          />
          <select
            aria-label="Target AI Function (optional)"
            value={uploadTargetFn}
            onChange={(e) => setUploadTargetFn(e.target.value as OfflineAiFunction | '')}
            className="bg-[#12151D] border border-white/10 rounded px-2.5 py-1.5 text-xs text-neutral-200 focus:border-[#D4A853] focus:outline-none"
          >
            <option value="">Assign AI function after upload…</option>
            {aiFunctions.map((fn) => (
              <option key={fn.id} value={fn.id}>
                {fn.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={uploading || Boolean(replacingId)}
            onClick={() => fileInputRef.current?.click()}
            className="px-3 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" />
            {uploading
              ? uploadPct !== null
                ? `Uploading ${uploadPct}%…`
                : 'Uploading…'
              : 'Upload Offline Model File'}
          </button>
        </div>

        <p className="text-[11px] text-neutral-400">
          Drop or browse a lightweight model file (<span className="font-mono text-neutral-300">.onnx</span>, <span className="font-mono text-neutral-300">.gguf</span>, <span className="font-mono text-neutral-300">.bin</span>, <span className="font-mono text-neutral-300">.tflite</span>, <span className="font-mono text-neutral-300">.safetensors</span>, <span className="font-mono text-neutral-300">.zip</span>). GloryFlow inspects each model and verifies function compatibility before enabling.
        </p>

        {uploadPct !== null && (
          <progress
            value={uploadPct}
            max={100}
            className="w-full h-1.5 rounded overflow-hidden [&::-webkit-progress-bar]:bg-white/10 [&::-webkit-progress-value]:bg-[#D4A853] [&::-moz-progress-bar]:bg-[#D4A853]"
          />
        )}
      </div>

      {/* Uploaded Offline Model Library */}
      {models.length === 0 ? (
        <div className="bg-[#0B0D11] border border-white/10 rounded-md p-6 text-center space-y-1.5">
          <p className="text-xs font-medium text-neutral-200">No offline models uploaded yet</p>
          <p className="text-[11px] text-neutral-500">
            Cloud AI transcription and scripture detection remain active above. Upload a lightweight offline model file whenever you want to assign one to a supported AI function.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto border border-white/10 rounded-md">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#0B0D11] text-neutral-400 border-b border-white/10">
                <th className="py-2 px-3 font-medium">Model</th>
                <th className="py-2 px-2 font-medium">Format &amp; Size</th>
                <th className="py-2 px-2 font-medium">Availability</th>
                <th className="py-2 px-2 font-medium">Assigned AI Function</th>
                <th className="py-2 px-2 font-medium">Active</th>
                <th className="py-2 px-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {models.map((m) => {
                const availKey = m.availability || 'available';
                const availBadge = AVAILABILITY_STYLES[availKey] || AVAILABILITY_STYLES.available;
                const supported = m.supportedFunctions || [];
                const canActivate =
                  availKey === 'available' &&
                  Boolean(m.assignedFunction) &&
                  supported.includes(m.assignedFunction as OfflineAiFunction);
                const isBusy = savingId === m.id || replacingId === m.id;

                return (
                  <tr key={m.id} className="hover:bg-white/[0.02] align-top">
                    <td className="py-2.5 px-3 min-w-[200px]">
                      <div className="font-medium text-white">{m.name}</div>
                      {m.fileName && (
                        <div className="text-[10px] text-neutral-500 font-mono truncate max-w-[240px]" title={m.fileName}>
                          {m.fileName}
                        </div>
                      )}
                      {m.compatibilityNote && (
                        <div className="text-[10px] text-neutral-400 mt-0.5 max-w-[280px] leading-snug">
                          {m.compatibilityNote}
                        </div>
                      )}
                    </td>

                    <td className="py-2.5 px-2 whitespace-nowrap">
                      <span className="inline-block px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] font-mono text-neutral-200">
                        {m.fileFormat || m.version || 'BIN'}
                      </span>
                      <div className="text-[11px] text-neutral-400 font-mono-tabular mt-1">
                        {formatBytes(m.sizeBytes ?? m.installedSizeBytes)}
                      </div>
                    </td>

                    <td className="py-2.5 px-2 whitespace-nowrap">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-medium ${availBadge.cls}`}
                      >
                        {availBadge.label}
                      </span>
                      {supported.length > 0 && (
                        <div className="text-[10px] text-neutral-500 mt-1 max-w-[160px] truncate" title={supported.map(fnLabel).join(', ')}>
                          Supports: {supported.length} fn{supported.length === 1 ? '' : 's'}
                        </div>
                      )}
                    </td>

                    <td className="py-2.5 px-2 min-w-[210px]">
                      <select
                        aria-label={`Assigned AI function for ${m.name}`}
                        value={m.assignedFunction || ''}
                        disabled={isBusy || supported.length === 0}
                        onChange={(e) => {
                          const val = e.target.value as OfflineAiFunction | '';
                          void handlePatchModel(m.id, {
                            assignedFunction: val || null,
                          });
                        }}
                        className="w-full bg-[#0B0D11] border border-white/15 rounded px-2 py-1 text-[11px] text-neutral-200 disabled:opacity-40"
                      >
                        <option value="">Unassigned</option>
                        {aiFunctions.map((fn) => {
                          const isCompatible = supported.includes(fn.id);
                          return (
                            <option key={fn.id} value={fn.id} disabled={!isCompatible}>
                              {fn.label}
                              {!isCompatible ? ' (Incompatible)' : ''}
                            </option>
                          );
                        })}
                      </select>
                    </td>

                    <td className="py-2.5 px-2">
                      <button
                        type="button"
                        disabled={isBusy || (!m.enabled && !canActivate)}
                        title={
                          !canActivate && !m.enabled
                            ? 'Assign a compatible AI function with an available model file first'
                            : m.enabled
                              ? 'Disable this offline model'
                              : 'Enable this offline model for its assigned function'
                        }
                        onClick={() => void handlePatchModel(m.id, { enabled: !m.enabled })}
                        className={`px-2 py-1 rounded text-[10px] font-semibold border transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                          m.enabled
                            ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                            : 'bg-white/5 border-white/10 text-neutral-300 hover:bg-white/10'
                        }`}
                      >
                        {m.enabled ? 'Enabled' : 'Disabled'}
                      </button>
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            replaceTargetRef.current = m.id;
                            replaceInputRef.current?.click();
                          }}
                          className="px-2 py-1 rounded bg-white/8 hover:bg-white/15 border border-white/15 text-neutral-200 text-[10px] font-medium inline-flex items-center gap-1 disabled:opacity-50"
                          title="Replace model file"
                        >
                          <Upload className="w-3 h-3" />
                          {replacingId === m.id ? 'Replacing…' : 'Replace'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRemoveModel(m.id, m.name)}
                          aria-label={`Remove ${m.name}`}
                          className="p-1.5 rounded text-neutral-400 hover:text-red-300 hover:bg-red-500/10 border border-transparent hover:border-red-500/25 disabled:opacity-40"
                          title="Remove uploaded model"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
