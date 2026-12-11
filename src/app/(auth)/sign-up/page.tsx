import { redirect } from "next/navigation";
import type { QueryPage } from "@/components/ui";
import { authLink } from "@/lib/auth-paths";

export default async function LegacySignUp({ searchParams }: QueryPage) {
  const { next } = await searchParams;
  redirect(typeof next === "string" ? authLink("/sign-in", next) : "/sign-in");
}
