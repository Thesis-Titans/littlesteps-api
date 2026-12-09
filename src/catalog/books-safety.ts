import type { AgeBand } from "./types.js";

export const CHILD_SAFE_SEARCH_NOTICE =
  "Storybooks search is limited to children's books for ages 0 to 5.";

const BLOCKED_QUERY_PATTERNS: readonly RegExp[] = [
  /\bfifty\s+shades\b/i,
  /\berotic(?:a|ism)?\b/i,
  /\bporn(?:ograph(?:y|ic))?\b/i,
  /\bbdsm\b/i,
  /\bkama\s*sutra\b/i,
  /\bhentai\b/i,
  /\bnsfw\b/i,
  /\bxxx\b/i,
  /\bsex(?:ual(?:ity|ly)?|y)?\b/i,
  /\bexplicit\b/i,
  /\bsmut\b/i,
  /\bfetish\b/i,
  /\bplayboy\b/i,
  /\bstripper\b/i,
  /\bprostitut(?:e|ion)\b/i,
  /\bhorror\b/i,
  /\bslasher\b/i,
  /\bgore\b/i,
  /\bmurder(?:er|ed|ing|ous)?\b/i,
  /\bhomicide\b/i,
  /\bserial\s+killer\b/i,
  /\bthriller\b/i,
  /\bsuicid(?:e|al)\b/i,
  /\bself[- ]harm\b/i,
  /\bviolent\b/i,
  /\bviolence\b/i,
  /\btorture\b/i,
  /\btrue\s+crime\b/i,
  /\bcocaine\b/i,
  /\bheroin\b/i,
  /\bmethamphetamine\b/i,
  /\bmarijuana\b/i,
  /\bcannabis\b/i,
  /\bdrunk\b/i,
  /\balcoholism\b/i,
  /\bgambling\b/i,
  /\bamerican\s+psycho\b/i,
  /\blolita\b/i,
  /\badult\s+(?:fiction|novel|romance|stories|comics)\b/i,
  /\bdark\s+romance\b/i
];

const BLOCKED_SUBJECT_PATTERNS: readonly RegExp[] = [
  /\berotic(?:a|ism)?\b/i,
  /\bporn(?:ograph(?:y|ic))?\b/i,
  /\bbdsm\b/i,
  /\bsex(?:ual(?:ity)?|uality)?\b/i,
  /\badult\b/i,
  /\bmature\b/i,
  /\bexplicit\b/i,
  /\bhorror\b/i,
  /\bthriller\b/i,
  /\bsuspense\b/i,
  /\bmurder\b/i,
  /\bhomicide\b/i,
  /\bcrime\b/i,
  /\bdetective\b/i,
  /\bviolence\b/i,
  /\bsuicide\b/i,
  /\byoung\s+adult\b/i,
  /\bteen(?:ager|s|age)?\b/i,
  /\bromance\b/i,
  /\blove\s+stories\b/i,
  /\bman-woman\s+relationships\b/i,
  /\bdominant\b/i,
  /\bsubmissive\b/i,
  /\bdrugs?\b/i,
  /\bsubstance\s+abuse\b/i,
  /\balcohol(?:ism)?\b/i,
  /\bgambling\b/i,
  /\boccult\b/i,
  /\bsatanism\b/i,
  /\bvampires?\b/i,
  /\bzombies?\b/i,
  /\bgothic\b/i
];

const EARLY_CHILDHOOD_SUBJECT_PATTERNS: readonly RegExp[] = [
  /\bpicture\s+books?\b/i,
  /\bboard\s+books?\b/i,
  /\bchildren(?:'s|s)?\b/i,
  /\bjuvenile\b/i,
  /\bnursery\b/i,
  /\bbedtime\b/i,
  /\bpreschool(?:er|ers)?\b/i,
  /\btoddlers?\b/i,
  /\binfants?\b/i,
  /\bbab(?:y|ies)\b/i,
  /\bstories\s+in\s+rhyme\b/i,
  /\bearly\s+readers?\b/i,
  /\balphabet\b/i,
  /\bcounting\b/i,
  /\blullab(?:y|ies)\b/i,
  /\bfairy\s+tales?\b/i,
  /\bfables?\b/i,
  /\bbeginning\s+readers?\b/i
];

const INFANT_TODDLER_BANDS: ReadonlySet<AgeBand> = new Set(["0-5m", "6-11m", "12-23m"]);

function normalizeText(text: string): string {
  return text
    .normalize("NFKC")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[\p{Cf}\p{Cc}]/gu, "")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
}

/** Returns whether a search query or title references mature or non-child-safe content. */
export function isBlockedBookQuery(text: string): boolean {
  const base = normalizeText(text);
  if (!base) return false;
  const collapsed = base.replace(/(?<=\p{L})[\p{P}\p{S}]+(?=\p{L})/gu, "");
  return BLOCKED_QUERY_PATTERNS.some((pattern) => pattern.test(base) || pattern.test(collapsed));
}

/** Returns whether any book subject tag indicates adult, teen, or otherwise unsafe themes. */
export function hasBlockedBookSubject(subjects?: readonly string[]): boolean {
  if (!subjects || subjects.length === 0) return false;
  return subjects.some((subject) => {
    const normalized = normalizeText(subject);
    return BLOCKED_SUBJECT_PATTERNS.some((pattern) => pattern.test(normalized));
  });
}

/** Sanitizes user search text before embedding it inside an Open Library Solr query. */
export function sanitizeSolrSearchTerms(query: string): string {
  return query
    .normalize("NFKC")
    .replace(/["'()[\]{}:^~*?!\\+-]/g, " ")
    .replace(/\b(?:AND|OR|NOT)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Builds an Open Library Solr query scoped to early-childhood books with adult exclusions. */
export function buildChildSafeOpenLibraryQuery(query: string, ageBand?: AgeBand): string {
  const cleanTerms = sanitizeSolrSearchTerms(query);
  const subjectAllowClause =
    ageBand && INFANT_TODDLER_BANDS.has(ageBand)
      ? 'subject:("picture books" OR "board books" OR "nursery rhymes" OR "stories in rhyme" OR "bedtime" OR "children\'s stories")'
      : 'subject:("picture books" OR "board books" OR "children\'s stories" OR "stories in rhyme" OR "nursery rhymes" OR "juvenile fiction" OR "early readers")';

  const subjectExcludeClause =
    '-subject:("erotica" OR "erotic fiction" OR "adult" OR "pornography" OR "horror" OR "thriller" OR "young adult" OR "romance" OR "true crime" OR "violence")';

  if (!cleanTerms) {
    return `${subjectAllowClause} ${subjectExcludeClause}`;
  }
  return `(${cleanTerms}) AND ${subjectAllowClause} ${subjectExcludeClause}`;
}

/**
 * Verifies post-fetch that a book is safe and appropriate for ages 0 to 5.
 * Fails closed when a work carries adult/YA indicators or lacks early-childhood subjects.
 */
export function isChildAppropriateBook(book: {
  title: string;
  subjects: readonly string[];
}): boolean {
  if (isBlockedBookQuery(book.title)) {
    return false;
  }
  if (hasBlockedBookSubject(book.subjects)) {
    return false;
  }
  const normalizedSubjects = book.subjects.map(normalizeText);
  return normalizedSubjects.some((subject) =>
    EARLY_CHILDHOOD_SUBJECT_PATTERNS.some((pattern) => pattern.test(subject))
  );
}
