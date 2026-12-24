import { describe, expect, it } from "vitest";
import {
  evalTokenSchema,
  getCityDefaults,
  normalizeAllergens,
  normalizeCity,
  signupSchema,
} from "@/lib/validation";

describe("validation helpers", () => {
  it("canonicalizes allergen aliases and deduplicates", () => {
    expect(
      normalizeAllergens(["Peanuts", "groundnut", "Tree Nuts", "MILK", "soy"])
    ).toEqual(["peanut", "tree_nut", "dairy", "soy"]);
  });

  it("normalizes city aliases and falls back to Bengaluru defaults", () => {
    expect(normalizeCity("bangalore")).toBe("Bengaluru");
    expect(normalizeCity("New Delhi")).toBe("Delhi");
    expect(getCityDefaults("Mumbai").address).toContain("Mumbai");
  });

  it("accepts the required POST /api/eval/token contract payload", () => {
    const parsed = evalTokenSchema.parse({
      diet: "jain",
      allergens: ["peanut"],
      city: "Pune",
      budget: 500,
    });
    expect(parsed).toEqual({
      diet: "jain",
      allergens: ["peanut"],
      city: "Pune",
      budget: 500,
    });
  });

  it("applies defaults for optional signup fields", () => {
    const parsed = signupSchema.parse({
      email: "OM@Example.com",
      password: "password123",
      name: "Om",
    });
    expect(parsed.email).toBe("om@example.com");
    expect(parsed.diet).toBe("veg");
    expect(parsed.city).toBe("Bengaluru");
    expect(parsed.defaultBudget).toBe(500);
  });
});
