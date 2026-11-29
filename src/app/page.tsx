import { redirect } from "next/navigation";
import { GlobalPulseApp } from "@/components/GlobalPulseApp";
import { currentUser } from "@/lib/auth/api";

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  if (!user) {
    // Keep the query (the extension's ?clip=ext hand-off, for one) through the sign-in page.
    const sp = await searchParams;
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string") qs.set(k, v);
    const back = qs.size > 0 ? `/?${qs.toString()}` : "/";
    redirect(`/login?next=${encodeURIComponent(back)}`);
  }
  return <GlobalPulseApp user={user} />;
}
