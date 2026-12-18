import type { MemoryRecord, UsedMemorySummary } from '../../src/shared/types.ts';

const STOP_WORDS = new Set([
  'about',
  'after',
  'also',
  'among',
  'because',
  'before',
  'between',
  'could',
  'should',
  'would',
  'their',
  'there',
  'these',
  'those',
  'through',
  'under',
  'using',
  'where',
  'which',
  'while',
  'with',
  'from',
  'into',
  'that',
  'this',
  'have',
  'will',
  'what',
  'when',
  'your',
  'they',
  'them',
  'some',
  'more',
  'most',
  'such',
  'only',
  'than',
  'then',
  'been',
  'were',
]);

function normalizeStem(word: string): string {
  if (word.length <= 4) return word;
  return word.replace(/(ing|tion|sion|ment|ness|ities|ity|ies|ed|es|s)$/, '');
}

function tokenize(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return Array.from(new Set(words));
}

function buildBigrams(tokens: string[]): Set<string> {
  const bigrams = new Set<string>();
  for (let i = 0; i < tokens.length - 1; i += 1) {
    bigrams.add(`${tokens[i]}_${tokens[i + 1]}`);
  }
  return bigrams;
}

export interface MemorySelectionResult {
  selectedMemories: MemoryRecord[];
  usedMemories: UsedMemorySummary[];
}

/**
 * Selects only relevant memories up to contextLimit before invoking Gemini or Irys.
 * Uses local lexical + stem/bigram similarity (no fabricated vector DB) and
 * prioritizes pinned memories while preserving provenance metadata.
 */
export function selectRelevantMemories(params: {
  prompt: string;
  allMemories: MemoryRecord[];
  pinnedMemoryIds: string[];
  contextLimit: number;
}): MemorySelectionResult {
  const limit = Math.max(0, Math.min(8, Math.floor(params.contextLimit)));
  if (limit === 0 || params.allMemories.length === 0) {
    return { selectedMemories: [], usedMemories: [] };
  }

  const promptTerms = tokenize(params.prompt);
  const promptStems = new Set(promptTerms.map(normalizeStem));
  const promptBigrams = buildBigrams(promptTerms);
  const pinnedSet = new Set(params.pinnedMemoryIds);

  const scored = params.allMemories.map((memory) => {
    const isPinned = pinnedSet.has(memory.id);
    const titleTokens = tokenize(memory.title);
    const contentTokens = tokenize(memory.content);
    const titleSet = new Set(titleTokens);
    const contentSet = new Set(contentTokens);
    const tagTokens = new Set(memory.tags.map((t) => t.toLowerCase()));
    const combinedStems = new Set(
      [...titleTokens, ...contentTokens, ...memory.tags].map(normalizeStem),
    );
    const memoryBigrams = buildBigrams([...titleTokens, ...contentTokens]);

    let keywordScore = 0;
    let semanticScore = 0;
    const matchedTerms: string[] = [];

    for (const term of promptTerms) {
      let termMatched = false;
      if (titleSet.has(term)) {
        keywordScore += 3;
        termMatched = true;
      }
      if (
        tagTokens.has(term) ||
        memory.tags.some((t) => t.includes(term) || term.includes(t))
      ) {
        keywordScore += 2.5;
        termMatched = true;
      }
      if (contentSet.has(term)) {
        keywordScore += 1.5;
        termMatched = true;
      }
      if (!termMatched && combinedStems.has(normalizeStem(term))) {
        semanticScore += 1.25;
        termMatched = true;
      }
      if (termMatched) {
        matchedTerms.push(term);
      }
    }

    // Phrase bigram similarity bonus
    for (const bg of promptBigrams) {
      if (memoryBigrams.has(bg)) {
        semanticScore += 2.0;
      }
    }

    const totalScore = Number((keywordScore + semanticScore).toFixed(2));
    const selectionReason: UsedMemorySummary['selectionReason'] = isPinned
      ? 'pinned'
      : keywordScore === 0 && semanticScore > 0
        ? 'semantic_similarity'
        : 'relevance_match';

    return {
      memory,
      isPinned,
      relevanceScore: totalScore,
      selectionReason,
      matchedTerms: matchedTerms.slice(0, 6),
    };
  });

  scored.sort((a, b) => {
    if (a.isPinned !== b.isPinned) {
      return a.isPinned ? -1 : 1;
    }
    if (a.relevanceScore !== b.relevanceScore) {
      return b.relevanceScore - a.relevanceScore;
    }
    return (
      new Date(b.memory.createdAt).getTime() -
      new Date(a.memory.createdAt).getTime()
    );
  });

  const filtered = scored.filter(
    (entry) => entry.isPinned || entry.relevanceScore > 0,
  );

  const chosen = filtered.slice(0, limit);

  return {
    selectedMemories: chosen.map((c) => c.memory),
    usedMemories: chosen.map((c) => ({
      id: c.memory.id,
      title: c.memory.title,
      category: c.memory.category,
      relevanceScore: c.relevanceScore,
      matchedTerms: c.matchedTerms,
      selectionReason: c.selectionReason,
      provenance:
        c.memory.provenance ||
        (c.memory.taskId
          ? `${c.memory.sourceType} (task ${c.memory.taskId})`
          : c.memory.sourceType),
    })),
  };
}
