import { NextResponse } from "next/server";
import { getUserFromRequest, unauthorizedResponse } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { cancelOrder } from "@/services/orders";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return unauthorizedResponse();
    const { id } = await context.params;
    const order = await cancelOrder(user, id);
    return NextResponse.json(order, { status: 200 });
  } catch (err) {
    return handleApiError(err, "POST /api/orders/[id]/cancel");
  }
}

