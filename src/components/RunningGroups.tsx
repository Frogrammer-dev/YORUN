"use client";

import { useEffect, useState } from "react";
import { request, type Crew, type Meet } from "@/lib/community";
import { RegionOptions, type Panel } from "./RunnerDialog";

export type Directory = { kind: "crews" } | { kind: "meets"; crew?: Crew };
type Query = { region: string; joined: boolean; offset: number };
const first: Query = { region: "", joined: false, offset: 0 };
const kst = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", month: "long", day: "numeric", weekday: "short", hour: "numeric", minute: "2-digit",
});

export function RunningGroups({ view, open, change }: {
  view: Directory; open: (panel: Panel) => void; change: (next: Directory) => void;
}) {
  const crews = view.kind === "crews";
  const team = view.kind === "meets" ? view.crew : undefined;
  const [query, setQuery] = useState(first);
  const [items, setItems] = useState<(Crew | Meet)[]>([]);
  const [more, setMore] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try { await work(); }
    catch (e) { setError(e instanceof Error && e.message !== "login" ? e.message : "로그인 상태를 확인해 주세요."); }
    finally { setBusy(false); }
  }

  async function load(next: Query) {
    const { data } = await request<(Crew | Meet)[]>({ kind: view.kind, crew: team?.id, ...next });
    setItems(data.slice(0,20));
    setMore(data.length > 20);
    setQuery(next);
  }

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void run(() => load(first));
    });
    return () => { active = false; };
    // 상위에서 종류 및 크루가 바뀔 때 새 컴포넌트를 마운트한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function create(form: HTMLFormElement) {
    const values = Object.fromEntries(new FormData(form));
    void run(async () => {
      const action = crews ? { kind: "createCrew", ...values } : {
        kind: "createMeet", ...values, crew: team?.id,
        starts: new Date(values.starts + "+09:00").toISOString(),
        km: Number(values.km), capacity: Number(values.capacity),
      };
      await request(action);
      setCreating(false);
      setNotice(crews ? "크루를 만들었어요. 크루 모임에서 첫 러닝을 모집해 보세요." : "모집을 시작했어요. 내 일정에서도 확인할 수 있어요.");
      await load({ ...first, region: String(values.region), joined: true });
    });
  }

  function act(action: object, message: string, confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return;
    void run(async () => {
      await request(action);
      setNotice(message);
      await load({ ...query, offset: items.length === 1 ? Math.max(0,query.offset - 20) : query.offset });
    });
  }

  return <>
    {team && <button className="social-link back-crews" onClick={() => change({kind: "crews"})}>‹ 지역 크루로 돌아가기</button>}
    <section className="feed-banner">
      <div><h2>{team ? team.title : crews ? "우리 동네 러닝 크루" : "함께 달리기"}</h2>
        <p>{team ? "크루 멤버끼리 달릴 약속을 잡아요." : crews ? "자주 달리는 지역에서 러닝 친구를 찾아요." : "공개 모임과 가입한 크루의 일정을 모아 봐요."}</p>
      </div>
      <button className="btn btn-sm" disabled={busy} aria-expanded={creating} onClick={() => {
        setCreating(!creating); setError(""); setNotice("");
      }}>{creating ? "닫기" : crews ? "크루 만들기" : "모집하기"}</button>
    </section>
    {creating && <form className="hub-card social-form" onSubmit={e => { e.preventDefault(); create(e.currentTarget); }}>
      <h2>{crews ? "새 크루" : team ? "크루 전용 모집" : "공개 모집"}</h2>
      <label>{crews ? "크루 이름" : "모임 이름"}<input name="title" required maxLength={crews ? 30 : 40} placeholder={crews ? "예) 광안리 아침 러너스" : "예) 퇴근 후 천천히 5km"} /></label>
      <label>지역<select aria-label="지역" name="region" required defaultValue={team?.region || query.region}><option value="">지역 선택</option><RegionOptions /></select></label>
      {crews ? <label>크루 소개<textarea name="intro" rows={3} maxLength={150} placeholder="주로 달리는 곳, 시간, 페이스를 소개해 주세요." /></label> : <>
        <label>출발 일시 (한국 시간)<input name="starts" type="datetime-local" required /></label>
        <label>만나는 곳<input name="place" maxLength={60} required placeholder="예) 광안리 해수욕장 만남의 광장" /></label>
        <div className="social-pair">
          <label>거리 (km)<input name="km" type="number" min="0.1" max="200" step="0.1" required defaultValue="5" /></label>
          <label>주최자 포함 정원<input name="capacity" type="number" min="2" max="50" required defaultValue="6" /></label>
        </div>
      </>}
      <small>{team ? "크루 멤버에게만 보여요." : "로그인한 모든 러너에게 보여요."} 연락처나 집 주소를 적지 마세요.</small>
      <button className="btn btn-primary" disabled={busy}>{crews ? "크루 개설" : "모집 등록"}</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status" className="social-notice">{notice}</p>}
    <div className="social-row social-tools">
      <select aria-label="지역 필터" value={query.region} disabled={busy} onChange={e => {
        const region = e.target.value;
        void run(() => load({ ...query, region, offset: 0 }));
      }}><option value="">전국</option><RegionOptions /></select>
      <button className="social-link" aria-pressed={query.joined} disabled={busy} onClick={() => run(() => load({ ...query, joined: !query.joined, offset: 0 }))}>{crews ? "내 크루" : "내 일정"}</button>
      <button className="social-link" disabled={busy} onClick={() => run(() => load(query))}>새로고침</button>
    </div>
    {busy && <small role="status">불러오는 중…</small>}
    {!items.length && !busy && !error && <section className="hub-card feed-empty">
      <h2>{query.joined ? crews ? "가입한 크루가 없어요" : "예정된 일정이 없어요" : crews ? "아직 이 지역에 크루가 없어요" : "예정된 러닝 모임이 없어요"}</h2>
      <p>{crews ? "다른 지역을 보거나 첫 크루를 만들어 보세요." : "원하는 시간과 거리를 정해 함께 달릴 러너를 모집해 보세요."}</p>
    </section>}
    {items.map(item => {
      const meet = "starts" in item;
      const full = meet && item.members >= item.capacity;
      return <article key={item.id} className="hub-card social-card">
        <div className="social-row">
          <span className="social-badge">{item.region} · {meet ? item.club || "공개 모임" : "러닝 크루"}</span>
          <small>{item.mine ? meet ? "내가 주최" : "크루장" : item.joined ? meet ? "참여 중" : "가입 중" : full ? "마감" : "모집 중"}</small>
        </div>
        <h2>{item.title}</h2>
        {meet ? <div className="meet-info">
          <strong>{kst.format(new Date(item.starts))} · {item.km} km</strong>
          <span>{item.place}</span>
        </div> : item.intro && <p>{item.intro}</p>}
        <div className="social-row">
          <button className="social-link" onClick={() => open({ kind: "profile", runner: item.runner })}>{meet ? "주최" : "크루장"} · {item.nickname}</button>
          {item.joined ? <button className="social-link" onClick={() => open({ kind: "people", group: meet ? "meet" : "crew", id: item.id })}>
            {meet ? "참가자" : "멤버"} {item.members}{meet && "/" + item.capacity}명 ›
          </button> : <small>{item.members}{meet && "/" + item.capacity}명</small>}
        </div>
        <div className="social-row">
          {!meet && item.joined && <button className="btn btn-primary btn-sm" onClick={() => change({ kind: "meets", crew: item })}>크루 모임</button>}
          {item.mine ? <button className="social-link destructive" disabled={busy} onClick={() => act(
            { kind: meet ? "cancelMeet" : "disband", id: item.id }, meet ? "모임을 취소했어요." : "크루를 해산했어요.",
            meet ? "모임을 취소하고 참가 명단을 삭제할까요?" : "크루와 소속 모임, 참가 명단을 모두 삭제할까요?"
          )}>{meet ? "모임 취소" : "크루 해산"}</button> :
          <button className={item.joined ? "btn btn-secondary btn-sm" : "btn btn-primary btn-sm"} disabled={busy || (full && !item.joined)} onClick={() => act(
            { kind: meet ? "attend" : "membership", id: item.id, on: !item.joined },
            item.joined ? meet ? "참여를 취소했어요." : "크루를 탈퇴했어요." : meet ? "참여했어요. 내 일정에서 확인하세요." : "가입했어요. 크루 모임을 확인해 보세요.",
            !meet && item.joined ? "크루를 탈퇴하면 앞으로 열릴 크루 모임 참여도 취소돼요. 탈퇴할까요?" : undefined
          )}>{item.joined ? meet ? "참여 취소" : "크루 탈퇴" : meet ? full ? "모집 마감" : "참여하기" : "가입하기"}</button>}
        </div>
      </article>;
    })}
    {(query.offset > 0 || more) && <div className="social-row">
      {query.offset > 0 && <button className="btn btn-secondary" disabled={busy} onClick={() => run(() => load({...query, offset: query.offset-20}))}>이전 목록</button>}
      {more && <button className="btn btn-secondary" disabled={busy} onClick={() => run(() => load({...query, offset: query.offset+20}))}>다음 목록</button>}
    </div>}
  </>;
}
