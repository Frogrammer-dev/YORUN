import { RunningScreen } from "@/components/AppHub";
import { pageMetadata } from "@/lib/i18n/server";
export const generateMetadata = () => pageMetadata("달리기 — 요런");
export default function RunningPage() { return <RunningScreen />; }
