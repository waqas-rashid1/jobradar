import { redirect } from "next/navigation";
import { LoginForm } from "@/components/work/LoginForm";
import { safeNext } from "@/lib/work/safe-next";
import { currentUser } from "@/lib/auth/api";

export const metadata = { title: "Sign in | JobsRadar" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const sp = await searchParams;
  const next = safeNext(Array.isArray(sp.next) ? sp.next[0] : sp.next);
  if (await currentUser()) redirect(next);
  return <LoginForm next={next} />;
}
