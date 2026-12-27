import { NextResponse } from "next/server";
import { getUserFromRequest, unauthorizedResponse } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { previewOrder } from "@/services/orders";

export async function POST(req: Request) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return unauthorizedResponse();
    const preview = await previewOrder(user);
    return NextResponse.json(preview, { status: 200 });
  } catch (err) {
    return handleApiError(err, "POST /api/orders/preview");
  }
}

