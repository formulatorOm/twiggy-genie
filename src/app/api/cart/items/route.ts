import { NextResponse } from "next/server";
import { z } from "zod";
import { getUserFromRequest, unauthorizedResponse } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { addToCart } from "@/services/cart";

const addItemSchema = z.object({
  dishId: z.string().min(1),
  quantity: z.number().int().min(1).max(50).optional().default(1),
  clearExisting: z.boolean().optional().default(false),
});

export async function POST(req: Request) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return unauthorizedResponse();

    const body = await req.json();
    const parsed = addItemSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid cart item payload",
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const cart = await addToCart(user, parsed.data);
    return NextResponse.json(cart, { status: 200 });
  } catch (err) {
    return handleApiError(err, "POST /api/cart/items");
  }
}

