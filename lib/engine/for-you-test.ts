import {
  EDITORIAL_LOCATIONS,
  DRV247_USER_INTERESTS,
  VEHICLE_CATALOG,
  isKnownInterest,
} from "./catalog";
import {
  parseGaragePersonalization,
  parseGarageUserId,
  type GaragePersonalization,
} from "./garage-personalization";
import { canonicalInterest, interestsMatch } from "./personalize";

export const FOR_YOU_TEST_STORAGE_KEY = "drv247-for-you-test";

export type ForYouDemoId = "A" | "B" | "C" | "D";

export type ForYouTestProfile = {
  preset?: ForYouDemoId;
  /** Cross-experience identity from garage `pv`. Not used for ranking. */
  userId?: number;
  /** First marque — kept for single-make call sites and demo presets. */
  make?: string;
  /** All selected marques (personalisation modal / filter panel). */
  makes?: string[];
  model?: string;
  generation?: string;
  variant?: string;
  interests: string[];
  location?: string;
};

/** Normalised marque list: `makes` when set, else legacy single `make`. */
export function profileMakes(profile: ForYouTestProfile): string[] {
  if (profile.makes?.length) return [...profile.makes];
  if (profile.make) return [profile.make];
  return [];
}

function uniqueMakes(tokens: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of tokens) {
    const key = norm(token);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(token);
  }
  return out;
}

/** Switchable test garages. Not production scoring. Same corpus, different rank. */
export const FOR_YOU_DEMO_PROFILES: Record<
  ForYouDemoId,
  ForYouTestProfile & { id: ForYouDemoId; label: string }
> = {
  A: {
    id: "A",
    label: "Ferrari F355 GTB",
    preset: "A",
    make: "Ferrari",
    model: "F355",
    variant: "GTB",
    interests: ["Classic", "Performance"],
  },
  B: {
    id: "B",
    label: "Porsche 964 C2",
    preset: "B",
    make: "Porsche",
    model: "911",
    generation: "964",
    variant: "C2",
    interests: ["Aircooled", "Classic", "Track"],
  },
  C: {
    id: "C",
    label: "Nissan Skyline",
    preset: "C",
    make: "Nissan",
    model: "Skyline",
    interests: ["JDM", "Modified", "Performance"],
  },
  D: {
    id: "D",
    label: "BMW M3",
    preset: "D",
    make: "BMW",
    model: "M3",
    interests: ["Performance", "Motorsport", "Modified"],
  },
};

export function isForYouDemoId(value: string | undefined): value is ForYouDemoId {
  return value === "A" || value === "B" || value === "C" || value === "D";
}

export type ForYouTestCatalog = {
  makes: {
    name: string;
    models: { name: string; generations: string[]; variants: string[] }[];
  }[];
  interests: string[];
  locations: string[];
};

export type LiveTaxonomy = {
  entities: { kind: string; name: string; make?: string | null; model?: string | null }[];
  interests: string[];
  locations: string[];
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

/** Keep query tokens as the user typed them, including off-catalog Honda/Civic. */
export function sanitizeFilterToken(value: string): string {
  const token = value.replace(/\s+/g, " ").trim();
  if (!token || token.length > 80) return "";
  if (/[<>\u0000-\u001f]/.test(token)) return "";
  return token;
}

export function parseForYouTestProfile(
  params: Record<string, string | string[] | undefined> | URLSearchParams,
): ForYouTestProfile {
  const get = (key: string) => {
    if (params instanceof URLSearchParams) return params.get(key) ?? "";
    return first(params[key]);
  };
  const getAll = (key: string) => {
    if (params instanceof URLSearchParams) {
      const listed = params.getAll(key);
      const csv = params.get("interests");
      return [...listed, ...(csv ? csv.split(",") : [])];
    }
    if (key === "interest") return [...many(params.interest), ...many(params.interests)];
    return many(params[key]);
  };

  const presetRaw = sanitizeFilterToken(get("profile") || get("preset")).toUpperCase();
  const preset = isForYouDemoId(presetRaw) ? presetRaw : undefined;
  const demo = preset ? FOR_YOU_DEMO_PROFILES[preset] : undefined;
  const garage = parseGaragePersonalization(params);
  const interests = [
    ...new Set(
      [...(demo?.interests ?? []), ...getAll("interest")]
        .map((item) => sanitizeFilterToken(item))
        .map((item) => canonicalInterest(item))
        .filter(Boolean),
    ),
  ];
  if (
    demo &&
    !get("make") &&
    !getAll("make").length &&
    !get("model") &&
    !getAll("interest").length &&
    !garage?.hadCars &&
    !garage?.hadInt
  ) {
    const demoMakes = demo.make ? [demo.make] : [];
    return applyGarageHandoffToProfile(
      {
        preset: demo.preset,
        make: demo.make,
        ...(demoMakes.length ? { makes: demoMakes } : {}),
        model: demo.model,
        generation: demo.generation,
        variant: demo.variant,
        interests: [...demo.interests],
        location: demo.location,
      },
      garage,
    );
  }
  const parsedMakes = uniqueMakes(
    getAll("make")
      .map((item) => sanitizeFilterToken(item))
      .filter(Boolean),
  );
  const makes = parsedMakes.length ? parsedMakes : demo?.make ? [demo.make] : [];
  const userId = parseGarageUserId(get("pv"));
  const profile: ForYouTestProfile = {
    ...(preset ? { preset } : {}),
    ...(userId != null ? { userId } : {}),
    make: makes[0] || sanitizeFilterToken(get("make")) || demo?.make,
    ...(makes.length ? { makes } : {}),
    model: sanitizeFilterToken(get("model")) || demo?.model,
    generation: sanitizeFilterToken(get("generation")) || demo?.generation,
    variant: sanitizeFilterToken(get("variant")) || demo?.variant,
    interests: interests.length ? interests : (demo?.interests ?? []),
    location: sanitizeFilterToken(get("location")) || demo?.location,
  };
  return applyGarageHandoffToProfile(profile, garage);
}

/** Garage `cars`/`int`/`pv` overlay. Ranking stays make + interest only. */
export function applyGarageHandoffToProfile(
  profile: ForYouTestProfile,
  garage: GaragePersonalization | null,
): ForYouTestProfile {
  if (!garage) return profile;
  const next: ForYouTestProfile = { ...profile };
  if (garage.userId != null) next.userId = garage.userId;
  if (garage.hadCars) {
    next.make = garage.makes[0];
    if (garage.makes.length) next.makes = garage.makes;
    else {
      delete next.make;
      delete next.makes;
    }
    // v1: unique makes only — do not rank on model/year/cc/fuel/colour/usage.
    delete next.model;
    delete next.generation;
    delete next.variant;
  }
  if (garage.hadInt) next.interests = garage.interests;
  return next;
}

export function forYouTestIsActive(profile: ForYouTestProfile) {
  return Boolean(
    profileMakes(profile).length ||
      profile.model ||
      profile.generation ||
      profile.variant ||
      profile.interests.length ||
      profile.location,
  );
}

export function articleMatchesForYouTest(
  extras: {
    makes: string[];
    models: string[];
    generations?: string[];
    variants?: string[];
    interests: string[];
    locations: string[];
  },
  profile: ForYouTestProfile,
): boolean {
  if (!forYouTestIsActive(profile)) return true;
  const makes = extras.makes.map(norm);
  const models = extras.models.map(norm);
  const generations = (extras.generations ?? []).map(norm);
  const variants = (extras.variants ?? []).map(norm);
  const interests = extras.interests.map((item) => norm(canonicalInterest(item)));
  const locations = extras.locations.map(norm);
  const selectedMakes = profileMakes(profile);
  if (
    selectedMakes.length &&
    !profile.model &&
    !profile.generation &&
    !profile.variant &&
    !selectedMakes.some((item) => makes.includes(norm(item)))
  ) {
    return false;
  }
  if (
    profile.model &&
    profile.make &&
    !makes.includes(norm(profile.make))
  ) {
    return false;
  }
  if (profile.model && !models.includes(norm(profile.model))) return false;
  if (profile.generation && !generations.includes(norm(profile.generation))) return false;
  if (profile.variant && !variants.includes(norm(profile.variant))) return false;
  if (
    profile.interests.length &&
    !profile.interests.some((interest) =>
      interests.some((articleInterest) => interestsMatch(articleInterest, interest)),
    )
  ) {
    return false;
  }
  if (profile.location && !locations.includes(norm(profile.location))) return false;
  return true;
}

function norm(value: string) {
  return value.toLowerCase().trim();
}

export function forYouTestSummary(profile: ForYouTestProfile) {
  const parts = [
    [profile.make, profile.model, profile.generation, profile.variant].filter(Boolean).join(" "),
    profile.interests.join(" · "),
    profile.location,
  ].filter(Boolean);
  return parts.join(" · ");
}

/** In-app magazine query. Never includes `pv` (shareable story / nav URLs). */
export function forYouTestSearchString(profile: ForYouTestProfile) {
  const params = new URLSearchParams();
  if (profile.preset) params.set("profile", profile.preset);
  for (const make of profileMakes(profile)) params.append("make", make);
  if (profile.model) params.set("model", profile.model);
  if (profile.generation) params.set("generation", profile.generation);
  if (profile.variant) params.set("variant", profile.variant);
  for (const interest of profile.interests) params.append("interest", interest);
  if (profile.location) params.set("location", profile.location);
  return params.toString();
}

/** Filter panel + magazine links: make and interests only (strips legacy dimensions and `pv`). */
export function forYouTestFilterSearchString(profile: ForYouTestProfile) {
  const params = new URLSearchParams();
  for (const make of profileMakes(profile)) params.append("make", make);
  for (const interest of profile.interests) params.append("interest", interest);
  return params.toString();
}

/**
 * localStorage payload. Same shape existing readers parse as URLSearchParams,
 * plus optional `pv` for cross-experience identity. Never use this string on
 * shareable magazine / story URLs.
 */
export function forYouTestStorageString(profile: ForYouTestProfile) {
  const params = new URLSearchParams(forYouTestFilterSearchString(profile));
  if (profile.userId != null) params.set("pv", String(profile.userId));
  return params.toString();
}

export function mergeStoredUserId(
  profile: ForYouTestProfile,
  storedQuery?: string | null,
): ForYouTestProfile {
  if (profile.userId != null) return profile;
  const raw = storedQuery?.trim();
  if (!raw) return profile;
  const stored = parseForYouTestProfile(new URLSearchParams(raw));
  if (stored.userId == null) return profile;
  return { ...profile, userId: stored.userId };
}

type ProfileStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

/** Write make + interests + `pv` to `drv247-for-you-test`. Preserves stored userId when omitted. */
export function persistForYouTestProfile(
  profile: ForYouTestProfile,
  storage: ProfileStorage,
): string {
  const next = mergeStoredUserId(profile, storage.getItem(FOR_YOU_TEST_STORAGE_KEY));
  const query = forYouTestStorageString(next);
  if (query) storage.setItem(FOR_YOU_TEST_STORAGE_KEY, query);
  else storage.removeItem(FOR_YOU_TEST_STORAGE_KEY);
  return query;
}

/**
 * Hash is client-only; rewrite it to the existing make/interest query so ranking
 * hydrates. Query-string garage handoff is already visible to SSR — persist only.
 * `pv` stays in localStorage, not on the rewritten URL.
 */
export function garageHandoffFromLocation(input: {
  pathname: string;
  hash?: string;
  search?: string;
}): { profile: ForYouTestProfile; replaceHref?: string } | null {
  const hash = input.hash?.trim() ?? "";
  const search = input.search?.trim() ?? "";
  const fromHash = parseGaragePersonalization(hash);
  const fromSearch = parseGaragePersonalization(search);
  const garage = fromHash ?? fromSearch;
  if (!garage) return null;

  const sourceParams = fromHash
    ? new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash)
    : new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const profile = parseForYouTestProfile(sourceParams);

  if (fromHash) {
    const filter = forYouTestFilterSearchString(profile);
    return {
      profile,
      replaceHref: filter ? `${input.pathname}?${filter}` : input.pathname,
    };
  }
  return { profile };
}

export function forYouTestFilterSummary(profile: ForYouTestProfile) {
  const marques = profileMakes(profile).join(" · ");
  const parts = [marques, profile.interests.join(" · ")].filter(Boolean);
  return parts.join(" · ");
}

export function withTestQuery(href: string, query?: string) {
  if (!query) return href;
  return `${href}${href.includes("?") ? "&" : "?"}${query}`;
}

function upsertMake(
  makes: Map<string, ForYouTestCatalog["makes"][number]>,
  name: string,
) {
  const token = sanitizeFilterToken(name);
  if (!token) return null;
  const key = norm(token);
  const existing = makes.get(key);
  if (existing) return existing;
  const created = { name: token, models: [] as ForYouTestCatalog["makes"][number]["models"] };
  makes.set(key, created);
  return created;
}

function upsertModel(
  make: ForYouTestCatalog["makes"][number] | null,
  name: string,
) {
  const token = sanitizeFilterToken(name);
  if (!make || !token) return null;
  const key = norm(token);
  const existing = make.models.find((model) => norm(model.name) === key);
  if (existing) return existing;
  const created = { name: token, generations: [] as string[], variants: [] as string[] };
  make.models.push(created);
  return created;
}

function upsertValue(list: string[], name: string) {
  const token = sanitizeFilterToken(name);
  if (!token) return;
  if (list.some((item) => norm(item) === norm(token))) return;
  list.push(token);
}

/** Gazetteer plus any live story entities, including off-catalog marques. */
export function buildForYouTestCatalog(live?: LiveTaxonomy): ForYouTestCatalog {
  const makes = new Map<string, ForYouTestCatalog["makes"][number]>();
  const interests: string[] = [];
  const locations: string[] = [];

  for (const record of VEHICLE_CATALOG) {
    const make = upsertMake(makes, record.make);
    for (const model of record.models) {
      const node = upsertModel(make, model.name);
      for (const generation of model.generations ?? []) upsertValue(node?.generations ?? [], generation);
      for (const variant of model.variants ?? []) upsertValue(node?.variants ?? [], variant);
    }
  }
  const porsche = upsertMake(makes, "Porsche");
  const nineEleven = upsertModel(porsche, "911");
  upsertValue(nineEleven?.variants ?? [], "GT3");
  upsertValue(nineEleven?.variants ?? [], "Carrera RS");

  for (const interest of DRV247_USER_INTERESTS) upsertValue(interests, interest);
  for (const location of EDITORIAL_LOCATIONS) upsertValue(locations, location);

  for (const entity of live?.entities ?? []) {
    if (entity.kind === "make") {
      upsertMake(makes, entity.name);
      continue;
    }
    const make = upsertMake(makes, entity.make || "");
    if (entity.kind === "model") {
      upsertModel(make, entity.name);
      continue;
    }
    if (entity.kind === "generation") {
      const model = upsertModel(make, entity.model || "");
      upsertValue(model?.generations ?? [], entity.name);
      continue;
    }
    if (entity.kind === "variant") {
      const model = upsertModel(make, entity.model || "");
      upsertValue(model?.variants ?? [], entity.name);
    }
  }
  for (const interest of live?.interests ?? []) {
    const canonical = canonicalInterest(interest);
    if (isKnownInterest(canonical)) upsertValue(interests, canonical);
  }
  for (const location of live?.locations ?? []) upsertValue(locations, location);

  const sortedMakes = [...makes.values()]
    .map((make) => ({
      name: make.name,
      models: make.models
        .map((model) => ({
          name: model.name,
          generations: [...model.generations].sort((a, b) => a.localeCompare(b)),
          variants: [...model.variants].sort((a, b) => a.localeCompare(b)),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    makes: sortedMakes,
    interests: interests.sort((a, b) => a.localeCompare(b)),
    locations: locations.sort((a, b) => a.localeCompare(b)),
  };
}

export function forYouTestCatalog(live?: LiveTaxonomy): ForYouTestCatalog {
  return buildForYouTestCatalog(live);
}

function catalogToLive(catalog: ForYouTestCatalog): LiveTaxonomy {
  const entities: LiveTaxonomy["entities"] = [];
  for (const make of catalog.makes) {
    entities.push({ kind: "make", name: make.name, make: make.name });
    for (const model of make.models) {
      entities.push({ kind: "model", name: model.name, make: make.name, model: model.name });
      for (const generation of model.generations) {
        entities.push({
          kind: "generation",
          name: generation,
          make: make.name,
          model: model.name,
        });
      }
      for (const variant of model.variants) {
        entities.push({
          kind: "variant",
          name: variant,
          make: make.name,
          model: model.name,
        });
      }
    }
  }
  return {
    entities,
    interests: catalog.interests,
    locations: catalog.locations,
  };
}

export function withProfileInCatalog(
  catalog: ForYouTestCatalog,
  profile: ForYouTestProfile,
): ForYouTestCatalog {
  const live = catalogToLive(catalog);
  return buildForYouTestCatalog({
    entities: [
      ...live.entities,
      ...profileMakes(profile).map((make) => ({ kind: "make", name: make, make })),
      ...(profile.model
        ? [{ kind: "model", name: profile.model, make: profile.make ?? null, model: profile.model }]
        : []),
      ...(profile.generation
        ? [
            {
              kind: "generation",
              name: profile.generation,
              make: profile.make ?? null,
              model: profile.model ?? null,
            },
          ]
        : []),
      ...(profile.variant
        ? [
            {
              kind: "variant",
              name: profile.variant,
              make: profile.make ?? null,
              model: profile.model ?? null,
            },
          ]
        : []),
    ],
    interests: [...live.interests, ...profile.interests],
    locations: [...live.locations, ...(profile.location ? [profile.location] : [])],
  });
}
