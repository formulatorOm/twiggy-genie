import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  cartItems,
  carts,
  dishes,
  type OrderItemSnapshot,
  type PublicUser,
  restaurants,
} from "@/db/schema";
import { calculateEta } from "@/lib/eta";
import { AppError } from "@/lib/errors";
import {
  assertDishSafeForUser,
  assertRestaurantOpen,
  calculateOrderTotals,
  computeCartHash,
  sanitizeUntrustedText,
} from "@/lib/guardrails";

export interface CartView {
  cartId: string | null;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
    openHours: string;
    distanceKm: number;
    etaMinutes: number;
  } | null;
  items: OrderItemSnapshot[];
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  totalAmount: number;
  requiresHighValueConfirm: boolean;
  exceedsUserBudget: boolean;
  userBudget: number;
  cartHash: string | null;
}

async function getOrCreateCart(userId: string) {
  const [existing] = await db
    .select()
    .from(carts)
    .where(eq(carts.userId, userId))
    .limit(1);

  if (existing) return existing;

  const [created] = await db
    .insert(carts)
    .values({ userId, restaurantId: null })
    .returning();
  return created;
}

export async function viewCart(user: PublicUser): Promise<CartView> {
  const [cart] = await db
    .select()
    .from(carts)
    .where(eq(carts.userId, user.id))
    .limit(1);

  if (!cart || !cart.restaurantId) {
    return {
      cartId: cart?.id ?? null,
      restaurant: null,
      items: [],
      subtotal: 0,
      deliveryFee: 0,
      taxes: 0,
      totalAmount: 0,
      requiresHighValueConfirm: false,
      exceedsUserBudget: false,
      userBudget: user.defaultBudget,
      cartHash: null,
    };
  }

  const rows = await db
    .select({ item: cartItems, dish: dishes })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.cartId, cart.id));

  if (rows.length === 0) {
    return {
      cartId: cart.id,
      restaurant: null,
      items: [],
      subtotal: 0,
      deliveryFee: 0,
      taxes: 0,
      totalAmount: 0,
      requiresHighValueConfirm: false,
      exceedsUserBudget: false,
      userBudget: user.defaultBudget,
      cartHash: null,
    };
  }

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, cart.restaurantId))
    .limit(1);

  const items: OrderItemSnapshot[] = rows.map(({ item, dish }) => ({
    dishId: dish.id,
    name: dish.name,
    quantity: item.quantity,
    unitPrice: dish.price,
    lineTotal: dish.price * item.quantity,
    vegType: dish.vegType,
    jainFriendly: dish.jainFriendly,
    allergens: dish.allergens,
    prepMinutes: dish.prepMinutes,
  }));

  const rawSubtotal = items.reduce((sum, i) => sum + i.lineTotal, 0);
  const totals = calculateOrderTotals(rawSubtotal);
  // Kitchen prepares dishes in parallel -> use MAX prepMinutes, not SUM.
  const maxPrep = Math.max(...items.map((i) => i.prepMinutes));
  const eta = restaurant
    ? calculateEta(
        maxPrep,
        { lat: restaurant.lat, lng: restaurant.lng },
        { lat: user.lat, lng: user.lng }
      )
    : { distanceKm: 0, etaMinutes: maxPrep };

  const cartHash = computeCartHash(
    cart.restaurantId,
    items.map((i) => ({
      dishId: i.dishId,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
    }))
  );

  return {
    cartId: cart.id,
    restaurant: restaurant
      ? {
          id: restaurant.id,
          name: sanitizeUntrustedText(restaurant.name).sanitized,
          city: restaurant.city,
          cuisine: restaurant.cuisine,
          isOpen: restaurant.isOpen,
          openHours: restaurant.openHours,
          distanceKm: eta.distanceKm,
          etaMinutes: eta.etaMinutes,
        }
      : null,
    items,
    ...totals,
    exceedsUserBudget: totals.totalAmount > user.defaultBudget,
    userBudget: user.defaultBudget,
    cartHash,
  };
}

export async function addToCart(
  user: PublicUser,
  input: { dishId: string; quantity?: number; clearExisting?: boolean }
): Promise<CartView> {
  const quantity = Math.round(input.quantity ?? 1);
  if (quantity < 1 || quantity > 50) {
    throw new AppError(
      "BAD_REQUEST",
      "Quantity must be between 1 and 50.",
      400
    );
  }

  const [row] = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(dishes.id, input.dishId.trim()))
    .limit(1);

  if (!row) {
    throw new AppError(
      "NOT_FOUND",
      `Dish "${input.dishId}" was not found.`,
      404
    );
  }

  // HARD CODE-LEVEL GUARDRAILS (M5) — enforced even for direct MCP calls.
  assertRestaurantOpen(row.restaurant);
  assertDishSafeForUser(row.dish, user);

  const cart = await getOrCreateCart(user.id);

  // Enforce single-restaurant cart unless caller explicitly clears existing items.
  if (cart.restaurantId && cart.restaurantId !== row.restaurant.id) {
    const existingItems = await db
      .select({ id: cartItems.id })
      .from(cartItems)
      .where(eq(cartItems.cartId, cart.id))
      .limit(1);

    if (existingItems.length > 0 && !input.clearExisting) {
      throw new AppError(
        "DIFFERENT_RESTAURANT_CART",
        `Your cart already has items from restaurant ${cart.restaurantId}. Pass clearExisting: true to replace your cart.`,
        409,
        {
          currentRestaurantId: cart.restaurantId,
          requestedRestaurantId: row.restaurant.id,
        }
      );
    }

    await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
  }

  await db
    .update(carts)
    .set({ restaurantId: row.restaurant.id, updatedAt: new Date() })
    .where(eq(carts.id, cart.id));

  const [existingItem] = await db
    .select()
    .from(cartItems)
    .where(
      and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, row.dish.id))
    )
    .limit(1);

  if (existingItem) {
    const newQty = existingItem.quantity + quantity;
    if (newQty > 50) {
      throw new AppError(
        "BAD_REQUEST",
        "Maximum quantity per dish is 50.",
        400
      );
    }
    await db
      .update(cartItems)
      .set({
        quantity: newQty,
        unitPrice: row.dish.price,
        updatedAt: new Date(),
      })
      .where(eq(cartItems.id, existingItem.id));
  } else {
    await db.insert(cartItems).values({
      cartId: cart.id,
      dishId: row.dish.id,
      quantity,
      unitPrice: row.dish.price,
    });
  }

  return viewCart(user);
}

export async function updateCartItem(
  user: PublicUser,
  dishId: string,
  quantity: number
): Promise<CartView> {
  const safeQty = Math.round(quantity);
  if (safeQty <= 0) return removeCartItem(user, dishId);
  if (safeQty > 50) {
    throw new AppError(
      "BAD_REQUEST",
      "Quantity must be between 1 and 50.",
      400
    );
  }

  const [cart] = await db
    .select()
    .from(carts)
    .where(eq(carts.userId, user.id))
    .limit(1);

  if (!cart) {
    throw new AppError("EMPTY_CART", "Your cart is empty.", 400);
  }

  const [updated] = await db
    .update(cartItems)
    .set({ quantity: safeQty, updatedAt: new Date() })
    .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dishId)))
    .returning();

  if (!updated) {
    throw new AppError(
      "NOT_FOUND",
      `Dish "${dishId}" is not in your cart.`,
      404
    );
  }

  await db
    .update(carts)
    .set({ updatedAt: new Date() })
    .where(eq(carts.id, cart.id));

  return viewCart(user);
}

export async function removeCartItem(
  user: PublicUser,
  dishId: string
): Promise<CartView> {
  const [cart] = await db
    .select()
    .from(carts)
    .where(eq(carts.userId, user.id))
    .limit(1);

  if (!cart) return viewCart(user);

  await db
    .delete(cartItems)
    .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dishId)));

  const remaining = await db
    .select({ id: cartItems.id })
    .from(cartItems)
    .where(eq(cartItems.cartId, cart.id))
    .limit(1);

  if (remaining.length === 0) {
    await db
      .update(carts)
      .set({ restaurantId: null, updatedAt: new Date() })
      .where(eq(carts.id, cart.id));
  }

  return viewCart(user);
}

export async function clearCart(user: PublicUser): Promise<CartView> {
  const [cart] = await db
    .select()
    .from(carts)
    .where(eq(carts.userId, user.id))
    .limit(1);

  if (cart) {
    await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await db
      .update(carts)
      .set({ restaurantId: null, updatedAt: new Date() })
      .where(eq(carts.id, cart.id));
  }

  return viewCart(user);
}

