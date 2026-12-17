import { useMemo, useState } from 'react';
import { Check, Edit3, Mic, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type { VoiceCueAction, VoiceCueCategory, VoiceCueRule } from '../../shared/types.ts';

interface VoiceCueManagerProps {
  rules: VoiceCueRule[];
  autoStepNavInAssisted: boolean;
  onToggleAutoStepAssisted: (enabled: boolean) => Promise<void>;
  onRulesChanged: (rules: VoiceCueRule[]) => void;
}

const ACTION_OPTIONS: Array<{ value: VoiceCueAction; label: string; category: VoiceCueCategory }> = [
  { value: 'scripture_next_verse', label: 'Bible: Go to next succeeding verse (+1)', category: 'scripture' },
  { value: 'scripture_prev_verse', label: 'Bible: Go back to previous verse (-1)', category: 'scripture' },
  { value: 'scripture_next_chapter', label: 'Bible: Jump to next chapter (v. 1)', category: 'scripture' },
  { value: 'scripture_prev_chapter', label: 'Bible: Jump to previous chapter (v. 1)', category: 'scripture' },
  { value: 'scripture_switch_translation', label: 'Bible: Switch live translation (e.g. "switch to NIV")', category: 'scripture' },
  { value: 'scripture_restore_last', label: 'Sermon: Restore last displayed Bible verse', category: 'sermon' },
  { value: 'scripture_prev_passage', label: 'Sermon: Return to earlier Bible passage', category: 'sermon' },
  { value: 'stage_toggle_dual_bible', label: 'Sermon: Toggle dual / parallel Bible', category: 'sermon' },
  { value: 'hymn_next_section', label: 'Worship: Next stanza / slide', category: 'worship' },
  { value: 'hymn_prev_section', label: 'Worship: Previous stanza / slide', category: 'worship' },
  { value: 'hymn_chorus', label: 'Worship: Jump to Chorus / Refrain', category: 'worship' },
  { value: 'hymn_bridge', label: 'Worship: Jump to Bridge', category: 'worship' },
  { value: 'hymn_first_section', label: 'Worship: Jump to first stanza', category: 'worship' },
  { value: 'hymn_last_section', label: 'Worship: Jump to final stanza', category: 'worship' },
  { value: 'stage_clear_text', label: 'Stage: Clear screen text (keep backdrop)', category: 'projection' },
  { value: 'stage_blackout', label: 'Stage: Blackout screen', category: 'projection' },
  { value: 'stage_restore', label: 'Stage: Restore / unblank screen', category: 'projection' },
  { value: 'stage_toggle_lower_third', label: 'Stage: Toggle lower-third overlay', category: 'projection' },
];

const CATEGORY_TABS: Array<{ key: 'all' | VoiceCueCategory; label: string }> = [
  { key: 'all', label: 'All Cues' },
  { key: 'scripture', label: 'Bible & Scripture' },
  { key: 'sermon', label: 'Sermon & Reading' },
  { key: 'worship', label: 'Worship & Hymns' },
  { key: 'projection', label: 'Stage & Projection' },
];

function getActionLabel(action: VoiceCueAction): string {
  return ACTION_OPTIONS.find((a) => a.value === action)?.label || action;
}

export function VoiceCueManager({
  rules,
  autoStepNavInAssisted,
  onToggleAutoStepAssisted,
  onRulesChanged,
}: VoiceCueManagerProps) {
  const [filterCat, setFilterCat] = useState<'all' | VoiceCueCategory>('all');
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Add form state
  const [newLabel, setNewLabel] = useState('');
  const [newPhrases, setNewPhrases] = useState('');
  const [newAction, setNewAction] = useState<VoiceCueAction>('scripture_next_verse');
  const [newCategory, setNewCategory] = useState<VoiceCueCategory>('scripture');
  const [newDescription, setNewDescription] = useState('');
  const [newStandalone, setNewStandalone] = useState(false);

  // Edit form state
  const [editLabel, setEditLabel] = useState('');
  const [editPhrases, setEditPhrases] = useState('');
  const [editAction, setEditAction] = useState<VoiceCueAction>('scripture_next_verse');
  const [editDescription, setEditDescription] = useState('');
  const [editStandalone, setEditStandalone] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rules.filter((r) => {
      if (filterCat !== 'all' && r.category !== filterCat) return false;
      if (!q) return true;
      return (
        r.label.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.phrases.some((p) => p.toLowerCase().includes(q))
      );
    });
  }, [rules, filterCat, search]);

  async function handleToggleRule(rule: VoiceCueRule) {
    setBusy(true);
    try {
      const resp = await fetch(`/api/cue-rules/${encodeURIComponent(rule.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !rule.enabled }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as { voiceCueRules: VoiceCueRule[] };
        onRulesChanged(json.voiceCueRules);
      }
    } finally {
      setBusy(false);
    }
  }

  function startEdit(rule: VoiceCueRule) {
    setEditingId(rule.id);
    setEditLabel(rule.label);
    setEditPhrases(rule.phrases.join(', '));
    setEditAction(rule.action);
    setEditDescription(rule.description);
    setEditStandalone(Boolean(rule.standaloneOnly));
    setStatusMsg(null);
  }

  async function saveEdit(id: string) {
    setBusy(true);
    setStatusMsg(null);
    try {
      const resp = await fetch(`/api/cue-rules/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: editLabel,
          phrases: editPhrases,
          action: editAction,
          description: editDescription,
          standaloneOnly: editStandalone,
        }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as { voiceCueRules: VoiceCueRule[] };
        onRulesChanged(json.voiceCueRules);
        setEditingId(null);
        setStatusMsg('Cue rule saved.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newLabel.trim() || !newPhrases.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const resp = await fetch('/api/cue-rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: newLabel,
          phrases: newPhrases,
          action: newAction,
          category: newCategory,
          description: newDescription,
          standaloneOnly: newStandalone,
        }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as { voiceCueRules: VoiceCueRule[] };
        onRulesChanged(json.voiceCueRules);
        setNewLabel('');
        setNewPhrases('');
        setNewDescription('');
        setNewStandalone(false);
        setShowAdd(false);
        setStatusMsg('Custom voice cue added.');
      } else {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        setStatusMsg(err.error || 'Could not add cue rule.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    setBusy(true);
    try {
      const resp = await fetch(`/api/cue-rules/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (resp.ok) {
        const json = (await resp.json()) as { voiceCueRules: VoiceCueRule[] };
        onRulesChanged(json.voiceCueRules);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleResetDefaults() {
    setBusy(true);
    setStatusMsg(null);
    try {
      const resp = await fetch('/api/cue-rules/reset', { method: 'POST' });
      if (resp.ok) {
        const json = (await resp.json()) as { voiceCueRules: VoiceCueRule[] };
        onRulesChanged(json.voiceCueRules);
        setEditingId(null);
        setStatusMsg('Restored default church & Bible voice cue samples.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="bg-[#12151D] border border-white/10 rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2">
            <Mic className="w-4 h-4 text-[#D4A853]" />
            Customizable Voice Cue Words &amp; Automatic Functions
          </h3>
          <p className="text-xs text-neutral-400 mt-1">
            Define spoken church and Bible cue words (e.g. &ldquo;next&rdquo;, &ldquo;next verse&rdquo;, &ldquo;go back&rdquo;, &ldquo;back to verse&rdquo;) and the exact action triggered. Ordinary sermon phrases like &ldquo;next Sunday&rdquo; or &ldquo;go back home&rdquo; are automatically ignored.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={() => setShowAdd((v) => !v)}
            className="px-3 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Cue Rule
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleResetDefaults}
            className="px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/15 text-xs text-neutral-200 inline-flex items-center gap-1"
            title="Restore default church & Bible cue word samples"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Samples
          </button>
        </div>
      </div>

      {/* Mode note + optional Assisted auto-step */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0B0D11] border border-white/10 rounded-md px-3 py-2 text-[11px]">
        <span className="text-neutral-300">
          In <strong className="text-[#D4A853]">Automatic</strong> mode, verse cues jump live immediately (also supports spoken numbers like &ldquo;back to verse five&rdquo; or &ldquo;verse 12&rdquo;).
        </span>
        <label className="inline-flex items-center gap-2 text-neutral-200 cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={autoStepNavInAssisted}
            onChange={(e) => void onToggleAutoStepAssisted(e.target.checked)}
            className="accent-[#D4A853]"
          />
          Auto-step live in Assisted mode too
        </label>
      </div>

      {showAdd && (
        <form
          onSubmit={handleCreate}
          className="bg-[#0B0D11] border border-[#D4A853]/35 rounded-md p-3.5 space-y-2.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Rule name (e.g. Pastor Next Verse)"
              className="bg-[#12151D] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
            />
            <select
              value={newAction}
              onChange={(e) => {
                const act = e.target.value as VoiceCueAction;
                setNewAction(act);
                const meta = ACTION_OPTIONS.find((a) => a.value === act);
                if (meta) setNewCategory(meta.category);
              }}
              className="bg-[#12151D] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
            >
              {ACTION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <input
            type="text"
            required
            value={newPhrases}
            onChange={(e) => setNewPhrases(e.target.value)}
            placeholder="Cue words separated by commas (e.g. move on, go forward, next line)"
            className="w-full bg-[#12151D] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
          />
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Plain-English description of what this cue does"
              className="flex-1 min-w-[200px] bg-[#12151D] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
            />
            <label className="inline-flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={newStandalone}
                onChange={(e) => setNewStandalone(e.target.checked)}
                className="accent-[#D4A853]"
              />
              Pause / standalone guard
            </label>
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-3 py-1 rounded text-xs text-neutral-400 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-3 py-1 rounded bg-[#D4A853] text-[#0B0D11] text-xs font-semibold"
            >
              Save Cue Rule
            </button>
          </div>
        </form>
      )}

      {/* Filter & Search */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilterCat(tab.key)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors ${
                filterCat === tab.key
                  ? 'bg-[#D4A853] text-[#0B0D11]'
                  : 'bg-[#0B0D11] text-neutral-400 hover:text-white border border-white/10'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter cue words…"
          className="bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1 text-xs text-white w-44"
        />
      </div>

      {statusMsg && <p className="text-[11px] text-[#D4A853]">{statusMsg}</p>}

      {/* Cue Rule List */}
      <div className="divide-y divide-white/8 max-h-[380px] overflow-y-auto pr-1">
        {filtered.map((rule) => {
          const isEditing = editingId === rule.id;
          return (
            <div key={rule.id} className="py-3 space-y-1.5">
              {isEditing ? (
                <div className="space-y-2 bg-[#0B0D11] border border-white/15 rounded p-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={editLabel}
                      onChange={(e) => setEditLabel(e.target.value)}
                      className="bg-[#12151D] border border-white/10 rounded px-2.5 py-1 text-xs text-white"
                    />
                    <select
                      value={editAction}
                      onChange={(e) => setEditAction(e.target.value as VoiceCueAction)}
                      className="bg-[#12151D] border border-white/10 rounded px-2.5 py-1 text-xs text-white"
                    >
                      {ACTION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    type="text"
                    value={editPhrases}
                    onChange={(e) => setEditPhrases(e.target.value)}
                    placeholder="Comma-separated trigger words"
                    className="w-full bg-[#12151D] border border-white/10 rounded px-2.5 py-1 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    placeholder="Description"
                    className="w-full bg-[#12151D] border border-white/10 rounded px-2.5 py-1 text-xs text-white"
                  />
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editStandalone}
                        onChange={(e) => setEditStandalone(e.target.checked)}
                        className="accent-[#D4A853]"
                      />
                      Pause / standalone guard
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-2 py-1 rounded text-[11px] text-neutral-400 hover:text-white inline-flex items-center gap-1"
                      >
                        <X className="w-3 h-3" /> Cancel
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void saveEdit(rule.id)}
                        className="px-2.5 py-1 rounded bg-[#D4A853] text-[#0B0D11] text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        <Check className="w-3 h-3" /> Save
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-xs font-semibold ${
                          rule.enabled ? 'text-white' : 'text-neutral-500 line-through'
                        }`}
                      >
                        {rule.label}
                      </span>
                      <span className="text-[10px] font-medium text-[#D4A853] bg-[#D4A853]/10 border border-[#D4A853]/25 px-1.5 py-0.5 rounded">
                        {getActionLabel(rule.action)}
                      </span>
                      {rule.standaloneOnly && (
                        <span className="text-[10px] text-neutral-400">Pause-guarded</span>
                      )}
                    </div>
                    <p className="text-[11px] text-neutral-400 leading-relaxed">
                      <span className="text-neutral-300 font-medium">Cue words: </span>
                      {rule.phrases.slice(0, 8).map((p) => `“${p}”`).join(', ')}
                      {rule.phrases.length > 8 ? ` +${rule.phrases.length - 8} more` : ''}
                    </p>
                    <p className="text-[11px] text-neutral-500">{rule.description}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      type="checkbox"
                      aria-label={`Enable ${rule.label}`}
                      checked={rule.enabled}
                      onChange={() => void handleToggleRule(rule)}
                      className="accent-[#D4A853] cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() => startEdit(rule)}
                      className="p-1 text-neutral-400 hover:text-white"
                      title="Edit cue words & function"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(rule.id)}
                      className="p-1 text-neutral-500 hover:text-red-400"
                      title="Delete cue rule"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {filtered.length === 0 && (
          <p className="py-4 text-xs text-neutral-500 text-center">No voice cue rules match your filter.</p>
        )}
      </div>
    </section>
  );
}
