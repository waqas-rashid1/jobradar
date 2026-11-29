import { NextResponse } from "next/server";
import { authed } from "@/lib/auth/api";
import { badRequest } from "@/lib/work/errors";
import { prefillFromUrl } from "@/lib/work/prefill";

/** Reads title / company / location / deadline from a pasted job link, to save typing. */
export const GET = authed(async ({ req }) => {
  const url = (new URL(req.url).searchParams.get("url") || "").trim();
  if (!/^https?:\/\//i.test(url) || url.length > 2048) throw badRequest("Paste a full link starting with https://");
  try {
    return NextResponse.json(await prefillFromUrl(url));
  } catch (err) {
    throw badRequest(err instanceof Error ? err.message : "Could not read that page.");
  }
});
