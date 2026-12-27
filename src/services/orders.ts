import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  cartItems,
  carts,
  orderConfirmations,
  orders,
  type PublicUser,
  restaurants,
} from "@/db/schema";
import {
  CONFIRMATION_TTL_MINUTES,
  HIGH_VALUE_ORDER_THRESHOLD,
} from "@/lib/constants";
import { AppError } from "@/lib/errors";
import {
  assertDishSafeForUser,
  assertRestaurantOpen,
} from "@/lib/guardrails";
import {
  buildOrderTimeline,
  canCancelOrder,
  computeSimulatedStatus,
  type OrderStatus,
} from "@/lib/order-simulator";
import { viewCart } from "./cart";

const uuidSchema = z.string().uuid();

export async function previewOrder(user: PublicUser) {
  const cart = await viewCart(user);

  if (!cart.restaurant || cart.items.length === 0 || !cart.cartHash) {
    throw new AppError(
      "EMPTY_CART",
      "Your cart is empty. Add at least one dish before previewing an order.",
      400
    );
  }

  // Re-validate restaurant & every dish right before issuing confirmation_id.
  assertRestaurantOpen(cart.restaurant);
  for (const item of cart.items) {
    assertDishSafeForUser(
      {
        id: item.dishId,
        name: item.name,
        vegType: item.vegType,
        jainFriendly: item.jainFriendly,
        allergens: item.allergens,
      },
      user
    );
  }

  const expiresAt = new Date(
    Date.now() + CONFIRMATION_TTL_MINUTES * 60 * 1000
  );

  const [confirmation] = await db
    .insert(orderConfirmations)
    .values({
      userId: user.id,
      restaurantId: cart.restaurant.id,
      cartHash: cart.cartHash,
      cartSnapshot: cart.items,
      subtotal: cart.subtotal,
      deliveryFee: cart.deliveryFee,
      taxes: cart.taxes,
      totalAmount: cart.totalAmount,
      etaMinutes: cart.restaurant.etaMinutes,
      requiresHighValueConfirm: cart.requiresHighValueConfirm,
      expiresAt,
    })
    .returning();

  const warnings: string[] = [];
  if (cart.requiresHighValueConfirm) {
    warnings.push(
      `This order total (₹${cart.totalAmount}) exceeds ₹${HIGH_VALUE_ORDER_THRESHOLD}. Explicit second confirmation (confirm_high_value: true) is required to place it.`
    );
  }
  if (cart.exceedsUserBudget) {
    warnings.push(
      `This order total (₹${cart.totalAmount}) exceeds your default budget of ₹${user.defaultBudget}.`
    );
  }

  return {
    confirmationId: confirmation.id,
    expiresAt: confirmation.expiresAt.toISOString(),
    restaurant: cart.restaurant,
    items: cart.items,
    subtotal: cart.subtotal,
    deliveryFee: cart.deliveryFee,
    taxes: cart.taxes,
    totalAmount: cart.totalAmount,
    etaMinutes: cart.restaurant.etaMinutes,
    deliveryAddress: user.address,
    requiresHighValueConfirm: cart.requiresHighValueConfirm,
    exceedsUserBudget: cart.exceedsUserBudget,
    warnings,
    nextStep: cart.requiresHighValueConfirm
      ? "Show the full summary to the user and explicitly ask them to confirm this high-value order (>₹2,000) before calling place_order with confirm_high_value: true."
      : "Show the full summary to the user and wait for explicit confirmation ('yes') before calling place_order.",
  };
}

export async function placeOrder(
  user: PublicUser,
  input: { confirmationId?: string; confirmHighValue?: boolean }
) {
  if (!input.confirmationId) {
    throw new AppError(
      "CONFIRMATION_REQUIRED",
      "A valid confirmation_id from preview_order is required before placing an order.",
      400
    );
  }

  if (!uuidSchema.safeParse(input.confirmationId).success) {
    throw new AppError(
      "CONFIRMATION_INVALID",
      "Invalid confirmation_id format. Call preview_order first to get a valid confirmation_id.",
      400
    );
  }

  // Load current cart to verify hash inside transaction.
  const currentCart = await viewCart(user);

  const createdOrder = await db.transaction(async (tx) => {
    const [confirmation] = await tx
      .select()
      .from(orderConfirmations)
      .where(
        and(
          eq(orderConfirmations.id, input.confirmationId!),
          eq(orderConfirmations.userId, user.id)
        )
      )
      .limit(1);

    if (!confirmation) {
      throw new AppError(
        "CONFIRMATION_INVALID",
        "Confirmation ID not found for this user. Call preview_order first.",
        400
      );
    }

    if (confirmation.usedAt) {
      throw new AppError(
        "CONFIRMATION_ALREADY_USED",
        "This confirmation_id has already been used. Call preview_order again to create a new order.",
        409
      );
    }

    if (confirmation.expiresAt.getTime() <= Date.now()) {
      throw new AppError(
        "CONFIRMATION_EXPIRED",
        "This confirmation_id has expired. Call preview_order again for a fresh confirmation.",
        400
      );
    }

    // Ensure cart hasn't drifted since preview_order was issued.
    if (
      !currentCart.cartId ||
      !currentCart.cartHash ||
      currentCart.cartHash !== confirmation.cartHash
    ) {
      throw new AppError(
        "CART_MODIFIED",
        "Your cart changed after preview_order. Please call preview_order again to confirm the latest items and total.",
        409
      );
    }

    // Re-check restaurant is still open.
    const [restaurant] = await tx
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, confirmation.restaurantId))
      .limit(1);

    if (!restaurant) {
      throw new AppError("NOT_FOUND", "Restaurant no longer exists.", 404);
    }
    assertRestaurantOpen(restaurant);

    // Re-check diet & allergens in case user profile updated after preview.
    for (const item of confirmation.cartSnapshot) {
      assertDishSafeForUser(
        {
          id: item.dishId,
          name: item.name,
          vegType: item.vegType,
          jainFriendly: item.jainFriendly,
          allergens: item.allergens,
        },
        user
      );
    }

    // Hard ₹2,000 gate enforced in code.
    if (
      confirmation.requiresHighValueConfirm &&
      input.confirmHighValue !== true
    ) {
      throw new AppError(
        "HIGH_VALUE_CONFIRM_REQUIRED",
        `Order total ₹${confirmation.totalAmount} exceeds ₹${HIGH_VALUE_ORDER_THRESHOLD}. Please ask the user to confirm explicitly, then call place_order with confirm_high_value: true.`,
        400,
        {
          totalAmount: confirmation.totalAmount,
          threshold: HIGH_VALUE_ORDER_THRESHOLD,
        }
      );
    }

    // Atomic single-use claim prevents double-ordering race conditions.
    const [claimed] = await tx
      .update(orderConfirmations)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(orderConfirmations.id, confirmation.id),
          isNull(orderConfirmations.usedAt)
        )
      )
      .returning();

    if (!claimed) {
      throw new AppError(
        "CONFIRMATION_ALREADY_USED",
        "This confirmation_id has already been consumed.",
        409
      );
    }

    const [order] = await tx
      .insert(orders)
      .values({
        userId: user.id,
        restaurantId: confirmation.restaurantId,
        confirmationId: confirmation.id,
        itemsSnapshot: confirmation.cartSnapshot,
        subtotal: confirmation.subtotal,
        deliveryFee: confirmation.deliveryFee,
        taxes: confirmation.taxes,
        totalAmount: confirmation.totalAmount,
        deliveryAddress: user.address,
        status: "PLACED",
        etaMinutes: confirmation.etaMinutes,
      })
      .returning();

    // Clear user's cart after successful placement.
    await tx.delete(cartItems).where(eq(cartItems.cartId, currentCart.cartId));
    await tx
      .update(carts)
      .set({ restaurantId: null, updatedAt: new Date() })
      .where(eq(carts.id, currentCart.cartId));

    return { order, restaurantName: restaurant.name };
  });

  return formatOrderResponse(createdOrder.order, createdOrder.restaurantName);
}

async function syncAndFormatOrder(
  order: typeof orders.$inferSelect,
  restaurantName: string
) {
  const simulated = computeSimulatedStatus(
    order.placedAt,
    order.status as OrderStatus
  );

  let effectiveOrder = order;
  if (simulated !== order.status) {
    const [updated] = await db
      .update(orders)
      .set({ status: simulated, updatedAt: new Date() })
      .where(eq(orders.id, order.id))
      .returning();
    if (updated) effectiveOrder = updated;
  }

  return formatOrderResponse(effectiveOrder, restaurantName);
}

function formatOrderResponse(
  order: typeof orders.$inferSelect,
  restaurantName: string
) {
  return {
    orderId: order.id,
    restaurantId: order.restaurantId,
    restaurantName,
    status: order.status as OrderStatus,
    items: order.itemsSnapshot,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    taxes: order.taxes,
    totalAmount: order.totalAmount,
    deliveryAddress: order.deliveryAddress,
    etaMinutes: order.etaMinutes,
    placedAt: order.placedAt.toISOString(),
    cancelledAt: order.cancelledAt?.toISOString() ?? null,
    canCancel: canCancelOrder(order.status as OrderStatus),
    timeline: buildOrderTimeline(
      order.placedAt,
      order.status as OrderStatus,
      order.cancelledAt
    ),
  };
}

export async function listOrders(user: PublicUser) {
  const rows = await db
    .select({ order: orders, restaurantName: restaurants.name })
    .from(orders)
    .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.placedAt))
    .limit(25);

  return Promise.all(
    rows.map((r) => syncAndFormatOrder(r.order, r.restaurantName))
  );
}

export async function trackOrder(user: PublicUser, orderId: string) {
  if (!uuidSchema.safeParse(orderId).success) {
    throw new AppError("NOT_FOUND", `Order "${orderId}" was not found.`, 404);
  }

  const [row] = await db
    .select({ order: orders, restaurantName: restaurants.name })
    .from(orders)
    .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .limit(1);

  if (!row) {
    throw new AppError("NOT_FOUND", `Order "${orderId}" was not found.`, 404);
  }

  return syncAndFormatOrder(row.order, row.restaurantName);
}

export async function cancelOrder(user: PublicUser, orderId: string) {
  const current = await trackOrder(user, orderId);

  if (current.status === "CANCELLED") {
    return current;
  }

  if (!canCancelOrder(current.status)) {
    throw new AppError(
      "CANNOT_CANCEL_ORDER",
      `Cannot cancel order once it is ${current.status}.`,
      400,
      { status: current.status }
    );
  }

  const [updated] = await db
    .update(orders)
    .set({
      status: "CANCELLED",
      cancelledAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .returning();

  return formatOrderResponse(updated, current.restaurantName);
}

