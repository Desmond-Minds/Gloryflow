import { useEffect, useState } from 'react';
import { BookOpen, Music2, Plus, Search, Zap } from 'lucide-react';
import type { ProjectionSlide, SongRecord } from '../../shared/types.ts';

interface WorshipHymnalViewProps {
  songs: SongRecord[];
  totalSongCount: number;
  hymnalEditions: Array<{ name: string; count: number }>;
  activeSongId: string | null;
  activeSectionId: string | null;
  onProjectSlide: (slide: ProjectionSlide, target?: 'live' | 'preview') => Promise<void>;
  onCreateSong: (song: SongRecord) => Promise<void>;
}

export function WorshipHymnalView({
  songs,
  totalSongCount,
  hymnalEditions,
  activeSongId,
  activeSectionId,
  onProjectSlide,
  onCreateSong,
}: WorshipHymnalViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'hymn' | 'worship'>('all');
  const [editionFilter, setEditionFilter] = useState<string>('all');
  const [displayedSongs, setDisplayedSongs] = useState<SongRecord[]>(songs);
  const [totalMatched, setTotalMatched] = useState<number>(totalSongCount);
  const [isSearching, setIsSearching] = useState(false);
  const [pinnedSong, setPinnedSong] = useState<SongRecord | null>(songs[0] || null);

  // Live lyric alignment bench state
  const [sungLineInput, setSungLineInput] = useState('');
  const [alignResult, setAlignResult] = useState<{
    songTitle: string;
    sectionLabel: string;
    lineIndex: number;
    nextLineText: string | null;
    confidence: number;
    matchedTokens: string[];
  } | null>(null);

  // Add new song drawer
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newAuthor, setNewAuthor] = useState('');
  const [newCategory, setNewCategory] = useState<SongRecord['category']>('contemporary');
  const [newLanguage, setNewLanguage] = useState('English');
  const [newLyricsText, setNewLyricsText] = useState('');

  useEffect(() => {
    const q = search.trim();
    if (!q && categoryFilter === 'all' && editionFilter === 'all') {
      setDisplayedSongs(songs);
      setTotalMatched(totalSongCount);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          q,
          edition: editionFilter,
          category: categoryFilter,
          limit: '100',
        });
        const resp = await fetch(`/api/songs/search?${params.toString()}`);
        if (!resp.ok) return;
        const json = (await resp.json()) as {
          songs: SongRecord[];
          totalMatched: number;
        };
        if (!cancelled) {
          setDisplayedSongs(json.songs);
          setTotalMatched(json.totalMatched);
        }
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 110);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, categoryFilter, editionFilter, songs, totalSongCount]);

  const selectedSong = pinnedSong || displayedSongs[0] || songs[0];

  async function testLyricAlignment(e: React.FormEvent) {
    e.preventDefault();
    if (!sungLineInput.trim()) return;
    const resp = await fetch('/api/songs/align', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sungPhrase: sungLineInput, songId: activeSongId }),
    });
    const data = (await resp.json()) as {
      match: {
        song: SongRecord;
        section: SongRecord['sections'][0];
        lineIndex: number;
        nextLineText: string | null;
        confidence: number;
        matchedTokens: string[];
      } | null;
    };

    if (data.match) {
      setPinnedSong(data.match.song);
      setAlignResult({
        songTitle: data.match.song.title,
        sectionLabel: data.match.section.label,
        lineIndex: data.match.lineIndex,
        nextLineText: data.match.nextLineText,
        confidence: data.match.confidence,
        matchedTokens: data.match.matchedTokens,
      });
      await onProjectSlide(
        {
          id: `slide-align-${Date.now()}`,
          type: data.match.song.category === 'hymn' ? 'hymn' : 'lyric',
          title: data.match.song.title,
          body: data.match.section.lines.join('\n'),
          subtitle: `${data.match.section.label} · ${data.match.song.title}`,
          nextLinePreview: data.match.nextLineText || undefined,
          metadataLine: data.match.song.artistOrAuthor,
          themeId: data.match.song.category === 'hymn' ? 'theme-scripture' : 'theme-worship',
          verifiedSource: data.match.song.source,
          confidence: data.match.confidence,
          timestamp: new Date().toISOString(),
        },
        'live'
      );
    } else {
      setAlignResult(null);
    }
  }

  async function handleSaveNewSong(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim() || !newLyricsText.trim()) return;
    const blocks = newLyricsText
      .split(/\n\s*\n/)
      .map((b) => b.trim())
      .filter(Boolean);
    const sections = blocks.map((block, idx) => {
      const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const first = lines[0]?.toLowerCase() || '';
      const hasHeader = /^(verse|chorus|bridge|stanza|refrain|tag)/i.test(first);
      const label = hasHeader ? lines[0] : `Section ${idx + 1}`;
      const bodyLines = hasHeader ? lines.slice(1) : lines;
      return {
        id: `sec-${idx + 1}`,
        label,
        type: (label.toLowerCase().includes('chorus')
          ? 'chorus'
          : label.toLowerCase().includes('bridge')
          ? 'bridge'
          : label.toLowerCase().includes('refrain')
          ? 'refrain'
          : 'verse') as SongRecord['sections'][0]['type'],
        lines: bodyLines.length ? bodyLines : lines,
      };
    });

    const created: SongRecord = {
      id: `song-${Date.now()}`,
      title: newTitle.trim(),
      artistOrAuthor: newAuthor.trim() || 'Church Library',
      category: newCategory,
      language: newLanguage,
      openingLine: sections[0]?.lines[0] || '',
      copyright: 'Church Custom Collection',
      source: 'Local Church Songbook',
      defaultArrangement: sections.map((s) => s.id),
      sections,
    };

    await onCreateSong(created);
    setPinnedSong(created);
    setShowAddForm(false);
    setNewTitle('');
    setNewAuthor('');
    setNewLyricsText('');
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left Library List */}
      <div className="lg:col-span-4 bg-[#12151D] border border-white/10 rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">Songs & Hymnals</h2>
            <p className="text-[11px] text-neutral-400 font-mono-tabular">
              {totalSongCount.toLocaleString()} offline hymns & worship songs
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddForm(!showAddForm)}
            className="px-2.5 py-1 rounded bg-[#D4A853] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Song
          </button>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search 9,500+ hymns, SS&S #120, author, or lyric…"
            className="w-full bg-[#0B0D11] border border-white/10 rounded-md pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#D4A853]"
          />
        </div>

        <select
          aria-label="Filter by Hymnal Edition"
          value={editionFilter}
          onChange={(e) => setEditionFilter(e.target.value)}
          className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-neutral-200 focus:outline-none focus:border-[#D4A853]"
        >
          <option value="all">
            All Editions ({totalSongCount.toLocaleString()})
          </option>
          {hymnalEditions.map((ed) => (
            <option key={ed.name} value={ed.name}>
              {ed.name} ({ed.count.toLocaleString()})
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1 p-1 bg-[#0B0D11] rounded-md border border-white/5">
          {(
            [
              ['all', 'All'],
              ['worship', 'Worship & Praise'],
              ['hymn', 'Hymnals'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setCategoryFilter(val)}
              className={`flex-1 py-1 text-xs font-medium rounded transition-colors ${
                categoryFilter === val
                  ? 'bg-white/10 text-white'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between text-[11px] text-neutral-500">
          <span>
            {isSearching
              ? 'Searching offline library…'
              : `Showing ${displayedSongs.length} of ${totalMatched.toLocaleString()} matches`}
          </span>
        </div>

        <div className="divide-y divide-white/8 max-h-[500px] overflow-y-auto pr-1">
          {displayedSongs.length === 0 ? (
            <p className="text-xs text-neutral-500 py-8 text-center">
              No hymns or songs matched that search.
            </p>
          ) : (
            displayedSongs.map((s) => {
              const isSelected = selectedSong?.id === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setPinnedSong(s)}
                  className={`w-full text-left py-2.5 px-2.5 rounded transition-colors ${
                    isSelected ? 'bg-[#D4A853]/15' : 'hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white truncate">{s.title}</span>
                    {s.hymnNumber && (
                      <span className="text-[11px] font-mono-tabular text-[#D4A853] shrink-0">
                        #{s.hymnNumber}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                    {s.hymnalEdition || s.artistOrAuthor} · {s.language}
                  </p>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Song Inspector + Real-time Phonetic Alignment Bench */}
      <div className="lg:col-span-8 space-y-5">
        {showAddForm && (
          <form
            onSubmit={handleSaveNewSong}
            className="bg-[#12151D] border border-[#D4A853]/40 rounded-lg p-4 space-y-3"
          >
            <h3 className="text-sm font-semibold text-white">Add Verified Song / Hymn</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Song or Hymn Title"
                className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
              />
              <input
                type="text"
                value={newAuthor}
                onChange={(e) => setNewAuthor(e.target.value)}
                placeholder="Author / Artist / Hymnal Edition"
                className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
              />
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as SongRecord['category'])}
                className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
              >
                <option value="contemporary">Contemporary Worship</option>
                <option value="nigerian_praise">Nigerian Praise Chorus</option>
                <option value="african_worship">African Worship</option>
                <option value="hymn">Traditional Hymn</option>
              </select>
              <input
                type="text"
                value={newLanguage}
                onChange={(e) => setNewLanguage(e.target.value)}
                placeholder="Language (e.g. English, Yoruba, Igbo)"
                className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
              />
            </div>
            <textarea
              rows={5}
              required
              value={newLyricsText}
              onChange={(e) => setNewLyricsText(e.target.value)}
              placeholder={'Separate sections with a blank line. Example:\nVerse 1\nLine 1...\nLine 2...\n\nChorus\nLine 1...'}
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-3 py-2 text-xs text-white font-mono-tabular"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-3 py-1.5 rounded text-xs text-neutral-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded bg-[#D4A853] text-[#0B0D11] text-xs font-semibold"
              >
                Save to Library
              </button>
            </div>
          </form>
        )}

        {/* Real-Time Singing Phonetic Alignment Bench */}
        <section className="bg-[#12151D] border border-white/10 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2">
              <Zap className="w-4 h-4 text-[#D4A853]" />
              Real-Time Singing Lyric Alignment Engine
            </h3>
            <span className="text-[11px] text-neutral-400">
              Phonetic + Sliding-Window + Continuity Bias
            </span>
          </div>
          <form onSubmit={testLyricAlignment} className="flex gap-2">
            <input
              type="text"
              value={sungLineInput}
              onChange={(e) => setSungLineInput(e.target.value)}
              placeholder='Type partial sung lyric (e.g. "even when i dont see it youre working" or "then sings my soul")'
              className="flex-1 min-w-0 bg-[#0B0D11] border border-white/10 rounded-md px-3 py-2 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#D4A853]"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-md bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold whitespace-nowrap shrink-0"
            >
              Sync & Project
            </button>
          </form>

          {alignResult && (
            <div className="text-xs bg-[#0B0D11] border border-white/10 rounded p-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-semibold text-white">{alignResult.songTitle}</span>
                <span className="text-neutral-400">
                  {' '}
                  · {alignResult.sectionLabel} · Line {alignResult.lineIndex + 1}
                </span>
                {alignResult.nextLineText && (
                  <p className="text-[11px] text-[#D4A853] mt-0.5">
                    Predicted next line: {alignResult.nextLineText}
                  </p>
                )}
              </div>
              <span className="font-mono-tabular text-emerald-400">
                {Math.round(alignResult.confidence * 100)}% match
              </span>
            </div>
          )}
        </section>

        {/* Song / Hymnal Section Cards */}
        {selectedSong && (
          <section className="bg-[#12151D] border border-white/10 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/8 pb-3">
              <div>
                <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                  {selectedSong.category === 'hymn' ? (
                    <BookOpen className="w-4 h-4 text-[#D4A853]" />
                  ) : (
                    <Music2 className="w-4 h-4 text-[#D4A853]" />
                  )}
                  {selectedSong.title}
                </h2>
                <p className="text-xs text-neutral-400 mt-1">
                  {selectedSong.artistOrAuthor}
                  {selectedSong.hymnalEdition && ` · ${selectedSong.hymnalEdition}`}
                  {selectedSong.hymnNumber && ` #${selectedSong.hymnNumber}`}
                  {selectedSong.tune && ` · Tune: ${selectedSong.tune}`}
                  {selectedSong.meter && ` · Meter: ${selectedSong.meter}`}
                  {` · ${selectedSong.copyright}`}
                </p>
              </div>
              <span className="text-xs font-mono-tabular text-neutral-400">
                {selectedSong.sections.length} sections
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {selectedSong.sections.map((sec, idx) => {
                const isLive =
                  activeSongId === selectedSong.id && activeSectionId === sec.id;
                const nextLine = selectedSong.sections[idx + 1]?.lines[0] || undefined;

                return (
                  <div
                    key={sec.id}
                    className={`p-3.5 rounded-md border transition-colors flex flex-col justify-between gap-3 ${
                      isLive
                        ? 'bg-[#D4A853]/10 border-[#D4A853]/50'
                        : 'bg-[#0B0D11] border-white/10'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#D4A853]">{sec.label}</span>
                        {isLive && <span className="text-[11px] text-emerald-400">On Stage</span>}
                      </div>
                      <p className="text-xs text-neutral-200 whitespace-pre-line leading-relaxed">
                        {sec.lines.join('\n')}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-white/5">
                      <button
                        type="button"
                        onClick={() =>
                          onProjectSlide(
                            {
                              id: `slide-${selectedSong.id}-${sec.id}-${Date.now()}`,
                              type: selectedSong.category === 'hymn' ? 'hymn' : 'lyric',
                              title: selectedSong.title,
                              body: sec.lines.join('\n'),
                              subtitle: `${sec.label} · ${selectedSong.title}`,
                              nextLinePreview: nextLine,
                              metadataLine: selectedSong.hymnalEdition
                                ? `${selectedSong.hymnalEdition} #${selectedSong.hymnNumber}`
                                : selectedSong.artistOrAuthor,
                              themeId:
                                selectedSong.category === 'hymn'
                                  ? 'theme-scripture'
                                  : 'theme-worship',
                              verifiedSource: selectedSong.source,
                              timestamp: new Date().toISOString(),
                            },
                            'preview'
                          )
                        }
                        className="px-2.5 py-1 rounded text-xs bg-white/5 hover:bg-white/10 text-neutral-200"
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onProjectSlide(
                            {
                              id: `slide-${selectedSong.id}-${sec.id}-${Date.now()}`,
                              type: selectedSong.category === 'hymn' ? 'hymn' : 'lyric',
                              title: selectedSong.title,
                              body: sec.lines.join('\n'),
                              subtitle: `${sec.label} · ${selectedSong.title}`,
                              nextLinePreview: nextLine,
                              metadataLine: selectedSong.hymnalEdition
                                ? `${selectedSong.hymnalEdition} #${selectedSong.hymnNumber}`
                                : selectedSong.artistOrAuthor,
                              themeId:
                                selectedSong.category === 'hymn'
                                  ? 'theme-scripture'
                                  : 'theme-worship',
                              verifiedSource: selectedSong.source,
                              timestamp: new Date().toISOString(),
                            },
                            'live'
                          )
                        }
                        className="px-2.5 py-1 rounded text-xs bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] font-medium"
                      >
                        Go Live
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
