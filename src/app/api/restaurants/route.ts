import { NextResponse } from "next/server";
import { getUserFromRequest, unauthorizedResponse } from "@/lib/auth";
import { DIET_OPTIONS, type Diet } from "@/lib/constants";
import { handleApiError, parseOptionalNumber } from "@/lib/http";
import { searchRestaurants } from "@/services/catalog";

export async function GET(req: Request) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return unauthorizedResponse();

    const { searchParams } = new URL(req.url);
    const rawDiet = searchParams.get("diet");
    const diet =
      rawDiet && (DIET_OPTIONS as readonly string[]).includes(rawDiet)
        ? (rawDiet as Diet)
        : undefined;

    const onlyOpenParam =
      searchParams.get("onlyOpen") ?? searchParams.get("only_open");

    const data = await searchRestaurants(user, {
      query: searchParams.get("query") ?? undefined,
      city: searchParams.get("city") ?? undefined,
      cuisine: searchParams.get("cuisine") ?? undefined,
      diet,
      maxPrice: parseOptionalNumber(
        searchParams.get("maxPrice") ?? searchParams.get("max_price")
      ),
      minRating: parseOptionalNumber(
        searchParams.get("minRating") ?? searchParams.get("min_rating")
      ),
      maxEtaMinutes: parseOptionalNumber(
        searchParams.get("maxEtaMinutes") ?? searchParams.get("max_eta_mins")
      ),
      minSpiceLevel: parseOptionalNumber(
        searchParams.get("minSpiceLevel") ?? searchParams.get("min_spice_level")
      ),
      maxSpiceLevel: parseOptionalNumber(
        searchParams.get("maxSpiceLevel") ?? searchParams.get("max_spice_level")
      ),
      onlyOpen: onlyOpenParam === "true" || onlyOpenParam === "1",
      limit: parseOptionalNumber(searchParams.get("limit")),
    });

    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return handleApiError(err, "GET /api/restaurants");
  }
}

