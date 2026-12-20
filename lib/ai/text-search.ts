/** Splitting saved text into passages, and ranking passages against a question. */

export interface RankedPassage {
  /** Index into the list that was ranked. */
  index: number;
  /** Cosine similarity, or null when the passage has no vector. */
  similarity: number | null;
  /** Share (0-1) of the question's distinctive words the passage contains. */
  keywordCoverage: number;
  score: number;
}

const PASSAGE_CHARS = 1_100;
const OVERLAP_CHARS = 150;
const KEYWORD_WEIGHT = 0.2;
const MAX_SIMILARITY_GAP = 0.15;
/** Stand-in for passages that have no vector yet. */
const UNKNOWN_SIMILARITY = 0.5;

/** Splits text at paragraph or sentence ends into overlapping passages. */
export function splitIntoPassages(text: string): string[] {
  const clean = text.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const passages: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(start + PASSAGE_CHARS, clean.length);
    if (end < clean.length) {
      // Break after the last paragraph, sentence or word in the second half of the window.
      const half = start + PASSAGE_CHARS / 2;
      const window = clean.slice(half, end);
      const lastIndex = (re: RegExp) => Array.from(window.matchAll(re)).at(-1)?.index;
      const breakAt = lastIndex(/\n/g) ?? lastIndex(/[.!?।]\s/g) ?? lastIndex(/\s/g);
      if (breakAt !== undefined) end = half + breakAt + 1;
    }
    const passage = clean.slice(start, end).trim();
    if (passage) passages.push(passage);
    if (end >= clean.length) break;
    // Start the next passage slightly earlier, at a word boundary.
    const back = clean.indexOf(" ", end - OVERLAP_CHARS);
    start = back > start && back < end ? back + 1 : end;
  }
  return passages;
}

const STOP_WORDS = new Set(
  ("a about all am an and any are article articles as at be been but by can could data dataset did do does for from " +
    "get give had has have how i if in into is it its list many me more most my of on or our page please rows saved " +
    "say show some tell than that the their them there these they this those to us was we were what when where which " +
    "who whom why will with would you your")
    .split(" ")
);

export function tokenize(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
  // Light plural folding so "panels" matches "panel".
  return words.map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
}

export function queryTerms(question: string): string[] {
  const words = question.toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
  return Array.from(new Set(words.filter((w) => w.length > 1 && !STOP_WORDS.has(w)).flatMap(tokenize)));
}

const OVERVIEW_WORDS = new Set(
  tokenize(
    "overview topic topics cover covered covers subject subjects theme themes summary summarize summarise main key " +
      "important interesting fact facts point points content contents library collection folder common different compare"
  )
);

/**
 * True for questions about the saved content as a whole ("What topics do my
 * articles cover?"). Searching for passages cannot answer those.
 */
export function isOverviewQuestion(question: string): boolean {
  const terms = queryTerms(question);
  return terms.some((t) => OVERVIEW_WORDS.has(t)) && terms.every((t) => OVERVIEW_WORDS.has(t));
}

export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  // Vectors of different sizes come from different models and cannot be compared.
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return normA === 0 || normB === 0 ? 0 : dot / Math.sqrt(normA * normB);
}

/** BM25 keyword scores plus the share of question terms each text contains. */
function keywordScores(terms: string[], texts: string[]): { bm25: number; coverage: number }[] {
  if (terms.length === 0) return texts.map(() => ({ bm25: 0, coverage: 0 }));
  const wanted = new Set(terms);
  const docs = texts.map((text) => {
    const counts = new Map<string, number>();
    const tokens = tokenize(text);
    for (const t of tokens) if (wanted.has(t)) counts.set(t, (counts.get(t) ?? 0) + 1);
    return { counts, length: tokens.length };
  });
  const avgLength = docs.reduce((n, d) => n + d.length, 0) / (docs.length || 1) || 1;
  const idf = new Map(
    terms.map((t) => {
      const df = docs.filter((d) => d.counts.has(t)).length;
      return [t, Math.log(1 + (docs.length - df + 0.5) / (df + 0.5))];
    })
  );
  return docs.map((d) => {
    let bm25 = 0;
    for (const [t, tf] of d.counts) {
      bm25 += (idf.get(t)! * tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * d.length) / avgLength));
    }
    return { bm25, coverage: d.counts.size / terms.length };
  });
}

/**
 * Ranks texts by meaning (when vectors are given) and by shared words.
 * Best first; nothing is filtered.
 */
export function rankPassages(
  question: string,
  texts: string[],
  vectors?: { query: ArrayLike<number>; passages: (ArrayLike<number> | null)[] }
): RankedPassage[] {
  const keyword = keywordScores(queryTerms(question), texts);
  const similarity = texts.map((_, i) => {
    const v = vectors?.passages[i];
    return v ? cosineSimilarity(vectors!.query, v) : null;
  });

  // Meaning decides; shared words break ties and find exact names and numbers.
  const bestKeyword = Math.max(...keyword.map((k) => k.bm25), 0) || 1;
  const score = texts.map((_, i) => {
    const words = keyword[i].bm25 / bestKeyword;
    if (!vectors) return words;
    return (similarity[i] ?? UNKNOWN_SIMILARITY) + KEYWORD_WEIGHT * words;
  });

  return texts
    .map((_, index) => ({
      index,
      similarity: similarity[index],
      keywordCoverage: keyword[index].coverage,
      score: score[index],
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index);
}

/** Ranked passages that are related to the question, without those far weaker than the best one. */
export function selectRelevant<T extends RankedPassage>(ranked: T[], minSimilarity: number): T[] {
  const relevant = ranked.filter((p) => isRelevant(p, minSimilarity));
  const best = Math.max(...relevant.map((p) => p.similarity ?? 0), 0);
  return relevant.filter((p) => p.similarity === null || p.similarity >= best - MAX_SIMILARITY_GAP);
}

/** Whether a passage is related to the question at all, as opposed to merely the best of a bad lot. */
export function isRelevant(p: RankedPassage, minSimilarity: number): boolean {
  if (p.similarity === null) return p.keywordCoverage >= 0.5;
  return p.similarity >= minSimilarity || (p.keywordCoverage >= 0.6 && p.similarity >= minSimilarity - 0.1);
}
