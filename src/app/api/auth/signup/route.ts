import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  attachSessionCookie,
  createApiToken,
  hashPassword,
  toPublicUser,
} from "@/lib/auth";
import {
  getCityDefaults,
  normalizeAllergens,
  normalizeCity,
  signupSchema,
} from "@/lib/validation";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = signupSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid signup payload",
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, input.email))
      .limit(1);

    if (existing.length > 0) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 }
      );
    }

    const city = normalizeCity(input.city);
    const defaults = getCityDefaults(city);
    const passwordHash = await hashPassword(input.password);

    const [created] = await db
      .insert(users)
      .values({
        email: input.email,
        passwordHash,
        name: input.name,
        city,
        address: input.address ?? defaults.address,
        lat: input.lat ?? defaults.lat,
        lng: input.lng ?? defaults.lng,
        diet: input.diet,
        allergens: normalizeAllergens(input.allergens),
        defaultBudget: input.defaultBudget,
        isEvalUser: false,
      })
      .returning();

    const { token, expiresAt } = await createApiToken(created.id, "web-signup");

    const res = NextResponse.json(
      { user: toPublicUser(created), token },
      { status: 201 }
    );
    return attachSessionCookie(res, token, expiresAt);
  } catch (err) {
    console.error("POST /api/auth/signup error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
