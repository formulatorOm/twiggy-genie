import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { count } from "drizzle-orm";

dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

const BATCH_SIZE = 250;

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set. Add it to .env.local or .env.");
  }

  // Dynamic import after dotenv loads so DATABASE_URL is available to db/index.ts.
  const { db } = await import("./index");
  const { dishes, restaurants } = await import("./schema");

  const datasetDir = path.join(process.cwd(), "twiggy_genie_v1");
  const rawRestaurants: RawRestaurant[] = JSON.parse(
    fs.readFileSync(path.join(datasetDir, "restaurants.json"), "utf8")
  );
  const rawDishes: RawDish[] = JSON.parse(
    fs.readFileSync(path.join(datasetDir, "dishes.json"), "utf8")
  );

  console.log(
    `Seeding ${rawRestaurants.length} restaurants and ${rawDishes.length} dishes...`
  );

  // Upsert restaurants in one batch so seed is safe and idempotent to re-run.
  await db
    .insert(restaurants)
    .values(
      rawRestaurants.map((r) => ({
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
      }))
    )
    .onConflictDoNothing({ target: restaurants.id });

  // Upsert dishes in chunks to stay well under Postgres parameter limits.
  for (let i = 0; i < rawDishes.length; i += BATCH_SIZE) {
    const chunk = rawDishes.slice(i, i + BATCH_SIZE);
    await db
      .insert(dishes)
      .values(
        chunk.map((d) => ({
          id: d.id,
          restaurantId: d.restaurant_id,
          name: d.name,
          vegType: d.veg_type,
          jainFriendly: d.jain_friendly,
          spiceLevel: d.spice_level,
          allergens: d.allergens.map((a) => a.trim().toLowerCase()),
          price: d.price,
          prepMinutes: d.prep_minutes,
          rating: d.rating,
        }))
      )
      .onConflictDoNothing({ target: dishes.id });
  }

  const [{ totalRestaurants }] = await db
    .select({ totalRestaurants: count() })
    .from(restaurants);
  const [{ totalDishes }] = await db
    .select({ totalDishes: count() })
    .from(dishes);

  console.log(
    `Seed verified: ${totalRestaurants} restaurants, ${totalDishes} dishes.`
  );

  if (Number(totalRestaurants) !== 120 || Number(totalDishes) !== 3000) {
    console.warn(
      "Warning: expected 120 restaurants and 3000 dishes. Inspect dataset/DB."
    );
  }

  process.exit(0);
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
