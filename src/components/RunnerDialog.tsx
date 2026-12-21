"use client";

import { useEffect, useRef, useState } from "react";
import { regions, request, type Profile, type Runner } from "@/lib/community";

export type Panel = { kind: "profile"; runner?: string } | { kind: "people"; group: "crew" | "meet" | "followers" | "following"; id?: number };
const labels = { crew: "크루 멤버", meet: "참가자", followers: "내 팔로워", following: "내가 팔로우한 러너" };

export function RegionOptions() {
  return regions.map(value => <option key={value}>{value}</option>);
}

export function RunnerDialog({ initial, close }: { initial: Panel; close: (changed: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [stack, setStack] = useState([initial]);
  const panel = stack[stack.length - 1];
  const [profile, setProfile] = useState<Profile>();
  const [people, setPeople] = useState<Runner[]>([]);
  const [more, setMore] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const changed = useRef(false);

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await work(); }
    catch (e) { setError(e instanceof Error && e.message !== "login" ? e.message : "로그인 상태를 확인해 주세요."); }
    finally { setBusy(false); }
  }

  async function load(next: Panel, offset = 0) {
    if (next.kind === "profile") {
      setProfile((await request<Profile>(next)).data);
    } else {
      const { data } = await request<Runner[]>({ ...next, offset });
      setPeople(prev => [...(offset ? prev : []), ...data.slice(0,20)]);
      setMore(data.length > 20);
    }
  }

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) void run(() => load(initial)); });
    return () => { active = false; };
  }, [initial]);

  function navigate(next: Panel[]) {
    void run(async () => {
      await load(next[next.length - 1]);
      setEditing(false);
      setStack(next);
      dialog.current?.scrollTo(0,0);
    });
  }

  return <dialog className="runner-dialog" ref={dialog} aria-label="러너 정보" onCancel={e => {
    e.preventDefault();
    if (!busy) close(changed.current);
  }}>
    <div className="social-row">
      {stack.length > 1 && <button className="social-link" disabled={busy} onClick={() => navigate(stack.slice(0,-1))}>이전</button>}
      <h2>{panel.kind === "people" ? labels[panel.group] : "러너 프로필"}</h2>
      <button className="social-link" disabled={busy} onClick={() => close(changed.current)}>닫기</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {busy && <small role="status">불러오는 중…</small>}
    {panel.kind === "people" ? <>
      {!busy && !people.length && !error && <p>아직 표시할 러너가 없어요.</p>}
      {people.map(r => <button key={r.runner} className="runner-row" disabled={busy} onClick={() => navigate([...stack,{ kind: "profile", runner: r.runner }])}>
        <strong>{r.nickname}</strong><span>{r.region} ›</span>
      </button>)}
      {more && <button className="btn btn-secondary" disabled={busy} onClick={() => run(() => load(panel,people.length))}>더 보기</button>}
    </> : profile && (editing ? <form className="social-form" onSubmit={e => {
      e.preventDefault();
      const values = Object.fromEntries(new FormData(e.currentTarget));
      void run(async () => {
        await request({ kind: "saveProfile", ...values });
        changed.current = true;
        await load(panel);
        setEditing(false);
      });
    }}>
      <label>별명<input name="nickname" defaultValue={profile.nickname} required maxLength={20} /></label>
      <label>활동 지역<select name="region" defaultValue={profile.region}><option value="">표시하지 않음</option><RegionOptions /></select></label>
      <label>자기소개<textarea name="bio" rows={3} maxLength={100} defaultValue={profile.bio} placeholder="주로 언제, 어디서 달리세요?" /></label>
      <small>회원에게 공개돼요. 연락처와 집 주소는 적지 마세요.</small>
      <div className="social-row">
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setEditing(false)}>취소</button>
        <button className="btn btn-primary btn-sm" disabled={busy}>프로필 저장</button>
      </div>
    </form> : <>
      <div className="runner-head">
        <span aria-hidden="true">{Array.from(profile.nickname)[0]}</span>
        <div><strong>{profile.nickname}</strong><small>{profile.region || "활동 지역 미설정"}</small></div>
      </div>
      {profile.bio && <p>{profile.bio}</p>}
      <dl className="feed-numbers">
        <div><dt>공유 거리</dt><dd>{(profile.meters/1000).toFixed(1)} km</dd></div>
        <div><dt>팔로워</dt><dd>{profile.followers}</dd></div>
        <div><dt>팔로잉</dt><dd>{profile.following}</dd></div>
      </dl>
      <small>공유한 게시글 {profile.posts}개의 거리 합계예요.</small>
      {profile.mine ? <>
        <div className="social-row">{(["followers","following"] as const).map(group =>
          <button key={group} className="social-link" disabled={busy} onClick={() => navigate([...stack, { kind:"people", group }])}>{labels[group]}</button>)}</div>
        <button className="btn btn-secondary wide" disabled={busy} onClick={() => setEditing(true)}>프로필 편집</button>
      </> : <button className={profile.followed ? "btn btn-secondary wide" : "btn btn-primary wide"} disabled={busy} onClick={() => run(async () => {
        await request({ kind: "follow", runner: profile.runner, on: !profile.followed });
        changed.current = true;
        await load(panel);
      })}>{profile.followed ? "팔로우 취소" : "팔로우"}</button>}
    </>)}
  </dialog>;
}
