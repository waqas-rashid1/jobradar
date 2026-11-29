import { NextResponse } from "next/server";
import { authed } from "@/lib/auth/api";

export const GET = authed(async ({ user }) => NextResponse.json({ user }));
