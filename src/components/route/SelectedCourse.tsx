"use client";
// 고른 코스 설명·길 정보·고도·달리기 버튼 (표시 전용)

import type { ElevationProfile } from "@/lib/route/elevation";
import type { RouteCandidate } from "@/lib/route/fit";
import { Icon } from "@/components/Icon";
import { courseGrade } from "@/lib/route/present";
import { ShapeExplanation } from "./ShapeExplanation";
import { useT } from "@/lib/i18n/I18n";

export type ElevationState = ElevationProfile | "loading" | "error" | undefined;

/** 달리기·GPX 버튼: 결과와 상세 화면에서 같은 자리에 하나만 둔다 */
export function CourseActions({ onRun, onExport, onTrial }: { onRun: () => void; onExport: () => void; onTrial: () => void }) {
  const t = useT();
  return (
    <div className="sheet-cta sheet-cta-split">
      <button type="button" className="btn btn-secondary btn-lg sheet-cta-trial" onClick={onTrial}>
        {t("(체험) 완주하기")}
      </button>
      <button type="button" className="btn btn-primary btn-lg" onClick={onRun}>
        <Icon name="play" size={18} />
        {t("이 코스로 달리기")}
      </button>
      <button type="button" className="btn btn-secondary btn-lg btn-square" onClick={onExport} aria-label={t("GPX 내보내기 (시계용)")} title={t("GPX 내보내기 (시계용)")}>
        <Icon name="download" size={24} />
      </button>
    </div>
  );
}

export function SelectedCourse({ c, elev, onRun, onExport, onTrial }: { c: RouteCandidate; elev: ElevationState; onRun: () => void; onExport: () => void; onTrial: () => void }) {
  const t = useT();
  return (
    <>
      <p className="sel-desc">
        <strong>
          {t("{shapeName} 코스 · {n}km", { shapeName: t(c.shapeName), n: (c.lengthMeters / 1000).toFixed(2) })}
        </strong>{" "}
        —{" "}
        {c.moves?.length
          ? t("획 {count}개를 차례로 그려요. 획 사이 점선 {km}km는 이동 구간이라 기록을 멈추고 이동하면 돼요.", { count: c.moves.length + 1, km: (c.moveMeters / 1000).toFixed(1) })
          : t("초록 점에서 출발해 같은 곳으로 돌아오는 한붓 코스예요.")}{" "}
        {c.shapeId === "run"
          ? t("쾌적도 {similarity}점 — 큰 차도·차 없는 길·비포장·계단·터널·잦은 꺾임으로 매긴 잠정 점수예요.", { similarity: c.similarity }) + (c.repeatRatio > 0.02 ? " " + t("출발점에서 고리까지 {percent}%는 같은 길로 오가요.", { percent: Math.round(c.repeatRatio * 100) }) : "")
          : c.semanticExplanation?.decision === "interpretation"
          ? t("AI가 실제 길의 외곽선에서 '{shapeName}'을 떠올리고 참고 그림을 만든 실험 추천이에요. 참고 그림과 꾸밈선은 달리는 길이 아니에요.", { shapeName: t(c.shapeName) })
          : c.doodle?.model === "clip"
          ? t("AI가 외곽선을 '{shapeName}'(으)로 해석한 실험 추천이에요. 사람 눈에는 다르게 보일 수 있어요.", { shapeName: t(c.shapeName) })
          : c.doodle
          ? t("낙서 인식 모델(Quick, Draw! 345가지)이 이 코스 모양을 '{shapeName}'(으)로 봤어요 ({courseGrade} · 모델 점수 {similarity}). 사람 눈에는 다르게 보일 수 있어요.", { shapeName: t(c.shapeName), courseGrade: t(courseGrade(c)), similarity: c.similarity })
          : t("원래 그림에서 평균 {meanDeviationMeters}m, 최대 {maxDeviationMeters}m 벗어나요.", { meanDeviationMeters: c.meanDeviationMeters, maxDeviationMeters: c.maxDeviationMeters })}
      </p>
      <RoadInfo c={c} elev={elev} />
      <div className="sel-legend" aria-hidden="true">
        <span>
          <i />{t("달릴 길")}
        </span>
        {c.outlines?.length !== 0 && (
          <span>
            <i className="lg-guide" />{t("원래 그림")}
          </span>
        )}
        <span>
          <i className="lg-start" />{t("출발·도착")}
        </span>
        {c.moves?.length ? (
          <span>
            <i className="lg-move" />{t("이동 구간")}
          </span>
        ) : null}
      </div>
      {/* 해석 그림은 실제 길 정보 뒤에 둔다 (이름·참고 그림·꾸밈선의 비중을 높이지 않는다) */}
      <ShapeExplanation key={c.id} c={c} />
      <CourseActions onRun={onRun} onExport={onExport} onTrial={onTrial} />
    </>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** 고른 코스의 길 성격과 고도 */
export function RoadInfo({ c, elev }: { c: RouteCandidate; elev: ElevationState }) {
  const t = useT();
  const r = c.roadInfo;
  return (
    <div className="road-info">
      <ul className="road-facts" aria-label={t("코스 길 정보")}>
        <li>
          <span>{t("큰 차도")}</span>
          <b className="num">{pct(r.major)}</b>
        </li>
        <li>
          <span>{t("차 없는 길")}</span>
          <b className="num">{pct(r.carFree)}</b>
        </li>
        <li>
          <span>{t("터널·지하도")}</span>
          <b className="num">{r.tunnels ? t("{tunnels}곳", { tunnels: r.tunnels }) : t("없음")}</b>
        </li>
        <li>
          <span>{t("비포장")}</span>
          <b className="num">{pct(r.unpaved)}</b>
        </li>
        <li>
          <span>{t("가로등")}</span>
          <b className="num">{r.lit === null ? t("정보 없음") : pct(r.lit)}</b>
        </li>
        <li>
          <span>{t("계단")}</span>
          <b className="num">{r.steps ? t("{steps}곳", { steps: r.steps }) : t("없음")}</b>
        </li>
        <li>
          <span>{t("오르막")}</span>
          <b className="num">{elev === "loading" || elev === undefined ? "…" : elev === "error" ? t("확인 못 함") : `${elev.ascent}m`}</b>
        </li>
      </ul>
      {elev && elev !== "loading" && elev !== "error" && <ElevationChart p={elev} />}
      <p className="hint">
        {t("길 정보는 OpenStreetMap 기록 기준이에요.")}{r.lit !== null && " " + t("(가로등은 정보가 있는 {pct} 구간 기준)", { pct: pct(r.litKnown) })}{" "}
        {t("고도는 코스 좌표를 Open-Meteo 고도 서버로 보내 약 90m 간격 지형 자료로 계산한 값이라 다리·고가·터널은 반영되지 않아요.")}
      </p>
    </div>
  );
}

export function ElevationChart({ p }: { p: ElevationProfile }) {
  const t = useT();
  const W = 300, H = 56;
  const span = Math.max(10, p.max - p.min);
  const total = p.dist[p.dist.length - 1] || 1;
  const pts = p.elev.map((e, i) => `${((p.dist[i] / total) * W).toFixed(1)},${(H - 4 - ((e - p.min) / span) * (H - 12)).toFixed(1)}`);
  return (
    <figure className="elev-chart">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={t("고도 {min}m부터 {max}m, 오르막 합계 {ascent}m", { min: Math.round(p.min), max: Math.round(p.max), ascent: p.ascent })}>
        <polygon points={`0,${H} ${pts.join(" ")} ${W},${H}`} className="elev-fill" />
        <polyline points={pts.join(" ")} className="elev-line" />
      </svg>
      <figcaption>
        <span className="num">{Math.round(p.min)}m</span> ~ <span className="num">{Math.round(p.max)}m</span>
      </figcaption>
    </figure>
  );
}
