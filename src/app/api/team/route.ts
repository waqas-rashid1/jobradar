import { NextResponse } from "next/server";
import { authed } from "@/lib/auth/api";
import { getTeamOverview } from "@/lib/work/applications";

export const GET = authed(async ({ user }) => NextResponse.json(await getTeamOverview(user)), {
  roles: ["admin", "manager"],
});
