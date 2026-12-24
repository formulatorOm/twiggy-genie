export const SUPPORTED_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
] as const;

export type SupportedCity = (typeof SUPPORTED_CITIES)[number];

/** Approximate city centers computed from the 120 seeded restaurants. */
export const CITY_DEFAULT_COORDS: Record<
  string,
  { lat: number; lng: number; address: string }
> = {
  Bengaluru: {
    lat: 12.96801,
    lng: 77.5871,
    address: "MG Road, Bengaluru",
  },
  Mumbai: {
    lat: 19.05897,
    lng: 72.87822,
    address: "Bandra West, Mumbai",
  },
  Delhi: {
    lat: 28.62248,
    lng: 77.21457,
    address: "Connaught Place, New Delhi",
  },
  Hyderabad: {
    lat: 17.38923,
    lng: 78.48036,
    address: "Banjara Hills, Hyderabad",
  },
  Pune: {
    lat: 18.51159,
    lng: 73.87447,
    address: "Shivajinagar, Pune",
  },
  Chennai: {
    lat: 13.06893,
    lng: 80.27467,
    address: "T. Nagar, Chennai",
  },
};

export const DIET_OPTIONS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIET_OPTIONS)[number];

export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export type VegType = (typeof VEG_TYPES)[number];

/** All canonical allergens present in twiggy_genie_v1/dishes.json */
export const KNOWN_ALLERGENS = [
  "gluten",
  "tree_nut",
  "peanut",
  "soy",
  "dairy",
  "egg",
  "shellfish",
] as const;

export const HIGH_VALUE_ORDER_THRESHOLD = 2000;
export const CONFIRMATION_TTL_MINUTES = 5;
export const SESSION_COOKIE_NAME = "twiggy_token";
