import { NextResponse } from "next/server";
import { z } from "zod";
import { authed } from "@/lib/auth/api";
import { createUser, listUsers } from "@/lib/work/users";
import { ROLES } from "@/types/work";

const Body = z.object({
  email: z.string().max(200),
  name: z.string().max(100),
  role: z.enum(ROLES),
  managerId: z.string().max(100).nullish(),
  weeklyGoal: z.number().int().min(0).max(500).optional(),
  password: z.string().max(200).optional(),
});

/** Admins see everyone; managers see themselves and their team; members only themselves. */
export const GET = authed(async ({ user }) => NextResponse.json({ users: await listUsers(user) }));

/** Admins add anyone. Managers add BD / User accounts to their own team (enforced in createUser). */
export const POST = authed(
  async ({ req, user }) => {
    const body = Body.parse(await req.json());
    const result = await createUser(user, { ...body, password: body.password || undefined });
    return NextResponse.json(result, { status: 201 });
  },
  { roles: ["admin", "manager"] }
);
