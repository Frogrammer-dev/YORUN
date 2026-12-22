import { Suspense } from "react";
import { RoomApp } from "@/components/room/RoomApp";
import { getT, pageMetadata } from "@/lib/i18n/server";

export const generateMetadata = () => pageMetadata("내 작품방 — 요런", { robots: { index: false, follow: false } });

export default async function RoomPage() {
  const t = await getT();
  return (
    <Suspense fallback={<main className="room-page"><p role="status">{t("작품방을 여는 중…")}</p></main>}>
      <RoomApp />
    </Suspense>
  );
}
