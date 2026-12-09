import { Router, type Request, type Response } from "express";
import {
  getCatalogActivities,
  getCatalogActivityById,
  getCatalogMilestones,
  getCatalogRhymes,
  getBooksCatalog,
  searchBooksCatalog
} from "./catalog-service.js";
import { getWeatherForecast } from "./weather-service.js";
import {
  CatalogActivitiesQuerySchema,
  CatalogMilestonesQuerySchema,
  CatalogRhymesQuerySchema,
  BooksQuerySchema,
  BooksSearchQuerySchema,
  WeatherQuerySchema,
  CatalogIdParamSchema
} from "./types.js";

const catalogRouter = Router();

const BOOK_SEARCH_WINDOW_MS = 60 * 1000;
const BOOK_SEARCH_MAX_PER_WINDOW = 60;
const bookSearchHits = new Map<string, { count: number; resetAt: number }>();

export function clearBookSearchRateLimitForTest(): void {
  bookSearchHits.clear();
}

function checkBookSearchRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = bookSearchHits.get(ip);
  if (!entry || now >= entry.resetAt) {
    if (bookSearchHits.size >= 500) {
      for (const [key, value] of bookSearchHits) {
        if (now >= value.resetAt) bookSearchHits.delete(key);
      }
    }
    bookSearchHits.set(ip, { count: 1, resetAt: now + BOOK_SEARCH_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= BOOK_SEARCH_MAX_PER_WINDOW) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

catalogRouter.get("/activities", async (request: Request, response: Response) => {
  const queryResult = CatalogActivitiesQuerySchema.safeParse(request.query);

  if (!queryResult.success) {
    response.status(400).json({
      error: {
        code: "INVALID_INPUT",
        message: "Invalid catalog query parameters",
        details: queryResult.error.issues.map((i) => ({ field: i.path.join("."), issue: i.message }))
      }
    });
    return;
  }

  const result = await getCatalogActivities(queryResult.data);
  response.setHeader("Cache-Control", "public, max-age=3600");
  response.status(200).json(result);
});

catalogRouter.get("/activities/:id", async (request: Request, response: Response) => {
  const rawId = request.params.id;
  const id = Array.isArray(rawId) ? rawId[0] : rawId;
  if (!CatalogIdParamSchema.safeParse(id).success) {
    response.status(400).json({
      error: {
        code: "INVALID_INPUT",
        message: "Invalid catalog activity id",
        details: [{ field: "id", issue: "Must be 1-64 lowercase letters, digits or hyphens" }]
      }
    });
    return;
  }

  const item = await getCatalogActivityById(id as string);

  if (!item) {
    response.status(404).json({
      error: {
        code: "RESOURCE_NOT_FOUND",
        message: "Catalog activity not found"
      }
    });
    return;
  }

  response.setHeader("Cache-Control", "public, max-age=3600");
  response.status(200).json(item);
});

catalogRouter.get("/milestones", async (request: Request, response: Response) => {
  const queryResult = CatalogMilestonesQuerySchema.safeParse(request.query);

  if (!queryResult.success) {
    response.status(400).json({
      error: {
        code: "INVALID_INPUT",
        message: "Invalid milestone catalog query parameters",
        details: queryResult.error.issues.map((i) => ({ field: i.path.join("."), issue: i.message }))
      }
    });
    return;
  }

  const result = await getCatalogMilestones(queryResult.data);
  response.setHeader("Cache-Control", "public, max-age=3600");
  response.status(200).json(result);
});

catalogRouter.get("/rhymes", async (request: Request, response: Response) => {
  const queryResult = CatalogRhymesQuerySchema.safeParse(request.query);

  if (!queryResult.success) {
    response.status(400).json({
      error: {
        code: "INVALID_INPUT",
        message: "Invalid rhymes catalog query parameters",
        details: queryResult.error.issues.map((i) => ({ field: i.path.join("."), issue: i.message }))
      }
    });
    return;
  }

  const result = await getCatalogRhymes(queryResult.data);
  response.setHeader("Cache-Control", "public, max-age=3600");
  response.status(200).json(result);
});

catalogRouter.get("/books", async (request: Request, response: Response) => {
  const queryResult = BooksQuerySchema.safeParse(request.query);

  if (!queryResult.success) {
    response.status(400).json({
      error: {
        code: "INVALID_INPUT",
        message: "Invalid book catalog query parameters",
        details: queryResult.error.issues.map((i) => ({ field: i.path.join("."), issue: i.message }))
      }
    });
    return;
  }

  const { subject, limit } = queryResult.data;
  const { response: booksData, fromCache } = await getBooksCatalog(subject, limit);

  const isFallback = booksData.provenance.source === "local-fallback";
  response.setHeader("Cache-Control", isFallback ? "public, max-age=60" : "public, max-age=3600");
  response.setHeader("X-Cache", fromCache ? "HIT" : "MISS");
  response.status(200).json(booksData);
});

catalogRouter.get("/books/search", async (request: Request, response: Response) => {
  const clientIp = request.ip ?? request.socket.remoteAddress ?? "unknown";
  const rate = checkBookSearchRateLimit(clientIp);
  if (!rate.allowed) {
    response.setHeader("Retry-After", String(rate.retryAfterSec));
    response.status(429).json({
      error: {
        code: "RATE_LIMITED",
        message: "Too many book searches. Please wait a moment and try again."
      }
    });
    return;
  }

  const queryResult = BooksSearchQuerySchema.safeParse(request.query);

  if (!queryResult.success) {
    response.status(400).json({
      error: {
        code: "INVALID_INPUT",
        message: "Invalid book search query parameters",
        details: queryResult.error.issues.map((i) => ({ field: i.path.join("."), issue: i.message }))
      }
    });
    return;
  }

  const { q, ageBand, limit } = queryResult.data;
  const { response: booksData, fromCache } = await searchBooksCatalog(q, limit, ageBand);

  const isFallback = booksData.provenance.source === "local-fallback";
  response.setHeader("Cache-Control", isFallback ? "public, max-age=60" : "public, max-age=3600");
  response.setHeader("X-Cache", fromCache ? "HIT" : "MISS");
  response.status(200).json(booksData);
});

catalogRouter.get("/weather", async (request: Request, response: Response) => {
  const queryResult = WeatherQuerySchema.safeParse(request.query);

  if (!queryResult.success) {
    response.status(400).json({
      error: {
        code: "INVALID_INPUT",
        message: "Invalid weather query parameters",
        details: queryResult.error.issues.map((i) => ({ field: i.path.join("."), issue: i.message }))
      }
    });
    return;
  }

  const { latitude, longitude } = queryResult.data;
  const { response: weatherData, fromCache } = await getWeatherForecast(latitude, longitude);

  const isFallback = weatherData.condition === "unavailable";
  response.setHeader("Cache-Control", isFallback ? "public, max-age=60" : "public, max-age=3600");
  response.setHeader("X-Cache", fromCache ? "HIT" : "MISS");
  response.status(200).json(weatherData);
});

export { catalogRouter };
