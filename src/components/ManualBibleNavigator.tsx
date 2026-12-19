import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  History,
  Radio,
  RotateCcw,
  Search,
} from 'lucide-react';
import type {
  BibleTranslationCatalogItem,
  ManualScriptureReference,
  ProjectionSlide,
  ServiceState,
} from '../../shared/types.ts';

interface ManualBibleNavigatorProps {
  serviceState: ServiceState;
  bibleBooks: string[];
  bibleTranslations: string[];
  bibleCatalog?: BibleTranslationCatalogItem[];
  pendingActions: Set<string>;
  compact?: boolean;
  onOpenFullScriptures?: () => void;
  onProjectManualPassage: (params: {
    book: string;
    chapter: number;
    verseStart: number;
    verseEnd: number;
    translation: string;
    target: 'preview' | 'live';
    pinManual?: boolean;
    optimisticSlide?: ProjectionSlide;
  }) => Promise<void>;
  onReturnManualRef: (
    target?: 'preview' | 'live',
    ref?: ManualScriptureReference,
    translation?: string
  ) => Promise<void>;
}

function formatManualLabel(ref: ManualScriptureReference): string {
  return ref.verseEnd > ref.verseStart
    ? `${ref.book} ${ref.chapter}:${ref.verseStart}–${ref.verseEnd}`
    : `${ref.book} ${ref.chapter}:${ref.verseStart}`;
}

const BOOK_ALIAS_MAP: Record<string, string> = {
  gen: 'Genesis', ge: 'Genesis', gn: 'Genesis',
  ex: 'Exodus', exo: 'Exodus', exod: 'Exodus',
  lev: 'Leviticus', le: 'Leviticus', lv: 'Leviticus',
  num: 'Numbers', nu: 'Numbers', nm: 'Numbers',
  deut: 'Deuteronomy', dt: 'Deuteronomy', deu: 'Deuteronomy',
  josh: 'Joshua', jos: 'Joshua',
  judg: 'Judges', jdg: 'Judges', jg: 'Judges',
  ru: 'Ruth', rth: 'Ruth',
  '1sam': '1 Samuel', '1sa': '1 Samuel', '1sm': '1 Samuel',
  '2sam': '2 Samuel', '2sa': '2 Samuel', '2sm': '2 Samuel',
  '1ki': '1 Kings', '1kgs': '1 Kings', '1kg': '1 Kings', '1k': '1 Kings',
  '2ki': '2 Kings', '2kgs': '2 Kings', '2kg': '2 Kings', '2k': '2 Kings',
  '1chr': '1 Chronicles', '1ch': '1 Chronicles', '1chron': '1 Chronicles',
  '2chr': '2 Chronicles', '2ch': '2 Chronicles', '2chron': '2 Chronicles',
  ezr: 'Ezra', neh: 'Nehemiah', ne: 'Nehemiah', est: 'Esther', esth: 'Esther',
  ps: 'Psalms', psa: 'Psalms', psm: 'Psalms', psalm: 'Psalms', psalms: 'Psalms',
  prov: 'Proverbs', pro: 'Proverbs', pr: 'Proverbs', prv: 'Proverbs',
  eccl: 'Ecclesiastes', ecc: 'Ecclesiastes', ec: 'Ecclesiastes',
  song: 'Song of Solomon', sos: 'Song of Solomon', sng: 'Song of Solomon',
  isa: 'Isaiah', is: 'Isaiah',
  jer: 'Jeremiah', je: 'Jeremiah',
  lam: 'Lamentations', la: 'Lamentations',
  ezek: 'Ezekiel', eze: 'Ezekiel', ezk: 'Ezekiel',
  dan: 'Daniel', da: 'Daniel', dn: 'Daniel',
  hos: 'Hosea', ho: 'Hosea', jl: 'Joel', am: 'Amos', ob: 'Obadiah', oba: 'Obadiah',
  jon: 'Jonah', mic: 'Micah', mi: 'Micah', nah: 'Nahum', na: 'Nahum',
  hab: 'Habakkuk', zeph: 'Zephaniah', zep: 'Zephaniah', hag: 'Haggai',
  zech: 'Zechariah', zec: 'Zechariah', mal: 'Malachi',
  matt: 'Matthew', mat: 'Matthew', mt: 'Matthew',
  mk: 'Mark', mrk: 'Mark', mr: 'Mark',
  lk: 'Luke', luk: 'Luke', lu: 'Luke',
  jn: 'John', jhn: 'John', joh: 'John',
  ac: 'Acts', act: 'Acts',
  rom: 'Romans', ro: 'Romans', rm: 'Romans',
  '1cor': '1 Corinthians', '1co': '1 Corinthians',
  '2cor': '2 Corinthians', '2co': '2 Corinthians',
  gal: 'Galatians', ga: 'Galatians',
  eph: 'Ephesians',
  phil: 'Philippians', php: 'Philippians', pp: 'Philippians',
  col: 'Colossians',
  '1thess': '1 Thessalonians', '1th': '1 Thessalonians', '1thes': '1 Thessalonians',
  '2thess': '2 Thessalonians', '2th': '2 Thessalonians', '2thes': '2 Thessalonians',
  '1tim': '1 Timothy', '1ti': '1 Timothy',
  '2tim': '2 Timothy', '2ti': '2 Timothy',
  tit: 'Titus', ti: 'Titus',
  phlm: 'Philemon', phm: 'Philemon',
  heb: 'Hebrews',
  jas: 'James', jam: 'James', jm: 'James',
  '1pet': '1 Peter', '1pe': '1 Peter', '1pt': '1 Peter',
  '2pet': '2 Peter', '2pe': '2 Peter', '2pt': '2 Peter',
  '1jn': '1 John', '1jo': '1 John', '1john': '1 John',
  '2jn': '2 John', '2jo': '2 John', '2john': '2 John',
  '3jn': '3 John', '3jo': '3 John', '3john': '3 John',
  jud: 'Jude',
  rev: 'Revelation', re: 'Revelation', rv: 'Revelation',
};

function parseQuickBibleRef(
  raw: string,
  bibleBooks: string[]
): { book: string; chapter: number; verseStart: number; verseEnd: number } | null {
  const clean = raw
    .trim()
    .replace(/\b(?:first|1st)\s+/i, '1 ')
    .replace(/\b(?:second|2nd)\s+/i, '2 ')
    .replace(/\b(?:third|3rd)\s+/i, '3 ')
    .replace(/\bchapter\s+/i, ' ')
    .replace(/\bverses?\s+/i, ':')
    .replace(/\s+/g, ' ');
  if (!clean) return null;

  const m = clean.match(
    /^([1-3]?\s*[a-zA-Z]+(?:\s+of\s+[a-zA-Z]+)?)\s+(\d{1,3})(?:(?:\s*[:.,]\s*|\s+)(\d{1,3})(?:\s*(?:-|–|to)\s*(\d{1,3}))?)?$/i
  );
  if (!m) return null;

  const rawBook = m[1].trim();
  const chapter = Math.max(1, Number(m[2]) || 1);
  const verseStart = Math.max(1, Number(m[3]) || 1);
  const verseEnd = Math.max(verseStart, Number(m[4]) || verseStart);

  const compactKey = rawBook.toLowerCase().replace(/[^a-z0-9]/g, '');
  let matchedBook = BOOK_ALIAS_MAP[compactKey];

  if (!matchedBook) {
    const lowerRaw = rawBook.toLowerCase();
    matchedBook =
      bibleBooks.find((b) => b.toLowerCase() === lowerRaw) ||
      bibleBooks.find((b) => b.toLowerCase().replace(/\s+/g, '') === compactKey) ||
      bibleBooks.find((b) => b.toLowerCase().startsWith(lowerRaw)) ||
      bibleBooks.find((b) => b.toLowerCase().replace(/\s+/g, '').startsWith(compactKey)) ||
      '';
  }

  if (!matchedBook) return null;
  // Normalize to the exact entry in bibleBooks if available (e.g. Psalm vs Psalms)
  const exactInList =
    bibleBooks.find((b) => b.toLowerCase() === matchedBook.toLowerCase()) ||
    bibleBooks.find((b) => b.toLowerCase().startsWith(matchedBook.toLowerCase().slice(0, 4))) ||
    matchedBook;

  return { book: exactInList, chapter, verseStart, verseEnd };
}

export function ManualBibleNavigator({
  serviceState,
  bibleBooks,
  bibleTranslations,
  bibleCatalog = [],
  pendingActions,
  compact = false,
  onOpenFullScriptures,
  onProjectManualPassage,
  onReturnManualRef,
}: ManualBibleNavigatorProps) {
  const initialRef = serviceState.manualScriptureRef;
  const [translation, setTranslation] = useState<string>(
    initialRef?.translation || serviceState.primaryTranslation || bibleTranslations[0] || 'KJV'
  );
  const prevPrimaryRef = useRef<string | undefined>(serviceState.primaryTranslation);

  useEffect(() => {
    const nextPrimary = serviceState.primaryTranslation;
    if (
      nextPrimary &&
      nextPrimary !== prevPrimaryRef.current &&
      bibleTranslations.some((t) => t.toLowerCase() === nextPrimary.toLowerCase())
    ) {
      const exact =
        bibleTranslations.find((t) => t.toLowerCase() === nextPrimary.toLowerCase()) || nextPrimary;
      setTranslation(exact);
    }
    prevPrimaryRef.current = nextPrimary;
  }, [serviceState.primaryTranslation, bibleTranslations]);

  useEffect(() => {
    if (
      bibleTranslations.length > 0 &&
      !bibleTranslations.some((t) => t.toLowerCase() === translation.toLowerCase())
    ) {
      setTranslation(bibleTranslations[0]);
    }
  }, [bibleTranslations, translation]);
  const [book, setBook] = useState<string>(initialRef?.book || bibleBooks[0] || 'Genesis');
  const [chapter, setChapter] = useState<number>(initialRef?.chapter || 1);
  const [verseStart, setVerseStart] = useState<number>(initialRef?.verseStart || 1);
  const [verseEnd, setVerseEnd] = useState<number>(initialRef?.verseEnd || initialRef?.verseStart || 1);
  const [quickInput, setQuickInput] = useState<string>('');

  const [chapterVerseCounts, setChapterVerseCounts] = useState<number[]>([31]);
  const [previewText, setPreviewText] = useState<string>('');
  const [previewLabel, setPreviewLabel] = useState<string>('');
  const [previewFallback, setPreviewFallback] = useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [justSent, setJustSent] = useState<'preview' | 'live' | 'return' | null>(null);

  const chapterCacheRef = useRef<Map<string, number[]>>(new Map());
  const lookupSeqRef = useRef(0);
  const justSentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flashSent = (kind: 'preview' | 'live' | 'return') => {
    setJustSent(kind);
    if (justSentTimerRef.current) clearTimeout(justSentTimerRef.current);
    justSentTimerRef.current = setTimeout(() => setJustSent(null), 1200);
  };

  useEffect(() => {
    return () => {
      if (justSentTimerRef.current) clearTimeout(justSentTimerRef.current);
    };
  }, []);

  // Clear cached chapter structures whenever installed offline Bibles are uploaded, replaced, or renamed
  const catalogSignature = bibleCatalog
    .map((c) => `${c.code}:${c.cachedVerseCount}`)
    .join('|');
  useEffect(() => {
    chapterCacheRef.current.clear();
  }, [catalogSignature, bibleTranslations.length]);

  const uploadedCatalog = bibleCatalog.filter((c) => c.isUserUploaded && c.cachedVerseCount > 0);
  const builtInCatalog = bibleCatalog.filter((c) => !c.isUserUploaded && c.cachedVerseCount > 0);
  const catalogCodeSet = new Set(
    [...uploadedCatalog, ...builtInCatalog].map((c) => c.code.toLowerCase())
  );
  const extraTranslations = bibleTranslations.filter(
    (t) => !catalogCodeSet.has(t.toLowerCase())
  );

  const renderTranslationOptions = () => {
    if (uploadedCatalog.length > 0 || builtInCatalog.length > 0) {
      return (
        <>
          {uploadedCatalog.length > 0 && (
            <optgroup label={`Uploaded Offline (${uploadedCatalog.length})`}>
              {uploadedCatalog.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}
                </option>
              ))}
            </optgroup>
          )}
          {builtInCatalog.length > 0 && (
            <optgroup label={`Built-in Offline (${builtInCatalog.length})`}>
              {builtInCatalog.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}
                </option>
              ))}
            </optgroup>
          )}
          {extraTranslations.length > 0 && (
            <optgroup label="Imported Offline">
              {extraTranslations.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </optgroup>
          )}
        </>
      );
    }
    return bibleTranslations.map((t) => (
      <option key={t} value={t}>
        {t}
      </option>
    ));
  };

  // Load exact chapter/verse counts whenever Book or Translation changes (cached in memory for <1ms switches)
  useEffect(() => {
    let cancelled = false;
    const cacheKey = `${translation.toUpperCase()}|${book}`;
    const cached = chapterCacheRef.current.get(cacheKey);
    if (cached && cached.length > 0) {
      setChapterVerseCounts(cached);
      setChapter((prev) => (prev > cached.length ? 1 : prev));
      return;
    }

    void fetch(
      `/api/bible/chapters?book=${encodeURIComponent(book)}&translation=${encodeURIComponent(translation)}`
    )
      .then(async (resp) => {
        if (!resp.ok || cancelled) return;
        const json = (await resp.json()) as { chapters?: number[] };
        if (!cancelled && Array.isArray(json.chapters) && json.chapters.length > 0) {
          chapterCacheRef.current.set(cacheKey, json.chapters);
          setChapterVerseCounts(json.chapters);
          setChapter((prev) => (prev > json.chapters!.length ? 1 : Math.max(1, prev)));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [book, translation]);

  const maxChapter = Math.max(1, chapterVerseCounts.length);
  const maxVerse = Math.max(1, chapterVerseCounts[Math.min(chapter, maxChapter) - 1] || 31);

  // Keep verseStart and verseEnd strictly valid when changing chapter/book
  useEffect(() => {
    if (verseStart > maxVerse) {
      setVerseStart(1);
      setVerseEnd(1);
    } else if (verseEnd < verseStart) {
      setVerseEnd(verseStart);
    } else if (verseEnd > maxVerse) {
      setVerseEnd(maxVerse);
    }
  }, [maxVerse, verseStart, verseEnd]);

  // Fetch live passage text inside the navigator without touching Preview/Live stage
  const fetchPreview = useCallback(
    async (b: string, c: number, vs: number, ve: number, tr: string) => {
      const seq = ++lookupSeqRef.current;
      setIsLoadingPreview(true);
      setLocalError(null);
      try {
        const resp = await fetch('/api/bible/passage', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            book: b,
            chapter: c,
            verseStart: vs,
            verseEnd: ve,
            translation: tr,
            target: 'lookup',
            pinManual: false,
          }),
        });
        const json = (await resp.json()) as {
          error?: string;
          passage?: {
            referenceLabel: string;
            combinedText: string;
            translation: string;
            fallbackFrom?: string;
          };
        };
        if (seq !== lookupSeqRef.current) return;
        if (!resp.ok || !json.passage) {
          setLocalError(json.error || `Passage not found in ${tr}.`);
          return;
        }
        setPreviewLabel(`${json.passage.referenceLabel} (${json.passage.translation})`);
        setPreviewText(json.passage.combinedText);
        setPreviewFallback(
          json.passage.fallbackFrom
            ? `Showing ${json.passage.translation} fallback for ${json.passage.fallbackFrom}`
            : null
        );
      } catch {
        if (seq === lookupSeqRef.current) {
          setLocalError('Could not load passage preview.');
        }
      } finally {
        if (seq === lookupSeqRef.current) {
          setIsLoadingPreview(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const safeC = Math.min(Math.max(1, chapter), maxChapter);
    const safeVs = Math.min(Math.max(1, verseStart), maxVerse);
    const safeVe = Math.min(Math.max(safeVs, verseEnd), Math.min(maxVerse, safeVs + 11));
    void fetchPreview(book, safeC, safeVs, safeVe, translation);
  }, [book, chapter, verseStart, verseEnd, translation, maxChapter, maxVerse, fetchPreview]);

  const handleStep = async (delta: -1 | 1, sendLive: boolean) => {
    const span = Math.max(0, verseEnd - verseStart);
    let nextBook = book;
    let nextChapter = chapter;
    let nextStart = verseStart + delta;
    let nextEnd = nextStart + span;

    if (nextStart > maxVerse) {
      if (nextChapter < maxChapter) {
        nextChapter += 1;
        nextStart = 1;
        nextEnd = 1;
      } else {
        const bIdx = bibleBooks.indexOf(book);
        if (bIdx >= 0 && bIdx < bibleBooks.length - 1) {
          nextBook = bibleBooks[bIdx + 1];
          nextChapter = 1;
          nextStart = 1;
          nextEnd = 1;
        } else {
          return;
        }
      }
    } else if (nextStart < 1) {
      if (nextChapter > 1) {
        nextChapter -= 1;
        const prevMaxV = chapterVerseCounts[nextChapter - 1] || 1;
        nextStart = prevMaxV;
        nextEnd = prevMaxV;
      } else {
        return;
      }
    } else {
      nextEnd = Math.min(maxVerse, Math.max(nextStart, nextEnd));
    }

    setBook(nextBook);
    setChapter(nextChapter);
    setVerseStart(nextStart);
    setVerseEnd(nextEnd);

    if (sendLive) {
      await onProjectManualPassage({
        book: nextBook,
        chapter: nextChapter,
        verseStart: nextStart,
        verseEnd: nextEnd,
        translation,
        target: 'live',
        pinManual: true,
      });
      flashSent('live');
    }
  };

  const applySavedRef = (ref: ManualScriptureReference) => {
    setBook(ref.book);
    setChapter(ref.chapter);
    setVerseStart(ref.verseStart);
    setVerseEnd(ref.verseEnd);
    setTranslation(ref.translation);
  };

  const handleQuickRefSubmit = (e: React.FormEvent, target: 'live' | 'preview' = 'live') => {
    e.preventDefault();
    const parsed = parseQuickBibleRef(quickInput, bibleBooks);
    if (!parsed) {
      setLocalError('Enter a reference like "John 3:16", "Ps 23:1-3", or "1 Cor 13:4".');
      return;
    }
    setLocalError(null);
    setBook(parsed.book);
    setChapter(parsed.chapter);
    setVerseStart(parsed.verseStart);
    setVerseEnd(parsed.verseEnd);
    setQuickInput('');
    flashSent(target);
    void onProjectManualPassage({
      book: parsed.book,
      chapter: parsed.chapter,
      verseStart: parsed.verseStart,
      verseEnd: parsed.verseEnd,
      translation,
      target,
      pinManual: true,
    });
  };

  const manualRef = serviceState.manualScriptureRef;
  const recentRefs = (serviceState.recentManualScriptures || []).slice(0, compact ? 4 : 8);
  const isSendingLive = pendingActions.has('manual:live');
  const isSendingPreview = pendingActions.has('manual:preview');
  const isReturning = pendingActions.has('manual:return');

  const sendCurrentSelection = (target: 'preview' | 'live') => {
    const refLabel =
      verseEnd > verseStart
        ? `${book} ${chapter}:${verseStart}–${verseEnd}`
        : `${book} ${chapter}:${verseStart}`;
    const optimisticSlide: ProjectionSlide | undefined = previewText
      ? {
          id: `slide-man-${book}-${chapter}-${verseStart}-${verseEnd}-${Date.now()}`,
          type: 'scripture',
          title: refLabel,
          body: previewText,
          subtitle: `${refLabel} · ${translation}`,
          themeId: 'theme-scripture',
          verifiedSource: `Manual Bible Selection (${translation})`,
          confidence: 1,
          similarityScore: 1,
          scriptureMatchKind: 'manual',
          timestamp: new Date().toISOString(),
        }
      : undefined;
    flashSent(target);
    void onProjectManualPassage({
      book,
      chapter,
      verseStart,
      verseEnd,
      translation,
      target,
      pinManual: true,
      optimisticSlide,
    });
  };

  if (compact) {
    return (
      <div className="bg-[#0B0D11] border border-[#D4A853]/30 rounded-md p-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <BookOpen className="w-3.5 h-3.5 text-[#D4A853] shrink-0" />
            <span className="text-[11px] font-semibold text-[#D4A853] whitespace-nowrap">
              Bible Picker
            </span>
            {manualRef && (
              <span className="text-[10px] text-neutral-400 truncate">
                · Pinned: <strong className="text-neutral-200">{formatManualLabel(manualRef)}</strong>
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {manualRef && (
              <button
                type="button"
                onClick={async () => {
                  applySavedRef(manualRef);
                  await onReturnManualRef('live', manualRef, manualRef.translation);
                  flashSent('return');
                }}
                className="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-[10px] font-semibold inline-flex items-center gap-1 active:scale-95 transition-transform"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                {isReturning ? 'Returning…' : justSent === 'return' ? 'Returned ✓' : 'Return'}
              </button>
            )}
            {onOpenFullScriptures && (
              <button
                type="button"
                onClick={onOpenFullScriptures}
                className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-neutral-300"
              >
                Full Search
              </button>
            )}
          </div>
        </div>

        {/* Fast Type-to-Live Reference Input */}
        <form onSubmit={(e) => handleQuickRefSubmit(e, 'live')} className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3 h-3 text-neutral-500 absolute left-2 top-2" />
            <input
              type="text"
              value={quickInput}
              onChange={(e) => setQuickInput(e.target.value)}
              placeholder='Type ref e.g. "John 3:16" or "Ps 23:1-3" & press Enter…'
              className="w-full bg-[#12151D] border border-white/15 rounded pl-7 pr-2 py-1 text-[11px] text-white placeholder:text-neutral-500 focus:border-[#D4A853] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="px-2.5 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[10px] font-bold whitespace-nowrap active:scale-95 transition-transform"
          >
            Jump Live
          </button>
        </form>

        {/* Compact Interconnected Dropdown Selector: Trans | Book | Ch | From | To */}
        <div className="grid grid-cols-12 gap-1.5 items-center">
          <select
            aria-label="Quick Bible Translation"
            value={translation}
            onChange={(e) => setTranslation(e.target.value)}
            className="col-span-2 bg-[#12151D] border border-white/15 rounded px-1.5 py-1 text-[11px] text-[#D4A853] font-semibold focus:border-[#D4A853] focus:outline-none"
          >
            {renderTranslationOptions()}
          </select>

          <select
            aria-label="Quick Bible Book"
            value={book}
            onChange={(e) => {
              setBook(e.target.value);
              setChapter(1);
              setVerseStart(1);
              setVerseEnd(1);
            }}
            className="col-span-4 bg-[#12151D] border border-white/15 rounded px-1.5 py-1 text-[11px] text-white focus:border-[#D4A853] focus:outline-none"
          >
            {bibleBooks.map((bk) => (
              <option key={bk} value={bk}>
                {bk}
              </option>
            ))}
          </select>

          <select
            aria-label="Quick Bible Chapter"
            value={Math.min(chapter, maxChapter)}
            onChange={(e) => {
              setChapter(Number(e.target.value));
              setVerseStart(1);
              setVerseEnd(1);
            }}
            className="col-span-2 bg-[#12151D] border border-white/15 rounded px-1.5 py-1 text-[11px] text-white font-mono-tabular focus:border-[#D4A853] focus:outline-none"
          >
            {Array.from({ length: maxChapter }, (_, idx) => idx + 1).map((c) => (
              <option key={c} value={c}>
                Ch {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Quick Bible From Verse"
            value={Math.min(verseStart, maxVerse)}
            onChange={(e) => {
              const v = Number(e.target.value);
              setVerseStart(v);
              if (verseEnd < v) setVerseEnd(v);
            }}
            className="col-span-2 bg-[#12151D] border border-white/15 rounded px-1.5 py-1 text-[11px] text-white font-mono-tabular focus:border-[#D4A853] focus:outline-none"
          >
            {Array.from({ length: maxVerse }, (_, idx) => idx + 1).map((v) => (
              <option key={v} value={v}>
                v.{v}
              </option>
            ))}
          </select>

          <select
            aria-label="Quick Bible To Verse"
            value={Math.min(Math.max(verseStart, verseEnd), maxVerse)}
            onChange={(e) => setVerseEnd(Number(e.target.value))}
            className="col-span-2 bg-[#12151D] border border-white/15 rounded px-1.5 py-1 text-[11px] text-white font-mono-tabular focus:border-[#D4A853] focus:outline-none"
          >
            {Array.from(
              { length: Math.min(12, maxVerse - Math.min(verseStart, maxVerse) + 1) },
              (_, idx) => Math.min(verseStart, maxVerse) + idx
            ).map((v) => (
              <option key={v} value={v}>
                {v === verseStart ? `–${v}` : `to ${v}`}
              </option>
            ))}
          </select>
        </div>

        {/* Instant Preview Snippet + Fast Preview / Go Live Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#12151D] border border-white/10 rounded px-2 py-1.5">
          <div className="min-w-0 flex-1">
            {localError ? (
              <p className="text-[10px] text-red-300 truncate">{localError}</p>
            ) : (
              <p
                className={`text-[11px] truncate ${isLoadingPreview ? 'text-neutral-500' : 'text-neutral-200'}`}
                title={previewText}
              >
                <strong className="text-[#D4A853] mr-1.5">
                  {previewLabel || `${book} ${chapter}:${verseEnd > verseStart ? `${verseStart}–${verseEnd}` : verseStart}`}
                </strong>
                {previewText || (isLoadingPreview ? 'Loading…' : '')}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => sendCurrentSelection('preview')}
              className="px-2 py-1 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-[10px] font-medium text-white inline-flex items-center gap-1 active:scale-95 transition-transform"
            >
              <Eye className="w-2.5 h-2.5" />
              {justSent === 'preview' ? 'Previewed ✓' : isSendingPreview ? 'Sync…' : 'Preview'}
            </button>
            <button
              type="button"
              onClick={() => sendCurrentSelection('live')}
              className="px-2.5 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[10px] font-bold inline-flex items-center gap-1 active:scale-95 transition-transform"
            >
              <Radio className="w-2.5 h-2.5" />
              {justSent === 'live' ? 'Live ✓' : isSendingLive ? 'Sync…' : 'Go Live'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#0B0D11] border border-[#D4A853]/30 rounded-md p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <BookOpen className="w-3.5 h-3.5 text-[#D4A853]" />
          <span className="text-xs font-semibold text-[#D4A853]">
            Manual Bible Selector
          </span>
          <span className="text-[10px] text-neutral-400">
            Always active — independent of Auto Mode &amp; paraphrases
          </span>
        </div>

        {manualRef && (
          <div className="flex items-center gap-1.5 text-[11px]">
            <Bookmark className="w-3 h-3 text-emerald-400" />
            <span className="text-neutral-300">
              Pinned:{' '}
              <strong className="text-white">{formatManualLabel(manualRef)}</strong>{' '}
              <span className="text-neutral-400">({manualRef.translation})</span>
            </span>
            <button
              type="button"
              onClick={async () => {
                applySavedRef(manualRef);
                await onReturnManualRef('live', manualRef, manualRef.translation);
                flashSent('return');
              }}
              className="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-[10px] font-semibold inline-flex items-center gap-1"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              {isReturning ? 'Returning…' : justSent === 'return' ? 'Returned ✓' : 'Return Live'}
            </button>
          </div>
        )}
      </div>

      {/* Fast Type-to-Live Reference Input */}
      <form onSubmit={(e) => handleQuickRefSubmit(e, 'live')} className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-2.5 top-2" />
          <input
            type="text"
            value={quickInput}
            onChange={(e) => setQuickInput(e.target.value)}
            placeholder='Quick jump: type "John 3:16", "Ps 23:1-3", or "1 Cor 13:4" and press Enter…'
            className="w-full bg-[#12151D] border border-white/15 rounded pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:border-[#D4A853] focus:outline-none"
          />
        </div>
        <button
          type="submit"
          className="px-3 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-bold whitespace-nowrap active:scale-95 transition-transform"
        >
          Jump Live
        </button>
      </form>

      {/* Interconnected Translation → Book → Chapter → From Verse → To Verse */}
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
        <div>
          <label className="block text-[10px] text-neutral-400 mb-1">Translation</label>
          <select
            value={translation}
            onChange={(e) => setTranslation(e.target.value)}
            className="w-full bg-[#12151D] border border-white/15 rounded px-2 py-1.5 text-xs text-white focus:border-[#D4A853] focus:outline-none"
          >
            {renderTranslationOptions()}
          </select>
        </div>

        <div className="col-span-1 sm:col-span-2">
          <label className="block text-[10px] text-neutral-400 mb-1">Book (Genesis–Revelation)</label>
          <select
            value={book}
            onChange={(e) => {
              setBook(e.target.value);
              setChapter(1);
              setVerseStart(1);
              setVerseEnd(1);
            }}
            className="w-full bg-[#12151D] border border-white/15 rounded px-2 py-1.5 text-xs text-white focus:border-[#D4A853] focus:outline-none"
          >
            {bibleBooks.map((bk) => (
              <option key={bk} value={bk}>
                {bk}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] text-neutral-400 mb-1">
            Chapter <span className="text-neutral-500">({maxChapter})</span>
          </label>
          <select
            value={Math.min(chapter, maxChapter)}
            onChange={(e) => {
              setChapter(Number(e.target.value));
              setVerseStart(1);
              setVerseEnd(1);
            }}
            className="w-full bg-[#12151D] border border-white/15 rounded px-2 py-1.5 text-xs text-white font-mono-tabular focus:border-[#D4A853] focus:outline-none"
          >
            {Array.from({ length: maxChapter }, (_, idx) => idx + 1).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] text-neutral-400 mb-1">
            From v. <span className="text-neutral-500">({maxVerse})</span>
          </label>
          <select
            value={Math.min(verseStart, maxVerse)}
            onChange={(e) => {
              const v = Number(e.target.value);
              setVerseStart(v);
              if (verseEnd < v) setVerseEnd(v);
            }}
            className="w-full bg-[#12151D] border border-white/15 rounded px-2 py-1.5 text-xs text-white font-mono-tabular focus:border-[#D4A853] focus:outline-none"
          >
            {Array.from({ length: maxVerse }, (_, idx) => idx + 1).map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] text-neutral-400 mb-1">To v. (Range)</label>
          <select
            value={Math.min(Math.max(verseStart, verseEnd), maxVerse)}
            onChange={(e) => setVerseEnd(Number(e.target.value))}
            className="w-full bg-[#12151D] border border-white/15 rounded px-2 py-1.5 text-xs text-white font-mono-tabular focus:border-[#D4A853] focus:outline-none"
          >
            {Array.from(
              { length: Math.min(12, maxVerse - Math.min(verseStart, maxVerse) + 1) },
              (_, idx) => Math.min(verseStart, maxVerse) + idx
            ).map((v) => (
              <option key={v} value={v}>
                {v === verseStart ? `${v} (single)` : v}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Instant Passage Preview & Action Controls */}
      <div className="bg-[#12151D] border border-white/10 rounded p-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-bold text-[#D4A853]">
              {previewLabel || `${book} ${chapter}:${verseEnd > verseStart ? `${verseStart}–${verseEnd}` : verseStart} (${translation})`}
            </span>
            {previewFallback && (
              <span className="text-[10px] text-amber-300/90 truncate">{previewFallback}</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleStep(-1, true)}
              title="Previous verse (Live)"
              className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-neutral-200 inline-flex items-center gap-0.5 active:scale-95 transition-transform"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <button
              type="button"
              onClick={() => void handleStep(1, true)}
              title="Next verse (Live)"
              className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-neutral-200 inline-flex items-center gap-0.5 active:scale-95 transition-transform"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                const refLabel =
                  verseEnd > verseStart
                    ? `${book} ${chapter}:${verseStart}–${verseEnd}`
                    : `${book} ${chapter}:${verseStart}`;
                const optimisticSlide: ProjectionSlide | undefined = previewText
                  ? {
                      id: `slide-man-${book}-${chapter}-${verseStart}-${verseEnd}-${Date.now()}`,
                      type: 'scripture',
                      title: refLabel,
                      body: previewText,
                      subtitle: `${refLabel} · ${translation}`,
                      themeId: 'theme-scripture',
                      verifiedSource: `Manual Bible Selection (${translation})`,
                      confidence: 1,
                      similarityScore: 1,
                      scriptureMatchKind: 'manual',
                      timestamp: new Date().toISOString(),
                    }
                  : undefined;
                flashSent('preview');
                void onProjectManualPassage({
                  book,
                  chapter,
                  verseStart,
                  verseEnd,
                  translation,
                  target: 'preview',
                  pinManual: true,
                  optimisticSlide,
                });
              }}
              className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-medium text-white inline-flex items-center gap-1 active:scale-95 transition-transform"
            >
              <Eye className="w-3 h-3" />
              {justSent === 'preview' ? 'Previewed ✓' : isSendingPreview ? 'Syncing…' : 'Preview'}
            </button>
            <button
              type="button"
              onClick={() => {
                const refLabel =
                  verseEnd > verseStart
                    ? `${book} ${chapter}:${verseStart}–${verseEnd}`
                    : `${book} ${chapter}:${verseStart}`;
                const optimisticSlide: ProjectionSlide | undefined = previewText
                  ? {
                      id: `slide-man-${book}-${chapter}-${verseStart}-${verseEnd}-${Date.now()}`,
                      type: 'scripture',
                      title: refLabel,
                      body: previewText,
                      subtitle: `${refLabel} · ${translation}`,
                      themeId: 'theme-scripture',
                      verifiedSource: `Manual Bible Selection (${translation})`,
                      confidence: 1,
                      similarityScore: 1,
                      scriptureMatchKind: 'manual',
                      timestamp: new Date().toISOString(),
                    }
                  : undefined;
                flashSent('live');
                void onProjectManualPassage({
                  book,
                  chapter,
                  verseStart,
                  verseEnd,
                  translation,
                  target: 'live',
                  pinManual: true,
                  optimisticSlide,
                });
              }}
              className="px-3 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[11px] font-bold inline-flex items-center gap-1 active:scale-95 transition-transform"
            >
              <Radio className="w-3 h-3" />
              {justSent === 'live' ? 'Live ✓' : isSendingLive ? 'Syncing…' : 'Go Live'}
            </button>
          </div>
        </div>

        {localError ? (
          <p className="text-[11px] text-red-300">{localError}</p>
        ) : (
          <p className={`text-xs leading-relaxed ${isLoadingPreview ? 'text-neutral-500' : 'text-neutral-200'}`}>
            {previewText || (isLoadingPreview ? 'Loading passage…' : 'Select a book, chapter, and verse above.')}
          </p>
        )}
      </div>

      {/* Recent Manual Passages (1-Click Return) */}
      {recentRefs.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-[10px] text-neutral-400 inline-flex items-center gap-1 mr-1">
            <History className="w-3 h-3" />
            Recent:
          </span>
          {recentRefs.map((ref) => {
            const label = formatManualLabel(ref);
            const isPinned =
              manualRef &&
              manualRef.book === ref.book &&
              manualRef.chapter === ref.chapter &&
              manualRef.verseStart === ref.verseStart &&
              manualRef.verseEnd === ref.verseEnd;
            return (
              <button
                key={`${ref.book}-${ref.chapter}-${ref.verseStart}-${ref.verseEnd}`}
                type="button"
                onClick={() => {
                  applySavedRef(ref);
                  void onReturnManualRef('live', ref, ref.translation);
                }}
                title={`Click to send ${label} (${ref.translation}) straight to Live`}
                className={`px-2 py-0.5 rounded text-[11px] border transition-colors active:scale-95 ${
                  isPinned
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200 font-semibold'
                    : 'bg-[#12151D] hover:bg-white/10 border-white/10 text-neutral-300'
                }`}
              >
                {label} <span className="text-[10px] text-neutral-400">{ref.translation}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
