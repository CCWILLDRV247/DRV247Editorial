"use client";

import { parseGaragePersonalization } from "@/lib/engine/garage-personalization";
import {
  parseForYouTestProfile,
  persistForYouTestProfile,
} from "@/lib/engine/for-you-test";
import { useEffect } from "react";

/** Best-effort localStorage sync when client JS runs; navigation does not depend on this. */
export function ForYouTestStorageSync({
  query,
  userId,
}: {
  query: string;
  userId?: number;
}) {
  useEffect(() => {
    if (parseGaragePersonalization(window.location.hash)) return;
    const profile = parseForYouTestProfile(new URLSearchParams(query));
    if (userId != null) profile.userId = userId;
    persistForYouTestProfile(profile, window.localStorage);
  }, [query, userId]);
  return null;
}
