"use client";
// 작품 한 점을 공유 카드로 만들어 휴대폰 공유 창으로 보내거나 이미지로 저장한다.

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { track } from "@/lib/client/analytics";
import type { ArtworkView, RoomItem } from "@/lib/contracts/types";
import { formatDistance } from "@/lib/gpx/metrics";
import { CARD_BACKGROUNDS, CARD_SIZES, canvasPng, drawCard, type CardBackground, type CardInput, type CardSize } from "@/lib/render/card";
import { downloadBlob } from "@/lib/render/png";
import { formatPaceShort } from "@/lib/run/history";
import { loadRunLog } from "@/lib/run/storage";
import { formatDuration } from "@/lib/run/tracker";
import { useT } from "@/lib/i18n/I18n";
import { tr } from "@/lib/i18n/client";

export interface CardArtwork { item: RoomItem; artwork: ArtworkView }

/** 이 기기의 공유 창이 이미지 파일을 받는지. 받지 않으면 저장 버튼만 보인다 */
function sharesImages() {
  try {
    return !!navigator.canShare?.({ files: [new File([""], "a.png", { type: "image/png" })] });
  } catch {
    return false;
  }
}

export function ShareCardDialog({ works, initialId, onClose }: { works: CardArtwork[]; initialId: string; onClose: () => void }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [id, setId] = useState(initialId);
  const [size, setSize] = useState<CardSize>("story");
  const [background, setBackground] = useState<CardBackground>("light");
  const [photo, setPhoto] = useState<HTMLImageElement>();
  const [show, setShow] = useState({ title: true, distance: true, time: true, date: false }); // 날짜는 기본 제외
  const [message, setMessage] = useState<{ text: string; bad?: boolean }>();
  const [busy, setBusy] = useState(false);
  // 대화상자는 누른 뒤에만 열리므로 서버에서 그려지지 않는다
  const [canShare] = useState(sharesImages);
  const [runs] = useState(loadRunLog);

  const { item, artwork } = works.find((w) => w.item.id === id) ?? works[0];
  const demo = artwork.sourceKind === "demo";
  const run = demo ? undefined : runs.find((r) => r.artworkId === artwork.id);
  const date = artwork.stats.recordedDate;

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    heading.current?.focus();
    return () => element.close();
  }, []);

  const input = useMemo<CardInput>(() => {
    const [value, unit] = formatDistance(artwork.stats.distanceEstimateMeters).split(" ");
    return {
      size, background, photo, demo,
      lines: artwork.renderLines,
      rotationDeg: item.rotationDeg,
      strokeColor: item.style.strokeColor,
      title: show.title ? artwork.title : undefined,
      distance: show.distance ? { value, unit } : undefined,
      facts: [
        ...(run && show.time ? [
          { label: t("시간"), value: formatDuration(run.activeMs) },
          { label: t("평균 페이스"), value: `${formatPaceShort(run.activeMs / run.meters)}/km` },
        ] : []),
        ...(date && show.date ? [{ label: t("날짜"), value: date.replaceAll("-", ".") }] : []),
      ],
    };
  }, [artwork, item, size, background, photo, show, run, date, demo, t]);

  useEffect(() => {
    let alive = true;
    const paint = () => {
      if (!alive || !canvas.current) return;
      try { drawCard(canvas.current, input); }
      catch { setMessage({ text: tr("카드를 그리지 못했어요. 잠시 뒤 다시 시도해 주세요."), bad: true }); }
    };
    paint();
    // 숫자 글꼴이 늦게 오면 한 번 더 그린다
    const num = getComputedStyle(document.body).getPropertyValue("--font-num").trim();
    if (num) void document.fonts?.load(`700 54px ${num}`).then(paint, () => undefined);
    return () => { alive = false; };
  }, [input]);

  async function pickPhoto(picked: File | undefined) {
    if (!picked) return;
    const url = URL.createObjectURL(picked);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      setPhoto(image);
      setBackground("photo");
      setMessage(undefined);
    } catch {
      setMessage({ text: t("이 사진은 열 수 없어요. JPG나 PNG 사진을 골라 주세요."), bad: true });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function send(kind: "share" | "save") {
    if (!canvas.current || busy) return;
    setBusy(true);
    setMessage(undefined);
    try {
      const image = await canvasPng(canvas.current);
      if (kind === "share") await navigator.share({ files: [image] });
      else {
        downloadBlob(image, image.name);
        setMessage({ text: t("이미지를 저장했어요.") });
      }
      track({ name: "png_exported" });
    } catch (e) {
      // 공유 창을 그냥 닫은 것은 오류가 아니다
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        setMessage({ text: kind === "share" ? t("공유 창을 열지 못했어요. 이미지를 저장해 올려 주세요.") : t("이미지를 만들지 못했어요. 잠시 뒤 다시 시도해 주세요."), bad: true });
      }
    } finally {
      setBusy(false);
    }
  }

  const toggles: Array<[keyof typeof show, string, boolean]> = [
    ["title", t("제목"), true], ["distance", t("거리"), true], ["time", t("시간·페이스"), !!run], ["date", t("날짜"), !!date],
  ];

  return (
    <dialog
      ref={dialog}
      className="card-dialog"
      aria-labelledby="card-title"
      onCancel={(e) => {
        // 사진 고르기를 취소한 알림도 여기까지 올라오므로 대화상자 자신의 것만 본다
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        // 브라우저가 스스로 닫은 경우만 처리한다 (개발 모드의 이중 실행은 이미 다시 열려 있다)
        if (dialog.current && !dialog.current.open) onClose();
      }}
    >
      <header className="card-bar">
        <h2 id="card-title" ref={heading} tabIndex={-1}>{t("공유 카드")}</h2>
        <button type="button" className="icon-btn" aria-label={t("닫기")} onClick={onClose}><Icon name="close" size={22} /></button>
      </header>

      <div className="card-body">
        <div className="card-stage">
          <canvas ref={canvas} className={background === "clear" ? "is-clear" : undefined} role="img" aria-label={t("{title} 공유 카드 미리보기", { title: artwork.title })} />
        </div>

        <div className="card-options">
          {works.length > 1 && (
            <label className="field">
              <span>{t("작품")}</span>
              <select value={item.id} onChange={(e) => setId(e.target.value)}>
                {works.map((w) => <option key={w.item.id} value={w.item.id}>{w.artwork.title} · {formatDistance(w.artwork.stats.distanceEstimateMeters)}</option>)}
              </select>
            </label>
          )}
          <div role="group" aria-labelledby="card-size">
            <h3 id="card-size">{t("크기")}</h3>
            <div className="card-chips">
              {(Object.keys(CARD_SIZES) as CardSize[]).map((k) => (
                <button key={k} type="button" aria-pressed={size === k} onClick={() => setSize(k)}>{t(CARD_SIZES[k].label)} <small>{CARD_SIZES[k].ratio}</small></button>
              ))}
            </div>
          </div>
          <div role="group" aria-labelledby="card-back">
            <h3 id="card-back">{t("배경")}</h3>
            <div className="card-chips">
              {(Object.keys(CARD_BACKGROUNDS) as CardBackground[]).map((k) => (
                <button key={k} type="button" aria-pressed={background === k} onClick={() => (k === "photo" && (!photo || background === "photo") ? file.current?.click() : setBackground(k))}>
                  {k === "photo" && background === "photo" ? t("사진 바꾸기") : t(CARD_BACKGROUNDS[k])}
                </button>
              ))}
            </div>
            <input ref={file} type="file" accept="image/*" hidden aria-label={t("배경 사진")} onChange={(e) => {
              void pickPhoto(e.target.files?.[0]);
              e.target.value = "";
            }} />
            {background === "clear" && <p className="hint">{t("배경 없는 이미지예요. 스토리 사진 위에 스티커처럼 올려 보세요.")}</p>}
            {background === "photo" && <p className="hint">{t("사진은 이 기기에서만 쓰고 서버로 보내지 않아요.")}</p>}
          </div>
          <div role="group" aria-labelledby="card-show">
            <h3 id="card-show">{t("표시할 정보")}</h3>
            <div className="card-chips">
              {toggles.filter(([, , on]) => on).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={show[k]} onClick={() => setShow((s) => ({ ...s, [k]: !s[k] }))}>{label}</button>
              ))}
            </div>
          </div>
          {run && <Link className="card-feed" href={`/community?run=${run.id}`}>{t("요런 커뮤니티에 올리기")}<Icon name="chevronRight" size={18} /></Link>}
          <p className="hint">{t("지도와 위치는 넣지 않아요. 다만 독특한 경로 모양으로 장소를 짐작할 수 있어요.")}</p>
        </div>
      </div>

      <footer className="card-actions">
        <p role="status" className={message ? (message.bad ? "card-message is-bad" : "card-message") : "visually-hidden"}>{message?.text}</p>
        {canShare && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void send("share")}>{t("공유하기")}</button>}
        <button type="button" className={`btn ${canShare ? "btn-secondary" : "btn-primary"}`} disabled={busy} onClick={() => void send("save")}><Icon name="download" size={20} />{t("이미지 저장")}</button>
      </footer>
    </dialog>
  );
}
