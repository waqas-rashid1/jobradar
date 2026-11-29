import { requireSignedIn } from "@/lib/auth/api";
import { NextResponse } from "next/server";
import { CONNECTOR_CATALOG } from "@/lib/connectors/catalog";

export async function GET(req: Request) {
  const guard = await requireSignedIn(req);
  if (guard instanceof Response) return guard;
  return NextResponse.json({
    connectors: CONNECTOR_CATALOG,
    environment: process.env.VERCEL ? "vercel_serverless" : "localhost",
    playwrightAvailable: !process.env.VERCEL,
  });
}
