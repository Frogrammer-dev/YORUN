import Link from "next/link";
import { getT, pageMetadata } from "@/lib/i18n/server";

export const generateMetadata = () => pageMetadata("페이지를 찾을 수 없어요 — 요런");

// 없는 주소: Next.js 기본 영어 404 대신 한국어 안내와 메인으로 가는 길을 보여 준다
export default async function NotFound() {
  const t = await getT();
  return (
    <main className="hub-page auth-page">
      <div className="hub-body">
        <div className="auth-head">
          <h1>{t("페이지를 찾을 수 없어요")}</h1>
          <p>{t("주소가 바뀌었거나 없어진 페이지예요.")}</p>
        </div>
        <Link href="/" className="btn btn-primary wide">
          {t("메인으로 가기")}
        </Link>
      </div>
    </main>
  );
}
