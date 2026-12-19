import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Play,
  RefreshCw,
  RotateCcw,
  Settings2,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  DesktopLocalAiConfig,
  LocalAiTool,
  LocalAiUploadedFile,
  OfflineModelRegistryEntry,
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

interface LocalOpenSourceStatus {
  ollama: {
    running: boolean;
    url: string;
    models: string[];
    activeModel: string | null;
    configuredModel: string;
    uploadedFiles: LocalAiUploadedFile[];
  };
  stableDiffusion: {
    running: boolean;
    url: string;
    models: string[];
    activeModel: string | null;
    uploadedFiles: LocalAiUploadedFile[];
  };
  comfyUi: {
    running: boolean;
    url: string;
  };
  whisper: {
    accurateModel: string;
    fastModel: string;
    language: string;
  };
  storageDir: string;
}

interface LocalAiUploadCardProps {
  isDesktopApp: boolean;
  refreshTrigger?: number;
}

const WHISPER_SLOT_IDS = [
  'faster-whisper-base',
  'faster-whisper-small',
  'faster-whisper-large-v3-turbo',
  'faster-whisper-medium',
  'whisper-cpp-standby',
  'vosk-lightweight-stt',
];

const UNIVERSAL_MODEL_ACCEPT =
  '.bin,.gguf,.ggml,.onnx,.safetensors,.ckpt,.pt,.pth,.tflite,.pb,.zip,.tar,.gz,.7z,.json,.txt,.vocab,.tiktoken,.model,.modelfile,.mdl,.conf,.fst,.mat,.stats,.dubm,.ie';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function LocalAiUploadCard({ isDesktopApp, refreshTrigger = 0 }: LocalAiUploadCardProps) {
  const [status, setStatus] = useState<LocalOpenSourceStatus | null>(null);
  const [desktopCfg, setDesktopCfg] = useState<DesktopLocalAiConfig | null>(null);
  const [registryModels, setRegistryModels] = useState<OfflineModelRegistryEntry[]>([]);
  const [modelDownloads, setModelDownloads] = useState<Record<string, ModelDownloadProgress>>({});
  const [loading, setLoading] = useState(false);

  const [whisperTargetSlot, setWhisperTargetSlot] = useState<string>('faster-whisper-base');
  const [customWhisperName, setCustomWhisperName] = useState<string>('');
  const [whisperDragging, setWhisperDragging] = useState(false);
  const [whisperBusy, setWhisperBusy] = useState(false);
  const [whisperUploadPct, setWhisperUploadPct] = useState<number | null>(null);
  const [whisperFeedback, setWhisperFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [restartingWhisper, setRestartingWhisper] = useState(false);

  const [pullModelInput, setPullModelInput] = useState('qwen2.5:7b');
  const [pullingModel, setPullingModel] = useState(false);

  const [showUrls, setShowUrls] = useState(false);
  const [ollamaUrlInput, setOllamaUrlInput] = useState('http://127.0.0.1:11434');
  const [sdUrlInput, setSdUrlInput] = useState('http://127.0.0.1:7860');
  const [comfyUrlInput, setComfyUrlInput] = useState('http://127.0.0.1:8188');
  const [savingUrls, setSavingUrls] = useState(false);

  const [dragTool, setDragTool] = useState<LocalAiTool | null>(null);
  const [busyTool, setBusyTool] = useState<LocalAiTool | null>(null);
  const [uploadProgress, setUploadProgress] = useState<Record<LocalAiTool, number | null>>({
    ollama: null,
    stableDiffusion: null,
  });
  const [feedback, setFeedback] = useState<
    Record<LocalAiTool, { kind: 'ok' | 'err'; text: string } | null>
  >({
    ollama: null,
    stableDiffusion: null,
  });
  const [urlFeedback, setUrlFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const whisperInputRef = useRef<HTMLInputElement | null>(null);
  const whisperFolderInputRef = useRef<HTMLInputElement | null>(null);
  const pendingWhisperSlotRef = useRef<string>('faster-whisper-base');
  const ollamaInputRef = useRef<HTMLInputElement | null>(null);
  const sdInputRef = useRef<HTMLInputElement | null>(null);
  const completedDlRef = useRef<Set<string>>(new Set());

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const [statusResp, regResp, dCfg] = await Promise.all([
        fetch('/api/ai/local-status')
          .then((r) => (r.ok ? (r.json() as Promise<LocalOpenSourceStatus>) : null))
          .catch(() => null),
        fetch('/api/ai/models/registry')
          .then((r) =>
            r.ok
              ? (r.json() as Promise<{
                  models?: OfflineModelRegistryEntry[];
                  downloads?: Record<string, ModelDownloadProgress>;
                }>)
              : null
          )
          .catch(() => null),
        window.gloryflowDesktop?.getLocalAiConfig
          ? window.gloryflowDesktop.getLocalAiConfig().catch(() => null)
          : Promise.resolve(null),
      ]);
      if (statusResp) {
        setStatus(statusResp);
        setOllamaUrlInput(statusResp.ollama.url || 'http://127.0.0.1:11434');
        setSdUrlInput(statusResp.stableDiffusion.url || 'http://127.0.0.1:7860');
        setComfyUrlInput(statusResp.comfyUi.url || 'http://127.0.0.1:8188');
      }
      if (regResp?.models) setRegistryModels(regResp.models);
      if (regResp?.downloads) setModelDownloads(regResp.downloads);
      if (dCfg) {
        setDesktopCfg(dCfg);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll, refreshTrigger]);

  const hasActiveWhisperDownload = Object.values(modelDownloads).some((d) => d.status === 'downloading');

  useEffect(() => {
    if (!hasActiveWhisperDownload) return;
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
              setModelDownloads(j.downloads);
              for (const [id, dl] of Object.entries(j.downloads)) {
                if (dl.status === 'completed' && !completedDlRef.current.has(id)) {
                  completedDlRef.current.add(id);
                  setWhisperFeedback({
                    kind: 'ok',
                    text: `Downloaded ${id} cleanly! Now selectable under Built-In / Offline listening models.`,
                  });
                  window.dispatchEvent(new CustomEvent('gloryflow:models-updated'));
                  if (
                    isDesktopApp &&
                    /whisper|vosk|stt/i.test(id) &&
                    window.gloryflowDesktop?.restartWhisperSidecar
                  ) {
                    void window.gloryflowDesktop.restartWhisperSidecar(id).catch(() => {});
                  }
                } else if (dl.status === 'error' && dl.error) {
                  setWhisperFeedback({ kind: 'err', text: `Download failed for ${id}: ${dl.error}` });
                }
              }
            }
            if (j.models) setRegistryModels(j.models);
          }
        )
        .catch(() => {});
    }, 1500);
    return () => clearInterval(poll);
  }, [hasActiveWhisperDownload, isDesktopApp]);

  function setToolMsg(tool: LocalAiTool, kind: 'ok' | 'err', text: string) {
    setFeedback((prev) => ({ ...prev, [tool]: { kind, text } }));
  }

  async function handleStartWhisperDownload(modelId: string) {
    setWhisperFeedback(null);
    completedDlRef.current.delete(modelId);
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
        setWhisperFeedback({ kind: 'err', text: json.error || 'Could not start download.' });
        return;
      }
      if (json.downloads) setModelDownloads(json.downloads);
      if (json.models) setRegistryModels(json.models);
      setWhisperFeedback({
        kind: 'ok',
        text: `Downloading ${modelId} directly into GLORYFLOW AI…`,
      });
    } catch (err) {
      setWhisperFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Download failed to start.',
      });
    }
  }

  function uploadOfflineModelViaHttp(
    modelId: string,
    file: File,
    customName?: string,
    relativePath?: string
  ): Promise<{ ok: boolean; error?: string; message?: string; models?: OfflineModelRegistryEntry[]; modelId?: string }> {
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      const params = new URLSearchParams({ modelId, filename: file.name, customType: 'stt' });
      if (customName) params.set('customName', customName);
      if (relativePath) params.set('relativePath', relativePath);
      xhr.open('POST', `/api/ai/models/upload?${params.toString()}`);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && evt.total > 0) {
          setWhisperUploadPct(Math.min(100, Math.round((evt.loaded / evt.total) * 100)));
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
            resolve({ ok: false, error: json.error || `Upload failed (${xhr.status}).` });
          }
        } catch {
          resolve({ ok: false, error: `Upload failed (${xhr.status}).` });
        }
      };
      xhr.onerror = () => resolve({ ok: false, error: 'Network error while uploading model file.' });
      xhr.onabort = () => resolve({ ok: false, error: 'Upload cancelled.' });
      xhr.send(file);
    });
  }

  async function importDesktopOfflineModelPaths(paths: string[], slotOverride?: string) {
    const bridge = window.gloryflowDesktop;
    if (!bridge?.importOfflineModelPath || paths.length === 0) return;

    let effectiveSlot = slotOverride || whisperTargetSlot;
    if (effectiveSlot === 'custom') {
      const base = paths[0].replace(/[\\/]+$/, '').split(/[\\/]/).pop() || 'custom-model';
      const created = await fetch('/api/ai/models/registry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: customWhisperName.trim() || base.replace(/\.[^.]+$/, ''),
          type: 'stt',
          runtime: 'Uploaded Offline Speech Model (Local)',
          enabled: true,
          role: 'secondary',
        }),
      });
      if (!created.ok) {
        setWhisperFeedback({ kind: 'err', text: 'Could not register custom model slot.' });
        return;
      }
      const createdJson = (await created.json()) as { model?: OfflineModelRegistryEntry };
      if (createdJson.model?.id) effectiveSlot = createdJson.model.id;
    }

    setWhisperBusy(true);
    setWhisperFeedback(null);
    try {
      const res = await bridge.importOfflineModelPath(effectiveSlot, paths);
      if (!res.ok) {
        setWhisperFeedback({ kind: 'err', text: res.error || 'Could not import selected model.' });
        return;
      }
      setWhisperFeedback({
        kind: 'ok',
        text: `${res.message || 'Model imported successfully.'} Now selectable under Built-In / Offline listening models.`,
      });
      setCustomWhisperName('');
      await refreshAll();
      window.dispatchEvent(new CustomEvent('gloryflow:models-updated'));
    } finally {
      setWhisperBusy(false);
    }
  }

  async function handleWhisperFiles(files: FileList | File[], slotOverride?: string) {
    const list = Array.from(files).filter((f) => !f.name.startsWith('.') && !/^thumbs\.db$/i.test(f.name));
    if (list.length === 0) return;

    const chosenSlot = slotOverride || pendingWhisperSlotRef.current || whisperTargetSlot;

    if (isDesktopApp && window.gloryflowDesktop?.getPathForFile && window.gloryflowDesktop?.importOfflineModelPath) {
      const diskPaths = list
        .map((f) => window.gloryflowDesktop?.getPathForFile?.(f) || '')
        .filter(Boolean);
      if (diskPaths.length > 0) {
        await importDesktopOfflineModelPaths(diskPaths, chosenSlot);
        return;
      }
    }

    setWhisperBusy(true);
    setWhisperUploadPct(0);
    setWhisperFeedback(null);
    try {
      let activeSlot = chosenSlot;
      let lastMsg = '';
      for (let i = 0; i < list.length; i++) {
        const file = list[i];
        const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
        const folderLabel = relPath ? relPath.split('/')[0] : '';
        setWhisperUploadPct(0);
        const res = await uploadOfflineModelViaHttp(
          activeSlot,
          file,
          i === 0 && chosenSlot === 'custom'
            ? customWhisperName.trim() || folderLabel || undefined
            : undefined,
          relPath || undefined
        );
        if (!res.ok) {
          setWhisperFeedback({ kind: 'err', text: res.error || `Failed uploading ${file.name}.` });
          return;
        }
        if (i === 0 && chosenSlot === 'custom' && res.modelId) {
          activeSlot = res.modelId;
        }
        if (res.models) setRegistryModels(res.models);
        lastMsg = res.message || `Uploaded ${file.name}.`;
      }
      setWhisperFeedback({
        kind: 'ok',
        text: `${list.length > 1 ? `Uploaded ${list.length} files (${lastMsg})` : lastMsg} Now selectable under Built-In / Offline listening models.`,
      });
      setCustomWhisperName('');
      await refreshAll();
      window.dispatchEvent(new CustomEvent('gloryflow:models-updated'));
    } finally {
      setWhisperBusy(false);
      setWhisperUploadPct(null);
    }
  }

  async function handleWhisperBrowse(mode: 'file' | 'folder', slotOverride?: string) {
    const slot = slotOverride || whisperTargetSlot;
    pendingWhisperSlotRef.current = slot;
    if (isDesktopApp && window.gloryflowDesktop?.selectOfflineModelPath) {
      const pick = await window.gloryflowDesktop.selectOfflineModelPath(mode);
      if (pick.ok && pick.paths && pick.paths.length > 0) {
        await importDesktopOfflineModelPaths(pick.paths, slot);
      } else if (!pick.canceled && pick.error) {
        setWhisperFeedback({ kind: 'err', text: pick.error });
      }
      return;
    }
    if (mode === 'folder') {
      whisperFolderInputRef.current?.click();
    } else {
      whisperInputRef.current?.click();
    }
  }

  async function handleRestartWhisperSidecar() {
    if (!window.gloryflowDesktop?.restartWhisperSidecar) return;
    setRestartingWhisper(true);
    try {
      const res = await window.gloryflowDesktop.restartWhisperSidecar();
      setWhisperFeedback({
        kind: res.ok ? 'ok' : 'err',
        text: res.ok ? res.message || 'Whisper sidecar restarted.' : res.error || 'Could not restart Whisper.',
      });
      await refreshAll();
    } finally {
      setRestartingWhisper(false);
    }
  }

  async function importDesktopPaths(tool: LocalAiTool, paths: string[]) {
    const bridge = window.gloryflowDesktop;
    if (!bridge?.importLocalAiPath || paths.length === 0) return;
    setBusyTool(tool);
    setFeedback((prev) => ({ ...prev, [tool]: null }));
    try {
      let lastMsg = '';
      for (const p of paths) {
        const res = await bridge.importLocalAiPath(tool, p);
        if (res.config) setDesktopCfg(res.config);
        if (!res.ok) {
          setToolMsg(tool, 'err', res.error || 'Could not import selected item.');
          return;
        }
        lastMsg = res.message || 'Imported successfully.';
        if (tool === 'ollama' && res.modelName) {
          await fetch('/api/ai/local-config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ollamaModel: res.modelName }),
          }).catch(() => {});
        }
      }
      setToolMsg(
        tool,
        'ok',
        paths.length > 1 ? `Imported ${paths.length} items. ${lastMsg}` : lastMsg
      );
      await refreshAll();
    } finally {
      setBusyTool(null);
    }
  }

  function uploadFileViaHttp(tool: LocalAiTool, file: File): Promise<{ ok: boolean; error?: string; status?: LocalOpenSourceStatus }> {
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      const qs = new URLSearchParams({ tool, filename: file.name }).toString();
      xhr.open('POST', `/api/ai/local-upload?${qs}`);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && evt.total > 0) {
          const pct = Math.min(100, Math.round((evt.loaded / evt.total) * 100));
          setUploadProgress((prev) => ({ ...prev, [tool]: pct }));
        }
      };
      xhr.onload = () => {
        try {
          const json = JSON.parse(xhr.responseText || '{}') as {
            ok?: boolean;
            error?: string;
            status?: LocalOpenSourceStatus;
          };
          if (xhr.status >= 200 && xhr.status < 300 && json.ok) {
            resolve({ ok: true, status: json.status });
          } else {
            resolve({ ok: false, error: json.error || `Upload failed (${xhr.status}).` });
          }
        } catch {
          resolve({ ok: false, error: `Upload failed (${xhr.status}).` });
        }
      };
      xhr.onerror = () => resolve({ ok: false, error: 'Network error while uploading file.' });
      xhr.onabort = () => resolve({ ok: false, error: 'Upload cancelled.' });
      xhr.send(file);
    });
  }

  async function handleWebFiles(tool: LocalAiTool, files: FileList | File[]) {
    const list = Array.from(files);
    if (list.length === 0) return;

    if (isDesktopApp && window.gloryflowDesktop?.getPathForFile && window.gloryflowDesktop?.importLocalAiPath) {
      const diskPaths = list
        .map((f) => window.gloryflowDesktop?.getPathForFile?.(f) || '')
        .filter(Boolean);
      if (diskPaths.length > 0) {
        await importDesktopPaths(tool, diskPaths);
        return;
      }
    }

    setBusyTool(tool);
    setFeedback((prev) => ({ ...prev, [tool]: null }));
    try {
      for (const file of list) {
        setUploadProgress((prev) => ({ ...prev, [tool]: 0 }));
        const res = await uploadFileViaHttp(tool, file);
        if (!res.ok) {
          setToolMsg(tool, 'err', res.error || `Failed to upload ${file.name}.`);
          return;
        }
        if (res.status) setStatus(res.status);
      }
      setToolMsg(
        tool,
        'ok',
        list.length === 1
          ? `Uploaded ${list[0].name} to GLORYFLOW AI.`
          : `Uploaded ${list.length} files to GLORYFLOW AI.`
      );
      await refreshAll();
    } finally {
      setUploadProgress((prev) => ({ ...prev, [tool]: null }));
      setBusyTool(null);
    }
  }

  async function handleBrowse(tool: LocalAiTool, mode: 'file' | 'folder') {
    if (isDesktopApp && window.gloryflowDesktop?.selectLocalAiPath) {
      const pick = await window.gloryflowDesktop.selectLocalAiPath(tool, mode);
      if (pick.ok && pick.paths && pick.paths.length > 0) {
        await importDesktopPaths(tool, pick.paths);
      } else if (!pick.canceled && pick.error) {
        setToolMsg(tool, 'err', pick.error);
      }
      return;
    }
    if (tool === 'ollama') ollamaInputRef.current?.click();
    else sdInputRef.current?.click();
  }

  async function handleLaunch(tool: LocalAiTool) {
    if (!window.gloryflowDesktop?.launchLocalAi) return;
    setBusyTool(tool);
    try {
      const res = await window.gloryflowDesktop.launchLocalAi(tool);
      if (res.ok) {
        setToolMsg(tool, 'ok', res.message || 'Launched successfully.');
        setTimeout(() => void refreshAll(), 2200);
      } else {
        setToolMsg(tool, 'err', res.error || 'Could not launch.');
      }
    } finally {
      setBusyTool(null);
    }
  }

  async function handleOpenFolder(tool: LocalAiTool) {
    if (!window.gloryflowDesktop?.openLocalAiFolder) return;
    const res = await window.gloryflowDesktop.openLocalAiFolder(tool);
    if (!res.ok && res.error) setToolMsg(tool, 'err', res.error);
  }

  async function handleRemoveUploaded(tool: LocalAiTool, filename: string) {
    const resp = await fetch(
      `/api/ai/local-models/${encodeURIComponent(tool)}/${encodeURIComponent(filename)}`,
      { method: 'DELETE' }
    );
    const json = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      status?: LocalOpenSourceStatus;
    };
    if (!resp.ok || !json.ok) {
      setToolMsg(tool, 'err', json.error || 'Could not remove file.');
      return;
    }
    if (json.status) setStatus(json.status);
    setToolMsg(tool, 'ok', `Removed ${filename}.`);
  }

  async function handleRemoveDesktopModel(tool: LocalAiTool, filePath: string, name: string) {
    if (!window.gloryflowDesktop?.removeLocalAiModel) return;
    const res = await window.gloryflowDesktop.removeLocalAiModel(tool, filePath);
    if (res.ok) {
      if (res.config) setDesktopCfg(res.config);
      setToolMsg(tool, 'ok', `Removed ${name}.`);
      await refreshAll();
    } else {
      setToolMsg(tool, 'err', res.error || 'Could not remove model.');
    }
  }

  async function handlePullOllamaModel() {
    const model = pullModelInput.trim();
    if (!model) return;
    setPullingModel(true);
    setFeedback((prev) => ({ ...prev, ollama: null }));
    try {
      const resp = await fetch('/api/ai/ollama/pull', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model }),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        error?: string;
        status?: LocalOpenSourceStatus;
      };
      if (resp.ok || resp.status === 202) {
        if (json.status) setStatus(json.status);
        setToolMsg('ollama', 'ok', json.message || `Downloaded and selected ${model}.`);
        await refreshAll();
      } else {
        setToolMsg('ollama', 'err', json.error || 'Could not pull Ollama model.');
      }
    } finally {
      setPullingModel(false);
    }
  }

  async function handleSelectOllamaModel(model: string) {
    const resp = await fetch('/api/ai/local-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ollamaModel: model }),
    });
    if (resp.ok) {
      const json = (await resp.json()) as { status?: LocalOpenSourceStatus };
      if (json.status) setStatus(json.status);
      if (window.gloryflowDesktop?.saveLocalAiConfig) {
        await window.gloryflowDesktop.saveLocalAiConfig({ ollamaModel: model }).catch(() => {});
      }
    }
  }

  async function handleSaveUrls(e: React.FormEvent) {
    e.preventDefault();
    setSavingUrls(true);
    setUrlFeedback(null);
    try {
      const payload = {
        ollamaUrl: ollamaUrlInput.trim(),
        sdUrl: sdUrlInput.trim(),
        comfyUiUrl: comfyUrlInput.trim(),
      };
      const resp = await fetch('/api/ai/local-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        status?: LocalOpenSourceStatus;
      };
      if (!resp.ok || !json.ok) {
        setUrlFeedback({ kind: 'err', text: json.error || 'Could not save local URLs.' });
        return;
      }
      if (window.gloryflowDesktop?.saveLocalAiConfig) {
        const dRes = await window.gloryflowDesktop.saveLocalAiConfig(payload).catch(() => null);
        if (dRes?.config) setDesktopCfg(dRes.config);
      }
      if (json.status) setStatus(json.status);
      setUrlFeedback({ kind: 'ok', text: 'Saved local server URLs and refreshed status.' });
    } finally {
      setSavingUrls(false);
    }
  }

  function renderDropZone(
    tool: LocalAiTool,
    accept: string,
    inputRef: React.RefObject<HTMLInputElement | null>,
    hint: string
  ) {
    const isDragging = dragTool === tool;
    const isBusy = busyTool === tool;
    const pct = uploadProgress[tool];
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (dragTool !== tool) setDragTool(tool);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          setDragTool(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragTool(null);
          if (e.dataTransfer?.files?.length) {
            void handleWebFiles(tool, e.dataTransfer.files);
          }
        }}
        className={`rounded-md border border-dashed p-3 text-center transition-colors space-y-2 ${
          isDragging
            ? 'border-[#D4A853] bg-[#D4A853]/10'
            : 'border-white/15 bg-[#12151D]/80 hover:border-white/30'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={accept}
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              void handleWebFiles(tool, e.target.files);
            }
            e.target.value = '';
          }}
        />
        <div className="flex flex-col items-center gap-1">
          <Upload className="w-4 h-4 text-[#D4A853]" />
          <p className="text-[11px] font-medium text-neutral-200">
            {isBusy
              ? pct !== null
                ? `Uploading… ${pct}%`
                : 'Importing into GLORYFLOW AI…'
              : 'Drop downloaded file here'}
          </p>
          <p className="text-[10px] text-neutral-400">{hint}</p>
        </div>
        {pct !== null && (
          <progress
            value={pct}
            max={100}
            className="w-full h-1.5 rounded overflow-hidden [&::-webkit-progress-bar]:bg-white/10 [&::-webkit-progress-value]:bg-[#D4A853] [&::-moz-progress-bar]:bg-[#D4A853]"
          />
        )}
        <div className="flex flex-wrap items-center justify-center gap-1.5 pt-0.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleBrowse(tool, 'file')}
            className="px-2.5 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[10px] font-bold inline-flex items-center gap-1 disabled:opacity-60"
          >
            <Upload className="w-3 h-3" />
            {isDesktopApp ? 'Select / Upload File' : 'Upload File'}
          </button>
          {isDesktopApp && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleBrowse(tool, 'folder')}
              className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 border border-white/10 text-neutral-200 text-[10px] font-medium inline-flex items-center gap-1 disabled:opacity-60"
            >
              <FolderOpen className="w-3 h-3" />
              Select Folder
            </button>
          )}
        </div>
      </div>
    );
  }

  const whisperModels = registryModels.filter(
    (m) => WHISPER_SLOT_IDS.includes(m.id) || (m.isCustom && m.type === 'stt')
  );
  const installedWhisperCount = whisperModels.filter(
    (m) => m.status === 'ready' || m.status === 'active'
  ).length;

  const ollamaUploaded = status?.ollama.uploadedFiles || [];
  const sdUploaded = status?.stableDiffusion.uploadedFiles || [];
  const desktopOllamaModels = desktopCfg?.importedOllamaModels || [];
  const desktopSdModels = desktopCfg?.importedSdModels || [];

  return (
    <section className="bg-[#12151D] border border-white/10 rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3">
        <div>
          <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-[#D4A853]" />
            Local Open-Source AI Models (100% Offline, Free)
          </h3>
          <p className="text-[11px] text-neutral-400 mt-0.5">
            Download or upload offline Whisper STT, Vosk, Ollama, Stable Diffusion Forge, or any custom AI model directly here.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowUrls((v) => !v)}
            className="px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-medium text-neutral-300 inline-flex items-center gap-1.5"
          >
            <Settings2 className="w-3 h-3" />
            {showUrls ? 'Hide Local URLs' : 'Local URLs'}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void refreshAll()}
            className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 border border-white/10 text-[11px] font-medium text-neutral-200 inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            Refresh Status
          </button>
        </div>
      </div>

      {/* Interactive Offline Whisper & Custom Speech Models Panel */}
      <div className="bg-[#0B0D11] border border-white/10 rounded-md p-3.5 space-y-3 text-xs">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h4 className="font-semibold text-white">
              Offline Whisper &amp; Speech-to-Text Models (Direct Download + Upload)
            </h4>
            <p className="text-[10px] text-neutral-400 mt-0.5">
              Click <span className="text-[#D4A853]">Download</span> for 1-click install, open the official Hugging Face / Vosk link, or drop/upload any Faster-Whisper or Vosk file/folder below. Every model added here immediately appears under <span className="text-neutral-200">Built-In / Offline</span> in the Live Listening Model selector.
            </p>
          </div>
          <span
            className={`text-[10px] font-semibold px-2 py-0.5 rounded border whitespace-nowrap inline-flex items-center gap-1 ${
              installedWhisperCount > 0
                ? 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30'
                : 'text-amber-300 bg-amber-500/15 border-amber-500/30'
            }`}
          >
            {installedWhisperCount > 0 && <CheckCircle2 className="w-3 h-3" />}
            {installedWhisperCount > 0
              ? `${installedWhisperCount} Offline STT Ready`
              : 'Not Installed — Download or Upload Below'}
          </span>
        </div>

        {/* Core Offline Whisper / Vosk Direct Download & Status List */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {whisperModels.map((m) => {
            const dl = modelDownloads[m.id];
            const isDl = dl?.status === 'downloading';
            const isInstalled = m.status === 'ready' || m.status === 'active';
            return (
              <div
                key={m.id}
                className="bg-[#12151D] border border-white/10 rounded p-2.5 flex flex-col justify-between gap-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-white text-[11px] truncate">{m.name}</div>
                    <div className="text-[10px] text-neutral-400 truncate">
                      {isInstalled && m.installedSizeBytes
                        ? `Installed · ${formatBytes(m.installedSizeBytes)} (${m.installedFilesCount || 1} files)`
                        : m.hardwareRequirements}
                    </div>
                  </div>
                  <span
                    className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border whitespace-nowrap ${
                      isInstalled
                        ? 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30'
                        : isDl
                          ? 'text-amber-200 bg-amber-500/15 border-amber-500/30'
                          : 'text-neutral-400 bg-white/5 border-white/10'
                    }`}
                  >
                    {isDl ? `${dl.percent}%` : isInstalled ? 'Ready' : 'Not installed'}
                  </span>
                </div>

                {isDl && (
                  <div className="space-y-0.5">
                    <progress
                      value={dl.percent}
                      max={100}
                      className="w-full h-1.5 rounded overflow-hidden [&::-webkit-progress-bar]:bg-white/10 [&::-webkit-progress-value]:bg-[#D4A853] [&::-moz-progress-bar]:bg-[#D4A853]"
                    />
                    <div className="text-[9px] text-neutral-400 truncate">
                      Downloading {dl.currentFile} ({dl.percent}%)
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                  <div className="flex items-center gap-1.5">
                    {m.supportsDirectDownload && (
                      <button
                        type="button"
                        disabled={isDl}
                        onClick={() => void handleStartWhisperDownload(m.id)}
                        className="px-2 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[10px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <Download className="w-3 h-3" />
                        {isDl ? `${dl.percent}%` : isInstalled ? 'Re-download' : 'Download'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setWhisperTargetSlot(m.id);
                        void handleWhisperBrowse('file', m.id);
                      }}
                      className="px-2 py-1 rounded bg-white/8 hover:bg-white/15 border border-white/15 text-neutral-200 text-[10px] font-medium inline-flex items-center gap-1"
                    >
                      <Upload className="w-3 h-3" />
                      Upload
                    </button>
                  </div>
                  {m.downloadUrl && (
                    <a
                      href={m.downloadUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-[10px] text-sky-300 hover:underline inline-flex items-center gap-1"
                    >
                      {m.downloadLabel || 'Download Link'}
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Drag-and-Drop / Upload Any Whisper or Custom Offline Model */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setWhisperDragging(true);
          }}
          onDragLeave={(e) => {
            if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
            setWhisperDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setWhisperDragging(false);
            if (e.dataTransfer?.files?.length) {
              void handleWhisperFiles(e.dataTransfer.files);
            }
          }}
          className={`rounded-md border border-dashed p-3 transition-colors space-y-2.5 ${
            whisperDragging
              ? 'border-[#D4A853] bg-[#D4A853]/10'
              : 'border-white/15 bg-[#12151D]/80 hover:border-white/30'
          }`}
        >
          <input
            ref={whisperInputRef}
            type="file"
            multiple
            accept={UNIVERSAL_MODEL_ACCEPT}
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                void handleWhisperFiles(e.target.files, pendingWhisperSlotRef.current);
              }
              e.target.value = '';
            }}
          />
          <input
            ref={whisperFolderInputRef}
            type="file"
            multiple
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                void handleWhisperFiles(e.target.files, pendingWhisperSlotRef.current);
              }
              e.target.value = '';
            }}
          />

          <div className="flex flex-wrap items-center gap-2">
            <label className="text-[10px] text-neutral-400">Attach upload to:</label>
            <select
              aria-label="Target Offline Model Slot"
              value={whisperTargetSlot}
              onChange={(e) => {
                setWhisperTargetSlot(e.target.value);
                pendingWhisperSlotRef.current = e.target.value;
              }}
              className="bg-[#0B0D11] border border-white/15 rounded px-2 py-1 text-[11px] text-white"
            >
              <option value="faster-whisper-base">Faster-Whisper Base (Fast ~145 MB)</option>
              <option value="faster-whisper-small">Faster-Whisper Small (~480 MB)</option>
              <option value="faster-whisper-large-v3-turbo">Faster-Whisper Large-v3-Turbo (~1.6 GB)</option>
              <option value="faster-whisper-medium">Faster-Whisper Medium (~1.5 GB)</option>
              <option value="whisper-cpp-standby">Whisper.cpp (GGML .bin)</option>
              <option value="vosk-lightweight-stt">Vosk Offline Speech (.zip / folder)</option>
              <option value="custom">Any Custom Offline Model (New Entry)</option>
            </select>
            {whisperTargetSlot === 'custom' && (
              <input
                type="text"
                value={customWhisperName}
                onChange={(e) => setCustomWhisperName(e.target.value)}
                placeholder="Custom model name (optional)"
                className="bg-[#0B0D11] border border-white/15 rounded px-2 py-1 text-[11px] text-white flex-1 min-w-[160px]"
              />
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[10px] text-neutral-400">
              {whisperBusy
                ? whisperUploadPct !== null
                  ? `Uploading model… ${whisperUploadPct}%`
                  : 'Importing model into GLORYFLOW AI…'
                : 'Drop model.bin, config.json, tokenizer.json, vocabulary.txt, .zip, .gguf, .onnx, or any model file here.'}
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={whisperBusy}
                onClick={() => void handleWhisperBrowse('file')}
                className="px-2.5 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[10px] font-bold inline-flex items-center gap-1 disabled:opacity-60"
              >
                <Upload className="w-3 h-3" />
                {isDesktopApp ? 'Select Model File(s)' : 'Upload Model File(s)'}
              </button>
              <button
                type="button"
                disabled={whisperBusy}
                onClick={() => void handleWhisperBrowse('folder')}
                className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 border border-white/10 text-neutral-200 text-[10px] font-medium inline-flex items-center gap-1 disabled:opacity-60"
              >
                <FolderOpen className="w-3 h-3" />
                {isDesktopApp ? 'Select Folder' : 'Upload Folder'}
              </button>
              {isDesktopApp && (
                <>
                  <button
                    type="button"
                    disabled={restartingWhisper}
                    onClick={() => void handleRestartWhisperSidecar()}
                    className="px-2.5 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 text-emerald-300 text-[10px] font-semibold inline-flex items-center gap-1 disabled:opacity-60"
                  >
                    <RotateCcw className={`w-3 h-3 ${restartingWhisper ? 'animate-spin' : ''}`} />
                    Restart Whisper
                  </button>
                  <button
                    type="button"
                    onClick={() => void window.gloryflowDesktop?.openOfflineModelsFolder?.()}
                    className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 text-[10px] inline-flex items-center gap-1"
                  >
                    <FolderOpen className="w-3 h-3" />
                    Models Folder
                  </button>
                </>
              )}
            </div>
          </div>

          {whisperUploadPct !== null && (
            <progress
              value={whisperUploadPct}
              max={100}
              className="w-full h-1.5 rounded overflow-hidden [&::-webkit-progress-bar]:bg-white/10 [&::-webkit-progress-value]:bg-[#D4A853] [&::-moz-progress-bar]:bg-[#D4A853]"
            />
          )}
        </div>

        {whisperFeedback && (
          <p
            className={`text-[10px] leading-relaxed ${
              whisperFeedback.kind === 'ok' ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {whisperFeedback.text}
          </p>
        )}
      </div>

      {/* Built-in Always Ready Strip */}
      <div className="bg-[#0B0D11] border border-white/10 rounded p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div>
          <span className="font-semibold text-white">Built-In Offline Fallback Engine</span>
          <p className="text-[10px] text-neutral-400 mt-0.5">
            Windows OS Speech, Sanctuary Art backdrop generator, extractive sermon summarizer, phonetic quote matcher, 37+ Bibles &amp; 9,572 hymns run with zero extra downloads.
          </p>
        </div>
        <span className="text-[10px] font-semibold text-emerald-400 whitespace-nowrap">Always Ready</span>
      </div>

      {/* Editable Local Loopback URLs (collapsible) */}
      {showUrls && (
        <form
          onSubmit={(e) => void handleSaveUrls(e)}
          className="bg-[#0B0D11] border border-white/10 rounded-md p-3 space-y-2.5 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="space-y-1">
              <span className="text-[10px] text-neutral-400">Ollama Local URL</span>
              <input
                type="url"
                value={ollamaUrlInput}
                onChange={(e) => setOllamaUrlInput(e.target.value)}
                placeholder="http://127.0.0.1:11434"
                className="w-full bg-[#12151D] border border-white/10 rounded px-2 py-1 text-[11px] text-white font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-neutral-400">Stable Diffusion / Forge URL</span>
              <input
                type="url"
                value={sdUrlInput}
                onChange={(e) => setSdUrlInput(e.target.value)}
                placeholder="http://127.0.0.1:7860"
                className="w-full bg-[#12151D] border border-white/10 rounded px-2 py-1 text-[11px] text-white font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-neutral-400">ComfyUI Local URL (optional)</span>
              <input
                type="url"
                value={comfyUrlInput}
                onChange={(e) => setComfyUrlInput(e.target.value)}
                placeholder="http://127.0.0.1:8188"
                className="w-full bg-[#12151D] border border-white/10 rounded px-2 py-1 text-[11px] text-white font-mono"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] text-neutral-500">
              Only local addresses on this computer (127.0.0.1 or localhost) are allowed.
            </span>
            <button
              type="submit"
              disabled={savingUrls}
              className="px-3 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[11px] font-semibold disabled:opacity-60"
            >
              {savingUrls ? 'Saving…' : 'Save & Check Connection'}
            </button>
          </div>
          {urlFeedback && (
            <p
              className={`text-[10px] ${
                urlFeedback.kind === 'ok' ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {urlFeedback.text}
            </p>
          )}
        </form>
      )}

      {/* Ollama & Stable Diffusion Forge Upload / Link Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
        {/* OLLAMA */}
        <div className="bg-[#0B0D11] border border-white/10 rounded-md p-3.5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h4 className="font-semibold text-white">Ollama (Local Offline Summarizer / LLM)</h4>
              <p className="text-[10px] text-neutral-400 mt-0.5">
                Runs Qwen2.5, Gemma 3, Llama 3.2, or local .gguf models completely offline.
              </p>
            </div>
            <span
              className={`text-[10px] font-semibold whitespace-nowrap inline-flex items-center gap-1 ${
                status?.ollama.running ? 'text-emerald-400' : 'text-neutral-500'
              }`}
            >
              {status?.ollama.running && <CheckCircle2 className="w-3 h-3" />}
              {status?.ollama.running ? 'Connected' : 'Not running'}
            </span>
          </div>

          {desktopCfg?.ollamaPath && (
            <p className="text-[10px] text-neutral-300 truncate bg-white/5 rounded px-2 py-1 font-mono" title={desktopCfg.ollamaPath}>
              Linked: {desktopCfg.ollamaPath}
            </p>
          )}

          {renderDropZone(
            'ollama',
            '.gguf,.exe,.zip,.bin,.modelfile',
            ollamaInputRef,
            'Accepts OllamaSetup.exe, ollama.exe, .gguf models, or .zip'
          )}

          {/* Active Model Selector & Quick Pull */}
          {status?.ollama.running && status.ollama.models.length > 0 && (
            <div className="space-y-1">
              <label className="text-[10px] text-neutral-400 block">Active Ollama Model</label>
              <select
                aria-label="Active Ollama Model"
                value={status.ollama.activeModel || status.ollama.models[0]}
                onChange={(e) => void handleSelectOllamaModel(e.target.value)}
                className="w-full bg-[#12151D] border border-white/10 rounded px-2 py-1.5 text-[11px] text-white"
              >
                {status.ollama.models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={pullModelInput}
              onChange={(e) => setPullModelInput(e.target.value)}
              placeholder="e.g. qwen2.5:7b or gemma3:4b"
              aria-label="Ollama model to pull"
              className="flex-1 min-w-0 bg-[#12151D] border border-white/10 rounded px-2 py-1 text-[11px] text-white font-mono"
            />
            <button
              type="button"
              disabled={pullingModel || !pullModelInput.trim()}
              onClick={() => void handlePullOllamaModel()}
              className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 border border-white/10 text-[10px] font-semibold text-neutral-100 whitespace-nowrap disabled:opacity-60"
            >
              {pullingModel ? 'Pulling…' : 'Pull Model'}
            </button>
          </div>

          {/* Linked / Uploaded Ollama Files */}
          {(desktopOllamaModels.length > 0 || ollamaUploaded.length > 0) && (
            <div className="space-y-1 pt-1 border-t border-white/8">
              <p className="text-[10px] font-semibold text-neutral-400">Added Files</p>
              <ul className="space-y-1 max-h-28 overflow-y-auto pr-0.5">
                {desktopOllamaModels.map((item) => (
                  <li
                    key={`d-${item.filePath}`}
                    className="flex items-center justify-between gap-2 bg-[#12151D] border border-white/8 rounded px-2 py-1 text-[10px]"
                  >
                    <span className="truncate text-neutral-200" title={item.filePath}>
                      {item.name}
                      {item.modelName ? <span className="text-[#D4A853]"> ({item.modelName})</span> : null}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${item.name}`}
                      onClick={() => void handleRemoveDesktopModel('ollama', item.filePath, item.name)}
                      className="text-neutral-500 hover:text-red-400 shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </li>
                ))}
                {ollamaUploaded.map((file) => (
                  <li
                    key={`u-${file.name}`}
                    className="flex items-center justify-between gap-2 bg-[#12151D] border border-white/8 rounded px-2 py-1 text-[10px]"
                  >
                    <span className="truncate text-neutral-200">
                      {file.name}{' '}
                      <span className="text-neutral-500 font-mono-tabular">
                        ({formatBytes(file.sizeBytes)})
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${file.name}`}
                      onClick={() => void handleRemoveUploaded('ollama', file.name)}
                      className="text-neutral-500 hover:text-red-400 shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {feedback.ollama && (
            <p
              className={`text-[10px] leading-relaxed ${
                feedback.ollama.kind === 'ok' ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {feedback.ollama.text}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/8">
            <div className="flex items-center gap-1.5">
              {isDesktopApp && (
                <>
                  <button
                    type="button"
                    disabled={busyTool === 'ollama'}
                    onClick={() => void handleLaunch('ollama')}
                    className="px-2.5 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 text-emerald-300 text-[10px] font-semibold inline-flex items-center gap-1 disabled:opacity-60"
                  >
                    <Play className="w-3 h-3" />
                    Launch Ollama
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenFolder('ollama')}
                    className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 text-[10px] inline-flex items-center gap-1"
                  >
                    <FolderOpen className="w-3 h-3" />
                    Folder
                  </button>
                </>
              )}
            </div>
            <a
              href="https://ollama.com/download"
              target="_blank"
              rel="noreferrer noopener"
              className="text-[10px] text-[#D4A853] hover:underline inline-flex items-center gap-1"
            >
              Download Ollama
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        {/* STABLE DIFFUSION WEBUI / FORGE */}
        <div className="bg-[#0B0D11] border border-white/10 rounded-md p-3.5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h4 className="font-semibold text-white">Stable Diffusion Forge (Offline Images)</h4>
              <p className="text-[10px] text-neutral-400 mt-0.5">
                Generates custom sanctuary backdrops offline with FLUX.1-schnell or SDXL checkpoints.
              </p>
            </div>
            <span
              className={`text-[10px] font-semibold whitespace-nowrap inline-flex items-center gap-1 ${
                status?.stableDiffusion.running ? 'text-emerald-400' : 'text-neutral-500'
              }`}
            >
              {status?.stableDiffusion.running && <CheckCircle2 className="w-3 h-3" />}
              {status?.stableDiffusion.running
                ? `Connected (${status.stableDiffusion.models.length} models)`
                : 'Not running'}
            </span>
          </div>

          {(desktopCfg?.sdLauncherPath || desktopCfg?.sdPath) && (
            <p
              className="text-[10px] text-neutral-300 truncate bg-white/5 rounded px-2 py-1 font-mono"
              title={desktopCfg.sdLauncherPath || desktopCfg.sdPath || ''}
            >
              Linked: {desktopCfg.sdLauncherPath || desktopCfg.sdPath}
            </p>
          )}

          {status?.stableDiffusion.running && status.stableDiffusion.activeModel && (
            <p className="text-[10px] text-emerald-300/90">
              Active checkpoint: <span className="font-mono">{status.stableDiffusion.activeModel}</span>
              {status.comfyUi.running ? ' · ComfyUI detected.' : ''}
            </p>
          )}

          {renderDropZone(
            'stableDiffusion',
            '.safetensors,.ckpt,.pt,.pth,.zip,.7z,.bat,.exe',
            sdInputRef,
            'Accepts .zip/.7z archive, run.bat, webui-user.bat, .safetensors, or .ckpt'
          )}

          {/* Linked / Uploaded Stable Diffusion Files */}
          {(desktopSdModels.length > 0 || sdUploaded.length > 0) && (
            <div className="space-y-1 pt-1 border-t border-white/8">
              <p className="text-[10px] font-semibold text-neutral-400">Added Models &amp; Files</p>
              <ul className="space-y-1 max-h-28 overflow-y-auto pr-0.5">
                {desktopSdModels.map((item) => (
                  <li
                    key={`d-${item.filePath}`}
                    className="flex items-center justify-between gap-2 bg-[#12151D] border border-white/8 rounded px-2 py-1 text-[10px]"
                  >
                    <span className="truncate text-neutral-200" title={item.filePath}>
                      {item.name}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${item.name}`}
                      onClick={() =>
                        void handleRemoveDesktopModel('stableDiffusion', item.filePath, item.name)
                      }
                      className="text-neutral-500 hover:text-red-400 shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </li>
                ))}
                {sdUploaded.map((file) => (
                  <li
                    key={`u-${file.name}`}
                    className="flex items-center justify-between gap-2 bg-[#12151D] border border-white/8 rounded px-2 py-1 text-[10px]"
                  >
                    <span className="truncate text-neutral-200">
                      {file.name}{' '}
                      <span className="text-neutral-500 font-mono-tabular">
                        ({formatBytes(file.sizeBytes)})
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${file.name}`}
                      onClick={() => void handleRemoveUploaded('stableDiffusion', file.name)}
                      className="text-neutral-500 hover:text-red-400 shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {feedback.stableDiffusion && (
            <p
              className={`text-[10px] leading-relaxed ${
                feedback.stableDiffusion.kind === 'ok' ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {feedback.stableDiffusion.text}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/8">
            <div className="flex items-center gap-1.5">
              {isDesktopApp && (
                <>
                  <button
                    type="button"
                    disabled={busyTool === 'stableDiffusion'}
                    onClick={() => void handleLaunch('stableDiffusion')}
                    className="px-2.5 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 text-emerald-300 text-[10px] font-semibold inline-flex items-center gap-1 disabled:opacity-60"
                  >
                    <Play className="w-3 h-3" />
                    Launch Forge
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenFolder('stableDiffusion')}
                    className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 text-[10px] inline-flex items-center gap-1"
                  >
                    <FolderOpen className="w-3 h-3" />
                    Folder
                  </button>
                </>
              )}
            </div>
            <a
              href="https://github.com/lllyasviel/stable-diffusion-webui-forge/releases"
              target="_blank"
              rel="noreferrer noopener"
              className="text-[10px] text-[#D4A853] hover:underline inline-flex items-center gap-1"
            >
              Download SD Forge
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>

      <p className="text-[10px] text-neutral-500 leading-relaxed">
        {isDesktopApp
          ? 'In the installed desktop app, multi-GB Whisper models, Ollama installers, extracted Forge folders, and custom checkpoints are copied or linked directly from disk with no upload size limit.'
          : 'Browser uploads support files up to 2 GB for offline AI models (512 MB for installers). In the installed Windows desktop app, you can pick multi-GB models and folders directly from disk with no size limit.'}
      </p>
    </section>
  );
}
