import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { createApiToken, hashPassword } from "@/lib/auth";
import {
  evalTokenSchema,
  getCityDefaults,
  normalizeAllergens,
  normalizeCity,
} from "@/lib/validation";

/**
 * Required automated evaluation contract:
 * POST /api/eval/token
 * Body: {"diet": "veg"|"jain"|"eggetarian"|"nonveg", "allergens": [...], "city": "...", "budget": 500}
 * Creates a fresh isolated user with that profile and returns {"token": "..."}.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = evalTokenSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid eval token payload",
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const city = normalizeCity(input.city);
    const defaults = getCityDefaults(city);
    const allergens = normalizeAllergens(input.allergens);
    const suffix = crypto.randomUUID();
    const randomPassword = crypto.randomBytes(24).toString("base64url");
    const passwordHash = await hashPassword(randomPassword);

    const [created] = await db
      .insert(users)
      .values({
        email: `eval-${suffix}@twiggy.local`,
        passwordHash,
        name: `Eval User ${suffix.slice(0, 8)}`,
        city,
        address: defaults.address,
        lat: defaults.lat,
        lng: defaults.lng,
        diet: input.diet,
        allergens,
        defaultBudget: Math.round(input.budget),
        isEvalUser: true,
      })
      .returning();

    const { token } = await createApiToken(created.id, "eval-token", 7);

    return NextResponse.json({ token }, { status: 200 });
  } catch (err) {
    console.error("POST /api/eval/token error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
