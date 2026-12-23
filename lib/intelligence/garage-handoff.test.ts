import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CHRIS_GARAGE_URL,
  garageVehicleFromInput,
  garageVehicleId,
  intelligenceGarageFromHandoff,
  intelligenceHandoffFromLocation,
  parseGaragePersonalization,
  resolveGarageCarIdentity,
  uniqueCarsFromHandoff,
} from "./garage-handoff";

const CHRIS_GARAGE_QUERY =
  "?pv=719&cars=volkswagen~up~2013~999~petrol~white~daily,bmw~3%20series~2003~2171~petrol~silver~daily,porsche~911~2000~3600~petrol%2fgas~silver~daily,porsche~911~1990~3600~petrol~grey~show%20car,ferrari~f355~1997~3496~petrol~blue~show%20car,volkswagen~touran~2018~1968~diesel~grey~daily&int=modified,performance,styling,track";

describe("parseGaragePersonalization", () => {
  it("parses Chris's exact drv247.com garage URL", () => {
    const parsed = parseGaragePersonalization(CHRIS_GARAGE_URL);
    assert.ok(parsed);
    assert.equal(parsed.userId, 719);
    assert.equal(parsed.hadPv, true);
    assert.equal(parsed.hadCars, true);
    assert.equal(parsed.hadInt, true);
    assert.equal(parsed.vehicles.length, 6);
    assert.equal(parsed.vehicles[0]?.model, "up");
    assert.equal(parsed.vehicles[1]?.model, "3 series");
    assert.equal(parsed.vehicles[2]?.fuel, "petrol/gas");
    assert.equal(parsed.vehicles[3]?.usage, "show car");
    assert.equal(parsed.vehicles[4]?.year, "1997");
    assert.equal(parsed.vehicles[5]?.model, "touran");
  });

  it("accepts the same keys as a query string", () => {
    const fromHash = parseGaragePersonalization(CHRIS_GARAGE_URL);
    const fromQuery = parseGaragePersonalization(CHRIS_GARAGE_QUERY);
    assert.equal(fromQuery?.userId, 719);
    assert.equal(fromQuery?.vehicles.length, fromHash?.vehicles.length);
  });

  it("returns null when garage keys are absent", () => {
    assert.equal(parseGaragePersonalization("make=Porsche&interest=Track"), null);
    assert.equal(parseGaragePersonalization({}), null);
    assert.equal(parseGaragePersonalization("#"), null);
  });

  it("ignores non-numeric pv but still parses cars", () => {
    const parsed = parseGaragePersonalization(
      "pv=abc&cars=ferrari~f355~1997~3496~petrol~blue~show%20car",
    );
    assert.equal(parsed?.userId, undefined);
    assert.equal(parsed?.vehicles[0]?.make, "Ferrari");
  });
});

describe("uniqueCarsFromHandoff", () => {
  it("keeps unique cars at make and model, not unique makes", () => {
    const parsed = parseGaragePersonalization(CHRIS_GARAGE_URL);
    const cars = uniqueCarsFromHandoff(parsed);
    assert.deepEqual(
      cars.map((car) => car.label),
      ["Volkswagen Up", "BMW 3 Series", "Porsche 911", "Ferrari F355", "Volkswagen Touran"],
    );
    assert.equal(cars.length, 5);
    assert.notEqual(cars.length, 4);
    assert.equal(
      cars.filter((car) => car.make === "Volkswagen").length,
      2,
    );
  });

  it("collapses two Porsche 911s and clears the year when no derivative is sent", () => {
    const parsed = parseGaragePersonalization(CHRIS_GARAGE_URL);
    const nines = uniqueCarsFromHandoff(parsed).find((car) => car.model === "911");
    assert.ok(nines);
    assert.equal(nines.make, "Porsche");
    assert.equal(nines.year, null);
    assert.equal(nines.generation, null);
    assert.equal(nines.displayDerivative, "");
    assert.equal(nines.id, garageVehicleId("Porsche", "911"));
  });

  it("keeps 911 and maps extra tokens to 964 Carrera 2", () => {
    const parsed = parseGaragePersonalization(
      "cars=porsche~911~1990~3600~petrol~grey~show%20car~964%20carrera%202",
    );
    const cars = uniqueCarsFromHandoff(parsed);
    assert.equal(cars.length, 1);
    assert.equal(cars[0]?.make, "Porsche");
    assert.equal(cars[0]?.model, "911");
    assert.equal(cars[0]?.generation, "964");
    assert.equal(cars[0]?.variant, "carrera 2");
    assert.equal(cars[0]?.displayModel, "911");
    assert.equal(cars[0]?.displayDerivative, "964 Carrera 2");
    assert.equal(cars[0]?.label, "Porsche 911 964 Carrera 2");
    assert.equal(cars[0]?.id, garageVehicleId("Porsche", "911", "964", "carrera 2"));
  });

  it("does not drop 911 when derivative sits in the year slot", () => {
    const parsed = parseGaragePersonalization(
      "cars=porsche~911~964%20carrera%202~1990~3600~petrol~grey~show%20car",
    );
    const cars = uniqueCarsFromHandoff(parsed);
    assert.equal(cars[0]?.model, "911");
    assert.equal(cars[0]?.generation, "964");
    assert.equal(cars[0]?.variant, "carrera 2");
    assert.equal(cars[0]?.year, 1990);
  });

  it("recovers 911 when the app puts 964 Carrera 2 in the model slot", () => {
    const parsed = parseGaragePersonalization(
      "cars=porsche~964%20carrera%202~1990~3600~petrol~grey~show%20car",
    );
    const cars = uniqueCarsFromHandoff(parsed);
    assert.equal(cars[0]?.make, "Porsche");
    assert.equal(cars[0]?.model, "911");
    assert.equal(cars[0]?.generation, "964");
    assert.equal(cars[0]?.displayDerivative, "964 Carrera 2");
  });

  it("keeps two 911s apart when derivatives differ", () => {
    const parsed = parseGaragePersonalization(
      "cars=porsche~911~2000~3600~petrol~silver~daily~996,porsche~911~1990~3600~petrol~grey~show%20car~964%20carrera%202",
    );
    const cars = uniqueCarsFromHandoff(parsed);
    assert.equal(cars.length, 2);
    assert.deepEqual(
      cars.map((car) => car.displayDerivative),
      ["996", "964 Carrera 2"],
    );
  });

  it("does not map BMW 3 Series onto M3 E46", () => {
    const parsed = parseGaragePersonalization("cars=bmw~3%20series~2003~2171~petrol~silver~daily");
    const cars = uniqueCarsFromHandoff(parsed);
    assert.equal(cars[0]?.make, "BMW");
    assert.equal(cars[0]?.model, "3 series");
    assert.equal(cars[0]?.generation, null);
  });

  it("keeps a single car's year for fitment, not identity", () => {
    const parsed = parseGaragePersonalization("cars=ferrari~f355~1997~3496~petrol~blue~show%20car");
    const cars = uniqueCarsFromHandoff(parsed);
    assert.equal(cars.length, 1);
    assert.equal(cars[0]?.make, "Ferrari");
    assert.equal(cars[0]?.model, "F355");
    assert.equal(cars[0]?.year, 1997);
  });

  it("does not treat interests as cars", () => {
    const parsed = parseGaragePersonalization(CHRIS_GARAGE_URL);
    const garage = intelligenceGarageFromHandoff(parsed);
    assert.equal(garage?.userId, 719);
    assert.equal(garage?.cars.some((car) => /modified|track/i.test(car.label)), false);
    assert.ok(parsed?.interests.includes("modified"));
  });
});

describe("intelligenceHandoffFromLocation", () => {
  it("rewrites hash handoff to cars= without pv", () => {
    const hash = new URL(CHRIS_GARAGE_URL).hash;
    const handoff = intelligenceHandoffFromLocation({
      pathname: "/intelligence",
      hash,
      search: "",
    });
    assert.ok(handoff);
    assert.equal(handoff.garage.userId, 719);
    assert.equal(handoff.garage.cars.length, 5);
    assert.ok(handoff.replaceHref);
    assert.match(handoff.replaceHref ?? "", /^\/intelligence\?cars=/);
    assert.doesNotMatch(handoff.replaceHref ?? "", /pv=/);
    assert.doesNotMatch(handoff.replaceHref ?? "", /int=/);
  });

  it("strips pv from a query-string handoff", () => {
    const handoff = intelligenceHandoffFromLocation({
      pathname: "/intelligence",
      hash: "",
      search: CHRIS_GARAGE_QUERY,
    });
    assert.ok(handoff?.replaceHref);
    assert.doesNotMatch(handoff.replaceHref ?? "", /pv=/);
    assert.match(handoff.replaceHref ?? "", /cars=/);
  });
});

describe("garageVehicleFromInput", () => {
  it("builds an in-memory vehicle at model grain with pv as identity only", () => {
    const vehicle = garageVehicleFromInput({ make: "Porsche", model: "911" }, 719);
    assert.equal(vehicle.id, "garage:porsche:911");
    assert.equal(vehicle.userId, "pv:719");
    assert.equal(vehicle.generation, null);
    assert.equal(vehicle.variant, null);
    assert.equal(vehicle.year, null);
  });

  it("fills generation only when the catalogue has a single value", () => {
    const f355 = garageVehicleFromInput({ make: "Ferrari", model: "f355" }, 719);
    assert.equal(f355.model, "F355");
    assert.equal(f355.generation, "F355");
    assert.equal(f355.id, "garage:ferrari:f355:f355");
  });

  it("keeps an explicit 964 Carrera 2 on the in-memory vehicle", () => {
    const vehicle = garageVehicleFromInput(
      { make: "Porsche", model: "911", generation: "964", variant: "Carrera 2", year: 1990 },
      719,
    );
    assert.equal(vehicle.model, "911");
    assert.equal(vehicle.generation, "964");
    assert.equal(vehicle.variant, "Carrera 2");
    assert.equal(vehicle.year, 1990);
    assert.equal(vehicle.id, "garage:porsche:911:964:carrera2");
  });
});

describe("resolveGarageCarIdentity", () => {
  it("parses a 964 Carrera 2 extra token without dropping 911", () => {
    const parsed = parseGaragePersonalization(
      "cars=porsche~911~1990~3600~petrol~grey~show%20car~964%20carrera%202",
    );
    const identity = resolveGarageCarIdentity(parsed!.vehicles[0]!);
    assert.equal(identity?.model, "911");
    assert.equal(identity?.generation, "964");
    assert.equal(identity?.variant, "carrera 2");
  });
});
