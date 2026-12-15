import { handle, ok } from "@/lib/http";
import { humanQueue } from "@/lib/humanqueue";

export const runtime = "nodejs";

/* Everything that has stopped and is waiting for a person, gathered from every place it can
   stop. Read-only: each item carries the link to where the person acts. */
export const GET = handle(async () => ok(await humanQueue()));
