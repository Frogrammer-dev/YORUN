import { Community } from "@/components/Community";
import { AccountButton } from "@/components/AccountButton";
import "./community.css";

export const metadata = { title: "러닝 커뮤니티 — 요런" };

export default async function Page({ searchParams }: { searchParams: Promise<{ run?: string }> }) {
  const { run } = await searchParams;
  return (
    <main className="hub-page community">
      <header className="appbar">
        <span className="appbar-title"><h1>러닝 커뮤니티</h1></span>
        <AccountButton />
      </header>
      <Community key={run} runId={Number(run) || undefined} />
    </main>
  );
}
