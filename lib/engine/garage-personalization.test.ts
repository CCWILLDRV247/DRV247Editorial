import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { editorialStoryShareUrl } from "@/lib/engagement/share";
import {
  FOR_YOU_TEST_STORAGE_KEY,
  forYouTestFilterSearchString,
  forYouTestIsActive,
  forYouTestSearchString,
  forYouTestStorageString,
  garageHandoffFromLocation,
  parseForYouTestProfile,
  persistForYouTestProfile,
  profileMakes,
} from "./for-you-test";
import { magazineHref } from "./magazine-history";
import { shouldShowPersonalizationInterestsModal } from "./personalization-onboard";
import { contextFromTestProfile } from "./personalize";
import { parseGaragePersonalization } from "./garage-personalization";

/** Canonical garage example approved by Chris Williams, 22 Dec 2026. */
const CHRIS_GARAGE_URL =
  "https://www.drv247.com/#pv=719&cars=volkswagen~up~2013~999~petrol~white~daily,bmw~3%20series~2003~2171~petrol~silver~daily,porsche~911~2000~3600~petrol%2fgas~silver~daily,porsche~911~1990~3600~petrol~grey~show%20car,ferrari~f355~1997~3496~petrol~blue~show%20car,volkswagen~touran~2018~1968~diesel~grey~daily&int=modified,performance,styling,track";

const CHRIS_GARAGE_QUERY =
  "?pv=719&cars=volkswagen~up~2013~999~petrol~white~daily,bmw~3%20series~2003~2171~petrol~silver~daily,porsche~911~2000~3600~petrol%2fgas~silver~daily,porsche~911~1990~3600~petrol~grey~show%20car,ferrari~f355~1997~3496~petrol~blue~show%20car,volkswagen~touran~2018~1968~diesel~grey~daily&int=modified,performance,styling,track";

function memoryStorage(initial?: string) {
  const store = new Map<string, string>();
  if (initial) store.set(FOR_YOU_TEST_STORAGE_KEY, initial);
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

describe("parseGaragePersonalization", () => {
  it("parses Chris's exact drv247.com garage URL", () => {
    const parsed = parseGaragePersonalization(CHRIS_GARAGE_URL);
    assert.ok(parsed);
    assert.equal(parsed.userId, 719);
    assert.equal(parsed.hadPv, true);
    assert.equal(parsed.hadCars, true);
    assert.equal(parsed.hadInt, true);
    assert.equal(parsed.vehicles.length, 6);
    assert.deepEqual(parsed.makes, ["Volkswagen", "BMW", "Porsche", "Ferrari"]);
    assert.deepEqual(parsed.interests, ["Modified", "Performance", "Styling", "Track"]);

    assert.equal(parsed.vehicles[0]?.model, "up");
    assert.equal(parsed.vehicles[1]?.model, "3 series");
    assert.equal(parsed.vehicles[2]?.fuel, "petrol/gas");
    assert.equal(parsed.vehicles[3]?.usage, "show car");
    assert.equal(parsed.vehicles[4]?.year, "1997");
    assert.equal(parsed.vehicles[5]?.model, "touran");
  });

  it("accepts the same keys as a query string for SSR", () => {
    const fromHash = parseGaragePersonalization(CHRIS_GARAGE_URL);
    const fromQuery = parseGaragePersonalization(CHRIS_GARAGE_QUERY);
    assert.deepEqual(fromQuery?.makes, fromHash?.makes);
    assert.deepEqual(fromQuery?.interests, fromHash?.interests);
    assert.equal(fromQuery?.userId, 719);
  });

  it("accepts Next.js searchParams records", () => {
    const parsed = parseGaragePersonalization({
      pv: "719",
      cars: "volkswagen~up~2013~999~petrol~white~daily",
      int: "modified,track",
    });
    assert.equal(parsed?.userId, 719);
    assert.deepEqual(parsed?.makes, ["Volkswagen"]);
    assert.deepEqual(parsed?.interests, ["Modified", "Track"]);
  });

  it("drops unknown interest slugs silently", () => {
    const parsed = parseGaragePersonalization("int=modified,not-a-real-slug,track,xyz");
    assert.deepEqual(parsed?.interests, ["Modified", "Track"]);
  });

  it("ignores extra tilde fields and empty vehicles", () => {
    const parsed = parseGaragePersonalization(
      "cars=porsche~911~1990~3600~petrol~grey~show%20car~future,~,,bmw~3%20series~2003",
    );
    assert.deepEqual(parsed?.makes, ["Porsche", "BMW"]);
    assert.deepEqual(parsed?.vehicles[0]?.extra, ["future"]);
  });

  it("returns null when garage keys are absent", () => {
    assert.equal(parseGaragePersonalization("make=Porsche&interest=Track"), null);
    assert.equal(parseGaragePersonalization({}), null);
    assert.equal(parseGaragePersonalization("#"), null);
  });

  it("ignores non-numeric pv but still parses cars", () => {
    const parsed = parseGaragePersonalization("pv=abc&cars=ferrari~f355~1997~3496~petrol~blue~show%20car");
    assert.equal(parsed?.userId, undefined);
    assert.deepEqual(parsed?.makes, ["Ferrari"]);
  });
});

describe("garage For You profile overlay", () => {
  it("maps Chris's URL onto the existing multi-marque profile", () => {
    const hash = new URL(CHRIS_GARAGE_URL).hash;
    const profile = parseForYouTestProfile(new URLSearchParams(hash.slice(1)));
    assert.equal(profile.userId, 719);
    assert.deepEqual(profileMakes(profile), ["Volkswagen", "BMW", "Porsche", "Ferrari"]);
    assert.equal(profile.make, "Volkswagen");
    assert.deepEqual(profile.interests, ["Modified", "Performance", "Styling", "Track"]);
    assert.equal(profile.model, undefined);
    assert.equal(forYouTestIsActive(profile), true);

    const ranked = contextFromTestProfile(profile);
    assert.deepEqual(
      ranked.vehicles.map((vehicle) => vehicle.make),
      ["Volkswagen", "BMW", "Porsche", "Ferrari"],
    );
    assert.equal(ranked.vehicles.every((vehicle) => vehicle.model === ""), true);
  });

  it("lets garage cars replace existing make params", () => {
    const profile = parseForYouTestProfile({
      make: "Honda",
      interest: "JDM",
      cars: "porsche~911~2000~3600~petrol~silver~daily",
      int: "track",
      pv: "719",
    });
    assert.deepEqual(profileMakes(profile), ["Porsche"]);
    assert.deepEqual(profile.interests, ["Track"]);
    assert.equal(profile.userId, 719);
    assert.equal(profile.model, undefined);
  });

  it("keeps make/interest when only pv is present", () => {
    const profile = parseForYouTestProfile({
      make: "Porsche",
      interest: "Track",
      pv: "719",
    });
    assert.deepEqual(profileMakes(profile), ["Porsche"]);
    assert.deepEqual(profile.interests, ["Track"]);
    assert.equal(profile.userId, 719);
  });
});

describe("garage storage vs shareable URLs", () => {
  it("persists pv in localStorage and omits it from magazine/story URLs", () => {
    const profile = parseForYouTestProfile(new URLSearchParams(CHRIS_GARAGE_QUERY.slice(1)));
    const storage = forYouTestStorageString(profile);
    const filter = forYouTestFilterSearchString(profile);
    const search = forYouTestSearchString(profile);

    assert.match(storage, /pv=719/);
    assert.doesNotMatch(filter, /pv=/);
    assert.doesNotMatch(search, /pv=/);
    assert.doesNotMatch(filter, /cars=/);
    assert.doesNotMatch(search, /cars=/);
    assert.match(filter, /make=Volkswagen/);
    assert.match(filter, /make=Ferrari/);
    assert.match(filter, /interest=Modified/);

    assert.doesNotMatch(magazineHref("/story/12", search), /pv=/);
    assert.doesNotMatch(magazineHref("/category/cars", filter), /pv=/);
    assert.equal(editorialStoryShareUrl(12), "https://editorial.drv247.com/story/12");
  });

  it("replaces an existing stored profile on garage handoff", () => {
    const storage = memoryStorage("make=Honda&interest=JDM&pv=1");
    const profile = parseForYouTestProfile(new URLSearchParams(CHRIS_GARAGE_QUERY.slice(1)));
    persistForYouTestProfile(profile, storage);
    const stored = storage.getItem(FOR_YOU_TEST_STORAGE_KEY) ?? "";
    assert.match(stored, /pv=719/);
    assert.match(stored, /make=Volkswagen/);
    assert.doesNotMatch(stored, /Honda/);
    assert.doesNotMatch(stored, /JDM/);
  });

  it("keeps stored userId when later filter writes omit pv", () => {
    const storage = memoryStorage("make=Porsche&interest=Track&pv=719");
    persistForYouTestProfile({ make: "Ferrari", makes: ["Ferrari"], interests: ["Classic"] }, storage);
    const stored = storage.getItem(FOR_YOU_TEST_STORAGE_KEY) ?? "";
    assert.match(stored, /pv=719/);
    assert.match(stored, /make=Ferrari/);
    assert.doesNotMatch(stored, /Porsche/);
  });
});

describe("garage hash ingest navigation", () => {
  it("rewrites hash handoff to make/interest without pv", () => {
    const hash = new URL(CHRIS_GARAGE_URL).hash;
    const handoff = garageHandoffFromLocation({ pathname: "/", hash, search: "" });
    assert.ok(handoff);
    assert.equal(handoff.profile.userId, 719);
    assert.ok(handoff.replaceHref);
    assert.match(handoff.replaceHref ?? "", /^\/\?make=Volkswagen/);
    assert.doesNotMatch(handoff.replaceHref ?? "", /pv=/);
    assert.doesNotMatch(handoff.replaceHref ?? "", /cars=/);
    assert.match(handoff.replaceHref ?? "", /interest=Track/);
  });

  it("persists query-string handoff without rewriting the first-party URL", () => {
    const handoff = garageHandoffFromLocation({
      pathname: "/",
      hash: "",
      search: CHRIS_GARAGE_QUERY,
    });
    assert.ok(handoff);
    assert.equal(handoff.profile.userId, 719);
    assert.equal(handoff.replaceHref, undefined);
  });
});

describe("garage onboard skip", () => {
  const empty = parseForYouTestProfile({});

  it("skips the modal when garage hash already supplies marques and interests", () => {
    assert.equal(
      shouldShowPersonalizationInterestsModal({
        onboarded: false,
        urlProfile: empty,
        storedQuery: null,
        hash: new URL(CHRIS_GARAGE_URL).hash,
      }),
      false,
    );
  });

  it("skips the modal when the query-string garage profile is active", () => {
    const profile = parseForYouTestProfile(new URLSearchParams(CHRIS_GARAGE_QUERY.slice(1)));
    assert.equal(
      shouldShowPersonalizationInterestsModal({
        onboarded: false,
        urlProfile: profile,
        storedQuery: null,
      }),
      false,
    );
  });

  it("still shows the modal when only pv is present", () => {
    assert.equal(
      shouldShowPersonalizationInterestsModal({
        onboarded: false,
        urlProfile: parseForYouTestProfile({ pv: "719" }),
        storedQuery: null,
        search: "?pv=719",
      }),
      true,
    );
  });
});
