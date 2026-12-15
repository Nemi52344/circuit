import { handleUser, ok } from "@/lib/http";
import { igSummary } from "@/lib/learn";

export const runtime = "nodejs";

/* The Instagram report — reach, the average post, the post that went furthest, which format
   earns its place, and how it has moved month by month. It used to sit on Home; it is a report,
   so it lives under Reports now, read from the account's own history like the rest.

   No money in this, so it is the same for everyone who can open Reports. */
export const GET = handleUser(async () => ok(igSummary()));
