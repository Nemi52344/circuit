import { handleCan, ok, bad, readJson } from "@/lib/http";
import { listBrands } from "@/lib/db";
import { onboardingState, startBrand, startStudy, finishOnboarding, type About, type Choice } from "@/lib/onboarding";
import { startWorker, kickWorker } from "@/lib/worker";

export const runtime = "nodejs";
startWorker();

/* Onboarding a brand, one screen at a time. Adding a brand is a manager's act — it creates a
   new set of books — so every step here needs that grant. */
export const GET = handleCan("manage", async () => ok({ ...onboardingState(), brands: listBrands().map((b) => ({ slug: b.slug, name: b.name })) }));

export const POST = handleCan("manage", async (req) => {
  const b = await readJson<{ action?: string; about?: Partial<About>; choice?: Choice }>(req);
  try {
    if (b.action === "start") {
      const made = startBrand(b.about || {});
      return ok({ slug: made.slug, onboarding: made.onboarding }, 201);
    }
    if (b.action === "study") {
      const onboarding = await startStudy();
      kickWorker();
      return ok({ onboarding });
    }
    if (b.action === "finish") {
      const onboarding = await finishOnboarding(b.choice || {});
      kickWorker();
      return ok({ onboarding });
    }
    return bad("Unknown step");
  } catch (e) {
    return bad((e as Error).message);
  }
});
