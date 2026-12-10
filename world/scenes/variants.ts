export const NAME_VARIANTS = ["gravity", "magnetic", "orbital"] as const;
export const LAND_VARIANTS = ["ridges", "rift", "terraces"] as const;
export const MERIDIAN_VARIANTS = ["engraved", "armillary", "vernier"] as const;
export interface WorldVariants {
  name: (typeof NAME_VARIANTS)[number];
  land: (typeof LAND_VARIANTS)[number];
  meridian: (typeof MERIDIAN_VARIANTS)[number];
}
export const DEFAULT_VARIANTS: WorldVariants = {name: "gravity", land: "ridges", meridian: "engraved"};
export function readVariants(query: URLSearchParams): WorldVariants {
  if (!query.has("review")) return DEFAULT_VARIANTS;
  return {
    name: NAME_VARIANTS.find(value => value === query.get("name")) ?? "gravity",
    land: LAND_VARIANTS.find(value => value === query.get("land")) ?? "ridges",
    meridian: MERIDIAN_VARIANTS.find(value => value === query.get("meridian")) ?? "engraved",
  };
}
