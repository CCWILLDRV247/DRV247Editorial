"use client";

import {
  garageHandoffFromLocation,
  persistForYouTestProfile,
} from "@/lib/engine/for-you-test";
import { markPersonalizationOnboardedStorage } from "@/lib/engine/personalization-onboard";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Persist garage `#pv=&cars=&int=` (client-only) and `?pv=&cars=&int=` handoffs.
 * Replaces localStorage profile. Rewrites hash to make/interest query without `pv`.
 */
export function GaragePersonalizationIngest() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    const handoff = garageHandoffFromLocation({
      pathname,
      hash: window.location.hash,
      search: window.location.search,
    });
    if (!handoff) return;
    persistForYouTestProfile(handoff.profile, window.localStorage);
    markPersonalizationOnboardedStorage();
    if (handoff.replaceHref) {
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (handoff.replaceHref !== current) router.replace(handoff.replaceHref);
    }
  }, [pathname, router]);

  return null;
}
