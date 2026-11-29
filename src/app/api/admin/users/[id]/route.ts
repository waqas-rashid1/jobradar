import { NextResponse } from "next/server";
import { z } from "zod";
import { authed } from "@/lib/auth/api";
import { deleteUser, updateUser } from "@/lib/work/users";
import { ROLES } from "@/types/work";

type Ctx = { params: Promise<{ id: string }> };

const Patch = z.object({
  name: z.string().max(100).optional(),
  role: z.enum(ROLES).optional(),
  managerId: z.string().max(100).nullable().optional(),
  active: z.boolean().optional(),
  weeklyGoal: z.number().int().min(0).max(500).optional(),
  /** Empty string = generate a one-time password. */
  password: z.string().max(200).optional(),
});

// Managers may call PATCH too, but the service only lets them change their own team's weekly goal.
export const PATCH = authed<Ctx>(
  async ({ req, user, ctx }) => {
    const { id } = await ctx.params;
    return NextResponse.json(await updateUser(user, id, Patch.parse(await req.json())));
  },
  { roles: ["admin", "manager"] }
);

export const DELETE = authed<Ctx>(
  async ({ user, ctx }) => {
    const { id } = await ctx.params;
    await deleteUser(user, id);
    return NextResponse.json({ ok: true });
  },
  { roles: ["admin"] }
);
