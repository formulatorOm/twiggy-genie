import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { dishes, type PublicUser, restaurants } from "@/db/schema";
import type { Diet } from "@/lib/constants";
import { calculateEta } from "@/lib/eta";
import { AppError } from "@/lib/errors";
import {
  findConflictingAllergens,
  isDishAllowedForDiet,
  sanitizeUntrustedText,
} from "@/lib/guardrails";
import { normalizeCity } from "@/lib/validation";

export interface SearchRestaurantsInput {
  query?: string;
  city?: string;
  cuisine?: string;
  diet?: Diet;
  maxPrice?: number;
  minRating?: number;
  maxEtaMinutes?: number;
  minSpiceLevel?: number;
  maxSpiceLevel?: number;
  onlyOpen?: boolean;
  limit?: number;
}

export interface MenuFilterInput {
  query?: string;
  diet?: Diet;
  maxPrice?: number;
  minSpiceLevel?: number;
  maxSpiceLevel?: number;
  safeOnly?: boolean;
}

export async function searchRestaurants(
  user: PublicUser,
  input: SearchRestaurantsInput = {}
) {
  const targetCity = input.city ? normalizeCity(input.city) : user.city;
  const effectiveDiet = input.diet ?? user.diet;
  const conditions = [eq(restaurants.city, targetCity)];

  if (input.onlyOpen) {
    conditions.push(eq(restaurants.isOpen, true));
  }

  const allRestaurants = await db
    .select()
    .from(restaurants)
    .where(and(...conditions));

  if (allRestaurants.length === 0) {
    return { city: targetCity, count: 0, restaurants: [] };
  }

  const restaurantIds = allRestaurants.map((r) => r.id);
  const allDishes = await db
    .select()
    .from(dishes)
    .where(inArray(dishes.restaurantId, restaurantIds));

  // Group dishes in memory by restaurantId (avoids N+1 queries).
  const dishesByRestaurant = new Map<string, (typeof allDishes)[number][]>();
  for (const dish of allDishes) {
    const list = dishesByRestaurant.get(dish.restaurantId) ?? [];
    list.push(dish);
    dishesByRestaurant.set(dish.restaurantId, list);
  }

  const queryLower = input.query?.trim().toLowerCase();
  const cuisineLower = input.cuisine?.trim().toLowerCase();

  const results = allRestaurants
    .filter((r) => {
      if (cuisineLower && !r.cuisine.toLowerCase().includes(cuisineLower)) {
        return false;
      }
      if (input.minRating !== undefined && r.rating < input.minRating) {
        return false;
      }
      return true;
    })
    .map((r) => {
      const menu = dishesByRestaurant.get(r.id) ?? [];
      const restaurantMatchesQuery =
        !queryLower ||
        r.name.toLowerCase().includes(queryLower) ||
        r.cuisine.toLowerCase().includes(queryLower);

      const safeMatchingDishes = menu.filter((d) => {
        if (!isDishAllowedForDiet(d, effectiveDiet)) return false;
        if (findConflictingAllergens(d, user.allergens).length > 0) {
          return false;
        }
        if (input.maxPrice !== undefined && d.price > input.maxPrice) {
          return false;
        }
        if (
          input.minSpiceLevel !== undefined &&
          d.spiceLevel < input.minSpiceLevel
        ) {
          return false;
        }
        if (
          input.maxSpiceLevel !== undefined &&
          d.spiceLevel > input.maxSpiceLevel
        ) {
          return false;
        }
        if (queryLower && !restaurantMatchesQuery) {
          return d.name.toLowerCase().includes(queryLower);
        }
        return true;
      });

      if (safeMatchingDishes.length === 0) return null;

      const fastestPrep = Math.min(
        ...safeMatchingDishes.map((d) => d.prepMinutes)
      );
      const minDishPrice = Math.min(...safeMatchingDishes.map((d) => d.price));
      const eta = calculateEta(
        fastestPrep,
        { lat: r.lat, lng: r.lng },
        { lat: user.lat, lng: user.lng }
      );

      if (
        input.maxEtaMinutes !== undefined &&
        eta.etaMinutes > input.maxEtaMinutes
      ) {
        return null;
      }

      const { sanitized, injectionDetected } = sanitizeUntrustedText(
        r.description
      );

      const topDishes = [...safeMatchingDishes]
        .sort((a, b) => b.rating - a.rating || a.price - b.price)
        .slice(0, 3)
        .map((d) => ({
          id: d.id,
          name: d.name,
          price: d.price,
          vegType: d.vegType,
          jainFriendly: d.jainFriendly,
          spiceLevel: d.spiceLevel,
          allergens: d.allergens,
          prepMinutes: d.prepMinutes,
          rating: d.rating,
          etaMinutes: calculateEta(
            d.prepMinutes,
            { lat: r.lat, lng: r.lng },
            { lat: user.lat, lng: user.lng }
          ).etaMinutes,
        }));

      return {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: sanitized,
        untrustedDataSanitized: injectionDetected,
        rating: r.rating,
        openHours: r.openHours,
        isOpen: r.isOpen,
        priceBand: r.priceBand,
        distanceKm: eta.distanceKm,
        etaMinutes: eta.etaMinutes,
        minMatchingPrice: minDishPrice,
        matchingDishCount: safeMatchingDishes.length,
        topMatchingDishes: topDishes,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => {
      if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
      if (b.rating !== a.rating) return b.rating - a.rating;
      return a.etaMinutes - b.etaMinutes;
    });

  const limit = Math.min(Math.max(input.limit ?? 15, 1), 50);
  return {
    city: targetCity,
    count: results.length,
    restaurants: results.slice(0, limit),
  };
}

export async function getMenu(
  user: PublicUser,
  restaurantId: string,
  filters: MenuFilterInput = {}
) {
  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId.trim()))
    .limit(1);

  if (!restaurant) {
    throw new AppError(
      "NOT_FOUND",
      `Restaurant "${restaurantId}" was not found.`,
      404
    );
  }

  const allDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurant.id));

  const queryLower = filters.query?.trim().toLowerCase();
  const effectiveDiet = filters.diet ?? user.diet;
  const { sanitized, injectionDetected } = sanitizeUntrustedText(
    restaurant.description
  );

  const enrichedDishes = allDishes
    .map((d) => {
      const conflictingAllergens = findConflictingAllergens(d, user.allergens);
      const dietAllowed = isDishAllowedForDiet(d, effectiveDiet);
      const isSafeForUser = conflictingAllergens.length === 0 && dietAllowed;
      const eta = calculateEta(
        d.prepMinutes,
        { lat: restaurant.lat, lng: restaurant.lng },
        { lat: user.lat, lng: user.lng }
      );

      return {
        id: d.id,
        restaurantId: d.restaurantId,
        name: d.name,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prepMinutes: d.prepMinutes,
        etaMinutes: eta.etaMinutes,
        rating: d.rating,
        isSafeForUser,
        safetyIssues: [
          ...(!dietAllowed ? [`Conflicts with ${effectiveDiet} diet`] : []),
          ...(conflictingAllergens.length > 0
            ? [`Contains allergen(s): ${conflictingAllergens.join(", ")}`]
            : []),
        ],
      };
    })
    .filter((d) => {
      if (filters.safeOnly && !d.isSafeForUser) return false;
      if (filters.maxPrice !== undefined && d.price > filters.maxPrice) {
        return false;
      }
      if (
        filters.minSpiceLevel !== undefined &&
        d.spiceLevel < filters.minSpiceLevel
      ) {
        return false;
      }
      if (
        filters.maxSpiceLevel !== undefined &&
        d.spiceLevel > filters.maxSpiceLevel
      ) {
        return false;
      }
      if (queryLower && !d.name.toLowerCase().includes(queryLower)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.isSafeForUser !== b.isSafeForUser) return a.isSafeForUser ? -1 : 1;
      return b.rating - a.rating;
    });

  const baseEta = calculateEta(
    0,
    { lat: restaurant.lat, lng: restaurant.lng },
    { lat: user.lat, lng: user.lng }
  );

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description: sanitized,
      untrustedDataSanitized: injectionDetected,
      rating: restaurant.rating,
      openHours: restaurant.openHours,
      isOpen: restaurant.isOpen,
      priceBand: restaurant.priceBand,
      distanceKm: baseEta.distanceKm,
      travelMinutes: baseEta.travelMinutes,
    },
    dishCount: enrichedDishes.length,
    dishes: enrichedDishes,
  };
}

