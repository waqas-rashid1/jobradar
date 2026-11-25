import { NextResponse } from "next/server";
import { CONNECTOR_CATALOG } from "@/lib/connectors/catalog";

export async function GET() {
  return NextResponse.json({
    connectors: CONNECTOR_CATALOG,
    environment: process.env.VERCEL ? "vercel_serverless" : "localhost",
    playwrightAvailable: !process.env.VERCEL,
  });
}
