import { pageMetadata } from "@/lib/i18n/server";

// page.tsx가 클라이언트 컴포넌트라 탭 제목은 여기서 정한다
export const generateMetadata = () => pageMetadata("데이터와 계정 — 요런");

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
