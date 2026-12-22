"use client";
// 작품방 맨 아래 메뉴: 기록 가져오기, 데이터와 계정, 자료 출처
import Link from "next/link";
import { PointsRow } from "@/components/HomeStats";
import { Icon } from "@/components/Icon";
import { isPolicyDraft } from "@/lib/legal/policy";
import { LanguageSelect } from "@/components/LanguageSelect";
import { useT } from "@/lib/i18n/I18n";

export function RoomMore() {
  const t = useT();
  return (
    <section className="room-more" aria-label={t("작품방 메뉴")}>
      <PointsRow />
      <div className="hub-list">
        <Link href="/contents" className="hub-row">
          <span className="hub-row-icon"><Icon name="upload" size={24} /></span>
          <span className="hub-row-body">
            <strong>{t("GPX 불러오기")}</strong>
            <span>{t("다른 앱이나 시계의 기록으로 작품을 만들어요")}</span>
          </span>
          <Icon name="chevronRight" size={20} />
        </Link>
        <Link href="/settings" className="hub-row">
          <span className="hub-row-icon"><Icon name="layers" size={24} /></span>
          <span className="hub-row-body">
            <strong>{t("데이터와 계정")}</strong>
            <span>{t("이 기기 데이터와 계정을 삭제해요")}</span>
          </span>
          <Icon name="chevronRight" size={20} />
        </Link>
        <div className="hub-row">
          <span className="hub-row-icon"><Icon name="globe" size={24} /></span>
          <span className="hub-row-body"><strong>{t("언어")}</strong></span>
          <LanguageSelect />
        </div>
      </div>
      <p className="hub-credits">
        {t("지도와 앱 아이콘의 도로 자료")}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
          © OpenStreetMap contributors
        </a>
      </p>
      {!isPolicyDraft() && (
        <p className="hub-credits">
          <Link href="/privacy">{t("개인정보 처리방침")}</Link>
        </p>
      )}
    </section>
  );
}
