import { ConsentScreen } from "@/components/ConsentScreen";
import { safeNext } from "@/lib/safeNext";
import { pageMetadata } from "@/lib/i18n/server";

export const generateMetadata = () => pageMetadata("개인정보 동의 — 요런");

export default async function ConsentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { next } = await searchParams;
  return <ConsentScreen next={safeNext(typeof next === "string" ? next : null, "/")} />;
}
