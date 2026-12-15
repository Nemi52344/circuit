import { getSetting, isHomeBrand, currentBrand } from "@/lib/db";

/* `colors` is prose for the copywriter - "Emerald, graphite, bone" - and stays that way,
   because that is what ChatGPT reads when it writes. `accent` is the one the interface is
   actually built from: a single hex, which lib/theme turns into the whole token set. Keeping
   them apart means a brand can describe itself in words without the UI trying to parse them. */
export type Brand = { name: string; tagline: string; tone: string; colors: string; accent: string; claims: string; audience: string; website: string };

export const DEFAULT_BRAND: Brand = {
  name: "BNC Motors",
  tagline: "Electric motorcycles built in India",
  tone: "Confident, precise, no hype. Short sentences. Talk range, build quality and ownership cost, not buzzwords.",
  colors: "Emerald, graphite, bone",
  accent: "#0B1F3F",
  claims: "",
  audience: "Urban commuters 22 to 40 in Indian metros; fleet buyers; dealers",
  website: "",
};

/* A brand that is not BNC must never be described in BNC's words, so it starts from its own
   name and blanks; onboarding fills the rest. */
const blankBrand = (): Brand => ({ name: currentBrand().name, tagline: "", tone: "Plain, confident, no hype.", colors: "", accent: DEFAULT_BRAND.accent, claims: "", audience: "", website: "" });

export function getBrand(): Brand {
  const base = isHomeBrand() ? DEFAULT_BRAND : blankBrand();
  const raw = getSetting("brand");
  if (!raw) return base;
  try {
    return { ...base, ...(JSON.parse(raw) as Partial<Brand>) };
  } catch {
    return base;
  }
}
