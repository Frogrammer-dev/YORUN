"use client";
// S-02 내 작품방 (/room)

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ROOM } from "@/lib/contracts/limits";
import type { ArtworkView, Pt } from "@/lib/contracts/types";
import { ROAD_MAP_EVENT, RoadMapStore } from "@/lib/art/roadMap";
import { DraftRepository } from "@/lib/draft/DraftRepository";
import type { Scene } from "@/lib/render/scene";
import { pendingArtworks, settlePendingArtwork } from "@/lib/client/pending";
import { browserSupabase } from "@/lib/client/supabaseBrowser";
import { SceneSvg } from "@/components/SceneSvg";
import { ItemPanel } from "./ItemPanel";
import { ArchivePanel, CoursesPanel, ExportPanel, LoginPanel, SharePanel } from "./Panels";
import { RoomMore } from "./RoomMore";
import { ShareCardDialog } from "./ShareCardDialog";
import { useRoom, type SaveStatus, type Session } from "./useRoom";
import { Icon } from "@/components/Icon";
import { useT } from "@/lib/i18n/I18n";
import { tr } from "@/lib/i18n/client";

const MAP_PREF = "yorun.roomRoadMap";

type Tab = "edit" | "archive" | "export" | "share" | "login";

const STATUS_LABEL: Record<SaveStatus, string> = {
  saved: "저장됨",
  dirty: "변경 사항 있음",
  saving: "저장 중…",
  failed: "저장 실패",
};

export function RoomApp() {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const [session, setSession] = useState<Session>({ kind: "loading" });
  const room = useRoom(session);
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("archive");
  const [guestRestore, setGuestRestore] = useState<"none" | "ask" | "failed">("none");
  const [cardFor, setCardFor] = useState<string | null>(null);
  const [accountDraftAsk, setAccountDraftAsk] = useState(false);
  // 작품 뒤 흐린 도로망: 이 기기에 보관된 것만 쓰고, 켜기/끄기도 이 기기에만 기억한다.
  const [showMap, setShowMap] = useState(() => {
    try {
      return localStorage.getItem(MAP_PREF) !== "off";
    } catch {
      return true;
    }
  });
  const [maps, setMaps] = useState<Record<string, Pt[][] | null>>({});
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; pointerId: number; sx: number; sy: number; ox: number; oy: number } | null>(null);

  // ───────── 세션 확인 (화면 표시용; 권한은 서버가 판단) ─────────
  useEffect(() => {
    const sb = browserSupabase();
    if (!sb) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 브라우저 전용 값(저장소·위치·로그인 세션)은 서버 렌더와 어긋나지 않게 첫 화면 뒤 효과에서 읽는다
      setSession({ kind: "guest" });
      return;
    }
    void sb.auth.getUser().then(({ data }) => {
      setSession(data.user ? { kind: "account", userId: data.user.id, email: data.user.email ?? null } : { kind: "guest" });
    });
  }, []);

  // ───────── 첫 작품 자동 전시 / 로그인 복귀 처리 ─────────
  const handledPending = useRef(false);
  useEffect(() => {
    if (!room.ready || handledPending.current) return;
    handledPending.current = true;
    void (async () => {
      // 저장이 끝난 작품만 대기 목록에서 뺀다. 실패한 작품은 다음에 작품방을 열 때 다시 건다
      for (const art of pendingArtworks()) if (await room.addArtwork(art)) settlePendingArtwork(art.id);
    })();

    if (params.get("login") === "failed") {
      room.setNotice({ tone: "error", text: tr("로그인하지 못했어요. 임시 작품은 이 기기에 그대로 있어요. 다시 시도하거나 계속 미리보기를 이용해 주세요.") });
    }
    const draftParam = params.get("draft");
    if (session.kind === "account" && draftParam) {
      void DraftRepository.loadGuest()
        .catch(() => null)
        .then((d) => setGuestRestore(d && d.draftId === draftParam && d.artworks.length ? "ask" : "failed"));
    }
    if (session.kind === "account") {
      void DraftRepository.loadAccountRoom(session.userId)
        .catch(() => null)
        .then((d) => {
          if (d && d.roomId === room.model.roomId && JSON.stringify(d.items) !== JSON.stringify(room.model.items)) setAccountDraftAsk(true);
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.ready]);

  // 편집 창을 닫거나 다른 작품을 고르면 모아 둔 편집을 바로 저장한다
  const { flushPersist } = room;
  useEffect(() => flushPersist(), [selected, flushPersist]);

  const toggleMap = () => {
    setShowMap((v) => {
      try {
        localStorage.setItem(MAP_PREF, v ? "off" : "on");
      } catch {}
      return !v;
    });
  };
  const displayedIds = [...new Set(room.model.items.map((it) => it.artworkId))].join(",");
  useEffect(() => {
    const missing = displayedIds.split(",").filter((id) => id && !(id in maps));
    if (!missing.length) return;
    let alive = true;
    void Promise.all(missing.map(async (id) => [id, (await RoadMapStore.load(id)) ?? null] as const)).then((r) => {
      if (alive) setMaps((m) => ({ ...m, ...Object.fromEntries(r) }));
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayedIds]);
  // 작품을 만든 뒤 늦게 도착한 도로망
  useEffect(() => {
    const onMap = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      void RoadMapStore.load(id).then((l) => setMaps((m) => ({ ...m, [id]: l ?? null })));
    };
    window.addEventListener(ROAD_MAP_EVENT, onMap);
    return () => window.removeEventListener(ROAD_MAP_EVENT, onMap);
  }, []);
  const hasMaps = Object.values(maps).some(Boolean);

  const scene: Scene = useMemo(
    () => ({
      theme: room.model.theme,
      items: room.model.items
        .filter((it) => room.model.artworks[it.artworkId])
        .map((it) => {
          const a = room.model.artworks[it.artworkId];
          return {
            key: it.id,
            x: it.x,
            y: it.y,
            size: it.size,
            rotationDeg: it.rotationDeg,
            zIndex: it.zIndex,
            style: it.style,
            lines: a.renderLines,
            mapLines: showMap ? (maps[it.artworkId] ?? undefined) : undefined,
            title: a.title,
            distanceEstimateMeters: a.stats.distanceEstimateMeters,
            recordedDate: a.stats.recordedDate,
          };
        }),
    }),
    [room.model, showMap, maps],
  );

  const selItem = room.model.items.find((i) => i.id === selected) ?? null;
  const selArt: ArtworkView | null = selItem ? room.model.artworks[selItem.artworkId] ?? null : null;

  // ───────── 드래그 ─────────
  const toRoom = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return { x: 0, y: 0 };
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  };

  const onItemPointerDown = useCallback(
    (key: string, e: ReactPointerEvent<SVGGElement>) => {
      e.stopPropagation();
      setSelected(key);
      setTab("edit");
      const it = room.model.items.find((i) => i.id === key);
      if (!it) return;
      const p = toRoom(e.clientX, e.clientY);
      drag.current = { id: key, pointerId: e.pointerId, sx: p.x, sy: p.y, ox: it.x, oy: it.y };
      wrapRef.current?.setPointerCapture(e.pointerId);
    },
    [room.model.items],
  );

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const p = toRoom(e.clientX, e.clientY);
    room.updateItem(d.id, { x: d.ox + (p.x - d.sx) / ROOM.width, y: d.oy + (p.y - d.sy) / ROOM.height });
  };
  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId === e.pointerId) drag.current = null;
  };

  const onItemKeyDown = useCallback(
    (key: string, e: ReactKeyboardEvent<SVGGElement>) => {
      const it = room.model.items.find((i) => i.id === key);
      if (!it) return;
      const step = e.shiftKey ? 0.05 : 0.01;
      const map: Record<string, Partial<typeof it>> = {
        ArrowLeft: { x: it.x - step },
        ArrowRight: { x: it.x + step },
        ArrowUp: { y: it.y - step },
        ArrowDown: { y: it.y + step },
        "+": { size: it.size + 0.02 },
        "=": { size: it.size + 0.02 },
        "-": { size: it.size - 0.02 },
      };
      const patch = map[e.key];
      if (patch) {
        e.preventDefault();
        room.updateItem(key, patch);
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setSelected(key);
        setTab("edit");
      }
    },
    [room],
  );

  const onItemFocus = useCallback((key: string) => setSelected(key), []);

  // ───────── 동작 ─────────
  async function onSave() {
    if (session.kind !== "account") {
      setTab("login");
      return;
    }
    await room.save();
  }

  async function logout() {
    const sb = browserSupabase();
    // 계정 전환 시 다른 계정에 조용히 합치지 않도록 기기 초안을 모두 지운다.
    await DraftRepository.clearAll().catch(() => undefined);
    await RoadMapStore.clearAll();
    await sb?.auth.signOut();
    router.replace("/");
  }

  if (session.kind === "loading" || !room.ready) {
    return (
      <main className="room-page">
        <p role="status">{t("작품방을 여는 중…")}</p>
      </main>
    );
  }

  const guest = session.kind === "guest";
  // "편집" 탭은 작품을 골랐을 때만 있다. 고른 작품이 없어지면 보관 목록을 보여 준다.
  const activeTab: Tab = tab === "edit" && !selItem ? "archive" : tab;
  const empty = scene.items.length === 0;
  const works = room.model.items.flatMap((item) => {
    const artwork = room.model.artworks[item.artworkId];
    return artwork ? [{ item, artwork }] : [];
  });
  const displayFull = room.model.items.length >= ROOM.maxDisplayed;

  return (
    <main className={`room-page ${selItem && activeTab === "edit" ? "editing" : ""}`}>
      <header className="appbar">
        <span className="appbar-title">
          <h1>{t("작품방")}</h1>
        </span>
        <div className="actions">
          {!guest && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void onSave()} disabled={room.status === "saving" || room.status === "saved"}>
              {t("저장")}
            </button>
          )}
          <button
            type="button"
            className="icon-btn icon-btn-label"
            aria-label={room.model.theme === "light" ? t("배경을 어둡게 바꾸기") : t("배경을 밝게 바꾸기")}
            title={room.model.theme === "light" ? t("배경을 어둡게 바꾸기") : t("배경을 밝게 바꾸기")}
            onClick={() => room.setTheme(room.model.theme === "light" ? "dark" : "light")}
          >
            <Icon name={room.model.theme === "light" ? "sun" : "moon"} size={22} />
            <span aria-hidden="true">{t("배경")}</span>
          </button>
          {hasMaps && (
            <button
              type="button"
              className="icon-btn"
              aria-pressed={showMap}
              aria-label={showMap ? t("작품 뒤 도로망 끄기") : t("작품 뒤 도로망 켜기")}
              title={showMap ? t("작품 뒤 도로망 끄기") : t("작품 뒤 도로망 켜기")}
              onClick={toggleMap}
              style={{ opacity: showMap ? 1 : 0.45 }}
            >
              <Icon name="map" size={22} />
            </button>
          )}
          {!guest && (
            <button type="button" className="btn btn-link btn-sm" onClick={() => void logout()}>
              {t("로그아웃")}
            </button>
          )}
        </div>
      </header>

      {room.busy && (
        <p className="banner banner-info" role="status">
          {room.busy}…
        </p>
      )}
      {room.notice && (
        <p className={`banner banner-${room.notice.tone}`} role={room.notice.tone === "error" ? "alert" : "status"}>
          {room.notice.text}
          <button type="button" className="btn btn-link" onClick={() => room.setNotice(null)} aria-label={t("알림 닫기")}>
            ✕
          </button>
        </p>
      )}
      {room.conflict && (
        <div className="banner banner-warn" role="alert">
          {t("다른 창에서 방이 바뀌었어요. 자동 병합은 하지 않아요.")}
          <button type="button" className="btn" onClick={() => void room.reloadFromServer().then((ok) => ok && setAccountDraftAsk(true))}>
            {t("서버 버전 불러오기 (내 편집은 이 기기에 백업)")}
          </button>
        </div>
      )}
      {guestRestore === "ask" && session.kind === "account" && (
        <div className="banner banner-info" role="alert">
          {t("이 기기의 임시 작품을 현재 로그인 계정({account})에 저장할까요? 기존 방은 덮어쓰지 않고 작품을 추가해요.", { account: session.email ?? t("내 계정") })}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setGuestRestore("none");
              void room.importGuestDraft();
              router.replace("/room");
            }}
          >
            {t("저장")}
          </button>
          <button
            type="button"
            className="btn btn-link"
            onClick={() => {
              setGuestRestore("none");
              void room.discardGuestDraft();
              router.replace("/room");
            }}
          >
            {t("버리기")}
          </button>
        </div>
      )}
      {guestRestore === "failed" && (
        <p className="banner banner-warn" role="alert">
          {t("임시 작품을 복원하지 못했어요 (기기 보관 실패·브라우저 데이터 삭제·다른 브라우저에서 메일을 연 경우). 파일을 다시 선택해 주세요.")}
          <button type="button" className="btn btn-link" onClick={() => setGuestRestore("none")}>
            {t("닫기")}
          </button>
        </p>
      )}
      {accountDraftAsk && (
        <div className="banner banner-info" role="alert">
          {t("이 기기에 저장하지 않은 편집이 있어요.")}
          <button
            type="button"
            className="btn"
            onClick={() => {
              setAccountDraftAsk(false);
              void room.applyAccountDraft();
            }}
          >
            {t("편집 불러오기")}
          </button>
          <button
            type="button"
            className="btn btn-link"
            onClick={() => {
              setAccountDraftAsk(false);
              void room.discardAccountDraft();
            }}
          >
            {t("버리기")}
          </button>
        </div>
      )}

      <div className="room-layout">
        <div className="stage">
          <div className="status stage-badge" aria-live="polite">
            {guest ? (
              <span className="badge badge-temp map-glass">
                {t("임시 작품방")} · {room.deviceKeep === "tab_only" ? t("현재 탭에만 있어요") : room.deviceKeep === "kept" ? t("이 기기에 보관 중") : t("미저장")}
              </span>
            ) : (
              <span className={`badge badge-${room.status} map-glass`}>{t(STATUS_LABEL[room.status])}</span>
            )}
            {guest && (
              <button type="button" className="btn btn-link btn-sm" onClick={() => void onSave()} disabled={room.status === "saving"}>
                {t("로그인하고 저장")}
              </button>
            )}
          </div>
          <div ref={wrapRef} className="stage-canvas" onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}>
            <SceneSvg
              scene={scene}
              svgRef={svgRef}
              selectedKey={selected}
              onItemPointerDown={onItemPointerDown}
              onItemKeyDown={onItemKeyDown}
              onItemFocus={onItemFocus}
              onBackgroundPointerDown={() => setSelected(null)}
              ariaLabel={t("내 작품방, 전시 작품 {count}개. 작품을 선택해 끌거나 방향키로 옮길 수 있어요.", { count: scene.items.length })}
            />
            {empty && (
              <div className="stage-empty">
                <p>{t("전시 중인 작품이 없어요. 달린 선으로 첫 작품을 걸어 보세요.")}</p>
                <Link href="/routes" className="btn btn-primary btn-sm">
                  {t("코스 찾아 달리기")}
                </Link>
                <Link href="/contents#import" className="btn btn-sm">
                  {t("기록 가져오기")}
                </Link>
                {room.model.artworkCount === 0 && (
                  <a href="#room-courses" className="btn btn-sm">
                    {t("체험·기본 코스 걸기")}
                  </a>
                )}
              </div>
            )}
          </div>
          {works.length > 0 && (
            <button type="button" className="btn btn-primary wide stage-share" onClick={() => setCardFor(selItem?.id ?? works[works.length - 1].item.id)}>
              <Icon name="upload" size={20} />{t("공유 카드 만들기")}
            </button>
          )}
          {!empty && <p className="hint center">{t("작품을 누르면 크기·회전·색·액자를 바꿀 수 있어요.")}</p>}
          {!empty && displayFull && <p className="hint">{t("전시 한도(20개)에 도달했어요. 새 작품은 보관 목록에만 추가돼요.")}</p>}
          {/* 작품이 하나도 없으면 오른쪽 패널이 숨으므로, 체험·기본 코스는 여기서 바로 걸 수 있게 한다 */}
          {empty && room.model.artworkCount === 0 && (
            <div id="room-courses">
              <CoursesPanel room={room} />
            </div>
          )}
        </div>

        <aside className="side" hidden={empty && room.model.artworkCount === 0 && activeTab === "archive"}>
          <div className="tabs" role="tablist">
            {(
              [
                ...(selItem ? ([["edit", t("편집")]] as const) : []),
                ["archive", t("보관 목록")],
                ["export", t("방 이미지")],
                ["share", t("링크")],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={activeTab === k} className={`tab ${activeTab === k ? "tab-on" : ""}`} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          </div>
          {activeTab === "edit" && selItem && selArt && <ItemPanel key={selItem.id} room={room} item={selItem} artwork={selArt} onShare={() => setCardFor(selItem.id)} onClose={() => setSelected(null)} />}
          {activeTab === "archive" && (
            <>
              <ArchivePanel room={room} session={session} />
              <CoursesPanel room={room} />
            </>
          )}
          {activeTab === "export" && <ExportPanel scene={scene} />}
          {activeTab === "share" && <SharePanel room={room} session={session} onNeedLogin={() => setTab("login")} />}
          {activeTab === "login" && (
            <LoginPanel
              guest={guest}
              prepareDraft={async () => ((await room.persistNow()) ? room.draftId.current : null)}
              onClose={() => setTab("archive")}
            />
          )}
        </aside>
      </div>
      <RoomMore />
      {cardFor && works.length > 0 && <ShareCardDialog works={works} initialId={cardFor} onClose={() => setCardFor(null)} />}
    </main>
  );
}
