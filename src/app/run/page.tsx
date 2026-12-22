import { RunApp } from "@/components/run/RunApp";
import { pageMetadata } from "@/lib/i18n/server";

export const generateMetadata = () => pageMetadata("달리기 — 요런", { robots: { index: false } });

export default function RunPage() {
  return <RunApp />;
}
