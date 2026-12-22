"use client";
import Link from "next/link";
import { AccountButton } from "./AccountButton";
import { BackButton } from "./BackButton";
import { BrandMark, Icon } from "./Icon";
import { MonthPanel, WeekChart } from "./HomeStats";
import { LandingStart } from "./LandingStart";
import { ResumeBanner, RunEntry } from "./RunEntry";
import { useT } from "@/lib/i18n/I18n";
import { LanguageSelect } from "./LanguageSelect";

function CourseRow() {
  const t = useT();
  return (
  <Link href="/routes" className="hub-row">
    <span className="hub-row-icon">
      <Icon name="map" size={24} />
    </span>
    <span className="hub-row-body">
      <strong>{t("코스 찾기")}</strong>
      <span>{t("내 주변 실제 길에서 그림 코스를 골라요")}</span>
    </span>
    <Icon name="chevronRight" size={20} />
  </Link>
  );
}

export function HomeScreen() {
  const t = useT();
  return (
    <main className="hub-page">
      <header className="appbar">
        <span className="appbar-title">
          <BrandMark size={28} />
          <h1>{t("요런")}</h1>
        </span>
        <LanguageSelect />
        <AccountButton />
      </header>
      <div className="hub-body">
        <ResumeBanner />
        <h2 className="hub-greeting">{t("오늘도 그려볼까요?")}</h2>
        <MonthPanel />
        <div className="hub-head">
          <h2>{t("이번 주 한 걸음씩")}</h2>
        </div>
        <WeekChart />
        <div className="hub-head">
          <h2>{t("오늘의 코스")}</h2>
          <Link href="/room">{t("작품방 보기")}</Link>
        </div>
        <RunEntry />
        <section className="hub-start" aria-label={t("코스 찾기")}>
          <Link href="/routes" className="btn btn-primary btn-lg wide">
            {t("오늘의 드로잉 런 시작")}
          </Link>
        </section>
        <Link href="/community" className="hub-row">
          <span className="hub-row-icon"><Icon name="community" size={24} /></span>
          <span className="hub-row-body"><strong>{t("러닝 커뮤니티")}</strong><span>{t("기록을 나누고 서로 응원해요")}</span></span>
          <Icon name="chevronRight" size={20} />
        </Link>
      </div>
    </main>
  );
}

export function RunningScreen() {
  const t = useT();
  return (
    <main className="hub-page">
      <header className="appbar">
        <span className="appbar-title">
          <h1>{t("달리기")}</h1>
        </span>
      </header>
      <div className="hub-body">
        <ResumeBanner />
        <div className="hub-list">
          <CourseRow />
          <RunEntry />
        </div>
        <p className="hint">{t("달린 선은 작품방에 걸어 작품으로 남길 수 있어요.")}</p>
      </div>
    </main>
  );
}

/** 탭 없는 하위 화면. 뒤로 버튼은 기록(history)이 없는 설치 앱에서도 동작하도록 작품방으로 고정 이동한다. */
export function ImportScreen() {
  const t = useT();
  return (
    <main className="hub-page">
      <header className="appbar">
        <BackButton fallback="/room" />
        <span className="appbar-title">
          <h1>{t("기록 가져오기")}</h1>
        </span>
      </header>
      <div className="hub-body">
        <section id="import" className="hub-card">
          <h2>{t("GPX 기록 가져오기")}</h2>
          <p>{t("다른 러닝 앱이나 시계에서 내보낸 기록으로 작품을 만들어요.")}</p>
          <LandingStart />
          <details>
            <summary>{t("지원 파일과 개인정보 안내")}</summary>
            <p>{t("트랙이 포함된 GPX 1.0/1.1, 최대 5 MiB·20,000점·200구간을 지원해요. FIT·TCX·ZIP, 계획 경로만 있는 파일은 지원하지 않아요. 가로·세로 50km 이하 기록을 사용해 주세요. 날짜변경선·극지는 제외돼요.")}</p>
            <p>{t("실제 좌표는 브라우저에서 처리해요. 배경 도로망 요청 시 기록 주변 범위만 자료 서버로 전송해요. 서버에는 위치를 지운 상대 모양을 저장하지만, 모양이나 제목으로 장소를 추정할 수 있어요. 작품방은 기본 비공개이며 공유 링크는 직접 만들 때만 생겨요.")}</p>
          </details>
        </section>
      </div>
    </main>
  );
}
