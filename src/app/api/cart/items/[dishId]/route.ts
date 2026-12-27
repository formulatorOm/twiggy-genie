import { NextResponse } from "next/server";
import { z } from "zod";
import { getUserFromRequest, unauthorizedResponse } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { removeCartItem, updateCartItem } from "@/services/cart";

const updateSchema = z.object({
  quantity: z.number().int().min(0).max(50),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ dishId: string }> }
) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return unauthorizedResponse();

    const { dishId } = await context.params;
    const body = await req.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid quantity payload",
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const cart = await updateCartItem(user, dishId, parsed.data.quantity);
    return NextResponse.json(cart, { status: 200 });
  } catch (err) {
    return handleApiError(err, "PATCH /api/cart/items/[dishId]");
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ dishId: string }> }
) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return unauthorizedResponse();

    const { dishId } = await context.params;
    const cart = await removeCartItem(user, dishId);
    return NextResponse.json(cart, { status: 200 });
  } catch (err) {
    return handleApiError(err, "DELETE /api/cart/items/[dishId]");
  }
}

