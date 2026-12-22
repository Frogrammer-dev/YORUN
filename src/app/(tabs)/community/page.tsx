import { Community } from "@/components/Community";
import { AccountButton } from "@/components/AccountButton";
import "./community.css";
import { getT, pageMetadata } from "@/lib/i18n/server";

export const generateMetadata = () => pageMetadata("러닝 커뮤니티 — 요런");

export default async function Page({ searchParams }: { searchParams: Promise<{ run?: string }> }) {
  const t = await getT();
  const { run } = await searchParams;
  return (
    <main className="hub-page community">
      <header className="appbar">
        <span className="appbar-title"><h1>{t("러닝 커뮤니티")}</h1></span>
        <AccountButton />
      </header>
      <Community key={run} runId={Number(run) || undefined} />
    </main>
  );
}
