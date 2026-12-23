import { NextResponse } from "next/server";
import { recommend } from "@/lib/intelligence";
import {
  parseGaragePersonalization,
  parseGarageUserId,
  uniqueCarsFromHandoff,
} from "@/lib/intelligence/garage-handoff";
import type {
  BuildInput,
  Intent,
  MaintainInput,
  RecommendVehicleInput,
} from "@/lib/intelligence/types";
import { INTENTS } from "@/lib/intelligence/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function parseObjectives(value: string | null): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function vehicleFromSearchParams(searchParams: URLSearchParams): {
  vehicleId?: string;
  vehicle?: RecommendVehicleInput;
} {
  const make = searchParams.get("make")?.trim() ?? "";
  const model = searchParams.get("model")?.trim() ?? "";
  if (make && model) {
    const yearRaw = searchParams.get("year");
    const year = yearRaw && /^\d{4}$/.test(yearRaw) ? Number(yearRaw) : null;
    return { vehicle: { make, model, year } };
  }
  const vehicleId =
    searchParams.get("vehicleId")?.trim() || searchParams.get("vehicle")?.trim() || "";
  if (vehicleId) return { vehicleId };
  const parsed = parseGaragePersonalization(searchParams);
  const cars = uniqueCarsFromHandoff(parsed);
  if (cars[0]) {
    return {
      vehicle: {
        make: cars[0].make,
        model: cars[0].model,
        year: cars[0].year,
        generation: cars[0].generation,
        variant: cars[0].variant,
      },
    };
  }
  return {};
}

function fromSearchParams(searchParams: URLSearchParams) {
  const intent = (searchParams.get("intent") ?? "build") as Intent;
  const { vehicleId, vehicle } = vehicleFromSearchParams(searchParams);
  const pv = parseGarageUserId(searchParams.get("pv") ?? "");
  const debug = searchParams.get("debug") === "1";
  const build: BuildInput | undefined =
    intent === "build"
      ? {
          type: searchParams.get("type") ?? "fast-street",
          objectives: parseObjectives(searchParams.get("objectives")),
          usage: searchParams.get("usage") ?? undefined,
          style: searchParams.get("style") ?? undefined,
          budget: searchParams.get("budget") ?? undefined,
          intensity: searchParams.get("intensity") ?? undefined,
        }
      : undefined;
  const maintain: MaintainInput | undefined =
    intent === "maintain"
      ? {
          type: searchParams.get("type") ?? "replace",
          component: searchParams.get("component") ?? "",
          grade: (searchParams.get("grade") ?? undefined) as MaintainInput["grade"],
          urgency: searchParams.get("urgency") ?? undefined,
          notes: searchParams.get("notes") ?? undefined,
        }
      : undefined;
  return {
    intent,
    vehicleId,
    vehicle,
    userId: searchParams.get("user") ?? (pv != null ? String(pv) : undefined),
    build,
    maintain,
    debug,
  };
}

function serializeResult(
  result: Awaited<ReturnType<typeof recommend>>,
  debug: boolean,
) {
  return {
    mode: result.mode,
    vehicle: {
      id: result.vehicle.id,
      make: result.vehicle.make,
      model: result.vehicle.model,
      generation: result.vehicle.generation,
      variant: result.vehicle.variant,
      year: result.vehicle.year,
      engine: result.vehicle.engine,
    },
    recommendations: result.recommendations.map((card) => ({
      kind: card.kind,
      name: card.name,
      image: card.image,
      manufacturer: card.manufacturer,
      category: card.category,
      price: card.price,
      currency: card.currency,
      supplier: card.supplier,
      fitmentLabel: card.fitmentLabel,
      fitmentConfidence: card.fitmentConfidence,
      reasons: card.reasons,
      url: card.url,
      recommendationConfidence: card.recommendationConfidence,
      location: card.location ?? null,
    })),
    ...(debug ? { trace: result.trace } : {}),
  };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const payload = fromSearchParams(searchParams);
  return run(payload);
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    intent?: Intent;
    vehicleId?: string;
    vehicle?: RecommendVehicleInput;
    userId?: string;
    build?: BuildInput;
    maintain?: MaintainInput;
    debug?: boolean;
  };
  return run({
    intent: body.intent ?? "build",
    vehicleId: body.vehicleId,
    vehicle: body.vehicle,
    userId: body.userId,
    build: body.build,
    maintain: body.maintain,
    debug: Boolean(body.debug),
  });
}

async function run(payload: {
  intent: Intent;
  vehicleId?: string;
  vehicle?: RecommendVehicleInput;
  userId?: string;
  build?: BuildInput;
  maintain?: MaintainInput;
  debug: boolean;
}) {
  if (!INTENTS.includes(payload.intent)) {
    return NextResponse.json({ error: "intent must be build, maintain, or restore" }, { status: 400 });
  }
  if (payload.intent === "restore") {
    return NextResponse.json(
      { error: "restore is reserved and not implemented in V1" },
      { status: 400 },
    );
  }
  if (!payload.vehicleId && !(payload.vehicle?.make && payload.vehicle?.model)) {
    return NextResponse.json({ error: "vehicle is required" }, { status: 400 });
  }
  try {
    const result = await recommend({
      intent: payload.intent,
      vehicleId: payload.vehicleId,
      vehicle: payload.vehicle,
      userId: payload.userId,
      build: payload.build,
      maintain: payload.maintain,
    });
    return NextResponse.json(serializeResult(result, payload.debug), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Recommendation failed";
    const status = /unknown/i.test(message) ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
