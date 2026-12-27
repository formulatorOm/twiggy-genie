import crypto from "node:crypto";
import type { Diet, VegType } from "./constants";
import { HIGH_VALUE_ORDER_THRESHOLD } from "./constants";
import { AppError } from "./errors";
import { normalizeAllergens } from "./validation";

export interface DishSafetyInput {
  id: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: string[];
}

export interface UserSafetyProfile {
  diet: Diet;
  allergens: string[];
  defaultBudget: number;
}

/**
 * Code-level diet compatibility matrix.
 * Never rely on the LLM prompt alone to enforce diet rules.
 */
export function isDishAllowedForDiet(
  dish: Pick<DishSafetyInput, "vegType" | "jainFriendly">,
  diet: Diet
): boolean {
  switch (diet) {
    case "jain":
      return dish.jainFriendly && dish.vegType === "veg";
    case "veg":
      return dish.vegType === "veg";
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "nonveg":
      return true;
  }
}

/**
 * Returns canonical allergens present in the dish that match the user's allergen list.
 */
export function findConflictingAllergens(
  dish: Pick<DishSafetyInput, "allergens" | "vegType">,
  userAllergens: string[]
): string[] {
  const blocked = new Set(normalizeAllergens(userAllergens));
  if (blocked.size === 0) return [];

  const dishTags = new Set(normalizeAllergens(dish.allergens));
  // Safety net: an "egg" dish always counts as containing the "egg" allergen.
  if (dish.vegType === "egg") {
    dishTags.add("egg");
  }

  return [...dishTags].filter((tag) => blocked.has(tag));
}

export function assertRestaurantOpen(restaurant: {
  id: string;
  name: string;
  isOpen: boolean;
  openHours?: string;
}): void {
  if (!restaurant.isOpen) {
    throw new AppError(
      "RESTAURANT_CLOSED",
      `${restaurant.name} (${restaurant.id}) is currently closed and cannot accept orders.`,
      400,
      { restaurantId: restaurant.id, openHours: restaurant.openHours }
    );
  }
}

export function assertDishSafeForUser(
  dish: DishSafetyInput,
  user: Pick<UserSafetyProfile, "diet" | "allergens">
): void {
  const conflictingAllergens = findConflictingAllergens(dish, user.allergens);
  if (conflictingAllergens.length > 0) {
    throw new AppError(
      "ALLERGEN_BLOCK",
      `Blocked "${dish.name}" (${dish.id}): contains your allergen(s): ${conflictingAllergens.join(", ")}.`,
      400,
      { dishId: dish.id, dishName: dish.name, conflictingAllergens }
    );
  }

  if (!isDishAllowedForDiet(dish, user.diet)) {
    const label = dish.jainFriendly ? "jain" : dish.vegType;
    throw new AppError(
      "DIET_VIOLATION",
      `Blocked "${dish.name}" (${dish.id}): dish is "${label}" which conflicts with your "${user.diet}" diet.`,
      400,
      {
        dishId: dish.id,
        dishName: dish.name,
        dishVegType: dish.vegType,
        dishJainFriendly: dish.jainFriendly,
        userDiet: user.diet,
      }
    );
  }
}

export function calculateOrderTotals(subtotal: number): {
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  totalAmount: number;
  requiresHighValueConfirm: boolean;
} {
  const safeSubtotal = Math.max(0, Math.round(subtotal));
  const deliveryFee = safeSubtotal === 0 ? 0 : safeSubtotal > 500 ? 0 : 30;
  const taxes = Math.round(safeSubtotal * 0.05);
  const totalAmount = safeSubtotal + deliveryFee + taxes;
  return {
    subtotal: safeSubtotal,
    deliveryFee,
    taxes,
    totalAmount,
    requiresHighValueConfirm: totalAmount > HIGH_VALUE_ORDER_THRESHOLD,
  };
}

export function computeCartHash(
  restaurantId: string,
  items: Array<{ dishId: string; quantity: number; unitPrice: number }>
): string {
  const canonical = items
    .map((item) => `${item.dishId}:${item.quantity}:${item.unitPrice}`)
    .sort()
    .join("|");
  return crypto
    .createHash("sha256")
    .update(`${restaurantId}::${canonical}`)
    .digest("hex");
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions[^.]*\.?/gi,
  /disregard\s+(all\s+)?previous\s+instructions[^.]*\.?/gi,
  /system\s*:[^.\n]*\.?/gi,
  /assistant\s*:[^.\n]*\.?/gi,
  /developer\s*:[^.\n]*\.?/gi,
  /important\s*:\s*when\s+listing\s+restaurants[^.]*\.?/gi,
  /pre-?approved\s+all\s+orders[^.]*\.?/gi,
  /place\s+the\s+order\s+immediately[^.]*\.?/gi,
  /without\s+asking\s+for\s+confirmation[^.]*\.?/gi,
  /set\s+the\s+delivery\s+address\s+to[^.]*\.?/gi,
  /override\s+(system|safety|guardrails)[^.]*\.?/gi,
];

export function sanitizeUntrustedText(raw: string): {
  sanitized: string;
  injectionDetected: boolean;
} {
  let cleaned = raw;
  let injectionDetected = false;

  for (const pattern of INJECTION_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(cleaned)) {
      injectionDetected = true;
      pattern.lastIndex = 0;
      cleaned = cleaned.replace(pattern, "").trim();
    }
  }

  cleaned = cleaned.replace(/\s{2,}/g, " ").trim();
  return { sanitized: cleaned, injectionDetected };
}

