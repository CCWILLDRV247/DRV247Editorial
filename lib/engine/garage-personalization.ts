import { VEHICLE_CATALOG } from "./catalog";
import { normalizeInterestList } from "./interest-taxonomy";

/** Query/hash keys used by the DRV247 garage → Editorial handoff. */
export const GARAGE_HANDOFF_KEYS = ["pv", "cars", "int"] as const;

export type ParsedGarageVehicle = {
  make: string;
  model: string;
  year: string;
  engineCc: string;
  fuel: string;
  colour: string;
  usage: string;
  extra: string[];
};

export type GaragePersonalization = {
  /** Numeric user id from `pv`. Absent when missing or not a positive integer. */
  userId?: number;
  /** All parsed vehicles (1 user → many cars). v1 rank uses unique makes only. */
  vehicles: ParsedGarageVehicle[];
  /** Unique catalog-normalised makes, first-seen order. */
  makes: string[];
  /** Recognised Editorial interest labels only; unknown slugs dropped. */
  interests: string[];
  hadPv: boolean;
  hadCars: boolean;
  hadInt: boolean;
};

type ParamMap = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function many(value: string | string[] | undefined): string[] {
  if (Array.isArray(value)) return value.flatMap((item) => item.split(","));
  if (!value) return [];
  return value.split(",");
}

function sanitizeToken(value: string): string {
  const token = value.replace(/\s+/g, " ").trim();
  if (!token || token.length > 80) return "";
  if (/[<>\u0000-\u001f]/.test(token)) return "";
  return token;
}

/** Map a garage make token onto the Editorial marque chip label when known. */
export function canonicalGarageMake(value: string): string {
  const token = sanitizeToken(value);
  if (!token) return "";
  const key = token.toLowerCase();
  for (const record of VEHICLE_CATALOG) {
    if (record.make.toLowerCase() === key) return record.make;
    if (record.aliases.some((alias) => alias.toLowerCase() === key)) return record.make;
  }
  return token;
}

export function parseGarageUserId(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n <= 0) return undefined;
  return n;
}

function uniqueMakes(tokens: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of tokens) {
    const make = canonicalGarageMake(token);
    if (!make) continue;
    const key = make.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(make);
  }
  return out;
}

function parseVehicle(raw: string): ParsedGarageVehicle | null {
  const fields = raw.split("~").map((field) => field.trim());
  const make = canonicalGarageMake(fields[0] ?? "");
  if (!make) return null;
  return {
    make,
    model: fields[1] ?? "",
    year: fields[2] ?? "",
    engineCc: fields[3] ?? "",
    fuel: fields[4] ?? "",
    colour: fields[5] ?? "",
    usage: fields[6] ?? "",
    extra: fields.slice(7).filter(Boolean),
  };
}

function readParam(params: URLSearchParams | ParamMap, key: string): string {
  if (params instanceof URLSearchParams) return params.get(key) ?? "";
  return first(params[key]);
}

function readCsvParam(params: URLSearchParams | ParamMap, key: string): string[] {
  if (params instanceof URLSearchParams) {
    const listed = params.getAll(key);
    if (listed.length) return listed.flatMap((item) => item.split(","));
    return [];
  }
  return many(params[key]);
}

function hasHandoffValue(value: string | string[] | undefined): boolean {
  if (value === undefined) return false;
  if (Array.isArray(value)) return value.some((item) => item.trim().length > 0);
  return value.trim().length > 0;
}

export function paramsHaveGarageHandoff(
  params: URLSearchParams | ParamMap | null | undefined,
): boolean {
  if (!params) return false;
  if (params instanceof URLSearchParams) {
    return GARAGE_HANDOFF_KEYS.some((key) => {
      const listed = params.getAll(key);
      return listed.some((item) => item.trim().length > 0);
    });
  }
  return GARAGE_HANDOFF_KEYS.some((key) => hasHandoffValue(params[key]));
}

function paramsFromFragmentOrQuery(raw: string): URLSearchParams {
  const trimmed = raw.trim();
  if (!trimmed) return new URLSearchParams();
  if (trimmed.startsWith("#") || trimmed.startsWith("?")) {
    return new URLSearchParams(trimmed.slice(1));
  }
  return new URLSearchParams(trimmed);
}

function collectGarageParams(
  source:
    | string
    | URL
    | URLSearchParams
    | ParamMap
    | { hash?: string; search?: string },
): URLSearchParams | ParamMap | null {
  if (source instanceof URLSearchParams) return source;
  if (source instanceof URL) {
    const merged = new URLSearchParams(source.search);
    const hashParams = paramsFromFragmentOrQuery(source.hash);
    for (const [key, value] of hashParams) merged.set(key, value);
    return merged;
  }
  if (typeof source === "string") {
    const trimmed = source.trim();
    if (!trimmed) return null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
      try {
        return collectGarageParams(new URL(trimmed));
      } catch {
        return paramsFromFragmentOrQuery(trimmed);
      }
    }
    return paramsFromFragmentOrQuery(trimmed);
  }
  if ("hash" in source || "search" in source) {
    const searchRaw = "search" in source ? source.search : undefined;
    const hashRaw = "hash" in source ? source.hash : undefined;
    if (typeof searchRaw === "string" || typeof hashRaw === "string") {
      const merged = new URLSearchParams(
        paramsFromFragmentOrQuery(typeof searchRaw === "string" ? searchRaw : ""),
      );
      const hashParams = paramsFromFragmentOrQuery(typeof hashRaw === "string" ? hashRaw : "");
      for (const [key, value] of hashParams) merged.set(key, value);
      return merged;
    }
  }
  return source;
}

/**
 * Parse garage personalization from a hash, query string, URL, or Next.js searchParams.
 * Hash values override query keys when both are present. Returns null when none of
 * `pv`, `cars`, or `int` are present.
 */
export function parseGaragePersonalization(
  source:
    | string
    | URL
    | URLSearchParams
    | ParamMap
    | { hash?: string; search?: string },
): GaragePersonalization | null {
  const params = collectGarageParams(source);
  if (!params || !paramsHaveGarageHandoff(params)) return null;

  const pvRaw = readParam(params, "pv");
  const hadPv = pvRaw.trim().length > 0;
  const userId = parseGarageUserId(pvRaw);

  const carTokens = readCsvParam(params, "cars").map((item) => item.trim()).filter(Boolean);
  const hadCars = carTokens.length > 0;
  const vehicles = carTokens
    .map((token) => parseVehicle(token))
    .filter((row): row is ParsedGarageVehicle => Boolean(row));

  const interestTokens = readCsvParam(params, "int").map((item) => item.trim()).filter(Boolean);
  const hadInt = readParam(params, "int").trim().length > 0 || interestTokens.length > 0;

  return {
    ...(userId != null ? { userId } : {}),
    vehicles,
    makes: uniqueMakes(vehicles.map((vehicle) => vehicle.make)),
    interests: normalizeInterestList(interestTokens),
    hadPv,
    hadCars,
    hadInt,
  };
}
