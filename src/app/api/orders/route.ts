import { NextResponse } from "next/server";
import { z } from "zod";
import { getUserFromRequest, unauthorizedResponse } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { listOrders, placeOrder } from "@/services/orders";

const placeOrderSchema = z.object({
  confirmationId: z.string().optional(),
  confirmation_id: z.string().optional(),
  confirmHighValue: z.boolean().optional(),
  confirm_high_value: z.boolean().optional(),
});

export async function GET(req: Request) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return unauthorizedResponse();
    const orders = await listOrders(user);
    return NextResponse.json({ orders }, { status: 200 });
  } catch (err) {
    return handleApiError(err, "GET /api/orders");
  }
}

export async function POST(req: Request) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return unauthorizedResponse();

    const body = await req.json();
    const parsed = placeOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid place order payload" },
        { status: 400 }
      );
    }

    const order = await placeOrder(user, {
      confirmationId:
        parsed.data.confirmationId ?? parsed.data.confirmation_id,
      confirmHighValue:
        parsed.data.confirmHighValue ?? parsed.data.confirm_high_value ?? false,
    });

    return NextResponse.json(order, { status: 201 });
  } catch (err) {
    return handleApiError(err, "POST /api/orders");
  }
}

