import taxonomies from "../../config/intelligence/taxonomies.json";

export const BUILD_TYPES = taxonomies.buildTypes;
export const OBJECTIVE_CATEGORIES = taxonomies.objectiveCategories;
export const OBJECTIVES = taxonomies.objectives;
export const USAGE_TYPES = taxonomies.usageTypes;
export const BUDGET_BANDS = taxonomies.budgetBands;
export const STYLES = taxonomies.styles;
export const MAINTENANCE_TYPES = taxonomies.maintenanceTypes;
export const REPLACEMENT_GRADES = taxonomies.replacementGrades;
export const MAINTENANCE_COMPONENTS = [
  { slug: "brakes", name: "Brakes (discs and pads)", category: "brakes", safetyClass: "critical" },
  ...taxonomies.maintenanceComponents,
];

export const BUILD_DEFAULTS = {
  type: "fast-street",
  objectives: ["more-character", "more-power"],
  usage: "weekend-road",
  style: "oem-plus",
  budget: "5-10k",
};

export const MAINTAIN_DEFAULTS = {
  type: "replace",
  component: "brakes",
  grade: "oem",
};
