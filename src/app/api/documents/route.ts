import { NextResponse } from "next/server";
import { authed } from "@/lib/auth/api";
import { addDocument, listDocuments, MAX_DOCUMENT_BYTES } from "@/lib/work/documents";
import { badRequest } from "@/lib/work/errors";

export const GET = authed(async ({ req, user }) => {
  const userId = new URL(req.url).searchParams.get("userId") || undefined;
  return NextResponse.json({ documents: await listDocuments(user, userId) });
});

export const POST = authed(async ({ req, user }) => {
  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > MAX_DOCUMENT_BYTES + 64 * 1024) throw badRequest("Files must be 4 MB or smaller.");
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("Choose a file to upload.");
  const field = (name: string) => String(form.get(name) ?? "");
  const document = await addDocument(user, {
    title: field("title") || file.name.replace(/\.[^.]+$/, ""),
    docType: field("docType") || "Resume",
    companyTag: field("companyTag"),
    roleTag: field("roleTag"),
    filename: file.name,
    bytes: new Uint8Array(await file.arrayBuffer()),
  });
  return NextResponse.json({ document }, { status: 201 });
});
