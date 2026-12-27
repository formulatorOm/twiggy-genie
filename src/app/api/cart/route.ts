import { NextResponse } from "next/server";
import { getUserFromRequest, unauthorizedResponse } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { clearCart, viewCart } from "@/services/cart";

export async function GET(req: Request) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return unauthorizedResponse();
    const cart = await viewCart(user);
    return NextResponse.json(cart, { status: 200 });
  } catch (err) {
    return handleApiError(err, "GET /api/cart");
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return unauthorizedResponse();
    const cart = await clearCart(user);
    return NextResponse.json(cart, { status: 200 });
  } catch (err) {
    return handleApiError(err, "DELETE /api/cart");
  }
}

