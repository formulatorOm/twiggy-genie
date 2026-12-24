import { z } from "zod";
import { CITY_DEFAULT_COORDS, DIET_OPTIONS } from "./constants";

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  tree_nut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  "tree-nut": "tree_nut",
  "tree-nuts": "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  nut: "tree_nut",
  nuts: "tree_nut",
  almond: "tree_nut",
  cashew: "tree_nut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  paneer: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  egg: "egg",
  eggs: "egg",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
};

const CITY_ALIASES: Record<string, string> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  hyderabad: "Hyderabad",
  pune: "Pune",
  chennai: "Chennai",
  madras: "Chennai",
};

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, " ");
  return ALLERGEN_ALIASES[cleaned] ?? cleaned.replace(/\s+/g, "_");
}

export function normalizeAllergens(list: string[]): string[] {
  return [...new Set(list.map(normalizeAllergen).filter(Boolean))];
}

export function normalizeCity(raw?: string): string {
  if (!raw) return "Bengaluru";
  const key = raw.trim().toLowerCase();
  return CITY_ALIASES[key] ?? raw.trim();
}

export function getCityDefaults(city: string) {
  const normalized = normalizeCity(city);
  return (
    CITY_DEFAULT_COORDS[normalized] ?? CITY_DEFAULT_COORDS.Bengaluru
  );
}

export const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email("Valid email required"),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters")
    .max(128),
  name: z.string().trim().min(1, "Name is required").max(80),
  city: z.string().trim().optional().default("Bengaluru"),
  address: z.string().trim().max(200).optional(),
  lat: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
  diet: z.enum(DIET_OPTIONS).optional().default("veg"),
  allergens: z.array(z.string()).optional().default([]),
  defaultBudget: z.number().int().min(50).max(50000).optional().default(500),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Valid email required"),
  password: z.string().min(1, "Password is required"),
});

export const profileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  city: z.string().trim().min(1).max(60).optional(),
  address: z.string().trim().min(1).max(200).optional(),
  lat: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
  diet: z.enum(DIET_OPTIONS).optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudget: z.number().int().min(50).max(50000).optional(),
});

/**
 * Required automated-grader contract:
 * POST /api/eval/token
 * {"diet": "veg" | "jain" | "eggetarian" | "nonveg", "allergens": [...], "city": "...", "budget": 500}
 */
export const evalTokenSchema = z.object({
  diet: z.enum(DIET_OPTIONS).optional().default("veg"),
  allergens: z.array(z.string()).optional().default([]),
  city: z.string().trim().optional().default("Bengaluru"),
  budget: z.number().finite().min(50).max(100000).optional().default(500),
});
