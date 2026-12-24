import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  getUserFromRequest,
  toPublicUser,
  unauthorizedResponse,
} from "@/lib/auth";
import {
  getCityDefaults,
  normalizeAllergens,
  normalizeCity,
  profileUpdateSchema,
} from "@/lib/validation";

export async function GET(req: Request) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return unauthorizedResponse();
    return NextResponse.json({ profile: user }, { status: 200 });
  } catch (err) {
    console.error("GET /api/profile error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return unauthorizedResponse();

    const body = await req.json();
    const parsed = profileUpdateSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid profile payload",
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const updates: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (input.name !== undefined) updates.name = input.name;
    if (input.diet !== undefined) updates.diet = input.diet;
    if (input.allergens !== undefined) {
      updates.allergens = normalizeAllergens(input.allergens);
    }
    if (input.defaultBudget !== undefined) {
      updates.defaultBudget = input.defaultBudget;
    }

    if (input.city !== undefined) {
      const city = normalizeCity(input.city);
      updates.city = city;
      // Update coordinates to the new city center unless caller supplied explicit ones.
      if (input.lat === undefined || input.lng === undefined) {
        const defaults = getCityDefaults(city);
        updates.lat = input.lat ?? defaults.lat;
        updates.lng = input.lng ?? defaults.lng;
        if (input.address === undefined) {
          updates.address = defaults.address;
        }
      }
    }

    if (input.address !== undefined) updates.address = input.address;
    if (input.lat !== undefined) updates.lat = input.lat;
    if (input.lng !== undefined) updates.lng = input.lng;

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, user.id))
      .returning();

    return NextResponse.json({ profile: toPublicUser(updated) }, { status: 200 });
  } catch (err) {
    console.error("PUT /api/profile error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
