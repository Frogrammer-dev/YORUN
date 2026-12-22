"use client";
// 보관 목록 · PNG 내보내기 · 읽기 전용 공유 · 로그인 패널 (S-02, S-04)

import { AuthForm } from "@/components/AuthForm";
import { useCallback, useEffect, useState } from "react";
import type { ArtworkListItemDto, ShareStatusDto } from "@/lib/contracts/types";
import { formatDistance } from "@/lib/gpx/metrics";
import { downloadBlob, renderScenePng } from "@/lib/render/png";
import type { Scene } from "@/lib/render/scene";
import { ApiError, api } from "@/lib/client/api";
import { track } from "@/lib/client/analytics";
import { browserSupabase } from "@/lib/client/supabaseBrowser";
import { Icon, PathThumb } from "@/components/Icon";
import type { RoomApi, Session } from "./useRoom";
import { trialArtwork, trialTitle } from "@/lib/art/fromTrial";
import { GUEST_RECORDS, loadTrialRecords, type TrialRecord } from "@/lib/battle/trialRecords";
import { useT } from "@/lib/i18n/I18n";
import { localeTag, tr } from "@/lib/i18n/client";

// ───────────────────────── 보관 목록 ─────────────────────────

export function ArchivePanel({ room, session }: { room: RoomApi; session: Session }) {
  const t = useT();
  const displayed = new Set(room.model.items.map((i) => i.artworkId));
  const [list, setList] = useState<ArtworkListItemDto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (c: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const r = await api<{ items: ArtworkListItemDto[]; nextCursor: string | null }>(`/api/artworks?limit=20${c ? `&cursor=${encodeURIComponent(c)}` : ""}`);
      setList((prev) => (c ? [...prev, ...r.items] : r.items));
      setCursor(r.nextCursor);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : tr("목록을 불러오지 못했어요."));
    } finally {
      setLoading(false);
    }
  }, []);

  const rev = room.model.revision;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 브라우저 전용 값(저장소·위치·로그인 세션)은 서버 렌더와 어긋나지 않게 첫 화면 뒤 효과에서 읽는다
    if (session.kind === "account") void load(null);
  }, [session.kind, load, rev]);

  const rows =
    session.kind === "account"
      ? list.map((a) => ({ id: a.id, title: a.title, distance: a.distanceEstimateMeters, segs: a.segmentCount, demo: a.sourceKind === "demo" }))
      : Object.values(room.model.artworks).map((a) => ({
          id: a.id,
          title: a.title,
          distance: a.stats.distanceEstimateMeters,
          segs: a.stats.segmentCount,
          demo: a.sourceKind === "demo",
        }));

  return (
    <section className="panel" aria-label={t("작품 보관 목록")}>
      <header className="panel-head">
        <h2>{t("보관 목록")}</h2>
        <span className="hint">
          {t("전시 {count}/20 · 보관 {artworkCount}/50", { count: room.model.items.length, artworkCount: room.model.artworkCount })}
        </span>
      </header>
      {error && <p className="card card-error">{error}</p>}
      {rows.length === 0 && !loading && <p className="hint">{t("아직 작품이 없어요.")}</p>}
      <ul className="archive">
        {rows.map((a) => (
          <li key={a.id}>
            <span className="archive-thumb" aria-hidden="true">
              {/* 서버 목록에는 선이 없어, 방에 걸린 작품만 모양을 보여 준다 */}
              {room.model.artworks[a.id]
                ? <PathThumb size={48} lines={room.model.artworks[a.id].renderLines.map((l) => l.map(([x, y]) => [x, 1 - y] as [number, number]))} />
                : <Icon name="frame" size={24} />}
            </span>
            <span className="archive-name">
              <strong>{a.title}</strong>
              {a.demo && <em className="tag">{t("예시")}</em>}
              <br />
              <small>
                {formatDistance(a.distance)} · {t("{count}개 구간", { count: a.segs })}
              </small>
            </span>
            {displayed.has(a.id) ? (
              <span className="tag">{t("전시 중")}</span>
            ) : (
              <button type="button" className="btn" onClick={() => void room.displayArtwork(a.id)} disabled={room.model.items.length >= 20}>
                {t("방에 전시")}
              </button>
            )}
          </li>
        ))}
      </ul>
      {cursor && (
        <button type="button" className="btn" onClick={() => void load(cursor)} disabled={loading}>
          {t("더 보기")}
        </button>
      )}
    </section>
  );
}

// ───────────────────────── 체험·기본 코스로 작품 만들기 ─────────────────────────

/** 체험 완주 기록과 게스트 기본 코스를 작품으로 건다. 위치 없는 모양만 쓰고 예시로 표시한다 */
export function CoursesPanel({ room }: { room: RoomApi }) {
  const t = useT();
  const [trials, setTrials] = useState<TrialRecord[]>([]);
  const [added, setAdded] = useState<Set<string>>(new Set());
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 이 기기에 보관한 체험 기록은 첫 화면 뒤에 읽는다
    setTrials(loadTrialRecords());
  }, []);
  const full = room.model.items.length >= 20 || room.model.artworkCount >= 50;
  // 이미 걸어 둔 코스는 다시 걸지 않게 표시한다 (다시 들어와도 유지)
  const hungTitles = new Set(Object.values(room.model.artworks).map((a) => a.title));
  const groups: Array<{ key: "trial" | "guest"; title: string; hint: string; rows: TrialRecord[] }> = [
    { key: "trial", title: t("체험 완주한 코스"), hint: t("코스 찾기에서 (체험) 완주하기로 끝낸 코스예요."), rows: trials },
    { key: "guest", title: t("기본 코스"), hint: t("게스트에게 처음 주는 다섯 모양이에요."), rows: GUEST_RECORDS },
  ];

  async function hang(record: TrialRecord, kind: "trial" | "guest") {
    await room.addArtwork(trialArtwork(record, kind));
    setAdded((s) => new Set(s).add(`${kind}:${record.id}`));
  }

  return (
    <section className="panel" aria-label={t("체험·기본 코스로 작품 만들기")}>
      <header className="panel-head">
        <h2>{t("코스로 작품 만들기")}</h2>
      </header>
      <p className="hint">{t("실제로 달린 기록이 아니어서 ‘예시’로 표시돼요. 위치 없이 모양만 걸어요.")}</p>
      {groups.map((g) => (
        <div key={g.key}>
          <h3 className="panel-sub">{g.title}</h3>
          {g.rows.length === 0 ? (
            <p className="hint">{t("아직 없어요. {hint}", { hint: g.hint })}</p>
          ) : (
            <ul className="archive">
              {g.rows.map((r) => {
                const done = added.has(`${g.key}:${r.id}`) || hungTitles.has(trialTitle(r, g.key));
                return (
                  <li key={`${g.key}:${r.id}`}>
                    <span>
                      <strong>{t(r.name)}</strong>
                      <br />
                      <small>{formatDistance(r.meters)}</small>
                    </span>
                    {done ? (
                      <span className="tag">{t("걸었어요")}</span>
                    ) : (
                      <button type="button" className="btn" onClick={() => void hang(r, g.key)} disabled={full || !!room.busy} aria-label={g.key === "trial" ? t("{name} 체험 코스를 작품으로 걸기", { name: t(r.name) }) : t("{name} 기본 코스를 작품으로 걸기", { name: t(r.name) })}>
                        {t("작품으로 걸기")}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ))}
    </section>
  );
}

// ───────────────────────── PNG 내보내기 ─────────────────────────

export function ExportPanel({ scene }: { scene: Scene }) {
  const t = useT();
  const [includeTitle, setIncludeTitle] = useState(true);
  const [includeDistance, setIncludeDistance] = useState(false);
  const [includeDate, setIncludeDate] = useState(false); // 날짜는 기본 제외
  const [state, setState] = useState<"idle" | "working" | "error">("idle");

  async function run() {
    setState("working");
    try {
      const blob = await renderScenePng(scene, { includeTitle, includeDistance, includeDate });
      downloadBlob(blob, "yorun-room.png");
      track({ name: "png_exported" });
      setState("idle");
    } catch {
      setState("error");
    }
  }

  return (
    <section className="panel" aria-label={t("이미지 저장")}>
      <h2>{t("이미지 저장 (PNG 1000×750)")}</h2>
      <label className="check">
        <input type="checkbox" checked={includeTitle} onChange={(e) => setIncludeTitle(e.target.checked)} /> {t("제목 포함")}
      </label>
      <label className="check">
        <input type="checkbox" checked={includeDistance} onChange={(e) => setIncludeDistance(e.target.checked)} /> {t("추정 거리 포함")}
      </label>
      <label className="check">
        <input type="checkbox" checked={includeDate} onChange={(e) => setIncludeDate(e.target.checked)} /> {t("기록 날짜 포함")}
      </label>
      <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={state === "working" || scene.items.length === 0}>
        {state === "working" ? t("만드는 중…") : t("PNG 저장")}
      </button>
      {state === "error" && (
        <p className="card card-error" role="alert">
          {t("이미지를 만들지 못했어요. 화면은 그대로예요. 잠시 뒤 다시 시도해 주세요.")}
        </p>
      )}
      <p className="hint">{t("내려받은 이미지는 링크를 종료해도 회수할 수 없어요.")}</p>
    </section>
  );
}

// ───────────────────────── 읽기 전용 공유 ─────────────────────────

export function SharePanel({ room, session, onNeedLogin }: { room: RoomApi; session: Session; onNeedLogin: () => void }) {
  const t = useT();
  const [includeTitles, setIncludeTitles] = useState(true);
  const [includeDistances, setIncludeDistances] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [copied, setCopied] = useState(false);
  const share: ShareStatusDto | null = room.model.share;

  if (session.kind !== "account") {
    return (
      <section className="panel" aria-label={t("공유")}>
        <h2>{t("읽기 전용 링크 공유")}</h2>
        <p>{t("공유 링크는 로그인해 저장한 작품방에서 만들 수 있어요.")}</p>
        <button type="button" className="btn btn-primary" onClick={onNeedLogin}>
          {t("로그인하고 저장")}
        </button>
      </section>
    );
  }

  async function create() {
    setError(null);
    if (room.status !== "saved") {
      setError(t("먼저 저장해 주세요. 링크에는 저장된 버전만 들어가요."));
      return;
    }
    if (!room.model.roomId) return;
    setWorking(true);
    try {
      const r = await api<{ shareId: string; expiresAt: string; sourceRevision: number; url: string }>(`/api/rooms/${room.model.roomId}/shares`, {
        method: "POST",
        body: { expectedRevision: room.model.revision, includeTitles, includeDistances, displayName: displayName.trim() || null },
      });
      setUrl(r.url);
      setCopied(false);
      room.setShare({ id: r.shareId, expiresAt: r.expiresAt, sourceRevision: r.sourceRevision, createdAt: new Date().toISOString() });
      track({ name: "share_created" });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("링크를 만들지 못했어요."));
    } finally {
      setWorking(false);
    }
  }

  async function revoke() {
    if (!share) return;
    setWorking(true);
    try {
      await api(`/api/shares/${share.id}`, { method: "DELETE" });
      room.setShare(null);
      setUrl(null);
      track({ name: "share_revoked" });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("링크를 종료하지 못했어요."));
    } finally {
      setWorking(false);
    }
  }

  return (
    <section className="panel" aria-label={t("공유")}>
      <h2>{t("읽기 전용 링크 공유")}</h2>
      <p className="hint">
        {t("링크는 지금 저장된 모습의 복사본이에요. 이후 편집은 자동으로 반영되지 않아요. 기록 날짜·원래 위치·이메일은 공개하지 않아요. 새 링크를 만들면 이전 링크는 종료돼요.")}
      </p>
      <label className="check">
        <input type="checkbox" checked={includeTitles} onChange={(e) => setIncludeTitles(e.target.checked)} /> {t("작품 제목 공개")}
      </label>
      <label className="check">
        <input type="checkbox" checked={includeDistances} onChange={(e) => setIncludeDistances(e.target.checked)} /> {t("추정 거리 공개")}
      </label>
      <label className="field">
        <span>{t("표시 이름 (선택, 20자)")}</span>
        <input value={displayName} maxLength={20} onChange={(e) => setDisplayName(e.target.value)} placeholder={t("공개하지 않음")} />
      </label>
      <p className="hint">{t("독특한 경로 모양이나 제목으로 장소를 추정할 수 있어요. 공개 전에 확인해 주세요.")}</p>
      <div className="row">
        <button type="button" className="btn btn-primary" onClick={() => void create()} disabled={working || room.model.items.length === 0}>
          {share ? t("새 링크 만들기") : t("링크 만들기")}
        </button>
        {share && (
          <button type="button" className="btn btn-danger" onClick={() => void revoke()} disabled={working}>
            {t("링크 종료")}
          </button>
        )}
      </div>
      {share && <p className="hint">{t("활성 링크 1개 · 만료 {date}", { date: new Date(share.expiresAt).toLocaleDateString(localeTag()) })}</p>}
      {url && (
        <div className="card">
          <p>{t("이 주소는 지금 한 번만 보여 드려요.")}</p>
          <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label={t("공유 링크")} />
          <button type="button" className="btn" onClick={() => {
            navigator.clipboard.writeText(url).then(() => setCopied(true), () => setError(t("복사하지 못했어요. 주소를 길게 눌러 복사해 주세요.")));
          }}>
            {copied ? t("복사했어요") : t("복사")}
          </button>
          {"share" in navigator && (
            <button type="button" className="btn btn-primary" onClick={() => void navigator.share({ url }).catch(() => undefined)}>
              {t("보내기")}
            </button>
          )}
        </div>
      )}
      {error && (
        <p className="card card-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

// ───────────────────────── 로그인 ─────────────────────────

export function LoginPanel({ guest, onClose, prepareDraft }: { guest: boolean; onClose: () => void; prepareDraft: () => Promise<string | null> }) {
  const t = useT();
  const [kept, setKept] = useState<boolean | null>(null);
  const supabase = browserSupabase();

  if (!supabase) {
    return (
      <section className="panel" aria-label={t("로그인")}>
        <h2>{t("로그인")}</h2>
        <p>{t("이 실행 환경에는 저장 서비스(Supabase)가 설정되어 있지 않아요. 임시 작품방과 PNG 저장만 쓸 수 있어요.")}</p>
        <button type="button" className="btn" onClick={onClose}>
          {t("계속 미리보기")}
        </button>
      </section>
    );
  }

  /** 복귀 주소에는 예측 불가능한 draftId만 넣는다. 작품 내용은 이 기기의 IndexedDB에만 있다. */
  async function prepareNext() {
    const draftId = guest ? await prepareDraft() : null;
    setKept(guest ? draftId !== null : null);
    return draftId ? `/room?draft=${encodeURIComponent(draftId)}` : "/room";
  }

  return (
    <section className="panel" aria-label={t("로그인")}>
      <header className="panel-head">
        <h2>{t("로그인하고 저장")}</h2>
        <button type="button" className="btn btn-link" onClick={onClose}>
          {t("닫기")}
        </button>
      </header>
      <AuthForm
        supabase={supabase}
        prepareNext={prepareNext}
        onNavigate={(path) => window.location.assign(path)}
        keepNotice={guest ? t("임시 작품은 이 기기(브라우저)에 계속 보관돼요. 다른 기기나 브라우저에서 메일을 열면 이어받지 못할 수 있어요.") : undefined}
        draftLost={kept === false}
      />
    </section>
  );
}
