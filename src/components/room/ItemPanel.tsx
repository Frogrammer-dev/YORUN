"use client";
// S-02 선택 편집 + S-03 작품 상세 패널.

import { useState } from "react";
import { FRAMES, ROOM } from "@/lib/contracts/limits";
import type { ArtworkView, RoomItem } from "@/lib/contracts/types";
import { formatDistance } from "@/lib/gpx/metrics";
import { FRAME_LABELS } from "@/lib/render/scene";
import { Icon } from "@/components/Icon";
import type { RoomApi } from "./useRoom";
import { useT } from "@/lib/i18n/I18n";

const SWATCHES = [
  ["#0A72D6", "파랑"], ["#111318", "검정"], ["#E6155F", "빨강"], ["#0F9D58", "초록"],
  ["#F79009", "주황"], ["#7A5AF8", "보라"], ["#FF4FD8", "분홍"], ["#FFFFFF", "흰색"],
] as const;
const STEP = 0.02;

export function ItemPanel({ room, item, artwork, onShare, onClose }: { room: RoomApi; item: RoomItem; artwork: ArtworkView; onShare: () => void; onClose: () => void }) {
  const t = useT();
  const [title, setTitle] = useState(artwork.title);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // 다른 작품으로 바뀌면 제목 입력값을 그 작품 제목으로 되돌린다 (렌더 중 이전 값 비교: React 권장 방식)
  const [titleOf, setTitleOf] = useState(artwork.title);
  if (titleOf !== artwork.title) {
    setTitleOf(artwork.title);
    setTitle(artwork.title);
  }

  const u = (patch: Partial<Omit<RoomItem, "id" | "artworkId">>) => room.updateItem(item.id, patch);
  const simplified = artwork.renderPointCount < artwork.stats.pointCount;

  return (
    <section className="panel" aria-label={t("선택한 작품 편집")}>
      <header className="panel-head">
        <h2>{artwork.title}</h2>
        <button type="button" className="btn btn-link" onClick={onClose}>
          {t("닫기")}
        </button>
      </header>

      <button type="button" className="btn btn-secondary wide" onClick={onShare}>
        <Icon name="upload" size={20} />{t("공유 카드 만들기")}
      </button>

      <fieldset>
        <legend>{t("크기·회전")}</legend>
        <div className="row">
          <button type="button" className="btn" aria-label={t("작게")} onClick={() => u({ size: item.size - STEP })} disabled={item.size <= ROOM.sizeMin}>
            {t("－ 작게")}
          </button>
          <span className="value">{Math.round(item.size * 100)}%</span>
          <button type="button" className="btn" aria-label={t("크게")} onClick={() => u({ size: item.size + STEP })} disabled={item.size >= ROOM.sizeMax}>
            {t("＋ 크게")}
          </button>
        </div>
        <label className="field">
          <span>{t("회전 {n}°", { n: Math.round(item.rotationDeg) })}</span>
          <input type="range" min={-180} max={180} step={1} value={item.rotationDeg} onChange={(e) => u({ rotationDeg: Number(e.target.value) })} />
        </label>
        <div className="row btn-grid btn-grid-3">
          <button type="button" className="btn" onClick={() => u({ rotationDeg: item.rotationDeg - 15 })}>↺ 15°</button>
          <button type="button" className="btn" onClick={() => u({ rotationDeg: 0 })}>0°</button>
          <button type="button" className="btn" onClick={() => u({ rotationDeg: item.rotationDeg + 15 })}>↻ 15°</button>
        </div>
      </fieldset>

      <fieldset>
        <legend>{t("선 색·굵기·액자")}</legend>
        <div className="swatches" role="radiogroup" aria-label={t("선 색")}>
          {SWATCHES.map(([c, name]) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={item.style.strokeColor.toUpperCase() === c}
              aria-label={t(name)}
              className="swatch"
              style={{ background: c }}
              onClick={() => u({ style: { ...item.style, strokeColor: c } })}
            >
              {item.style.strokeColor.toUpperCase() === c ? "✓" : ""}
            </button>
          ))}
          <label className="swatch-custom">
            <span className="visually-hidden">{t("직접 선택")}</span>
            <input type="color" value={item.style.strokeColor} onChange={(e) => u({ style: { ...item.style, strokeColor: e.target.value.toUpperCase() } })} />
          </label>
        </div>
        <label className="field">
          <span>{t("선 굵기")}</span>
          <input
            type="range"
            min={ROOM.strokeWidthMin}
            max={ROOM.strokeWidthMax}
            step={0.001}
            value={item.style.strokeWidth}
            onChange={(e) => u({ style: { ...item.style, strokeWidth: Number(e.target.value) } })}
          />
        </label>
        <div className="row" role="radiogroup" aria-label={t("액자")}>
          {FRAMES.map((f) => (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={item.style.frame === f}
              className={`btn ${item.style.frame === f ? "btn-selected" : ""}`}
              onClick={() => u({ style: { ...item.style, frame: f } })}
            >
              {item.style.frame === f ? "✓ " : ""}
              {t(FRAME_LABELS[f])}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>{t("앞뒤 순서")}</legend>
        <div className="row btn-grid btn-grid-4">
          <button type="button" className="btn" onClick={() => room.reorder(item.id, "back")}>{t("맨 뒤로")}</button>
          <button type="button" className="btn" onClick={() => room.reorder(item.id, "backward")}>{t("뒤로")}</button>
          <button type="button" className="btn" onClick={() => room.reorder(item.id, "forward")}>{t("앞으로")}</button>
          <button type="button" className="btn" onClick={() => room.reorder(item.id, "front")}>{t("맨 앞으로")}</button>
        </div>
      </fieldset>

      {/* 작품은 직접 끌어 옮길 수 있다. 끌기가 어려운 사용자를 위해 방향 버튼은 접어서 유지한다 */}
      <details className="panel-more">
        <summary>{t("정밀 이동")}</summary>
        <div className="pad" role="group" aria-label={t("위치 이동")}>
          <span />
          <button type="button" className="btn" aria-label={t("위로 이동")} onClick={() => u({ y: item.y - STEP })}>↑</button>
          <span />
          <button type="button" className="btn" aria-label={t("왼쪽으로 이동")} onClick={() => u({ x: item.x - STEP })}>←</button>
          <span />
          <button type="button" className="btn" aria-label={t("오른쪽으로 이동")} onClick={() => u({ x: item.x + STEP })}>→</button>
          <span />
          <button type="button" className="btn" aria-label={t("아래로 이동")} onClick={() => u({ y: item.y + STEP })}>↓</button>
          <span />
        </div>
      </details>

      <fieldset>
        <legend>{t("작품 정보")}</legend>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            void room.renameArtwork(artwork.id, title);
          }}
        >
          <label className="field grow">
            <span>{t("제목")}</span>
            <input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <button type="submit" className="btn" disabled={!title.trim() || title.trim() === artwork.title}>
            {t("제목 저장")}
          </button>
        </form>
        <dl className="facts">
          <dt>{t("거리 (GPS 추정)")}</dt>
          <dd>{formatDistance(artwork.stats.distanceEstimateMeters)}</dd>
          <dt>{t("기록 날짜")}</dt>
          <dd>{artwork.stats.recordedDate ?? t("선택하지 않음")}</dd>
          <dt>{t("구간 수")}</dt>
          <dd>
            {artwork.stats.segmentCount > 1 ? t("{count}개 (사이를 연결하지 않음)", { count: artwork.stats.segmentCount }) : t("{count}개", { count: artwork.stats.segmentCount })}
          </dd>
        </dl>
        <details className="panel-more">
          <summary>{t("기록 자세히")}</summary>
          <dl className="facts">
            <dt>{t("전시용 선")}</dt>
            <dd>
              {simplified ? t("단순화 적용 (2m 허용 오차, {pointCount}점 → {renderPointCount}점)", { pointCount: artwork.stats.pointCount, renderPointCount: artwork.renderPointCount }) : t("단순화 없음 ({pointCount}점)", { pointCount: artwork.stats.pointCount })}
            </dd>
            {artwork.sourceKind === "demo" && (
              <>
                <dt>{t("종류")}</dt>
                <dd>{t("예시 기록 (실제 활동 아님)")}</dd>
              </>
            )}
          </dl>
          <p className="hint">{t("파일로 제공된 기록이며 실제 운동 여부는 확인하지 않아요. 지도와 원래 위치는 표시하지 않아요.")}</p>
        </details>
      </fieldset>

      <fieldset>
        <legend>{t("전시·삭제")}</legend>
        <div className="row">
          <button type="button" className="btn" onClick={() => room.removeFromRoom(item.id)}>
            {t("방에서 빼기 (보관 유지)")}
          </button>
          {!confirmDelete ? (
            <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(true)}>
              {t("기록 삭제…")}
            </button>
          ) : (
            <span className="confirm" role="alert">
              {t("작품과 배치를 삭제하고 이 작품이 들어 있는 공유 링크도 종료해요. 되돌릴 수 없어요.")}
              <button type="button" className="btn btn-danger" onClick={() => void room.deleteArtwork(artwork.id).then((ok) => ok && onClose())}>
                {t("삭제")}
              </button>
              <button type="button" className="btn btn-link" onClick={() => setConfirmDelete(false)}>
                {t("취소")}
              </button>
            </span>
          )}
        </div>
      </fieldset>
    </section>
  );
}
