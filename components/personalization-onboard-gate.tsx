"use client";

import { PersonalizationInterestsModal } from "@/components/personalization-interests-modal";
import type { ForYouTestCatalog, ForYouTestProfile } from "@/lib/engine/for-you-test";
import {
  isPersonalizationOnboarded,
  readForYouTestStoredQuery,
  shouldShowPersonalizationInterestsModal,
  PERSONALIZATION_ONBOARDED_STORAGE_KEY,
} from "@/lib/engine/personalization-onboard";
import { useEffect, useState } from "react";

export function PersonalizationOnboardGate({
  urlProfile,
  catalog,
  pathname = "/",
}: {
  urlProfile: ForYouTestProfile;
  catalog: ForYouTestCatalog;
  pathname?: string;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onboarded = isPersonalizationOnboarded(
      window.localStorage.getItem(PERSONALIZATION_ONBOARDED_STORAGE_KEY),
    );
    const storedQuery = readForYouTestStoredQuery();
    const show = shouldShowPersonalizationInterestsModal({
      onboarded,
      urlProfile,
      storedQuery,
      hash: window.location.hash,
      search: window.location.search,
    });
    if (show) setOpen(true);
  }, [urlProfile]);

  if (!open) return null;

  return (
    <PersonalizationInterestsModal
      open={open}
      onOpenChange={setOpen}
      pathname={pathname}
      catalog={catalog}
      appliedProfile={{
        ...(urlProfile.userId != null ? { userId: urlProfile.userId } : {}),
        make: urlProfile.make,
        makes: urlProfile.makes,
        interests: urlProfile.interests,
      }}
    />
  );
}
