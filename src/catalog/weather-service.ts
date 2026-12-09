import type { WeatherAdvisoryLevel, WeatherAdvisoryReason, WeatherResponse } from "./types.js";

const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 100;

// PAGASA heat-index thresholds (Extreme Caution >= 33 C, Danger >= 42 C)
// with dry-bulb temperature fallbacks when apparent_temperature is absent.
const HEAT_INDEX_CAUTION_C = 33;
const HEAT_INDEX_DANGER_C = 42;
const DRY_TEMP_CAUTION_C = 35;
const DRY_TEMP_DANGER_C = 38;
const STRONG_WIND_KMH = 40;

const HEAVY_RAIN_WMO_CODES = new Set([65, 67, 82]);
const THUNDERSTORM_WMO_CODES = new Set([95, 96, 99]);

interface CacheEntry {
  data: WeatherResponse;
  timestamp: number;
}

const weatherCache = new Map<string, CacheEntry>();

export function clearWeatherCacheForTest(): void {
  weatherCache.clear();
}

export function roundCoordinate(val: number): number {
  return Math.round(val * 100) / 100;
}

export const NEUTRAL_WEATHER_FALLBACK: WeatherResponse = {
  condition: "unavailable",
  rainChance: 0,
  heatFlag: false,
  apparentTempC: null,
  advisoryLevel: "none",
  advisoryReason: "none",
  suggestedSetting: "either",
  hint: null,
  provenance: {
    source: "Open-Meteo",
    attribution: "Weather data by Open-Meteo.com",
    license: "CC BY 4.0"
  }
};

function parseWmoCondition(code?: number): string {
  if (code === undefined || code === null) return "clear";
  if (code === 0) return "clear";
  if ([1, 2, 3].includes(code)) return "cloudy";
  if ([45, 48].includes(code)) return "foggy";
  if ([51, 53, 55, 56, 57].includes(code)) return "drizzle";
  if ([61, 63, 65, 66, 67].includes(code)) return "rain";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "snow";
  if ([80, 81, 82].includes(code)) return "showers";
  if ([95, 96, 99].includes(code)) return "thunderstorm";
  return "partly cloudy";
}

/**
 * Resolves the starting index in Open-Meteo hourly arrays corresponding to the
 * current local hour so the next-6-hour rain window tracks upcoming weather
 * rather than 00:00-05:00 of the current day.
 */
function resolveCurrentHourIndex(currentTime?: string, hourlyTimes?: string[]): number {
  if (!hourlyTimes || hourlyTimes.length === 0) return 0;

  if (currentTime && currentTime.length >= 13) {
    const currentHourPrefix = currentTime.slice(0, 13);
    const matched = hourlyTimes.findIndex((t) => t.startsWith(currentHourPrefix));
    if (matched >= 0) return matched;
  }

  const manilaHour = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Manila",
      hour: "2-digit",
      hour12: false
    }).format(new Date())
  );
  if (Number.isInteger(manilaHour) && manilaHour >= 0 && manilaHour < hourlyTimes.length) {
    return manilaHour;
  }
  return 0;
}

export async function getWeatherForecast(
  latitude = 10.72,
  longitude = 122.56,
  fetchTimeoutMs = 3000
): Promise<{ response: WeatherResponse; fromCache: boolean }> {
  const roundedLat = roundCoordinate(latitude);
  const roundedLon = roundCoordinate(longitude);
  const cacheKey = `${roundedLat.toFixed(2)}:${roundedLon.toFixed(2)}`;
  const now = Date.now();

  const cached = weatherCache.get(cacheKey);
  if (cached && now - cached.timestamp < CACHE_TTL_MS) {
    return { response: cached.data, fromCache: true };
  }

  try {
    const upstreamUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${roundedLat}&longitude=${roundedLon}` +
      "&current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m" +
      "&hourly=time,precipitation_probability,temperature_2m&forecast_days=1&timezone=Asia%2FManila";
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), fetchTimeoutMs);

    const res = await fetch(upstreamUrl, {
      signal: controller.signal,
      headers: { "User-Agent": "LittleSteps-API/0.2.0 (LittleSteps Early Childhood App)" }
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      throw new Error(`Open-Meteo returned status ${res.status}`);
    }

    const data = (await res.json()) as {
      current?: {
        time?: string;
        temperature_2m?: number;
        apparent_temperature?: number;
        precipitation?: number;
        weather_code?: number;
        wind_speed_10m?: number;
      };
      hourly?: {
        time?: string[];
        precipitation_probability?: number[];
        temperature_2m?: number[];
      };
    };

    const currentTemp = data.current?.temperature_2m;
    const apparentTemp = data.current?.apparent_temperature;
    const currentPrecip = data.current?.precipitation ?? 0;
    const weatherCode = data.current?.weather_code;
    const windSpeed = data.current?.wind_speed_10m ?? 0;
    const condition = parseWmoCondition(weatherCode);

    const hourlyProbs = data.hourly?.precipitation_probability ?? [];
    const startIdx = resolveCurrentHourIndex(data.current?.time, data.hourly?.time);
    const maxUpcomingProb = hourlyProbs
      .slice(startIdx, startIdx + 6)
      .reduce((max, val) => Math.max(max, val ?? 0), 0);
    const rainChance = Math.min(100, Math.max(currentPrecip > 0 ? 80 : 0, maxUpcomingProb));

    const isThunderstorm =
      condition === "thunderstorm" || (weatherCode !== undefined && THUNDERSTORM_WMO_CODES.has(weatherCode));
    const isHeavyRain = weatherCode !== undefined && HEAVY_RAIN_WMO_CODES.has(weatherCode);
    const isStrongWind = windSpeed >= STRONG_WIND_KMH;
    const isDangerHeat =
      (typeof apparentTemp === "number" && apparentTemp >= HEAT_INDEX_DANGER_C) ||
      (typeof currentTemp === "number" && currentTemp >= DRY_TEMP_DANGER_C);
    const isCautionHeat =
      (typeof apparentTemp === "number" && apparentTemp >= HEAT_INDEX_CAUTION_C) ||
      (typeof currentTemp === "number" && currentTemp >= DRY_TEMP_CAUTION_C);
    const isRainy =
      rainChance >= 50 || ["rain", "showers", "thunderstorm", "drizzle"].includes(condition);

    const heatFlag = isDangerHeat || isCautionHeat;
    const apparentTempC =
      typeof apparentTemp === "number" ? Math.round(apparentTemp * 10) / 10 : null;

    let suggestedSetting: "indoor" | "outdoor" | "either" = "either";
    let advisoryLevel: WeatherAdvisoryLevel = "none";
    let advisoryReason: WeatherAdvisoryReason = "none";
    let hint: string | null = null;

    if (isThunderstorm || isHeavyRain || (isRainy && isStrongWind)) {
      suggestedSetting = "indoor";
      advisoryLevel = "warning";
      advisoryReason = isThunderstorm ? "thunderstorm" : "rain";
      hint = "Stormy weather ahead · Indoor play advised";
    } else if (isDangerHeat) {
      suggestedSetting = "indoor";
      advisoryLevel = "warning";
      advisoryReason = "heat";
      hint = "Extreme heat today · Stay indoors";
    } else if (isRainy) {
      suggestedSetting = "indoor";
      advisoryLevel = "caution";
      advisoryReason = "rain";
      hint = "Rain likely this afternoon · Indoor ideas";
    } else if (isCautionHeat) {
      suggestedSetting = "indoor";
      advisoryLevel = "caution";
      advisoryReason = "heat";
      hint = "High heat today · Indoor ideas";
    } else if (
      rainChance <= 20 &&
      typeof currentTemp === "number" &&
      currentTemp >= 20 &&
      currentTemp <= 30 &&
      !isStrongWind
    ) {
      suggestedSetting = "outdoor";
      advisoryLevel = "none";
      advisoryReason = "none";
      hint = "Good weather for outdoor play · Outdoor ideas";
    }

    const result: WeatherResponse = {
      condition,
      rainChance,
      heatFlag,
      apparentTempC,
      advisoryLevel,
      advisoryReason,
      suggestedSetting,
      hint,
      provenance: {
        source: "Open-Meteo",
        attribution: "Weather data by Open-Meteo.com",
        license: "CC BY 4.0"
      }
    };

    if (!weatherCache.has(cacheKey) && weatherCache.size >= CACHE_MAX_ENTRIES) {
      const oldestKey = weatherCache.keys().next().value;
      if (oldestKey !== undefined) weatherCache.delete(oldestKey);
    }
    weatherCache.set(cacheKey, { data: result, timestamp: now });

    return { response: result, fromCache: false };
  } catch {
    return { response: NEUTRAL_WEATHER_FALLBACK, fromCache: false };
  }
}
