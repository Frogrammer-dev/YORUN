import { ImportScreen } from "@/components/AppHub";
import { pageMetadata } from "@/lib/i18n/server";
export const generateMetadata = () => pageMetadata("기록 가져오기 — 요런");
export default function ContentsPage() { return <ImportScreen />; }
