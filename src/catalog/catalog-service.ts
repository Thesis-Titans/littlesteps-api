import {
  CatalogActivitySchema,
  type AgeBand,
  type BookItem,
  type BooksResponse,
  type CatalogActivitiesQuery,
  type CatalogActivity,
  type CatalogMilestone,
  type CatalogMilestonesQuery,
  type CatalogRhyme,
  type CatalogRhymesQuery
} from "./types.js";
import { FALLBACK_BOOKS } from "./fixtures/books.fallback.js";
import {
  CHILD_SAFE_SEARCH_NOTICE,
  buildChildSafeOpenLibraryQuery,
  isBlockedBookQuery,
  isChildAppropriateBook
} from "./books-safety.js";
import {
  createInMemoryCatalogStore,
  createInMemoryMilestoneCatalogStore,
  createInMemoryRhymeCatalogStore,
  type CatalogStore,
  type MilestoneCatalogStore,
  type RhymeCatalogStore
} from "./catalog-store.js";

interface CacheEntry {
  timestamp: number;
  ttlMs: number;
  data: BooksResponse;
}

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour (per api-reference.md §5.1)
// Fix #3: Cap cache at 100 entries to bound memory under unauthenticated arbitrary subject queries.
const CACHE_MAX_ENTRIES = 100;
const FALLBACK_CACHE_TTL_MS = 60 * 1000; // short TTL so a transient outage recovers quickly
const OPEN_LIBRARY_LICENSE =
  "Open Library data; no new rights asserted by the Internet Archive (see https://openlibrary.org/developers/licensing); some contributions may carry existing rights";
const booksCache = new Map<string, CacheEntry>();

// Fix #1: Synthetic fixture files are engineering-only content and must NEVER be
// presented as reviewed_approved, even if someone accidentally edits the status field.
// This guard enforces that constraint at startup so any mistake is caught immediately.
function validateActivities(activities: CatalogActivity[]): CatalogActivity[] {
  return activities.map((item) => {
    const validated = CatalogActivitySchema.parse(item);

    // Synthetic fixtures file is exclusively for engineering tests.
    // Throw at startup if any item claims reviewed_approved without real
    // subject-matter review sign-off (see philippine-content-provenance.md §6).
    if (validated.status === "reviewed_approved") {
      throw new Error(
        `Content gating violation: fixture item '${validated.id}' claims ` +
        `'reviewed_approved' status but this file is reserved for synthetic_fixture items. ` +
        `Real approved content requires a completed provenance record and expert sign-off (Docs Issue #3).`
      );
    }

    if (validated.status !== "synthetic_fixture") {
      throw new Error(
        `Invalid catalog item status for '${validated.id}': '${validated.status}'. ` +
        `Fixture items must have status 'synthetic_fixture'.`
      );
    }

    return validated;
  });
}

// Default to an empty in-memory store for isolated unit tests.
// Production and local Firebase emulators wire createFirestoreCatalogStore() in src/index.ts.
let catalogStore: CatalogStore = createInMemoryCatalogStore([]);
let milestoneCatalogStore: MilestoneCatalogStore = createInMemoryMilestoneCatalogStore([]);
let rhymeCatalogStore: RhymeCatalogStore = createInMemoryRhymeCatalogStore([]);

export function setCatalogStore(store: CatalogStore): void {
  catalogStore = store;
}

export function getCatalogStore(): CatalogStore {
  return catalogStore;
}

export function setMilestoneCatalogStore(store: MilestoneCatalogStore): void {
  milestoneCatalogStore = store;
}

export function getMilestoneCatalogStore(): MilestoneCatalogStore {
  return milestoneCatalogStore;
}

export function setRhymeCatalogStore(store: RhymeCatalogStore): void {
  rhymeCatalogStore = store;
}

export function getRhymeCatalogStore(): RhymeCatalogStore {
  return rhymeCatalogStore;
}

/** Builds the Open Library User-Agent; the contact is limited to printable ASCII so fetch never rejects the header. */
export function buildUserAgent(contact: string | undefined): string {
  const clean = (contact ?? "").replace(/[^\x20-\x7E]/g, "").trim();
  return clean
    ? `LittleSteps-API/0.2.0 (LittleSteps Early Childhood App; contact: ${clean})`
    : "LittleSteps-API/0.2.0 (LittleSteps Early Childhood App)";
}

/** Test-only: injects validated synthetic fixtures into an in-memory store. */
export function setCatalogActivities(items: CatalogActivity[]): void {
  catalogStore = createInMemoryCatalogStore(validateActivities(items));
}

/**
 * Returns activities eligible for AI recommendations and catalog fallback.
 * Excludes `synthetic_fixture` and `draft` items so unverified test fixtures are never served.
 */
export async function getApprovedActivities(): Promise<CatalogActivity[]> {
  const items = await catalogStore.list();
  return items.filter(
    (item) => item.status === "reviewed_approved" || item.status === "source_checked"
  );
}

/** Test-only: loads approved items without the fixture guard. Does nothing outside NODE_ENV=test. */
export function setApprovedActivitiesForTest(items: CatalogActivity[]): void {
  if (process.env.NODE_ENV !== "test") return;
  catalogStore = createInMemoryCatalogStore(items.map((item) => CatalogActivitySchema.parse(item)));
}
const fallbackBooks: BookItem[] = FALLBACK_BOOKS;

export async function getCatalogActivities(
  query: CatalogActivitiesQuery
): Promise<{ total: number; items: CatalogActivity[] }> {
  let filtered = await catalogStore.list();

  if (query.ageBand) {
    filtered = filtered.filter((item) => item.ageBand === query.ageBand);
  }
  if (query.type) {
    filtered = filtered.filter((item) => item.type === query.type);
  }
  if (query.domain) {
    filtered = filtered.filter((item) => item.domain === query.domain);
  }
  if (query.language) {
    filtered = filtered.filter((item) => item.language === query.language);
  }
  if (query.setting) {
    filtered = filtered.filter((item) => item.setting === query.setting || item.setting === "either");
  }

  const limit = query.limit ?? 20;
  const items = filtered.slice(0, limit);

  return {
    total: filtered.length,
    items
  };
}

export async function getCatalogActivityById(id: string): Promise<CatalogActivity | undefined> {
  const item = await catalogStore.get(id);
  return item ?? undefined;
}

export async function getCatalogMilestones(
  query: CatalogMilestonesQuery
): Promise<{ total: number; items: CatalogMilestone[] }> {
  let filtered = await milestoneCatalogStore.list();

  if (query.ageBand) {
    filtered = filtered.filter((item) => item.ageBand === query.ageBand);
  }
  if (query.domain) {
    filtered = filtered.filter((item) => item.domain === query.domain);
  }

  const limit = query.limit ?? 50;
  return {
    total: filtered.length,
    items: filtered.slice(0, limit)
  };
}

export async function getCatalogRhymes(
  query: CatalogRhymesQuery
): Promise<{ total: number; items: CatalogRhyme[] }> {
  let filtered = await rhymeCatalogStore.list();

  if (query.domain) {
    filtered = filtered.filter((item) => item.domain === query.domain);
  }
  if (query.language) {
    filtered = filtered.filter((item) => item.language === query.language);
  }

  const limit = query.limit ?? 50;
  return {
    total: filtered.length,
    items: filtered.slice(0, limit)
  };
}

function setBooksCache(key: string, entry: CacheEntry): void {
  // Fix #3: Evict the oldest cache entry when the map exceeds the size cap.
  if (!booksCache.has(key) && booksCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = booksCache.keys().next().value;
    if (oldestKey !== undefined) booksCache.delete(oldestKey);
  }
  booksCache.set(key, entry);
}

export async function getBooksCatalog(
  subject = "picture_books",
  limit = 12,
  fetchTimeoutMs = 3000
): Promise<{ response: BooksResponse; fromCache: boolean }> {
  const cacheKey = `${subject.toLowerCase()}:${limit}`;
  const now = Date.now();
  const cached = booksCache.get(cacheKey);

  if (cached && now - cached.timestamp < cached.ttlMs) {
    return { response: cached.data, fromCache: true };
  }

  try {
    const subjectQuery = subject === "picture_books"
      ? "picture books"
      : `${subject.replace(/_/g, " ")} picture books`;
    const upstreamUrl =
      `https://openlibrary.org/search.json?subject=${encodeURIComponent(subjectQuery)}` +
      `&language=eng&limit=${limit}&fields=key,title,author_name,cover_i,subject`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), fetchTimeoutMs);

    const userAgent = buildUserAgent(process.env.OPEN_LIBRARY_CONTACT);
    const res = await fetch(upstreamUrl, {
      signal: controller.signal,
      headers: { "User-Agent": userAgent }
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      throw new Error(`Open Library returned status ${res.status}`);
    }

    const data = await res.json() as {
      numFound?: number;
      work_count?: number;
      docs?: Array<{
        key?: string;
        title?: string;
        author_name?: string[];
        cover_i?: number;
        subject?: string[];
      }>;
      works?: Array<{
        key?: string;
        title?: string;
        authors?: Array<{ name: string }>;
        cover_id?: number;
        subject?: string[];
      }>;
    };

    const rawBooks: BookItem[] = data.docs
      ? data.docs.map((doc) => {
          const rawKey = doc.key ?? "";
          const id = rawKey.replace("/works/", "") || rawKey;
          return {
            id,
            title: doc.title ?? "Untitled",
            authors: (doc.author_name ?? []).filter(Boolean),
            coverUrl: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg?default=false` : null,
            subjects: (doc.subject ?? []).slice(0, 5)
          };
        })
      : (data.works ?? []).map((work) => {
          const rawKey = work.key ?? "";
          const id = rawKey.replace("/works/", "") || rawKey;
          return {
            id,
            title: work.title ?? "Untitled",
            authors: (work.authors ?? []).map((a) => a.name).filter(Boolean),
            coverUrl: work.cover_id ? `https://covers.openlibrary.org/b/id/${work.cover_id}-M.jpg?default=false` : null,
            subjects: (work.subject ?? []).slice(0, 5)
          };
        });

    const books = rawBooks.filter((book) => isChildAppropriateBook(book)).slice(0, limit);

    const result: BooksResponse = {
      subject,
      totalCount: data.numFound ?? data.work_count ?? books.length,
      books,
      provenance: {
        source: "Open Library (Internet Archive)",
        license: OPEN_LIBRARY_LICENSE
      }
    };

    setBooksCache(cacheKey, { timestamp: now, ttlMs: CACHE_TTL_MS, data: result });
    return { response: result, fromCache: false };
  } catch {
    // Graceful offline degradation per api-reference.md §5.1 & ADR-010
    const slicedFallback = fallbackBooks.slice(0, limit);
    const fallbackResponse: BooksResponse = {
      subject,
      totalCount: slicedFallback.length,
      books: slicedFallback,
      provenance: {
        // Fix #2: Same licence text for the fallback path.
        source: "local-fallback",
        license: OPEN_LIBRARY_LICENSE
      }
    };

    setBooksCache(cacheKey, { timestamp: now, ttlMs: FALLBACK_CACHE_TTL_MS, data: fallbackResponse });
    return { response: fallbackResponse, fromCache: false };
  }
}

export async function searchBooksCatalog(
  query: string,
  limit = 10,
  ageBand?: AgeBand,
  fetchTimeoutMs = 3000
): Promise<{ response: BooksResponse; fromCache: boolean }> {
  const normalizedQuery = query.toLowerCase().trim();
  const cacheKey = `search:${normalizedQuery}:${ageBand ?? "all"}:${limit}`;
  const now = Date.now();
  const cached = booksCache.get(cacheKey);

  if (cached && now - cached.timestamp < cached.ttlMs) {
    return { response: cached.data, fromCache: true };
  }

  // Layer 1: block mature or non-child-safe search queries before contacting Open Library.
  if (isBlockedBookQuery(query)) {
    const blockedResponse: BooksResponse = {
      subject: `search:${query}`,
      totalCount: 0,
      books: [],
      filteredNotice: CHILD_SAFE_SEARCH_NOTICE,
      provenance: {
        source: "Open Library (Internet Archive)",
        license: OPEN_LIBRARY_LICENSE
      }
    };
    setBooksCache(cacheKey, { timestamp: now, ttlMs: CACHE_TTL_MS, data: blockedResponse });
    return { response: blockedResponse, fromCache: false };
  }

  try {
    const scopedQuery = buildChildSafeOpenLibraryQuery(query, ageBand);
    const upstreamLimit = Math.min(40, Math.max(limit * 3, 15));
    const upstreamUrl =
      `https://openlibrary.org/search.json?q=${encodeURIComponent(scopedQuery)}` +
      `&language=eng&limit=${upstreamLimit}&fields=key,title,author_name,cover_i,subject`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), fetchTimeoutMs);

    const userAgent = buildUserAgent(process.env.OPEN_LIBRARY_CONTACT);
    const res = await fetch(upstreamUrl, {
      signal: controller.signal,
      headers: { "User-Agent": userAgent }
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      throw new Error(`Open Library search returned status ${res.status}`);
    }

    const data = (await res.json()) as {
      numFound?: number;
      docs?: Array<{
        key?: string;
        title?: string;
        author_name?: string[];
        cover_i?: number;
        subject?: string[];
      }>;
    };

    const rawDocs = data.docs ?? [];
    // Layer 2: require early-childhood subject indicators and reject mature or YA tags.
    const books: BookItem[] = rawDocs
      .filter((doc) =>
        isChildAppropriateBook({
          title: doc.title ?? "",
          subjects: doc.subject ?? []
        })
      )
      .slice(0, limit)
      .map((doc) => {
        const rawKey = doc.key ?? "";
        const id = rawKey.replace("/works/", "") || rawKey;
        return {
          id,
          title: doc.title ?? "Untitled",
          authors: (doc.author_name ?? []).filter(Boolean),
          coverUrl: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg?default=false` : null,
          subjects: (doc.subject ?? []).slice(0, 5)
        };
      });

    const filteredOutAll = rawDocs.length > 0 && books.length === 0;
    const result: BooksResponse = {
      subject: `search:${query}`,
      totalCount: books.length,
      books,
      ...(filteredOutAll ? { filteredNotice: CHILD_SAFE_SEARCH_NOTICE } : {}),
      provenance: {
        source: "Open Library (Internet Archive)",
        license: OPEN_LIBRARY_LICENSE
      }
    };

    setBooksCache(cacheKey, { timestamp: now, ttlMs: CACHE_TTL_MS, data: result });
    return { response: result, fromCache: false };
  } catch {
    const lower = normalizedQuery;
    const matching = FALLBACK_BOOKS.filter((b) => {
      const matchesAge = !ageBand || !b.ageBands || b.ageBands.includes(ageBand);
      if (!matchesAge) return false;
      return (
        b.title.toLowerCase().includes(lower) ||
        b.authors.some((a) => a.toLowerCase().includes(lower)) ||
        b.subjects.some((s) => s.toLowerCase().includes(lower))
      );
    });
    const fallbackList = matching.slice(0, limit);

    const fallbackResponse: BooksResponse = {
      subject: `search:${query}`,
      totalCount: fallbackList.length,
      books: fallbackList,
      provenance: {
        source: "local-fallback",
        license: OPEN_LIBRARY_LICENSE
      }
    };

    setBooksCache(cacheKey, { timestamp: now, ttlMs: FALLBACK_CACHE_TTL_MS, data: fallbackResponse });
    return { response: fallbackResponse, fromCache: false };
  }
}

export function clearBooksCache(): void {
  booksCache.clear();
}
