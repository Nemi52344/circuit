import { handle, handleAdmin, ok, bad, readJson } from "@/lib/http";
import { listUsers, createUser, setPassword, setRole, setActive, approveRequest, refuseRequest, isRole, ROLES, type Role } from "@/lib/auth";

export const runtime = "nodejs";

/* The people on the system. Only an owner changes any of it.

   There is no "delete a person". Somebody who signed a post off last month is part of the
   record of why it went out, and removing them would quietly rewrite that. They are switched
   off instead: they cannot sign in, their sessions end, and their name stays where it belongs. */

export const GET = handle(async () => ok({ users: listUsers(), roles: ROLES }));

export const POST = handleAdmin(async (req) => {
  const b = await readJson<{ name?: string; email?: string; role?: Role; password?: string }>(req);
  if (!b.password) return bad("Set a password for them");
  /* An unknown role is refused rather than quietly turned into the weakest one: silently
     granting something other than what was asked for is how an account ends up wrong. */
  if (b.role !== undefined && !isRole(b.role)) return bad("That is not a role Nexus has");
  const role: Role = b.role || "creator";
  return ok(createUser({ name: b.name || "", email: b.email || "", role, password: b.password }), 201);
});

export const PATCH = handleAdmin(async (req) => {
  const b = await readJson<{ id?: string; password?: string; role?: Role; active?: boolean; approve?: boolean; refuse?: boolean }>(req);
  if (!b.id) return bad("id required");
  /* A request made from the sign-in page: let in with a role the Admin chose, or removed. */
  if (b.refuse) { refuseRequest(b.id); return ok({ users: listUsers() }); }
  if (b.approve) {
    if (!isRole(b.role)) return bad("Choose a role for them");
    approveRequest(b.id, b.role);
    return ok({ users: listUsers() });
  }
  if (b.password !== undefined) setPassword(b.id, b.password);
  if (b.role !== undefined) {
    if (!isRole(b.role)) return bad("That is not a role Nexus has");
    setRole(b.id, b.role);
  }
  if (b.active !== undefined) setActive(b.id, b.active);
  return ok({ users: listUsers() });
});
