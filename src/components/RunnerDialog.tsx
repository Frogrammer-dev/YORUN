"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { failure, initial as letter, regions, request, type Notice, type Profile, type Runner } from "@/lib/community";
import { InlineError, useTask, type Say } from "./CommunityNotice";
import { Icon } from "./Icon";
import { useT } from "@/lib/i18n/I18n";

export type Panel = { kind: "profile"; runner?: string } | { kind: "people"; group: "crew" | "meet" | "followers" | "following"; id?: number };
const labels = { crew: "크루 멤버", meet: "참가자", followers: "내 팔로워", following: "내가 팔로우한 러너" };
const nobody = {
  crew: "아직 표시할 멤버가 없어요.", meet: "아직 표시할 참가자가 없어요.",
  followers: "아직 나를 팔로우한 러너가 없어요.", following: "아직 팔로우한 러너가 없어요. 피드에서 러너의 별명을 눌러 보세요.",
};

export function RegionOptions() {
  const t = useT();
  return regions.map(value => <option key={value} value={value}>{t(value)}</option>);
}

/** 보낸 저장 요청. 저장 중에 닫고 다시 열어도 저장 전 내용을 읽지 않도록 다음 조회가 기다린다. */
let writing: Promise<unknown> = Promise.resolve();
function write(action: object) {
  const result = request(action);
  writing = result.catch(() => undefined);
  return result;
}

/**
 * 저장 중에도 닫을 수 있다. 저장이 끝나면 닫힌 뒤라도 saved로 부모에게 알리고, 닫힌 뒤의 결과 안내는 say로 보낸다.
 */
export function RunnerDialog({ initial, close, saved, say }: { initial: Panel; close: () => void; saved: () => void; say: Say }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [stack, setStack] = useState([initial]);
  const panel = stack[stack.length - 1];
  const [profile, setProfile] = useState<Profile>();
  const [people, setPeople] = useState<Runner[]>([]);
  const [more, setMore] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<Notice>();
  const [done, setDone] = useState("");
  const [retry, setRetry] = useState<Panel[]>();
  const { busy, perform } = useTask(setError, true);

  // 화면에서 떼기 전에 닫아야 브라우저가 열었던 버튼으로 초점을 돌려준다
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    title.current?.focus();
    return () => element.close();
  }, []);

  async function load(next: Panel, offset = 0) {
    await writing;
    if (next.kind === "profile") {
      setProfile((await request<Profile>(next)).data);
    } else {
      const { data } = await request<Runner[]>({ ...next, offset });
      setPeople(prev => [...(offset ? prev : []), ...data.slice(0, 20)]);
      setMore(data.length > 20);
    }
  }

  async function save(action: object, label: string, message: string) {
    // 화면에서 사라지면 dialog.current가 비므로 닫혔는지 알 수 있다
    try { await write(action); }
    catch (e) {
      // 서버가 거절한 것이 아니라 응답을 받지 못했다면 저장됐을 수도 있다
      const unknown = !(e instanceof Error && e.name === "Error");
      if (unknown) saved();
      if (!dialog.current) {
        const notice = failure(e);
        say({ ...notice, text: `${unknown ? t("{label} 결과를 확인하지 못했어요.", { label }) : t("{label}에 실패했어요.", { label })} ${notice.text}` });
      }
      throw e;
    }
    saved();
    if (dialog.current) setDone(message);
    else say({ text: message });
  }

  function navigate(next: Panel[]) {
    void perform(async () => {
      setDone("");
      setRetry(next);
      await load(next[next.length - 1]);
      setRetry(undefined);
      setEditing(false);
      setStack(next);
      title.current?.focus();
    });
  }

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) navigate([initial]); });
    return () => { active = false; };
    // 열 때 한 번만 불러온다. 이후 이동은 navigate가 맡는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function edit(next: boolean) {
    setError(undefined);
    setDone("");
    setEditing(next);
    title.current?.focus();
  }

  const heading = panel.kind === "people" ? t(labels[panel.group]) : editing ? t("프로필 편집") : profile?.mine ? t("내 프로필") : t("러너 프로필");

  return <dialog className="runner-dialog" ref={dialog} aria-labelledby="runner-title" onCancel={e => {
    e.preventDefault();
    close();
  }} onClose={() => {
    // 브라우저가 스스로 닫은 경우만 처리한다 (개발 모드의 이중 실행은 이미 다시 열려 있다)
    if (dialog.current && !dialog.current.open) close();
  }}>
    <div className="runner-bar">
      {stack.length > 1 && <button className="icon-btn" aria-label={t("이전")} aria-disabled={busy} onClick={() => navigate(stack.slice(0, -1))}><Icon name="back" size={22} /></button>}
      <h2 id="runner-title" ref={title} tabIndex={-1}>{heading}</h2>
      <button className="icon-btn" aria-label={t("닫기")} onClick={close}><Icon name="close" size={22} /></button>
    </div>
    <p role="status" className={done && !busy ? "social-notice" : "visually-hidden"}>{busy ? t("처리하고 있어요") : done}</p>
    {!editing && <InlineError notice={error} />}
    {error && retry && <button className="btn btn-secondary wide" onClick={() => {
      title.current?.focus();
      navigate(retry);
    }}>{t("다시 시도")}</button>}
    {panel.kind === "people" ? <>
      {!people.length && <p className="feed-quiet">{nobody[panel.group]}</p>}
      {!!people.length && <ul className="runner-list">{people.map(r => <li key={r.runner}><button className="runner-row" aria-disabled={busy} onClick={() => navigate([...stack, { kind: "profile", runner: r.runner }])}>
        <span className="feed-avatar small" aria-hidden="true">{letter(r.nickname)}</span>
        <strong>{r.nickname}</strong><span>{t(r.region)}</span><Icon name="chevronRight" size={18} />
      </button></li>)}</ul>}
      {more && <button className="btn btn-secondary wide" aria-disabled={busy} onClick={() => perform(() => load(panel, people.length))}>{t("더 보기")}</button>}
    </> : !profile ? busy && <div className="social-skeleton" aria-hidden="true"><i /><i /><i /></div> : editing ? <form className="social-form" onSubmit={e => {
      e.preventDefault();
      const values = Object.fromEntries(new FormData(e.currentTarget));
      void perform(async () => {
        await save({ kind: "saveProfile", ...values }, t("프로필 저장"), t("프로필을 저장했어요."));
        const text = (key: string) => String(values[key]).trim();
        setProfile({ ...profile, nickname: text("nickname"), bio: text("bio"), region: text("region") });
        setEditing(false);
        title.current?.focus();
      });
    }}>
      <label>{t("별명")}<input name="nickname" defaultValue={profile.nickname} required pattern=".*\S.*" title={t("한 글자 이상 적어 주세요.")} maxLength={20} autoComplete="nickname" /></label>
      <label>{t("활동 지역")}<select name="region" defaultValue={profile.region}><option value="">{t("표시하지 않음")}</option><RegionOptions /></select></label>
      <label>{t("자기소개")}<textarea name="bio" rows={3} maxLength={100} defaultValue={profile.bio} placeholder={t("주로 언제, 어디서 달리세요?")} /></label>
      <small>{t("로그인한 모든 러너(게스트 포함)에게 공개돼요. 연락처와 집 주소는 적지 마세요.")}</small>
      <InlineError notice={error} />
      <div className="social-actions">
        <button type="button" className="btn btn-secondary" onClick={() => edit(false)}>{t("취소")}</button>
        <button className="btn btn-primary" aria-disabled={busy}>{t("프로필 저장")}</button>
      </div>
    </form> : <>
      <div className="runner-head">
        <span className="feed-avatar" aria-hidden="true">{letter(profile.nickname)}</span>
        <div><strong>{profile.nickname}</strong><small>{t(profile.region || "활동 지역 미설정")}</small></div>
      </div>
      {profile.bio ? <p className="feed-body">{profile.bio}</p> : profile.mine && <p className="feed-quiet">{t("활동 지역과 소개를 적으면 다른 러너가 나를 알아보기 쉬워요.")}</p>}
      <dl className="feed-numbers">
        <div><dt>{t("공유 거리")}</dt><dd>{(profile.meters / 1000).toFixed(1)} <small>km</small></dd></div>
        <div><dt>{t("팔로워")}</dt><dd>{profile.followers}</dd></div>
        <div><dt>{t("팔로잉")}</dt><dd>{profile.following}</dd></div>
      </dl>
      <small>{t("공유한 게시글 {posts}개의 거리 합계예요.", { posts: profile.posts })}</small>
      {profile.mine ? <>
        <div className="runner-list">{(["followers", "following"] as const).map(group =>
          <button key={group} className="runner-row" aria-disabled={busy} onClick={() => navigate([...stack, { kind: "people", group }])}><strong>{t(labels[group])}</strong><Icon name="chevronRight" size={18} /></button>)}</div>
        <button className="btn btn-secondary wide" onClick={() => edit(true)}>{t("프로필 편집")}</button>
      </> : <button className={profile.followed ? "btn btn-secondary wide" : "btn btn-primary wide"} aria-disabled={busy} onClick={() => perform(async () => {
        const on = !profile.followed;
        setDone("");
        await save({ kind: "follow", runner: profile.runner, on }, on ? t("팔로우") : t("팔로우 취소"),
          on ? t("팔로우했어요. 피드의 팔로잉에서 새 기록을 볼 수 있어요.") : t("팔로우를 취소했어요."));
        setProfile({ ...profile, followed: on, followers: Math.max(0, profile.followers + (on ? 1 : -1)) });
      })}>{profile.followed ? t("팔로우 취소") : t("팔로우")}</button>}
    </>}
  </dialog>;
}
