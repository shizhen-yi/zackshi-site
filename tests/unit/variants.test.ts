import { describe, expect, test } from "vitest";
import { DEFAULT_VARIANTS, readVariants } from "../../world/scenes/variants";

describe("readVariants", () => {
  test("keeps the production defaults when review is absent", () => {
    expect(readVariants(new URLSearchParams())).toEqual(DEFAULT_VARIANTS);
    expect(readVariants(new URLSearchParams("land=rift&name=orbital"))).toEqual(DEFAULT_VARIANTS);
  });

  test("accepts only known review values and falls back field by field", () => {
    const query = new URLSearchParams("review=1&name=orbital&land=rift&meridian=unknown");
    expect(readVariants(query)).toEqual({name: "orbital", land: "rift", meridian: "engraved"});
  });

  test("rejects empty and malformed review values", () => {
    const query = new URLSearchParams("review=&name=gravityx&land=RIFT&meridian=null");
    expect(readVariants(query)).toEqual(DEFAULT_VARIANTS);
  });
});
