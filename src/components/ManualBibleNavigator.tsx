import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  History,
  Loader2,
  Radio,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  BibleTranslationCatalogItem,
  BibleVerseRecord,
  ManualScriptureReference,
  ProjectionSlide,
  ServiceState,
} from '../../shared/types.ts';
import {
  CANONICAL_BOOK_CHAPTER_VERSES,
  extractLiveScriptureRef,
  parseFlexibleBibleReference,
  type ParsedBibleCandidate,
} from '../../shared/bibleReferenceParser.ts';

interface ManualBibleNavigatorProps {
  serviceState: ServiceState;
  bibleBooks: string[];
  bibleTranslations: string[];
  bibleCatalog?: BibleTranslationCatalogItem[];
  pendingActions: Set<string>;
  compact?: boolean;
  embeddedInTile?: boolean;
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

function getFallbackChapterCounts(book: string): number[] {
  const exact = CANONICAL_BOOK_CHAPTER_VERSES[book];
  if (exact && exact.length > 0) return exact;
  const matched = Object.entries(CANONICAL_BOOK_CHAPTER_VERSES).find(
    ([k]) => k.toLowerCase() === book.toLowerCase()
  );
  return matched?.[1] || [31];
}

export function ManualBibleNavigator({
  serviceState,
  bibleBooks,
  bibleTranslations,
  bibleCatalog = [],
  pendingActions,
  compact = false,
  embeddedInTile = false,
  onOpenFullScriptures,
  onProjectManualPassage,
  onReturnManualRef,
}: ManualBibleNavigatorProps) {
  const initialLiveRef = extractLiveScriptureRef(
    serviceState.liveSlide,
    serviceState.primaryTranslation || bibleTranslations[0] || 'KJV',
    bibleBooks,
    bibleTranslations
  );
  const initialRef = initialLiveRef || serviceState.manualScriptureRef;

  const [translation, setTranslation] = useState<string>(
    initialRef?.translation || serviceState.primaryTranslation || bibleTranslations[0] || 'KJV'
  );
  const [book, setBook] = useState<string>(initialRef?.book || bibleBooks[0] || 'Genesis');
  const [chapter, setChapter] = useState<number>(initialRef?.chapter || 1);
  const [verseStart, setVerseStart] = useState<number>(initialRef?.verseStart || 1);
  const [verseEnd, setVerseEnd] = useState<number>(
    initialRef?.verseEnd || initialRef?.verseStart || 1
  );
  const [chapterInput, setChapterInput] = useState<string>(String(initialRef?.chapter || 1));
  const [verseStartInput, setVerseStartInput] = useState<string>(String(initialRef?.verseStart || 1));
  const [verseEndInput, setVerseEndInput] = useState<string>(
    String(initialRef?.verseEnd || initialRef?.verseStart || 1)
  );
  const [quickInput, setQuickInput] = useState<string>('');
  const [disambiguationChoices, setDisambiguationChoices] = useState<ParsedBibleCandidate[]>([]);
  const [normalizedHint, setNormalizedHint] = useState<string | null>(null);
  const [syncedFromLiveBadge, setSyncedFromLiveBadge] = useState(false);

  const [phraseResults, setPhraseResults] = useState<Array<BibleVerseRecord & { score?: number }>>([]);
  const [isSearchingPhrase, setIsSearchingPhrase] = useState(false);
  const [phraseSearchedQuery, setPhraseSearchedQuery] = useState<string | null>(null);
  const phraseSearchSeqRef = useRef(0);

  const [chapterVerseCounts, setChapterVerseCounts] = useState<number[]>(() =>
    getFallbackChapterCounts(initialRef?.book || bibleBooks[0] || 'Genesis')
  );
  const countsBookKeyRef = useRef<string>(
    `${(initialRef?.translation || serviceState.primaryTranslation || 'KJV').toUpperCase()}|${initialRef?.book || bibleBooks[0] || 'Genesis'}`
  );
  const [previewText, setPreviewText] = useState<string>('');
  const [previewLabel, setPreviewLabel] = useState<string>('');
  const [previewFallback, setPreviewFallback] = useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [justSent, setJustSent] = useState<'preview' | 'live' | 'return' | null>(null);

  const chapterCacheRef = useRef<Map<string, number[]>>(new Map());
  const lookupSeqRef = useRef(0);
  const justSentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncBadgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevPrimaryRef = useRef<string | undefined>(serviceState.primaryTranslation);
  const lastSyncedLiveKeyRef = useRef<string>('');

  const flashSent = (kind: 'preview' | 'live' | 'return') => {
    setJustSent(kind);
    if (justSentTimerRef.current) clearTimeout(justSentTimerRef.current);
    justSentTimerRef.current = setTimeout(() => setJustSent(null), 1200);
  };

  useEffect(() => {
    return () => {
      if (justSentTimerRef.current) clearTimeout(justSentTimerRef.current);
      if (syncBadgeTimerRef.current) clearTimeout(syncBadgeTimerRef.current);
    };
  }, []);

  // Follow primaryTranslation changes when the operator switches global Bible translation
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

  // Automatic Bible Picker Synchronization with Live Output:
  // Whenever Live Output displays a new scripture (AI auto-project, manual Go Live,
  // Jump Live, Prev/Next Verse, Suggestions Go Live, or translation switch), sync the
  // Translation, Book, Chapter, and Verse dropdowns without triggering duplicate broadcasts
  // and without fighting active manual edits while Live Output remains unchanged.
  useEffect(() => {
    const activeSlide =
      serviceState.displayFrozen && serviceState.frozenSlide
        ? serviceState.frozenSlide
        : serviceState.liveSlide;
    const liveRef = extractLiveScriptureRef(
      activeSlide,
      serviceState.primaryTranslation || 'KJV',
      bibleBooks,
      bibleTranslations
    );
    if (!liveRef) return;

    const liveKey = `${activeSlide?.id || ''}|${liveRef.translation}|${liveRef.book}|${liveRef.chapter}|${liveRef.verseStart}|${liveRef.verseEnd}`;
    if (liveKey === lastSyncedLiveKeyRef.current) return;
    lastSyncedLiveKeyRef.current = liveKey;

    const targetBook =
      bibleBooks.find((b) => b.toLowerCase() === liveRef.book.toLowerCase()) || liveRef.book;
    const targetTrans =
      bibleTranslations.find((t) => t.toLowerCase() === liveRef.translation.toLowerCase()) ||
      liveRef.translation;

    const targetCacheKey = `${targetTrans.toUpperCase()}|${targetBook}`;
    const cachedCounts = chapterCacheRef.current.get(targetCacheKey) || getFallbackChapterCounts(targetBook);
    countsBookKeyRef.current = targetCacheKey;
    setChapterVerseCounts(cachedCounts);

    setTranslation(targetTrans);
    setBook(targetBook);
    setChapter(liveRef.chapter);
    setVerseStart(liveRef.verseStart);
    setVerseEnd(liveRef.verseEnd);
    setLocalError(null);
    setDisambiguationChoices([]);

    setSyncedFromLiveBadge(true);
    if (syncBadgeTimerRef.current) clearTimeout(syncBadgeTimerRef.current);
    syncBadgeTimerRef.current = setTimeout(() => setSyncedFromLiveBadge(false), 1600);
  }, [
    serviceState.liveSlide,
    serviceState.displayFrozen,
    serviceState.frozenSlide,
    serviceState.primaryTranslation,
    bibleBooks,
    bibleTranslations,
  ]);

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
      countsBookKeyRef.current = cacheKey;
      setChapterVerseCounts(cached);
      setChapter((prev) => (prev > cached.length ? 1 : Math.max(1, prev)));
      return;
    }

    // Immediately set accurate canonical chapter counts for the target book so
    // dropdowns & clamping NEVER use stale counts from the previous book!
    const fallbackCounts = getFallbackChapterCounts(book);
    countsBookKeyRef.current = cacheKey;
    setChapterVerseCounts(fallbackCounts);

    void fetch(
      `/api/bible/chapters?book=${encodeURIComponent(book)}&translation=${encodeURIComponent(translation)}`
    )
      .then(async (resp) => {
        if (!resp.ok || cancelled) return;
        const json = (await resp.json()) as { chapters?: number[] };
        if (!cancelled && Array.isArray(json.chapters) && json.chapters.length > 0) {
          chapterCacheRef.current.set(cacheKey, json.chapters);
          countsBookKeyRef.current = cacheKey;
          setChapterVerseCounts(json.chapters);
          setChapter((prev) => (prev > json.chapters!.length ? 1 : Math.max(1, prev)));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [book, translation]);

  const activeCountsKey = `${translation.toUpperCase()}|${book}`;
  const effectiveCounts =
    countsBookKeyRef.current === activeCountsKey
      ? chapterVerseCounts
      : getFallbackChapterCounts(book);
  const maxChapter = Math.max(1, effectiveCounts.length);
  const maxVerse = Math.max(1, effectiveCounts[Math.min(chapter, maxChapter) - 1] || 31);

  // Keep verseStart and verseEnd strictly valid against the CURRENT book's chapter counts
  useEffect(() => {
    if (countsBookKeyRef.current !== activeCountsKey) return;
    if (verseStart > maxVerse) {
      setVerseStart(1);
      setVerseEnd(1);
    } else if (verseEnd < verseStart) {
      setVerseEnd(verseStart);
    } else if (verseEnd > maxVerse) {
      setVerseEnd(maxVerse);
    }
  }, [activeCountsKey, maxVerse, verseStart, verseEnd]);

  // Keep numeric input text boxes in sync whenever chapter/verse state changes programmatically
  // (e.g. Live Output sync, Quick Jump, Book switch, Prev/Next Verse, or Return Pinned)
  useEffect(() => {
    setChapterInput(String(Math.min(Math.max(1, chapter), maxChapter)));
  }, [chapter, maxChapter]);

  useEffect(() => {
    setVerseStartInput(String(Math.min(Math.max(1, verseStart), maxVerse)));
  }, [verseStart, maxVerse]);

  useEffect(() => {
    setVerseEndInput(String(Math.min(Math.max(verseStart, verseEnd), maxVerse)));
  }, [verseStart, verseEnd, maxVerse]);

  const handleChapterDigitsChange = (raw: string) => {
    const digitsOnly = raw.replace(/\D/g, '').slice(0, 3);
    setChapterInput(digitsOnly);
    if (!digitsOnly) return;
    const parsed = Number(digitsOnly);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= maxChapter) {
      setChapter(parsed);
      setVerseStart(1);
      setVerseEnd(1);
    }
  };

  const handleChapterBlur = () => {
    const parsed = Number(chapterInput);
    const safe = Number.isFinite(parsed) && parsed >= 1 ? Math.min(parsed, maxChapter) : chapter;
    setChapter(safe);
    setChapterInput(String(safe));
  };

  const handleVerseStartDigitsChange = (raw: string) => {
    const digitsOnly = raw.replace(/\D/g, '').slice(0, 3);
    setVerseStartInput(digitsOnly);
    if (!digitsOnly) return;
    const parsed = Number(digitsOnly);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= maxVerse) {
      setVerseStart(parsed);
      if (verseEnd < parsed) {
        setVerseEnd(parsed);
      }
    }
  };

  const handleVerseStartBlur = () => {
    const parsed = Number(verseStartInput);
    const safe = Number.isFinite(parsed) && parsed >= 1 ? Math.min(parsed, maxVerse) : verseStart;
    setVerseStart(safe);
    setVerseStartInput(String(safe));
    if (verseEnd < safe) {
      setVerseEnd(safe);
      setVerseEndInput(String(safe));
    }
  };

  const handleVerseEndDigitsChange = (raw: string) => {
    const digitsOnly = raw.replace(/\D/g, '').slice(0, 3);
    setVerseEndInput(digitsOnly);
    if (!digitsOnly) return;
    const parsed = Number(digitsOnly);
    if (Number.isFinite(parsed) && parsed >= verseStart && parsed <= maxVerse) {
      setVerseEnd(parsed);
    }
  };

  const handleVerseEndBlur = () => {
    const parsed = Number(verseEndInput);
    const safe =
      Number.isFinite(parsed) && parsed >= verseStart
        ? Math.min(parsed, maxVerse)
        : verseStart;
    setVerseEnd(safe);
    setVerseEndInput(String(safe));
  };

  const handleNumericFieldKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleChapterBlur();
      handleVerseStartBlur();
      handleVerseEndBlur();
      sendCurrentSelection('live');
    }
  };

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
        const prevMaxV = effectiveCounts[nextChapter - 1] || 1;
        nextStart = prevMaxV;
        nextEnd = prevMaxV;
      } else {
        const bIdx = bibleBooks.indexOf(book);
        if (bIdx > 0) {
          nextBook = bibleBooks[bIdx - 1];
          const prevBookCounts = getFallbackChapterCounts(nextBook);
          nextChapter = prevBookCounts.length;
          nextStart = prevBookCounts[nextChapter - 1] || 1;
          nextEnd = nextStart;
        } else {
          return;
        }
      }
    } else {
      nextEnd = Math.min(maxVerse, Math.max(nextStart, nextEnd));
    }

    const nextKey = `${translation.toUpperCase()}|${nextBook}`;
    countsBookKeyRef.current = nextKey;
    setChapterVerseCounts(chapterCacheRef.current.get(nextKey) || getFallbackChapterCounts(nextBook));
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
    const nextKey = `${ref.translation.toUpperCase()}|${ref.book}`;
    countsBookKeyRef.current = nextKey;
    setChapterVerseCounts(chapterCacheRef.current.get(nextKey) || getFallbackChapterCounts(ref.book));
    setBook(ref.book);
    setChapter(ref.chapter);
    setVerseStart(ref.verseStart);
    setVerseEnd(ref.verseEnd);
    setTranslation(ref.translation);
  };

  const projectParsedCandidate = async (
    candidate: { book: string; chapter: number; verseStart: number; verseEnd: number },
    targetTranslation: string,
    target: 'live' | 'preview'
  ) => {
    const nextKey = `${targetTranslation.toUpperCase()}|${candidate.book}`;
    countsBookKeyRef.current = nextKey;
    setChapterVerseCounts(
      chapterCacheRef.current.get(nextKey) || getFallbackChapterCounts(candidate.book)
    );
    setTranslation(targetTranslation);
    setBook(candidate.book);
    setChapter(candidate.chapter);
    setVerseStart(candidate.verseStart);
    setVerseEnd(candidate.verseEnd);
    flashSent(target);
    await onProjectManualPassage({
      book: candidate.book,
      chapter: candidate.chapter,
      verseStart: candidate.verseStart,
      verseEnd: candidate.verseEnd,
      translation: targetTranslation,
      target,
      pinManual: true,
    });
  };

  const runPhraseSearch = useCallback(
    async (queryText: string, trans: string) => {
      const cleaned = queryText.trim();
      if (!cleaned) {
        setPhraseResults([]);
        setPhraseSearchedQuery(null);
        setIsSearchingPhrase(false);
        return;
      }
      const seq = ++phraseSearchSeqRef.current;
      setIsSearchingPhrase(true);
      setLocalError(null);
      try {
        const resp = await fetch('/api/bible/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: cleaned, translation: trans }),
        });
        if (seq !== phraseSearchSeqRef.current) return;
        if (!resp.ok) {
          setPhraseResults([]);
          setPhraseSearchedQuery(cleaned);
          return;
        }
        const data = (await resp.json()) as {
          results?: Array<BibleVerseRecord & { score?: number }>;
        };
        if (seq !== phraseSearchSeqRef.current) return;
        setPhraseResults(Array.isArray(data.results) ? data.results : []);
        setPhraseSearchedQuery(cleaned);
      } catch {
        if (seq !== phraseSearchSeqRef.current) return;
        setPhraseResults([]);
        setPhraseSearchedQuery(cleaned);
      } finally {
        if (seq === phraseSearchSeqRef.current) {
          setIsSearchingPhrase(false);
        }
      }
    },
    []
  );

  // Live debounced word & phrase search whenever input doesn't look like a chapter:verse reference
  useEffect(() => {
    const trimmed = quickInput.trim();
    if (trimmed.length < 3) {
      phraseSearchSeqRef.current += 1;
      setIsSearchingPhrase(false);
      if (trimmed.length === 0) {
        setPhraseResults([]);
        setPhraseSearchedQuery(null);
      }
      return;
    }

    const parsedRef = parseFlexibleBibleReference(trimmed, bibleBooks, bibleTranslations);
    if (parsedRef) {
      phraseSearchSeqRef.current += 1;
      setIsSearchingPhrase(false);
      setPhraseResults([]);
      setPhraseSearchedQuery(null);
      return;
    }

    const timer = setTimeout(() => {
      void runPhraseSearch(trimmed, translation);
    }, 240);

    return () => clearTimeout(timer);
  }, [quickInput, translation, bibleBooks, bibleTranslations, runPhraseSearch]);

  const selectPhraseVerse = async (
    verse: BibleVerseRecord,
    target: 'preview' | 'live'
  ) => {
    const resolvedTrans =
      bibleTranslations.find((t) => t.toLowerCase() === verse.translation.toLowerCase()) ||
      verse.translation ||
      translation;
    const refLabel = `${verse.book} ${verse.chapter}:${verse.verse}`;
    const optimisticSlide: ProjectionSlide = {
      id: `slide-man-${verse.book}-${verse.chapter}-${verse.verse}-${Date.now()}`,
      type: 'scripture',
      title: refLabel,
      body: verse.text,
      subtitle: `${refLabel} · ${resolvedTrans}`,
      themeId: 'theme-scripture',
      verifiedSource: `Manual Bible Search (${resolvedTrans})`,
      confidence: 1,
      similarityScore: 1,
      scriptureMatchKind: 'manual',
      timestamp: new Date().toISOString(),
    };

    const nextKey = `${resolvedTrans.toUpperCase()}|${verse.book}`;
    countsBookKeyRef.current = nextKey;
    setChapterVerseCounts(
      chapterCacheRef.current.get(nextKey) || getFallbackChapterCounts(verse.book)
    );
    setTranslation(resolvedTrans);
    setBook(verse.book);
    setChapter(verse.chapter);
    setVerseStart(verse.verse);
    setVerseEnd(verse.verse);
    setPreviewLabel(`${refLabel} (${resolvedTrans})`);
    setPreviewText(verse.text);
    setLocalError(null);
    setDisambiguationChoices([]);
    setNormalizedHint(null);

    flashSent(target);
    await onProjectManualPassage({
      book: verse.book,
      chapter: verse.chapter,
      verseStart: verse.verse,
      verseEnd: verse.verse,
      translation: resolvedTrans,
      target,
      pinManual: true,
      optimisticSlide,
    });
  };

  const handleQuickRefSubmit = async (e: React.FormEvent, target: 'live' | 'preview' = 'live') => {
    e.preventDefault();
    const trimmed = quickInput.trim();
    if (!trimmed) return;

    // 1. Immediate flexible local parse (handles typos, natural phrasing, abbreviations, missing colons)
    const localParsed = parseFlexibleBibleReference(trimmed, bibleBooks, bibleTranslations);

    // If the input doesn't look like a Bible reference (e.g. words/phrases like "the Lord is my shepherd"),
    // run word/phrase search immediately instead of rejecting it as an invalid reference.
    if (!localParsed) {
      setDisambiguationChoices([]);
      setNormalizedHint(null);
      await runPhraseSearch(trimmed, translation);
      return;
    }

    // 2. Validate against the real server Bible DB for exact verification & disambiguation
    try {
      const resp = await fetch('/api/bible/parse-reference', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: trimmed,
          translation,
        }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as {
          ok: boolean;
          parsed?: {
            book: string;
            chapter: number;
            verseStart: number;
            verseEnd: number;
            translation: string;
            normalizedLabel: string;
            matchReason: string;
            alternatives?: ParsedBibleCandidate[];
            validationWarning?: string;
          };
          passage?: {
            referenceLabel: string;
            combinedText: string;
            translation: string;
          };
          error?: string;
        };

        if (json.ok && json.parsed && json.passage) {
          const p = json.parsed;
          const resolvedTrans =
            bibleTranslations.find((t) => t.toLowerCase() === p.translation.toLowerCase()) ||
            p.translation ||
            translation;
          setLocalError(null);
          setPhraseResults([]);
          setPhraseSearchedQuery(null);
          setDisambiguationChoices(p.alternatives || []);
          setNormalizedHint(
            trimmed.toLowerCase() !== p.normalizedLabel.toLowerCase()
              ? `Matched "${trimmed}" → ${p.normalizedLabel}`
              : null
          );
          setQuickInput('');

          const optimisticSlide: ProjectionSlide = {
            id: `slide-man-${p.book}-${p.chapter}-${p.verseStart}-${p.verseEnd}-${Date.now()}`,
            type: 'scripture',
            title: json.passage.referenceLabel,
            body: json.passage.combinedText,
            subtitle: `${json.passage.referenceLabel} · ${json.passage.translation}`,
            themeId: 'theme-scripture',
            verifiedSource: `Manual Bible Selection (${json.passage.translation})`,
            confidence: 1,
            similarityScore: 1,
            scriptureMatchKind: 'manual',
            timestamp: new Date().toISOString(),
          };

          const nextKey = `${resolvedTrans.toUpperCase()}|${p.book}`;
          countsBookKeyRef.current = nextKey;
          setChapterVerseCounts(
            chapterCacheRef.current.get(nextKey) || getFallbackChapterCounts(p.book)
          );
          setTranslation(resolvedTrans);
          setBook(p.book);
          setChapter(p.chapter);
          setVerseStart(p.verseStart);
          setVerseEnd(p.verseEnd);
          setPreviewLabel(`${json.passage.referenceLabel} (${json.passage.translation})`);
          setPreviewText(json.passage.combinedText);

          flashSent(target);
          void onProjectManualPassage({
            book: p.book,
            chapter: p.chapter,
            verseStart: p.verseStart,
            verseEnd: p.verseEnd,
            translation: resolvedTrans,
            target,
            pinManual: true,
            optimisticSlide,
          });
          return;
        }

        if (json.error) {
          setDisambiguationChoices(json.parsed?.alternatives || []);
          setLocalError(json.error);
          return;
        }
      }
    } catch {
      // Fall back to client-side flexible parser if network call fails
    }

    if (!localParsed.isValidInCanon && localParsed.validationWarning) {
      setDisambiguationChoices(localParsed.alternatives || []);
      setLocalError(localParsed.validationWarning);
      return;
    }

    const targetTrans = localParsed.translationHint
      ? bibleTranslations.find(
          (t) => t.toLowerCase() === localParsed.translationHint!.toLowerCase()
        ) || translation
      : translation;

    setLocalError(null);
    setPhraseResults([]);
    setPhraseSearchedQuery(null);
    setDisambiguationChoices(localParsed.alternatives || []);
    setNormalizedHint(
      trimmed.toLowerCase() !== localParsed.normalizedLabel.toLowerCase()
        ? `Matched "${trimmed}" → ${localParsed.normalizedLabel}`
        : null
    );
    setQuickInput('');
    await projectParsedCandidate(localParsed, targetTrans, target);
  };

  const isReferenceQuery = Boolean(
    quickInput.trim() && parseFlexibleBibleReference(quickInput.trim(), bibleBooks, bibleTranslations)
  );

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

  const renderDisambiguationBar = () => {
    if (!normalizedHint && disambiguationChoices.length === 0) return null;
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
        {normalizedHint && (
          <span className="inline-flex items-center gap-1 text-emerald-300/90">
            <Sparkles className="w-2.5 h-2.5 shrink-0" />
            {normalizedHint}
          </span>
        )}
        {disambiguationChoices.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-neutral-400">Or did you mean:</span>
            {disambiguationChoices.map((alt) => {
              const label =
                alt.verseEnd > alt.verseStart
                  ? `${alt.book} ${alt.chapter}:${alt.verseStart}–${alt.verseEnd}`
                  : `${alt.book} ${alt.chapter}:${alt.verseStart}`;
              return (
                <button
                  key={`${alt.book}-${alt.chapter}-${alt.verseStart}`}
                  type="button"
                  onClick={() => {
                    setDisambiguationChoices([]);
                    setNormalizedHint(`Switched to ${label}`);
                    void projectParsedCandidate(alt, translation, 'live');
                  }}
                  className="px-1.5 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 font-medium transition-colors"
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderPhraseResults = () => {
    if (!isSearchingPhrase && phraseSearchedQuery === null) return null;
    return (
      <div className="bg-[#12151D] border border-[#D4A853]/30 rounded p-2 space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[10px]">
          <span className="inline-flex items-center gap-1.5 text-neutral-300 truncate">
            {isSearchingPhrase ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin text-[#D4A853] shrink-0" />
                <span>Searching verses for &ldquo;{quickInput.trim()}&rdquo;…</span>
              </>
            ) : (
              <>
                <Search className="w-3 h-3 text-[#D4A853] shrink-0" />
                <span>
                  <strong className="text-[#D4A853]">{phraseResults.length}</strong>{' '}
                  {phraseResults.length === 1 ? 'match' : 'matches'} for &ldquo;{phraseSearchedQuery}&rdquo; ({translation})
                </span>
              </>
            )}
          </span>
          <button
            type="button"
            onClick={() => {
              setPhraseResults([]);
              setPhraseSearchedQuery(null);
              setQuickInput('');
            }}
            className="text-neutral-400 hover:text-white inline-flex items-center gap-0.5 shrink-0"
          >
            <X className="w-3 h-3" />
            Clear
          </button>
        </div>

        {!isSearchingPhrase && phraseResults.length === 0 && (
          <p className="text-[11px] text-neutral-400 py-1">
            No verses matched &ldquo;{phraseSearchedQuery}&rdquo; in {translation}. Try fewer words or a different translation.
          </p>
        )}

        {phraseResults.length > 0 && (
          <div className="max-h-[210px] overflow-y-auto space-y-1 pr-0.5">
            {phraseResults.map((v) => {
              const refLabel = `${v.book} ${v.chapter}:${v.verse}`;
              return (
                <div
                  key={`${v.translation}-${v.book}-${v.chapter}-${v.verse}`}
                  onClick={() => void selectPhraseVerse(v, 'preview')}
                  onDoubleClick={() => void selectPhraseVerse(v, 'live')}
                  title="Click to Preview · Double-click to Go Live"
                  className="bg-[#0B0D11] hover:bg-white/[0.06] border border-white/10 hover:border-[#D4A853]/40 rounded px-2 py-1.5 cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <span className="text-[11px] font-bold text-[#D4A853] truncate">
                      {refLabel}{' '}
                      <span className="text-[10px] font-normal text-neutral-400">
                        ({v.translation})
                      </span>
                    </span>
                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => void selectPhraseVerse(v, 'preview')}
                        className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/15 border border-white/10 text-[10px] text-white inline-flex items-center gap-0.5"
                      >
                        <Eye className="w-2.5 h-2.5" />
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => void selectPhraseVerse(v, 'live')}
                        className="px-2 py-0.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[10px] font-bold inline-flex items-center gap-0.5"
                      >
                        <Radio className="w-2.5 h-2.5" />
                        {serviceState.displayFrozen ? 'Stage' : 'Live'}
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] text-neutral-200 leading-snug line-clamp-2">
                    {v.text}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  if (compact) {
    return (
      <div
        className={
          embeddedInTile
            ? 'space-y-2'
            : 'bg-[#0B0D11] border border-[#D4A853]/30 rounded-md p-2.5 space-y-2'
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            {!embeddedInTile && (
              <>
                <BookOpen className="w-3.5 h-3.5 text-[#D4A853] shrink-0" />
                <span className="text-[11px] font-semibold text-[#D4A853] whitespace-nowrap">
                  Bible Picker
                </span>
              </>
            )}
            {syncedFromLiveBadge && (
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 whitespace-nowrap">
                Synced with Live
              </span>
            )}
            {manualRef && !syncedFromLiveBadge && (
              <span className="text-[10px] text-neutral-400 truncate">
                {embeddedInTile ? 'Pinned: ' : '· Pinned: '}
                <strong className="text-neutral-200">{formatManualLabel(manualRef)}</strong>
              </span>
            )}
            {embeddedInTile && !syncedFromLiveBadge && !manualRef && (
              <span className="text-[10px] text-neutral-400 truncate">
                Search reference, word, or phrase · pick book/chapter/verse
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

        {/* Fast Flexible Reference OR Word/Phrase Search Input */}
        <form onSubmit={(e) => void handleQuickRefSubmit(e, 'live')} className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3 h-3 text-neutral-500 absolute left-2 top-2" />
            <input
              type="text"
              value={quickInput}
              onChange={(e) => {
                setQuickInput(e.target.value);
                if (localError) setLocalError(null);
              }}
              placeholder='Search ref or words e.g. "John 3:16" or "Lord is my shepherd"…'
              className="w-full bg-[#12151D] border border-white/15 rounded pl-7 pr-6 py-1 text-[11px] text-white placeholder:text-neutral-500 focus:border-[#D4A853] focus:outline-none"
            />
            {quickInput && (
              <button
                type="button"
                aria-label="Clear Bible search"
                onClick={() => {
                  setQuickInput('');
                  setPhraseResults([]);
                  setPhraseSearchedQuery(null);
                  setLocalError(null);
                }}
                className="absolute right-1.5 top-1.5 text-neutral-500 hover:text-white"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="px-2.5 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[10px] font-bold whitespace-nowrap active:scale-95 transition-transform"
          >
            {isSearchingPhrase
              ? 'Searching…'
              : isReferenceQuery
              ? serviceState.displayFrozen
                ? 'Prep Preview'
                : 'Jump Live'
              : quickInput.trim()
              ? 'Search'
              : serviceState.displayFrozen
              ? 'Prep / Search'
              : 'Go / Search'}
          </button>
        </form>

        {renderDisambiguationBar()}
        {renderPhraseResults()}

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
              const nextB = e.target.value;
              const nextKey = `${translation.toUpperCase()}|${nextB}`;
              countsBookKeyRef.current = nextKey;
              setChapterVerseCounts(
                chapterCacheRef.current.get(nextKey) || getFallbackChapterCounts(nextB)
              );
              setBook(nextB);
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

          <div className="col-span-2 relative flex items-center bg-[#12151D] border border-white/15 rounded px-1.5 py-1 focus-within:border-[#D4A853]">
            <span className="text-[10px] text-neutral-500 mr-1 select-none shrink-0">Ch</span>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              aria-label="Quick Bible Chapter"
              title={`Type chapter number (1–${maxChapter}) and press Enter to project`}
              value={chapterInput}
              onChange={(e) => handleChapterDigitsChange(e.target.value)}
              onBlur={handleChapterBlur}
              onKeyDown={handleNumericFieldKeyDown}
              placeholder="1"
              className="w-full min-w-0 bg-transparent text-[11px] text-white font-mono-tabular focus:outline-none"
            />
          </div>

          <div className="col-span-2 relative flex items-center bg-[#12151D] border border-white/15 rounded px-1.5 py-1 focus-within:border-[#D4A853]">
            <span className="text-[10px] text-neutral-500 mr-1 select-none shrink-0">v.</span>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              aria-label="Quick Bible From Verse"
              title={`Type starting verse number (1–${maxVerse}) and press Enter to project`}
              value={verseStartInput}
              onChange={(e) => handleVerseStartDigitsChange(e.target.value)}
              onBlur={handleVerseStartBlur}
              onKeyDown={handleNumericFieldKeyDown}
              placeholder="1"
              className="w-full min-w-0 bg-transparent text-[11px] text-white font-mono-tabular focus:outline-none"
            />
          </div>

          <div className="col-span-2 relative flex items-center bg-[#12151D] border border-white/15 rounded px-1.5 py-1 focus-within:border-[#D4A853]">
            <span className="text-[10px] text-neutral-500 mr-1 select-none shrink-0">to</span>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              aria-label="Quick Bible To Verse"
              title={`Type ending verse number (${verseStart}–${maxVerse}) and press Enter to project`}
              value={verseEndInput}
              onChange={(e) => handleVerseEndDigitsChange(e.target.value)}
              onBlur={handleVerseEndBlur}
              onKeyDown={handleNumericFieldKeyDown}
              placeholder={String(verseStart)}
              className="w-full min-w-0 bg-transparent text-[11px] text-white font-mono-tabular focus:outline-none"
            />
          </div>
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
              title={
                serviceState.displayFrozen
                  ? 'Live Display is frozen — prepares this passage in background preview until unfrozen'
                  : 'Send directly to Live Output'
              }
            >
              <Radio className="w-2.5 h-2.5" />
              {justSent === 'live'
                ? serviceState.displayFrozen
                  ? 'Queued ✓'
                  : 'Live ✓'
                : isSendingLive
                ? 'Sync…'
                : serviceState.displayFrozen
                ? 'Stage Next'
                : 'Go Live'}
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
          {syncedFromLiveBadge ? (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
              Synced with Live Output
            </span>
          ) : (
            <span className="text-[10px] text-neutral-400">
              Auto-syncs with Live Output · independent manual control anytime
            </span>
          )}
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

      {/* Fast Flexible Reference OR Word/Phrase Search Input */}
      <form onSubmit={(e) => void handleQuickRefSubmit(e, 'live')} className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-2.5 top-2" />
          <input
            type="text"
            value={quickInput}
            onChange={(e) => {
              setQuickInput(e.target.value);
              if (localError) setLocalError(null);
            }}
            placeholder='Search ref or words/phrases: "John 3:16", "Lord is my shepherd", "no weapon formed"…'
            className="w-full bg-[#12151D] border border-white/15 rounded pl-8 pr-7 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:border-[#D4A853] focus:outline-none"
          />
          {quickInput && (
            <button
              type="button"
              aria-label="Clear Bible search"
              onClick={() => {
                setQuickInput('');
                setPhraseResults([]);
                setPhraseSearchedQuery(null);
                setLocalError(null);
              }}
              className="absolute right-2 top-2 text-neutral-500 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <button
          type="submit"
          className="px-3 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-bold whitespace-nowrap active:scale-95 transition-transform"
        >
          {isSearchingPhrase
            ? 'Searching…'
            : isReferenceQuery
            ? serviceState.displayFrozen
              ? 'Prep Preview'
              : 'Jump Live'
            : quickInput.trim()
            ? 'Search'
            : serviceState.displayFrozen
            ? 'Prep / Search'
            : 'Go / Search'}
        </button>
      </form>

      {renderDisambiguationBar()}
      {renderPhraseResults()}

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
              const nextB = e.target.value;
              const nextKey = `${translation.toUpperCase()}|${nextB}`;
              countsBookKeyRef.current = nextKey;
              setChapterVerseCounts(
                chapterCacheRef.current.get(nextKey) || getFallbackChapterCounts(nextB)
              );
              setBook(nextB);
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
            Chapter <span className="text-neutral-500">(1–{maxChapter})</span>
          </label>
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            aria-label="Manual Bible Chapter"
            value={chapterInput}
            onChange={(e) => handleChapterDigitsChange(e.target.value)}
            onBlur={handleChapterBlur}
            onKeyDown={handleNumericFieldKeyDown}
            placeholder="1"
            className="w-full bg-[#12151D] border border-white/15 rounded px-2 py-1.5 text-xs text-white font-mono-tabular focus:border-[#D4A853] focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-[10px] text-neutral-400 mb-1">
            From v. <span className="text-neutral-500">(1–{maxVerse})</span>
          </label>
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            aria-label="Manual Bible From Verse"
            value={verseStartInput}
            onChange={(e) => handleVerseStartDigitsChange(e.target.value)}
            onBlur={handleVerseStartBlur}
            onKeyDown={handleNumericFieldKeyDown}
            placeholder="1"
            className="w-full bg-[#12151D] border border-white/15 rounded px-2 py-1.5 text-xs text-white font-mono-tabular focus:border-[#D4A853] focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-[10px] text-neutral-400 mb-1">
            To v. <span className="text-neutral-500">(Range)</span>
          </label>
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            aria-label="Manual Bible To Verse"
            value={verseEndInput}
            onChange={(e) => handleVerseEndDigitsChange(e.target.value)}
            onBlur={handleVerseEndBlur}
            onKeyDown={handleNumericFieldKeyDown}
            placeholder={String(verseStart)}
            className="w-full bg-[#12151D] border border-white/15 rounded px-2 py-1.5 text-xs text-white font-mono-tabular focus:border-[#D4A853] focus:outline-none"
          />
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
              title="Previous verse"
              className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-neutral-200 inline-flex items-center gap-0.5 active:scale-95 transition-transform"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <button
              type="button"
              onClick={() => void handleStep(1, true)}
              title="Next verse"
              className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-neutral-200 inline-flex items-center gap-0.5 active:scale-95 transition-transform"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => sendCurrentSelection('preview')}
              className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-medium text-white inline-flex items-center gap-1 active:scale-95 transition-transform"
            >
              <Eye className="w-3 h-3" />
              {justSent === 'preview' ? 'Previewed ✓' : isSendingPreview ? 'Syncing…' : 'Preview'}
            </button>
            <button
              type="button"
              onClick={() => sendCurrentSelection('live')}
              className="px-3 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[11px] font-bold inline-flex items-center gap-1 active:scale-95 transition-transform"
            >
              <Radio className="w-3 h-3" />
              {justSent === 'live'
                ? serviceState.displayFrozen
                  ? 'Queued ✓'
                  : 'Live ✓'
                : isSendingLive
                ? 'Syncing…'
                : serviceState.displayFrozen
                ? 'Stage Next'
                : 'Go Live'}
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
