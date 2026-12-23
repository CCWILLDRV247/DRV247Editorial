import {
  canonicalMake,
  canonicalModel,
  foldIdentity,
  matchCatalogModel,
  modelImpliedByGeneration,
  soleCatalogGeneration,
  splitGenerationVariant,
  splitLeadingCatalogModel,
} from "./identity";
import type { RecommendVehicleInput } from "./types";

/** Query/hash keys used by the DRV247 garage → Editorial/intelligence handoff. */
export const GARAGE_HANDOFF_KEYS = ["pv", "cars", "int"] as const;

export const INTELLIGENCE_GARAGE_STORAGE_KEY = "drv247-intelligence-garage";

export const GARAGE_VEHICLE_ID_PREFIX = "garage:";

/** Canonical garage example approved by Chris Williams, 22 Dec 2026. */
export const CHRIS_GARAGE_URL =
  "https://www.drv247.com/#pv=719&cars=volkswagen~up~2013~999~petrol~white~daily,bmw~3%20series~2003~2171~petrol~silver~daily,porsche~911~2000~3600~petrol%2fgas~silver~daily,porsche~911~1990~3600~petrol~grey~show%20car,ferrari~f355~1997~3496~petrol~blue~show%20car,volkswagen~touran~2018~1968~diesel~grey~daily&int=modified,performance,styling,track";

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
  /** Numeric person id from `pv`. Absent when missing or not a positive integer. */
  userId?: number;
  vehicles: ParsedGarageVehicle[];
  /** Recognised only as a parse of the wire format. Intelligence does not use these (TBD). */
  interests: string[];
  hadPv: boolean;
  hadCars: boolean;
  hadInt: boolean;
};

export type IntelligenceGarageCar = {
  id: string;
  make: string;
  model: string;
  displayModel: string;
  /** Generation + variant for the picker, e.g. "964 Carrera 2". Empty when none. */
  displayDerivative: string;
  /** First-seen year when this identity appeared once. Null when two years collapsed. */
  year: number | null;
  generation: string | null;
  variant: string | null;
  label: string;
};

export type IntelligenceGarage = {
  userId?: number;
  cars: IntelligenceGarageCar[];
};

type ParamMap = Record<string, string | string[] | undefined>;

type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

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

export function parseGarageUserId(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n <= 0) return undefined;
  return n;
}

function parseVehicle(raw: string): ParsedGarageVehicle | null {
  const fields = raw.split("~").map((field) => field.trim());
  const make = canonicalMake(fields[0] ?? "") ?? sanitizeToken(fields[0] ?? "");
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

  const carTokens = readCsvParam(params, "cars")
    .map((item) => item.trim())
    .filter(Boolean);
  const hadCars = carTokens.length > 0;
  const vehicles = carTokens
    .map((token) => parseVehicle(token))
    .filter((row): row is ParsedGarageVehicle => Boolean(row));

  const interestTokens = readCsvParam(params, "int")
    .map((item) => sanitizeToken(item))
    .filter(Boolean);
  const hadInt = readParam(params, "int").trim().length > 0 || interestTokens.length > 0;
  const interests = [...new Set(interestTokens)];

  return {
    ...(userId != null ? { userId } : {}),
    vehicles,
    interests,
    hadPv,
    hadCars,
    hadInt,
  };
}

export function displayModelName(model: string): string {
  const trimmed = model.trim();
  if (!trimmed) return trimmed;
  if (/^[A-Z0-9]+(?:[-\s][A-Z0-9]+)*$/.test(trimmed) && /[A-Z]/.test(trimmed)) {
    return trimmed;
  }
  return trimmed
    .split(/\s+/)
    .map((part) => {
      if (/^\d/.test(part) && part === part.toLowerCase()) {
        return part.charAt(0).toUpperCase() + part.slice(1);
      }
      if (part === part.toUpperCase() && /[A-Z]/.test(part)) return part;
      return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
    })
    .join(" ");
}

export function garageVehicleId(
  make: string,
  model: string,
  generation?: string | null,
  variant?: string | null,
): string {
  const parts = [foldIdentity(make), foldIdentity(model)];
  if (generation?.trim()) parts.push(foldIdentity(generation));
  if (variant?.trim()) parts.push(foldIdentity(variant));
  return `${GARAGE_VEHICLE_ID_PREFIX}${parts.join(":")}`;
}

export function isGarageVehicleId(vehicleId: string | null | undefined): boolean {
  return Boolean(vehicleId?.startsWith(GARAGE_VEHICLE_ID_PREFIX));
}

function parseYear(raw: string | number | null | undefined): number | null {
  if (typeof raw === "number" && Number.isInteger(raw)) {
    return raw >= 1900 && raw <= 2100 ? raw : null;
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!/^\d{4}$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (n < 1900 || n > 2100) return null;
  return n;
}

function isAttributeToken(value: string): boolean {
  const folded = foldIdentity(value);
  return [
    "petrol",
    "diesel",
    "electric",
    "hybrid",
    "gas",
    "petrolgas",
    "white",
    "silver",
    "grey",
    "gray",
    "blue",
    "red",
    "black",
    "green",
    "yellow",
    "orange",
    "daily",
    "weekend",
    "show",
    "showcar",
    "track",
    "work",
  ].includes(folded);
}

function mergeVariant(left: string | null, right: string | null): string | null {
  const a = left?.trim() || "";
  const b = right?.trim() || "";
  if (!a) return b || null;
  if (!b) return a || null;
  if (foldIdentity(a) === foldIdentity(b)) return a;
  if (foldIdentity(a).includes(foldIdentity(b))) return a;
  if (foldIdentity(b).includes(foldIdentity(a))) return b;
  return `${a} ${b}`.trim();
}

function derivativeTokens(vehicle: ParsedGarageVehicle): string[] {
  const tokens: string[] = [];
  const yearIsYear = parseYear(vehicle.year) != null;
  if (!yearIsYear && sanitizeToken(vehicle.year)) {
    tokens.push(vehicle.year);
  }
  for (const extra of vehicle.extra) {
    const token = sanitizeToken(extra);
    if (token) tokens.push(token);
  }
  return tokens;
}

export function displayDerivativeName(
  model: string,
  generation: string | null,
  variant: string | null,
): string {
  const parts: string[] = [];
  if (generation && foldIdentity(generation) !== foldIdentity(model)) {
    parts.push(generation);
  }
  if (
    variant &&
    foldIdentity(variant) !== foldIdentity(model) &&
    foldIdentity(variant) !== foldIdentity(generation ?? "")
  ) {
    parts.push(displayModelName(variant));
  }
  return parts.join(" ").trim();
}

/**
 * Map garage tokens onto make + model + generation + variant.
 * Extra / shifted tokens become generation/variant. Model is never dropped
 * when a catalogue model is present or a generation implies one (964 → 911).
 */
export function resolveGarageCarIdentity(vehicle: ParsedGarageVehicle): {
  make: string;
  model: string;
  generation: string | null;
  variant: string | null;
  year: number | null;
} | null {
  const make = canonicalMake(vehicle.make) ?? sanitizeToken(vehicle.make);
  if (!make) return null;

  let model = matchCatalogModel(make, vehicle.model);
  let generation: string | null = null;
  let variant: string | null = null;
  const leftovers: string[] = [];

  const leading = !model ? splitLeadingCatalogModel(make, vehicle.model) : null;
  if (leading) {
    model = leading.model;
    if (leading.rest) leftovers.push(leading.rest);
  } else if (!model && sanitizeToken(vehicle.model)) {
    leftovers.push(vehicle.model);
  }

  leftovers.push(...derivativeTokens(vehicle));

  for (const token of leftovers) {
    const split = splitGenerationVariant(make, model, token);
    if (split.generation) {
      generation = generation ?? split.generation;
      if (split.variant) variant = mergeVariant(variant, split.variant);
      continue;
    }
    if (split.variant && !isAttributeToken(split.variant)) {
      variant = mergeVariant(variant, split.variant);
    }
  }

  if (!model && generation) {
    model = modelImpliedByGeneration(make, generation);
  }
  if (!model) {
    model = canonicalModel(make, vehicle.model) ?? sanitizeToken(vehicle.model);
  }
  if (!model) return null;
  if (variant && foldIdentity(variant) === foldIdentity(model)) variant = null;
  if (generation && foldIdentity(generation) === foldIdentity(variant ?? "")) {
    variant = null;
  }

  if (!generation) generation = soleCatalogGeneration(make, model);
  const year = parseYear(vehicle.year) ?? parseYear(vehicle.engineCc);

  return { make, model, generation, variant, year };
}

export function uniqueCarsFromHandoff(
  parsed: GaragePersonalization | null | undefined,
): IntelligenceGarageCar[] {
  if (!parsed) return [];
  const seen = new Map<string, IntelligenceGarageCar & { years: Set<number> }>();
  const order: string[] = [];

  for (const vehicle of parsed.vehicles) {
    const resolved = resolveGarageCarIdentity(vehicle);
    if (!resolved) continue;
    const { make, model, generation, variant } = resolved;
    const id = garageVehicleId(make, model, generation, variant);
    const year = resolved.year;
    const existing = seen.get(id);
    if (existing) {
      if (year != null) existing.years.add(year);
      existing.year = existing.years.size === 1 ? [...existing.years][0]! : null;
      continue;
    }
    const years = new Set<number>();
    if (year != null) years.add(year);
    const displayModel = displayModelName(model);
    const displayDerivative = displayDerivativeName(model, generation, variant);
    const label = [make, displayModel, displayDerivative].filter(Boolean).join(" ");
    seen.set(id, {
      id,
      make,
      model,
      displayModel,
      displayDerivative,
      year,
      generation,
      variant,
      label,
      years,
    });
    order.push(id);
  }

  return order.map((id) => {
    const row = seen.get(id)!;
    return {
      id: row.id,
      make: row.make,
      model: row.model,
      displayModel: row.displayModel,
      displayDerivative: row.displayDerivative,
      year: row.year,
      generation: row.generation,
      variant: row.variant,
      label: row.label,
    };
  });
}

export function intelligenceGarageFromHandoff(
  parsed: GaragePersonalization | null | undefined,
): IntelligenceGarage | null {
  if (!parsed) return null;
  return {
    ...(parsed.userId != null ? { userId: parsed.userId } : {}),
    cars: uniqueCarsFromHandoff(parsed),
  };
}

export function garageVehicleFromInput(
  vehicle: RecommendVehicleInput,
  userId?: string | number | null,
) {
  const make = canonicalMake(vehicle.make) ?? vehicle.make.trim();
  const model = canonicalModel(make, vehicle.model) ?? vehicle.model.trim();
  const pv =
    typeof userId === "number"
      ? userId
      : typeof userId === "string"
        ? parseGarageUserId(userId.replace(/^pv:/, ""))
        : undefined;
  const variant = vehicle.variant?.trim() || null;
  const generation =
    vehicle.generation?.trim() || soleCatalogGeneration(make, model) || null;
  return {
    id: garageVehicleId(make, model, generation, variant),
    userId: pv != null ? `pv:${pv}` : "garage",
    make,
    model,
    generation,
    variant,
    year: parseYear(vehicle.year ?? null),
    engine: null,
    fuel: null,
    transmission: null,
    body: null,
    powerBhp: null,
    registration: null,
    specification: null,
  };
}

export function persistIntelligenceGarage(garage: IntelligenceGarage, storage: StorageLike) {
  storage.setItem(INTELLIGENCE_GARAGE_STORAGE_KEY, JSON.stringify(garage));
}

export function readIntelligenceGarage(storage: StorageLike): IntelligenceGarage | null {
  const raw = storage.getItem(INTELLIGENCE_GARAGE_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as IntelligenceGarage;
    if (!parsed || !Array.isArray(parsed.cars)) return null;
    return {
      ...parsed,
      cars: parsed.cars.map((car) => ({
        ...car,
        displayDerivative: car.displayDerivative ?? "",
        variant: car.variant ?? null,
      })),
    };
  } catch {
    return null;
  }
}

function carsParamFromSource(source: { hash?: string; search?: string }): string {
  const hashParams = paramsFromFragmentOrQuery(source.hash ?? "");
  const searchParams = paramsFromFragmentOrQuery(source.search ?? "");
  return hashParams.get("cars") || searchParams.get("cars") || "";
}

/**
 * Client ingest for `/intelligence`. Hash overrides query. Shareable URL keeps `cars=`
 * and drops `pv` (identity only, not ranked, not on the URL).
 */
export function intelligenceHandoffFromLocation(location: {
  pathname: string;
  hash?: string;
  search?: string;
}): { garage: IntelligenceGarage; replaceHref?: string } | null {
  const parsed = parseGaragePersonalization(location);
  if (!parsed) return null;
  const garage = intelligenceGarageFromHandoff(parsed);
  if (!garage) return null;

  const hashHasHandoff = paramsHaveGarageHandoff(paramsFromFragmentOrQuery(location.hash ?? ""));
  const searchParams = paramsFromFragmentOrQuery(location.search ?? "");
  const pvOnUrl = Boolean(searchParams.get("pv")?.trim()) || /(?:^|[?#&])pv=/.test(location.hash ?? "");
  const carsRaw = carsParamFromSource(location);

  const shouldRewrite = hashHasHandoff || pvOnUrl || Boolean(searchParams.get("int")?.trim());
  if (!shouldRewrite) return { garage };

  const next = new URLSearchParams();
  if (carsRaw.trim()) next.set("cars", carsRaw);
  const query = next.toString();
  const pathname = location.pathname || "/intelligence";
  return { garage, replaceHref: query ? `${pathname}?${query}` : pathname };
}
