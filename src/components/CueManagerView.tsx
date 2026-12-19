import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  Edit3,
  FileText,
  FlaskConical,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  CustomCueEntry,
  CustomCueLibraryState,
  ServiceState,
} from '../../shared/types.ts';

interface CueManagerViewProps {
  customCueLibrary: CustomCueLibraryState;
  installedTranslations: string[];
  onLibraryChanged: (next: CustomCueLibraryState, nextServiceState?: ServiceState) => void;
  onRefreshState: () => Promise<void>;
}

interface CueTestResponse {
  matched: {
    entry: CustomCueEntry;
    matchedPhrase: string;
    matchKind: 'exact' | 'phonetic';
    score: number;
  } | null;
  normalizedText?: string | null;
  executionResult: {
    handled: boolean;
    intent?: string;
  } | null;
  serviceState?: ServiceState;
}

const SAMPLE_TXT_CONTENT = `# Custom Bible, Book, Translation & Church Cues
# Format: CUE | PHONETICS & MISHEARINGS | ACTION

[Bible Books]
Joshua | josh wa, josh war, joshuwa | BOOK_JOSHUA
Habakkuk | habba cook, haba kuk | BOOK_HABAKKUK
1 Corinthians | first core in thians, one corinthians | BOOK_1_CORINTHIANS

[Bible Translations]
New King James | en kay jay vee, nkjv, new king jame, king james new | switch_bible_version(NKJV)
Amplified Bible | amplified, amp, ampli fight, amplified version | SET_VERSION = Amplified
New Living Translation | en el tee, nlt, new living, living translation | use translation NLT
Revised Standard | ar es vee, rsv, revised standard version | switch to RSV

[Scripture Navigation]
Next verse please | next verse, read on, continue reading, move forward | advance_scripture_by_one
Previous verse | go back, read again, previous verse, back one | step_back_scripture
Show dual Bible | show both versions, side by side, dual translation | toggle_dual_translation

[Stage & Church Service Cues]
Blank the screen | black out, kill the screen, turn off projection | blackout_stage_now
Restore projection | bring back screen, unblank, resume display | unblank_stage_now
Time for offering | tithes and offering, bring your seed | service_stage: Offering
Let us pray | bow your heads, lift your voice in prayer | listen_mode: prayer
`;

const SAMPLE_CSV_CONTENT = `CUE,PHONETICS & MISHEARINGS,ACTION,CATEGORY
New International Version,"en eye vee, niv, new international",switch_translation: NIV,Bible Translations
Good News Bible,"gee en tee, gnt, good news, today's english",load_bible(GNT),Bible Translations
Psalm 23,"psalm twenty three, the lord is my shepherd",open_scripture(Psalms 23:1),Favorite Passages
Clear slide text,"clear words, hide text, clear lyrics",clear_stage_text,Stage Controls
`;

const SAMPLE_JSON_CONTENT = JSON.stringify(
  {
    cues: [
      {
        cue: 'New King James',
        phonetics: ['en kay jay vee', 'nkjv', 'new king jame'],
        action: 'switch_bible_version(NKJV)',
        category: 'Bible Translations',
      },
      {
        cue: 'Amplified',
        phonetics: ['amp', 'ampli fight', 'amplified classic'],
        action: 'SET_TRANSLATION = AMP',
        category: 'Bible Translations',
      },
      {
        cue: 'Next verse',
        phonetics: ['read on', 'next line', 'continue verse'],
        action: 'advance_scripture_by_one',
        category: 'Scripture Navigation',
      },
      {
        cue: 'Altar call',
        phonetics: ['come to the altar', 'give your life to christ'],
        action: 'stage = Altar call',
        category: 'Church Cues',
      },
    ],
  },
  null,
  2
);

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const CueManagerView: React.FC<CueManagerViewProps> = ({
  customCueLibrary,
  installedTranslations,
  onLibraryChanged,
  onRefreshState,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState<string>('');
  const [rawContent, setRawContent] = useState<string>('');
  const [uploadMode, setUploadMode] = useState<'merge' | 'replace'>('merge');
  const [isUploading, setIsUploading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [systemInstructionPreview, setSystemInstructionPreview] = useState<string>('');
  const [showPromptPreview, setShowPromptPreview] = useState(false);

  // Filters & manual entry
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newCue, setNewCue] = useState('');
  const [newPhonetics, setNewPhonetics] = useState('');
  const [newAction, setNewAction] = useState('');
  const [newCategory, setNewCategory] = useState('Bible Translations');
  const [isAddingManual, setIsAddingManual] = useState(false);

  // Inline edit
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCue, setEditCue] = useState('');
  const [editPhonetics, setEditPhonetics] = useState('');
  const [editAction, setEditAction] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Inline confirmations (no window.confirm)
  const [confirmDeletePackId, setConfirmDeletePackId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Live tester
  const [testPhrase, setTestPhrase] = useState('');
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<CueTestResponse | null>(null);
  const [isRebinding, setIsRebinding] = useState(false);

  const handleRebindAll = async () => {
    setIsRebinding(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/cue-manager/rebind', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to re-map actions.');
      onLibraryChanged(json.customCueLibrary);
      setSystemInstructionPreview(json.systemInstructionPreview || '');
      setStatusMessage(
        `Re-mapped custom cues against native Bible book, translation, and stage handlers (${json.updatedCount} updated).`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to re-map actions.');
    } finally {
      setIsRebinding(false);
    }
  };

  useEffect(() => {
    let active = true;
    fetch('/api/cue-manager')
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (!active || !res) return;
        if (typeof res.systemInstructionPreview === 'string') {
          setSystemInstructionPreview(res.systemInstructionPreview);
        }
        if (res.customCueLibrary) {
          onLibraryChanged(res.customCueLibrary);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const entries = customCueLibrary.entries || [];
  const packs = customCueLibrary.packs || [];
  const enabledCount = useMemo(() => entries.filter((e) => e.enabled).length, [entries]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const e of entries) {
      if (e.category) set.add(e.category);
    }
    return ['All', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((e) => {
      if (selectedCategory !== 'All' && e.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        e.cue.toLowerCase().includes(q) ||
        e.rawAction.toLowerCase().includes(q) ||
        e.resolvedAction.label.toLowerCase().includes(q) ||
        e.phonetics.some((p) => p.toLowerCase().includes(q)) ||
        e.category.toLowerCase().includes(q)
      );
    });
  }, [entries, searchQuery, selectedCategory]);

  const loadFileIntoBox = async (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!['txt', 'csv', 'json', 'tsv'].includes(ext)) {
      setErrorMessage('Unsupported file type. Please upload a .txt, .csv, or .json cue file.');
      return;
    }
    setErrorMessage(null);
    const text = await file.text();
    setSelectedFileName(file.name);
    setRawContent(text);
    setStatusMessage(`Loaded "${file.name}" (${text.split(/\r?\n/).length} lines). Click "Upload & Inject" to parse and activate.`);
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await loadFileIntoBox(file);
    }
    e.target.value = '';
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await loadFileIntoBox(file);
    }
  };

  const handleUploadCues = async () => {
    if (!rawContent.trim()) {
      setErrorMessage('Choose a .txt, .csv, or .json file or paste cue lines first.');
      return;
    }
    setIsUploading(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/cue-manager/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: rawContent,
          fileName: selectedFileName || 'pasted-cues.txt',
          mode: uploadMode,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Failed to upload cue file.');
      }
      onLibraryChanged(json.customCueLibrary);
      setSystemInstructionPreview(json.systemInstructionPreview || '');
      setStatusMessage(
        `Injected ${json.importedCount} custom cue${json.importedCount === 1 ? '' : 's'} into Bible-detection AI memory${
          json.aiMappedCount > 0 ? ` (${json.aiMappedCount} semantically resolved by AI)` : ''
        }.`
      );
      setRawContent('');
      setSelectedFileName('');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to upload cue file.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleAddManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCue.trim() || !newAction.trim()) {
      setErrorMessage('Cue phrase and Action are required.');
      return;
    }
    setIsAddingManual(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/cue-manager/entries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cue: newCue.trim(),
          phonetics: newPhonetics,
          rawAction: newAction.trim(),
          category: newCategory.trim() || 'General',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to add cue.');
      onLibraryChanged(json.customCueLibrary);
      setSystemInstructionPreview(json.systemInstructionPreview || '');
      setNewCue('');
      setNewPhonetics('');
      setNewAction('');
      setShowAddForm(false);
      setStatusMessage(
        `Added cue "${json.entry.cue}" → semantically mapped to ${json.entry.resolvedAction.label}.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to add cue.');
    } finally {
      setIsAddingManual(false);
    }
  };

  const handleToggleEnabled = async (entry: CustomCueEntry) => {
    try {
      const res = await fetch(`/api/cue-manager/entries/${encodeURIComponent(entry.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !entry.enabled }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to toggle cue.');
      onLibraryChanged(json.customCueLibrary);
      setSystemInstructionPreview(json.systemInstructionPreview || '');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to toggle cue.');
    }
  };

  const startEdit = (entry: CustomCueEntry) => {
    setEditingId(entry.id);
    setEditCue(entry.cue);
    setEditPhonetics(entry.phonetics.join(', '));
    setEditAction(entry.rawAction);
    setEditCategory(entry.category);
  };

  const handleSaveEdit = async (id: string) => {
    setIsSavingEdit(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/cue-manager/entries/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cue: editCue.trim(),
          phonetics: editPhonetics,
          rawAction: editAction.trim(),
          category: editCategory.trim() || 'General',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save changes.');
      onLibraryChanged(json.customCueLibrary);
      setSystemInstructionPreview(json.systemInstructionPreview || '');
      setEditingId(null);
      setStatusMessage(`Updated "${json.entry.cue}" → ${json.entry.resolvedAction.label}.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleDeleteEntry = async (id: string) => {
    try {
      const res = await fetch(`/api/cue-manager/entries/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to delete cue.');
      onLibraryChanged(json.customCueLibrary);
      setSystemInstructionPreview(json.systemInstructionPreview || '');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to delete cue.');
    }
  };

  const handleDeletePack = async (packId: string) => {
    try {
      const res = await fetch(`/api/cue-manager/packs/${encodeURIComponent(packId)}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to delete cue pack.');
      onLibraryChanged(json.customCueLibrary);
      setSystemInstructionPreview(json.systemInstructionPreview || '');
      setConfirmDeletePackId(null);
      setStatusMessage('Removed cue pack from AI detection memory.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to delete cue pack.');
    }
  };

  const handleClearAll = async () => {
    try {
      const res = await fetch('/api/cue-manager/clear', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to clear cues.');
      onLibraryChanged(json.customCueLibrary);
      setSystemInstructionPreview(json.systemInstructionPreview || '');
      setConfirmClearAll(false);
      setStatusMessage('Cleared all custom cues from active detection memory.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to clear cues.');
    }
  };

  const handleTestPhrase = async (execute: boolean) => {
    if (!testPhrase.trim()) return;
    setIsTesting(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/cue-manager/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phrase: testPhrase.trim(), execute }),
      });
      const json = (await res.json()) as CueTestResponse & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Failed to test phrase.');
      setTestResult(json);
      if (execute && json.serviceState) {
        onLibraryChanged(customCueLibrary, json.serviceState);
        await onRefreshState();
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to test phrase.');
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="bg-[#12151D] border border-white/10 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Cpu className="w-5 h-5 text-[#D4A853]" />
            <h1 className="font-display text-xl font-bold text-white tracking-tight">
              Cue Manager
            </h1>
            <span className="text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-[#D4A853]/15 text-[#D4A853] border border-[#D4A853]/30">
              Active AI Memory
            </span>
          </div>
          <p className="text-xs text-neutral-400 mt-1.5 max-w-3xl">
            Upload custom Bible, translation, and church cue lists (.txt, .csv, or .json formatted as{' '}
            <code className="text-neutral-200 bg-white/5 px-1.5 py-0.5 rounded">
              CUE | PHONETICS &amp; MISHEARINGS | ACTION
            </code>
            ). Uploaded cues are injected directly into the dedicated Bible-detection AI&apos;s system
            instructions and real-time detection memory, with semantic action mapping to native
            controls and all {installedTranslations.length} installed offline Bibles.
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs">
          <div className="px-3.5 py-2 rounded-md bg-[#0B0D11] border border-white/10 text-center">
            <div className="text-lg font-bold text-white tabular-nums">{enabledCount}</div>
            <div className="text-[10px] uppercase tracking-wider text-neutral-400">Active Cues</div>
          </div>
          <div className="px-3.5 py-2 rounded-md bg-[#0B0D11] border border-white/10 text-center">
            <div className="text-lg font-bold text-[#D4A853] tabular-nums">{packs.length}</div>
            <div className="text-[10px] uppercase tracking-wider text-neutral-400">Cue Files</div>
          </div>
          <div className="px-3.5 py-2 rounded-md bg-[#0B0D11] border border-white/10 text-center">
            <div className="text-lg font-bold text-emerald-400 tabular-nums">
              {installedTranslations.length}
            </div>
            <div className="text-[10px] uppercase tracking-wider text-neutral-400">
              Offline Bibles
            </div>
          </div>
        </div>
      </div>

      {/* Feedback Banners */}
      {errorMessage && (
        <div className="bg-red-950/40 border border-red-500/35 text-red-200 px-4 py-2.5 rounded-md text-xs flex items-center justify-between gap-3">
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-red-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {statusMessage && (
        <div className="bg-emerald-950/40 border border-emerald-500/35 text-emerald-200 px-4 py-2.5 rounded-md text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{statusMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-emerald-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main 2-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Upload Box, Live Tester, Uploaded Packs */}
        <div className="lg:col-span-5 space-y-5">
          {/* File Upload Box */}
          <section className="bg-[#12151D] border border-white/10 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Upload className="w-4 h-4 text-[#D4A853]" />
                Upload Cue List File
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile('sample-bible-cues.txt', SAMPLE_TXT_CONTENT, 'text/plain')
                  }
                  className="text-[11px] px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-neutral-300 inline-flex items-center gap-1"
                  title="Download sample .txt file"
                >
                  <Download className="w-3 h-3" />
                  .TXT
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile('sample-bible-cues.csv', SAMPLE_CSV_CONTENT, 'text/csv')
                  }
                  className="text-[11px] px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-neutral-300 inline-flex items-center gap-1"
                  title="Download sample .csv file"
                >
                  <Download className="w-3 h-3" />
                  .CSV
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      'sample-bible-cues.json',
                      SAMPLE_JSON_CONTENT,
                      'application/json'
                    )
                  }
                  className="text-[11px] px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-neutral-300 inline-flex items-center gap-1"
                  title="Download sample .json file"
                >
                  <Download className="w-3 h-3" />
                  .JSON
                </button>
              </div>
            </div>

            {/* Drag & Drop Zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`cursor-pointer rounded-lg border-2 border-dashed p-5 text-center transition-colors ${
                dragActive
                  ? 'border-[#D4A853] bg-[#D4A853]/10'
                  : 'border-white/15 bg-[#0B0D11]/80 hover:border-[#D4A853]/60'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.csv,.json,text/plain,text/csv,application/json"
                onChange={handleFileInputChange}
                className="hidden"
              />
              <Upload className="w-6 h-6 text-[#D4A853] mx-auto mb-2" />
              <div className="text-xs font-medium text-white">
                {selectedFileName
                  ? `Selected: ${selectedFileName}`
                  : 'Drop a .txt, .csv, or .json cue file here, or click to browse'}
              </div>
              <div className="text-[11px] text-neutral-400 mt-1">
                Format: <span className="text-neutral-300">CUE | PHONETICS &amp; MISHEARINGS | ACTION</span>
              </div>
            </div>

            {/* Paste / Preview Editor */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-neutral-400">
                <span>File Content / Direct Paste</span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFileName('sample-bible-cues.txt');
                    setRawContent(SAMPLE_TXT_CONTENT);
                  }}
                  className="text-[#D4A853] hover:underline"
                >
                  Load Example Cues
                </button>
              </div>
              <textarea
                value={rawContent}
                onChange={(e) => setRawContent(e.target.value)}
                rows={7}
                placeholder={`New King James | en kay jay vee, nkjv, new king jame | switch_bible_version(NKJV)\nAmplified | amp, ampli fight | SET_VERSION = Amplified\nNext verse | read on, move forward | advance_scripture_by_one`}
                className="w-full rounded-md bg-[#0B0D11] border border-white/10 px-3 py-2.5 text-xs font-mono text-neutral-200 placeholder:text-neutral-600 focus:outline-none focus:border-[#D4A853]/60"
              />
            </div>

            {/* Mode & Submit */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-0.5 bg-[#0B0D11] rounded border border-white/10 text-[11px]">
                <button
                  type="button"
                  onClick={() => setUploadMode('merge')}
                  className={`px-2.5 py-1 rounded font-medium transition-colors ${
                    uploadMode === 'merge'
                      ? 'bg-[#D4A853] text-[#0B0D11]'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  Merge / Update
                </button>
                <button
                  type="button"
                  onClick={() => setUploadMode('replace')}
                  className={`px-2.5 py-1 rounded font-medium transition-colors ${
                    uploadMode === 'replace'
                      ? 'bg-[#D4A853] text-[#0B0D11]'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  Replace All
                </button>
              </div>

              <button
                type="button"
                disabled={isUploading || !rawContent.trim()}
                onClick={handleUploadCues}
                className="px-4 py-2 rounded-md bg-[#D4A853] hover:bg-[#e1b96b] disabled:opacity-50 text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                {isUploading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Parsing &amp; Mapping...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    Upload &amp; Inject into Detection AI
                  </>
                )}
              </button>
            </div>
          </section>

          {/* Live Cue & Phonetic Tester */}
          <section className="bg-[#12151D] border border-white/10 rounded-lg p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-[#D4A853]" />
              Test Real-Time Cue &amp; Phonetic Detection
            </h2>
            <p className="text-[11px] text-neutral-400">
              Type any spoken phrase or speech-to-text mishearing to verify priority matching and
              semantic native command execution.
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={testPhrase}
                onChange={(e) => setTestPhrase(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleTestPhrase(false);
                }}
                placeholder='e.g. "read it in en kay jay vee" or "ampli fight"'
                className="flex-1 rounded-md bg-[#0B0D11] border border-white/10 px-3 py-2 text-xs text-white placeholder:text-neutral-600 focus:outline-none focus:border-[#D4A853]/60"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isTesting || !testPhrase.trim()}
                onClick={() => void handleTestPhrase(false)}
                className="px-3 py-1.5 rounded bg-white/8 hover:bg-white/15 disabled:opacity-50 text-xs font-medium text-neutral-200 inline-flex items-center gap-1.5"
              >
                {isTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                Test Match
              </button>
              <button
                type="button"
                disabled={isTesting || !testPhrase.trim()}
                onClick={() => void handleTestPhrase(true)}
                className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                Test &amp; Trigger Live
              </button>
            </div>

            {testResult && (
              <div className="rounded-md bg-[#0B0D11] border border-white/10 p-3 text-xs space-y-1.5">
                {testResult.matched ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-emerald-300">
                        Matched Cue: &ldquo;{testResult.matched.entry.cue}&rdquo;
                      </span>
                      <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        {testResult.matched.matchKind} · {Math.round(testResult.matched.score * 100)}%
                      </span>
                    </div>
                    <div className="text-[11px] text-neutral-400">
                      Triggered via phrase:{' '}
                      <span className="text-neutral-200">&ldquo;{testResult.matched.matchedPhrase}&rdquo;</span>
                    </div>
                    <div className="text-[11px] text-neutral-400">
                      Uploaded Action:{' '}
                      <code className="text-neutral-300">{testResult.matched.entry.rawAction}</code>
                    </div>
                    <div className="text-[11px] text-[#D4A853] font-medium">
                      Native Command → {testResult.matched.entry.resolvedAction.label} (
                      {testResult.matched.entry.resolvedAction.type})
                    </div>
                    {testResult.normalizedText && (
                      <div className="text-[11px] text-sky-300">
                        Normalized Speech → &ldquo;{testResult.normalizedText}&rdquo;
                      </div>
                    )}
                    {testResult.executionResult?.intent && (
                      <div className="pt-1 border-t border-white/10 text-[11px] text-emerald-300 font-medium">
                        Executed Live: {testResult.executionResult.intent}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-neutral-400">
                    No active custom cue matched that phrase. Upload or add a cue with matching
                    phonetics to prioritize it.
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Uploaded Packs List */}
          <section className="bg-[#12151D] border border-white/10 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#D4A853]" />
                Uploaded Cue Files ({packs.length})
              </h2>
              {entries.length > 0 &&
                (confirmClearAll ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleClearAll()}
                      className="px-2 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold"
                    >
                      Confirm Clear All
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="px-2 py-1 rounded bg-white/10 text-neutral-300 text-[11px]"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    className="text-[11px] text-red-400 hover:text-red-300"
                  >
                    Clear All
                  </button>
                ))}
            </div>

            {packs.length === 0 ? (
              <p className="text-xs text-neutral-500">
                No cue files uploaded yet. Upload a .txt, .csv, or .json cue file above to populate
                the Bible-detection AI&apos;s custom memory.
              </p>
            ) : (
              <div className="space-y-2">
                {packs.map((pack) => (
                  <div
                    key={pack.id}
                    className="flex items-center justify-between gap-3 rounded-md bg-[#0B0D11] border border-white/8 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-neutral-200 truncate">{pack.name}</div>
                      <div className="text-[11px] text-neutral-500">
                        .{pack.format.toUpperCase()} · {pack.entryCount} cue
                        {pack.entryCount === 1 ? '' : 's'} ·{' '}
                        {new Date(pack.uploadedAt).toLocaleString()}
                      </div>
                    </div>
                    {confirmDeletePackId === pack.id ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleDeletePack(pack.id)}
                          className="px-2 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[10px] font-semibold"
                        >
                          Remove
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeletePackId(null)}
                          className="px-2 py-1 rounded bg-white/10 text-neutral-300 text-[10px]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePackId(pack.id)}
                        className="p-1.5 rounded hover:bg-red-500/15 text-neutral-400 hover:text-red-300 shrink-0"
                        title="Delete cue file pack"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Active Cue Library + Semantic Action Mapping + Prompt Preview */}
        <div className="lg:col-span-7 space-y-5">
          <section className="bg-[#12151D] border border-white/10 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Active Detection Memory ({filteredEntries.length}
                  {filteredEntries.length !== entries.length ? ` of ${entries.length}` : ''})
                </h2>
                <p className="text-[11px] text-neutral-400 mt-0.5">
                  Prioritized in real time before generic speech detection. Actions are semantically
                  bound to native commands.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {entries.length > 0 && (
                  <button
                    type="button"
                    disabled={isRebinding}
                    onClick={() => void handleRebindAll()}
                    className="px-3 py-1.5 rounded bg-white/8 hover:bg-white/15 disabled:opacity-50 text-xs font-medium text-neutral-200 inline-flex items-center gap-1.5"
                    title="Re-interpret all uploaded actions against native Bible book, translation, and stage handlers"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-[#D4A853] ${isRebinding ? 'animate-spin' : ''}`} />
                    {isRebinding ? 'Re-mapping...' : 'Re-map Actions'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowAddForm((v) => !v)}
                  className="px-3 py-1.5 rounded bg-white/8 hover:bg-white/15 text-xs font-medium text-neutral-200 inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5 text-[#D4A853]" />
                  Add Single Cue
                </button>
              </div>
            </div>

            {/* Add Single Cue Form */}
            {showAddForm && (
              <form
                onSubmit={handleAddManual}
                className="rounded-md bg-[#0B0D11] border border-[#D4A853]/30 p-4 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">Cue Phrase</label>
                    <input
                      type="text"
                      value={newCue}
                      onChange={(e) => setNewCue(e.target.value)}
                      placeholder="e.g. New King James"
                      className="w-full rounded bg-[#12151D] border border-white/10 px-2.5 py-1.5 text-xs text-white"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">Category</label>
                    <input
                      type="text"
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                      placeholder="e.g. Bible Translations"
                      className="w-full rounded bg-[#12151D] border border-white/10 px-2.5 py-1.5 text-xs text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-400 mb-1">
                    Phonetics &amp; Mishearings (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={newPhonetics}
                    onChange={(e) => setNewPhonetics(e.target.value)}
                    placeholder="e.g. en kay jay vee, nkjv, new king jame"
                    className="w-full rounded bg-[#12151D] border border-white/10 px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-400 mb-1">
                    Action (any syntax — semantically mapped to native controls)
                  </label>
                  <input
                    type="text"
                    value={newAction}
                    onChange={(e) => setNewAction(e.target.value)}
                    placeholder="e.g. switch_bible_version(NKJV) or advance_scripture_by_one"
                    className="w-full rounded bg-[#12151D] border border-white/10 px-2.5 py-1.5 text-xs text-white"
                    required
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddForm(false)}
                    className="px-3 py-1.5 rounded bg-white/8 text-neutral-300 text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isAddingManual}
                    className="px-3.5 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {isAddingManual && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Save &amp; Map Cue
                  </button>
                </div>
              </form>
            )}

            {/* Search & Category Filter */}
            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter cues, phonetics, raw actions, or mapped commands..."
                  className="w-full rounded-md bg-[#0B0D11] border border-white/10 pl-8 pr-3 py-2 text-xs text-white placeholder:text-neutral-600 focus:outline-none focus:border-[#D4A853]/60"
                />
              </div>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="rounded-md bg-[#0B0D11] border border-white/10 px-3 py-2 text-xs text-neutral-200"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {/* Cues List */}
            {filteredEntries.length === 0 ? (
              <div className="rounded-lg border border-dashed border-white/10 bg-[#0B0D11]/60 p-8 text-center space-y-2">
                <p className="text-xs font-medium text-neutral-300">
                  {entries.length === 0
                    ? 'No custom cues loaded in AI memory yet.'
                    : 'No cues match your current search filter.'}
                </p>
                <p className="text-[11px] text-neutral-500">
                  Upload a .txt, .csv, or .json file on the left (or click &ldquo;Load Example
                  Cues&rdquo;) to inject custom Bible, translation, and church cues immediately.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[620px] overflow-y-auto pr-1">
                {filteredEntries.map((entry) => {
                  const isEditing = editingId === entry.id;
                  return (
                    <div
                      key={entry.id}
                      className={`rounded-md border p-3.5 transition-colors ${
                        entry.enabled
                          ? 'bg-[#0B0D11] border-white/10'
                          : 'bg-[#0B0D11]/40 border-white/5 opacity-60'
                      }`}
                    >
                      {isEditing ? (
                        <div className="space-y-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <input
                              type="text"
                              value={editCue}
                              onChange={(e) => setEditCue(e.target.value)}
                              className="rounded bg-[#12151D] border border-white/15 px-2.5 py-1.5 text-xs text-white"
                              placeholder="Cue phrase"
                            />
                            <input
                              type="text"
                              value={editCategory}
                              onChange={(e) => setEditCategory(e.target.value)}
                              className="rounded bg-[#12151D] border border-white/15 px-2.5 py-1.5 text-xs text-white"
                              placeholder="Category"
                            />
                          </div>
                          <input
                            type="text"
                            value={editPhonetics}
                            onChange={(e) => setEditPhonetics(e.target.value)}
                            className="w-full rounded bg-[#12151D] border border-white/15 px-2.5 py-1.5 text-xs text-white"
                            placeholder="Phonetics & mishearings (comma-separated)"
                          />
                          <input
                            type="text"
                            value={editAction}
                            onChange={(e) => setEditAction(e.target.value)}
                            className="w-full rounded bg-[#12151D] border border-white/15 px-2.5 py-1.5 text-xs font-mono text-white"
                            placeholder="Action"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-2.5 py-1 rounded bg-white/10 text-neutral-300 text-xs"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={isSavingEdit}
                              onClick={() => void handleSaveEdit(entry.id)}
                              className="px-3 py-1 rounded bg-[#D4A853] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1"
                            >
                              {isSavingEdit && <Loader2 className="w-3 h-3 animate-spin" />}
                              Save &amp; Re-map
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-semibold text-white">
                                  {entry.cue}
                                </span>
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/8 text-neutral-300">
                                  {entry.category}
                                </span>
                                <span className="text-[10px] text-neutral-500 truncate max-w-[160px]">
                                  {entry.packName}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleToggleEnabled(entry)}
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
                                  entry.enabled
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                    : 'bg-white/5 text-neutral-400 border-white/10'
                                }`}
                              >
                                {entry.enabled ? 'Active' : 'Paused'}
                              </button>
                              <button
                                type="button"
                                onClick={() => startEdit(entry)}
                                className="p-1 rounded hover:bg-white/10 text-neutral-400 hover:text-white"
                                title="Edit cue"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteEntry(entry.id)}
                                className="p-1 rounded hover:bg-red-500/15 text-neutral-400 hover:text-red-300"
                                title="Delete cue"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Phonetics */}
                          {entry.phonetics.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[10px] uppercase tracking-wider text-neutral-500">
                                Phonetics:
                              </span>
                              {entry.phonetics.map((p, idx) => (
                                <span
                                  key={`${entry.id}-ph-${idx}`}
                                  className="text-[11px] px-2 py-0.5 rounded bg-white/5 border border-white/8 text-neutral-300"
                                >
                                  {p}
                                </span>
                              ))}
                            </div>
                          )}

                          {/* Raw Action -> Semantic Native Action */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/6 text-[11px]">
                            <div className="text-neutral-400 truncate max-w-full">
                              <span className="text-neutral-500">Uploaded Action: </span>
                              <code className="text-neutral-300">{entry.rawAction}</code>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="px-2 py-0.5 rounded bg-[#D4A853]/15 border border-[#D4A853]/35 text-[#D4A853] font-medium">
                                → {entry.resolvedAction.label}
                              </span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-neutral-400">
                                {entry.resolvedAction.mappedBy === 'semantic-ai'
                                  ? 'AI Mapped'
                                  : 'Semantic'}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Collapsible Injected System Instruction Preview */}
          <section className="bg-[#12151D] border border-white/10 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setShowPromptPreview((v) => !v)}
              className="w-full px-5 py-3.5 flex items-center justify-between text-xs font-semibold text-neutral-200 hover:bg-white/[0.02]"
            >
              <span className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#D4A853]" />
                Live System Instruction Injected into Bible-Detection AI
              </span>
              {showPromptPreview ? (
                <ChevronUp className="w-4 h-4 text-neutral-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-neutral-400" />
              )}
            </button>
            {showPromptPreview && (
              <div className="px-5 pb-4 border-t border-white/8 pt-3">
                {systemInstructionPreview ? (
                  <pre className="text-[11px] font-mono text-neutral-300 bg-[#0B0D11] border border-white/10 rounded-md p-3.5 overflow-x-auto whitespace-pre-wrap max-h-72 overflow-y-auto">
                    {systemInstructionPreview.trim()}
                  </pre>
                ) : (
                  <p className="text-xs text-neutral-500">
                    No active custom cues yet. Once you upload a cue file, its compiled priority
                    detection block will appear here and be dynamically injected into every
                    Bible-detection AI call.
                  </p>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
