import { useEffect, useState } from 'react';
import { BookMarked, ChevronLeft, ChevronRight, Download, Search, Upload } from 'lucide-react';
import type {
  BibleTranslationCatalogItem,
  BibleVerseRecord,
  ProjectionSlide,
} from '../../shared/types.ts';

interface ScriptureViewProps {
  translations: string[];
  bibleCatalog: BibleTranslationCatalogItem[];
  books: string[];
  primaryTranslation?: string;
  dualTranslationEnabled: boolean;
  onToggleDualTranslation: () => Promise<void>;
  onProjectSlide: (slide: ProjectionSlide, target?: 'live' | 'preview') => Promise<void>;
  onRefreshState: () => Promise<void>;
}

export function ScriptureView({
  translations,
  bibleCatalog,
  books,
  primaryTranslation,
  dualTranslationEnabled,
  onToggleDualTranslation,
  onProjectSlide,
  onRefreshState,
}: ScriptureViewProps) {
  const [query, setQuery] = useState('John 3:16');
  const [translation, setTranslation] = useState(primaryTranslation || translations[0] || 'KJV');
  const [secondaryTranslation, setSecondaryTranslation] = useState('WEB');

  useEffect(() => {
    if (primaryTranslation && translations.includes(primaryTranslation)) {
      setTranslation(primaryTranslation);
    }
  }, [primaryTranslation, translations]);
  const [results, setResults] = useState<Array<BibleVerseRecord & { score: number }>>([]);
  const [showImport, setShowImport] = useState(false);
  const [showOfflinePacks, setShowOfflinePacks] = useState(false);
  const [downloadingCode, setDownloadingCode] = useState<string | null>(null);
  const [importFormat, setImportFormat] = useState<'json' | 'csv' | 'usfm' | 'osis'>('csv');
  const [importTransName, setImportTransName] = useState('NIV');
  const [importContent, setImportContent] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function searchBible(q = query, t = translation) {
    const resp = await fetch('/api/bible/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q, translation: t }),
    });
    const data = (await resp.json()) as { results: Array<BibleVerseRecord & { score: number }> };
    setResults(data.results || []);
  }

  async function downloadPack(code: string) {
    setDownloadingCode(code);
    setStatusMsg(null);
    try {
      const resp = await fetch('/api/bible/download-pack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ translationCode: code }),
      });
      const data = (await resp.json()) as {
        translation?: string;
        versesAdded?: number;
        totalCached?: number;
        error?: string;
      };
      if (!resp.ok) {
        setStatusMsg(data.error || 'Failed to cache offline Bible pack');
      } else {
        setStatusMsg(
          `Cached ${data.versesAdded ?? 0} new verses for ${data.translation} (${data.totalCached ?? 0} total offline verses ready).`
        );
        await onRefreshState();
      }
    } finally {
      setDownloadingCode(null);
    }
  }

  async function projectVerse(v: BibleVerseRecord, target: 'live' | 'preview') {
    let secondaryBody: string | undefined;
    let subtitle = `${v.book} ${v.chapter}:${v.verse} · ${v.translation}`;

    if (dualTranslationEnabled && secondaryTranslation !== v.translation) {
      const resp = await fetch('/api/bible/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: `${v.book} ${v.chapter}:${v.verse}`,
          translation: secondaryTranslation,
        }),
      });
      const data = (await resp.json()) as { results: BibleVerseRecord[] };
      if (data.results?.[0]) {
        secondaryBody = data.results[0].text;
        subtitle = `${v.book} ${v.chapter}:${v.verse} · ${v.translation} / ${secondaryTranslation}`;
      }
    }

    await onProjectSlide(
      {
        id: `slide-bib-${v.book}-${v.chapter}-${v.verse}-${Date.now()}`,
        type: 'scripture',
        title: `${v.book} ${v.chapter}:${v.verse}`,
        body: v.text,
        secondaryBody,
        subtitle,
        themeId: 'theme-scripture',
        verifiedSource: `Verified Bible Store (${v.translation})`,
        confidence: 1.0,
        timestamp: new Date().toISOString(),
      },
      target
    );
  }

  async function stepVerse(v: BibleVerseRecord, delta: number) {
    const nextVerseNum = Math.max(1, v.verse + delta);
    const q = `${v.book} ${v.chapter}:${nextVerseNum}`;
    setQuery(q);
    await searchBible(q, translation);
    const resp = await fetch('/api/bible/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q, translation }),
    });
    const data = (await resp.json()) as { results: BibleVerseRecord[] };
    if (data.results?.[0]) {
      await projectVerse(data.results[0], 'live');
    }
  }

  async function handleImport(e: React.FormEvent) {
    e.preventDefault();
    const resp = await fetch('/api/bible/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        format: importFormat,
        translationName: importTransName,
        content: importContent,
      }),
    });
    const data = (await resp.json()) as { importedCount?: number; error?: string };
    if (!resp.ok) {
      setStatusMsg(data.error || 'Import failed');
      return;
    }
    setStatusMsg(`Imported ${data.importedCount} verified verses into ${importTransName}.`);
    setShowImport(false);
    setImportContent('');
    await onRefreshState();
  }

  return (
    <div className="space-y-5">
      {/* Verified Scripture Search Bar */}
      <section className="bg-[#12151D] border border-white/10 rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white inline-flex items-center gap-2">
              <BookMarked className="w-4 h-4 text-[#D4A853]" />
              Verified Bible Intelligence Studio ({bibleCatalog.length || translations.length} Models)
            </h2>
            <p className="text-xs text-neutral-400 mt-0.5">
              All projected scripture text is retrieved verbatim from local offline caches or verified Bible files — never AI-synthesized.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggleDualTranslation}
              className={`px-3 py-1.5 rounded-md text-xs font-medium border whitespace-nowrap ${
                dualTranslationEnabled
                  ? 'bg-[#D4A853] text-[#0B0D11] border-[#D4A853]'
                  : 'bg-[#0B0D11] text-neutral-300 border-white/10'
              }`}
            >
              Parallel Translations: {dualTranslationEnabled ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={() => setShowOfflinePacks(!showOfflinePacks)}
              className="px-3 py-1.5 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-white inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#D4A853]" />
              Offline Bible Packs ({bibleCatalog.length})
            </button>
            <button
              type="button"
              onClick={() => setShowImport(!showImport)}
              className="px-3 py-1.5 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-white inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Import USFM / OSIS / CSV
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            searchBible();
          }}
          className="grid grid-cols-1 md:grid-cols-12 gap-2.5"
        >
          <div className="md:col-span-6 relative">
            <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Enter reference or spoken phrase (e.g. "Romans eight twenty-eight" or "we walk by faith")'
              className="w-full bg-[#0B0D11] border border-white/10 rounded-md pl-8 pr-3 py-2 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#D4A853]"
            />
          </div>
          <div className="md:col-span-2">
            <select
              value={translation}
              onChange={(e) => setTranslation(e.target.value)}
              className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-2 text-xs text-white"
            >
              {translations.map((t) => (
                <option key={t} value={t}>
                  Primary: {t}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <select
              value={secondaryTranslation}
              onChange={(e) => setSecondaryTranslation(e.target.value)}
              className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-2 text-xs text-white"
            >
              {translations.map((t) => (
                <option key={t} value={t}>
                  Parallel: {t}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full py-2 px-4 rounded-md bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold"
            >
              Search Scripture
            </button>
          </div>
        </form>

        {/* Quick Book Jump Chips */}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {books.slice(0, 14).map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => {
                const q = `${b} 1:1`;
                setQuery(q);
                searchBible(q, translation);
              }}
              className="px-2.5 py-1 rounded text-[11px] bg-[#0B0D11] hover:bg-white/10 text-neutral-300 border border-white/8"
            >
              {b}
            </button>
          ))}
        </div>

        {statusMsg && <p className="text-xs text-[#D4A853]">{statusMsg}</p>}
      </section>

      {showOfflinePacks && (
        <section className="bg-[#12151D] border border-[#D4A853]/40 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-white">
                24 Bible Translation Models & Offline Cache Packs
              </h3>
              <p className="text-xs text-neutral-400">
                Public-domain packs cache full core service chapters locally for zero-latency offline projection; licensed translations (NIV, ESV, NKJV, NLT, AMP, etc.) accept USFM/OSIS/CSV imports or fall back to KJV/WEB.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowOfflinePacks(false)}
              className="text-xs text-neutral-400 hover:text-white"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[320px] overflow-y-auto pr-1">
            {bibleCatalog.map((item) => (
              <div
                key={item.code}
                className="bg-[#0B0D11] border border-white/10 rounded-md p-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">
                    {item.code} · {item.language}
                  </p>
                  <p className="text-[11px] text-neutral-400 truncate">{item.name}</p>
                  <p className="text-[10px] font-mono-tabular text-[#D4A853]">
                    {item.cachedVerseCount} verses offline
                  </p>
                </div>
                {item.isPublicDomainAutoFetch ? (
                  <button
                    type="button"
                    disabled={downloadingCode === item.code}
                    onClick={() => downloadPack(item.code)}
                    className="px-2.5 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[11px] font-semibold shrink-0"
                  >
                    {downloadingCode === item.code ? 'Caching…' : 'Cache Pack'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setImportTransName(item.code);
                      setShowImport(true);
                    }}
                    className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 text-neutral-200 text-[11px] shrink-0"
                  >
                    Import
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {showImport && (
        <form
          onSubmit={handleImport}
          className="bg-[#12151D] border border-[#D4A853]/40 rounded-lg p-4 space-y-3"
        >
          <h3 className="text-sm font-semibold text-white">Import Licensed / Public-Domain Bible</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={importFormat}
              onChange={(e) => setImportFormat(e.target.value as 'json' | 'csv' | 'usfm' | 'osis')}
              className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
            >
              <option value="csv">CSV (Book,Chapter,Verse,Text)</option>
              <option value="usfm">USFM (\id, \c, \v)</option>
              <option value="osis">OSIS XML (&lt;verse osisID=...&gt;)</option>
              <option value="json">JSON Array</option>
            </select>
            <input
              type="text"
              value={importTransName}
              onChange={(e) => setImportTransName(e.target.value)}
              placeholder="Translation Code (e.g. NIV, ESV, NLT, AMP, Yoruba)"
              className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
            />
          </div>
          <textarea
            rows={4}
            required
            value={importContent}
            onChange={(e) => setImportContent(e.target.value)}
            placeholder='Paste USFM, OSIS XML, JSON, or CSV lines e.g.: John,3,16,"For God so loved the world..."'
            className="w-full bg-[#0B0D11] border border-white/10 rounded px-3 py-2 text-xs text-white font-mono-tabular"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="px-3 py-1.5 text-xs text-neutral-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded bg-[#D4A853] text-[#0B0D11] text-xs font-semibold"
            >
              Import Verses
            </button>
          </div>
        </form>
      )}

      {/* Search Results */}
      <section className="bg-[#12151D] border border-white/10 rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Verified Passage Matches</h3>
          <span className="text-xs font-mono-tabular text-neutral-400">
            {results.length} results
          </span>
        </div>

        {results.length === 0 ? (
          <p className="text-xs text-neutral-500 py-8 text-center">
            Search by spoken reference (e.g. “Psalms 23:1”) or phrase (“all things work together for good”) across {translations.slice(0, 12).join(', ')}, and more.
          </p>
        ) : (
          <div className="divide-y divide-white/8">
            {results.map((v) => (
              <div
                key={`${v.translation}-${v.book}-${v.chapter}-${v.verse}`}
                className="py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1 max-w-3xl">
                  <div className="flex items-center gap-2 text-xs text-neutral-400">
                    <span className="font-semibold text-[#D4A853]">
                      {v.book} {v.chapter}:{v.verse}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{v.translation}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">{Math.round(v.score * 100)}% match</span>
                  </div>
                  <p className="text-sm text-neutral-100 leading-relaxed">{v.text}</p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    aria-label="Previous verse"
                    onClick={() => stepVerse(v, -1)}
                    className="p-1.5 rounded bg-[#0B0D11] border border-white/10 text-neutral-300 hover:text-white"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next verse"
                    onClick={() => stepVerse(v, 1)}
                    className="p-1.5 rounded bg-[#0B0D11] border border-white/10 text-neutral-300 hover:text-white"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => projectVerse(v, 'preview')}
                    className="px-3 py-1.5 rounded text-xs bg-white/5 hover:bg-white/10 text-white border border-white/10"
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => projectVerse(v, 'live')}
                    className="px-3 py-1.5 rounded text-xs bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] font-semibold"
                  >
                    Go Live
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
