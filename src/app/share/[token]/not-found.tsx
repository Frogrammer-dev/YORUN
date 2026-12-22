import Link from "next/link";
import { getT } from "@/lib/i18n/server";

export default async function ShareNotFound() {
  const t = await getT();
  return (
    <main className="share-page">
      <p className="card" role="alert">
        {t("공유가 종료되었거나 링크를 찾을 수 없어요.")}
      </p>
      <Link href="/" className="btn">
        {t("요런 알아보기")}
      </Link>
    </main>
  );
}
