import { NextResponse } from "next/server";
import { getUserFromRequest, unauthorizedResponse } from "@/lib/auth";
import { DIET_OPTIONS, type Diet } from "@/lib/constants";
import { handleApiError, parseOptionalNumber } from "@/lib/http";
import { getMenu } from "@/services/catalog";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return unauthorizedResponse();

    const { id } = await context.params;
    const { searchParams } = new URL(req.url);
    const rawDiet = searchParams.get("diet");
    const diet =
      rawDiet && (DIET_OPTIONS as readonly string[]).includes(rawDiet)
        ? (rawDiet as Diet)
        : undefined;

    const data = await getMenu(user, id, {
      query: searchParams.get("query") ?? undefined,
      diet,
      maxPrice: parseOptionalNumber(
        searchParams.get("maxPrice") ?? searchParams.get("max_price")
      ),
      minSpiceLevel: parseOptionalNumber(
        searchParams.get("minSpiceLevel") ?? searchParams.get("min_spice_level")
      ),
      maxSpiceLevel: parseOptionalNumber(
        searchParams.get("maxSpiceLevel") ?? searchParams.get("max_spice_level")
      ),
      safeOnly:
        searchParams.get("safeOnly") === "true" ||
        searchParams.get("safe_only") === "true",
    });

    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return handleApiError(err, "GET /api/restaurants/[id]/menu");
  }
}

