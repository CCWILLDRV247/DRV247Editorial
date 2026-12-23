import type { Metadata } from "next";
import { after } from "next/server";
import { parseGaragePersonalization, uniqueCarsFromHandoff } from "@/lib/intelligence/garage-handoff";
import { startLiveIntelligenceIngest } from "@/lib/intelligence/ingest";
import { VehicleEntry } from "./vehicle-entry";

export const metadata: Metadata = {
  title: "What do you want to do with your car?",
  description:
    "Change it, or look after it. BUILD discovers. MAINTAIN replaces. Vehicle Intelligence for your garage.",
};

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function IntelligencePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const parsed = parseGaragePersonalization(params);
  const initialCars = uniqueCarsFromHandoff(parsed);
  after(() => {
    startLiveIntelligenceIngest();
  });
  return (
    <div className="min-h-full overflow-x-clip bg-white">
      <main>
        <VehicleEntry initialCars={initialCars} initialUserId={parsed?.userId} />
      </main>
    </div>
  );
}
