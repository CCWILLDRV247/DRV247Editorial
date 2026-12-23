import { VEHICLE_CATALOG } from "@/lib/engine/catalog";

export function foldIdentity(value: string | null | undefined): string {
  return (value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function canonicalMake(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  const folded = foldIdentity(raw);
  for (const record of VEHICLE_CATALOG) {
    if (foldIdentity(record.make) === folded) return record.make;
    if (record.aliases.some((alias) => foldIdentity(alias) === folded)) return record.make;
  }
  return raw.trim();
}

function modelsForMake(make: string | null | undefined) {
  const makeName = canonicalMake(make);
  return VEHICLE_CATALOG.filter((record) => !makeName || record.make === makeName).flatMap(
    (record) => record.models.map((model) => ({ make: record.make, model })),
  );
}

/** Catalogue model name only. Does not fall back to the raw token. */
export function matchCatalogModel(
  make: string | null | undefined,
  raw: string | null | undefined,
): string | null {
  if (!raw?.trim()) return null;
  const folded = foldIdentity(raw);
  for (const entry of modelsForMake(make)) {
    if (foldIdentity(entry.model.name) === folded) return entry.model.name;
    if (entry.model.aliases.some((alias) => foldIdentity(alias) === folded)) {
      return entry.model.name;
    }
  }
  return null;
}

export function canonicalModel(
  make: string | null | undefined,
  raw: string | null | undefined,
): string | null {
  if (!raw?.trim()) return null;
  return matchCatalogModel(make, raw) ?? raw.trim();
}

/**
 * If the token starts with a catalogue model name, return that name and the rest.
 * Aliases are not used here — "Carrera 2" must not become 911 + "2".
 */
export function splitLeadingCatalogModel(
  make: string | null | undefined,
  raw: string | null | undefined,
): { model: string; rest: string } | null {
  const token = raw?.trim() ?? "";
  if (!token) return null;
  const words = token.split(/\s+/);
  const names = [
    ...new Set(modelsForMake(make).map((entry) => entry.model.name)),
  ].sort((left, right) => right.split(/\s+/).length - left.split(/\s+/).length);
  for (const name of names) {
    const nameWords = name.split(/\s+/);
    if (nameWords.length > words.length) continue;
    const head = words.slice(0, nameWords.length);
    if (head.every((word, index) => foldIdentity(word) === foldIdentity(nameWords[index] ?? ""))) {
      const rest = words.slice(nameWords.length).join(" ").trim();
      if (!rest && foldIdentity(token) === foldIdentity(name)) return null;
      return { model: name, rest };
    }
  }
  return null;
}

/** 964 uniquely means 911. E46 does not uniquely mean M3 — do not guess. */
export function modelImpliedByGeneration(
  make: string | null | undefined,
  generation: string | null | undefined,
): string | null {
  if (!generation?.trim()) return null;
  const folded = foldIdentity(generation);
  const hits = modelsForMake(make).filter((entry) => {
    if (!entry.model.generationImpliesModel) return false;
    return (entry.model.generations ?? []).some((item) => foldIdentity(item) === folded);
  });
  return hits.length === 1 ? hits[0]?.model.name ?? null : null;
}

export function matchCatalogGeneration(
  make: string | null | undefined,
  model: string | null | undefined,
  raw: string | null | undefined,
): string | null {
  if (!raw?.trim()) return null;
  const folded = foldIdentity(raw);
  const modelName = matchCatalogModel(make, model);
  const entries = modelsForMake(make).filter(
    (entry) => !modelName || entry.model.name === modelName,
  );
  let best: string | null = null;
  for (const entry of entries) {
    for (const generation of entry.model.generations ?? []) {
      const genFold = foldIdentity(generation);
      if (!genFold || !folded.includes(genFold)) continue;
      if (!best || genFold.length > foldIdentity(best).length) best = generation;
    }
  }
  return best;
}

/** Split "964 Carrera 2" into generation 964 + variant Carrera 2. */
export function splitGenerationVariant(
  make: string | null | undefined,
  model: string | null | undefined,
  raw: string | null | undefined,
): { generation: string | null; variant: string | null } {
  const token = raw?.trim() ?? "";
  if (!token) return { generation: null, variant: null };
  const generation = matchCatalogGeneration(make, model, token);
  if (!generation) return { generation: null, variant: token };
  const genFold = foldIdentity(generation);
  const tokenFold = foldIdentity(token);
  if (tokenFold === genFold) return { generation, variant: null };
  const words = token.split(/\s+/);
  const leftover = words
    .filter((word) => foldIdentity(word) !== genFold)
    .join(" ")
    .trim();
  return { generation, variant: leftover || null };
}

/** Only when the gazetteer lists exactly one generation for this model. Never guess 964 vs 996. */
export function soleCatalogGeneration(
  make: string | null | undefined,
  model: string | null | undefined,
): string | null {
  const makeName = canonicalMake(make);
  const modelName = canonicalModel(makeName, model);
  if (!makeName || !modelName) return null;
  for (const record of VEHICLE_CATALOG) {
    if (record.make !== makeName) continue;
    for (const entry of record.models) {
      if (entry.name !== modelName) continue;
      const generations = entry.generations ?? [];
      return generations.length === 1 ? generations[0] : null;
    }
  }
  return null;
}

export function canonicalGeneration(
  make: string | null | undefined,
  model: string | null | undefined,
  raw: string | null | undefined,
): string | null {
  if (!raw?.trim()) return null;
  const folded = foldIdentity(raw);
  const makeName = canonicalMake(make);
  const modelName = canonicalModel(makeName, model);
  for (const record of VEHICLE_CATALOG) {
    if (makeName && record.make !== makeName) continue;
    for (const entry of record.models) {
      if (modelName && entry.name !== modelName) continue;
      for (const generation of entry.generations ?? []) {
        if (foldIdentity(generation) === folded) return generation;
      }
    }
  }
  return raw.trim();
}

export function identityEquals(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  if (!left || !right) return false;
  return foldIdentity(left) === foldIdentity(right);
}

export function engineEquals(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  if (!left || !right) return false;
  return foldIdentity(left) === foldIdentity(right);
}

export function formatVehicleName(vehicle: {
  year?: number | null;
  make: string;
  model: string;
  generation?: string | null;
  variant?: string | null;
}): string {
  return [vehicle.year, vehicle.make, vehicle.model, vehicle.generation, vehicle.variant]
    .filter((part) => part !== null && part !== undefined && String(part).length)
    .join(" ");
}
