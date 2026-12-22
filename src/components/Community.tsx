"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { failure, request, type Crew, type Notice, type Post, type Stats } from "@/lib/community";
import { loadRunLog } from "@/lib/run/storage";
import type { RunLogEntry } from "@/lib/run/history";
import { InlineError, LoadError, LoginLink, Skeleton, Toast, restoreFocus, useGuest, useTask } from "./CommunityNotice";
import { Drawing, FeedPost, Numbers, km } from "./FeedPost";
import { Icon, type IconName } from "./Icon";
import { RunnerDialog, type Panel } from "./RunnerDialog";
import { RunningGroups, type Directory } from "./RunningGroups";
import { useT } from "@/lib/i18n/I18n";
import { localeTag } from "@/lib/i18n/client";

type View = Directory | { kind: "feed" };
const views: { kind: View["kind"]; label: string; icon: IconName }[] = [
  { kind: "feed", label: "러닝 피드", icon: "route" },
  { kind: "crews", label: "지역 크루", icon: "duo" },
  { kind: "meets", label: "함께 달리기", icon: "run" },
];
const filters = { all: "전체", following: "팔로잉", drawing: "그림 러닝", mine: "내 글" };
type Filter = keyof typeof filters;
const empty: Record<Filter, string> = {
  all: "첫 번째 러닝을 기다리고 있어요", following: "팔로우한 러너의 새 기록이 없어요",
  drawing: "아직 그림 러닝 기록이 없어요", mine: "아직 올린 기록이 없어요",
};
const date = (value: number) => new Date(value).toLocaleString(localeTag(), {
  month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
});
const summary = (r: RunLogEntry): Stats => ({
  meters: Math.max(1, Math.round(r.meters)), seconds: Math.max(1, Math.round(r.activeMs / 1000)), drawing: r.onCourse,
});

export function Community({ runId }: { runId?: number }) {
  const t = useT();
  // 메뉴는 주소(?tab=)에 적어 뒤로 가기와 새로고침에도 유지한다
  const params = useSearchParams();
  const [crew, setCrew] = useState<Crew>();
  const [moved, setMoved] = useState(false);
  const [panel, setPanel] = useState<Panel>();
  // 프로필과 팔로우를 저장할 때마다 올린다. 화면은 자기가 불러온 version과 다르면 목록을 새로 고친다.
  const [version, setVersion] = useState(0);
  const loaded = useRef(0);
  const [login, setLogin] = useState(false);
  const [toast, setToast] = useState<Notice>();
  const [runs, setRuns] = useState<RunLogEntry[]>([]);
  const [selected, setSelected] = useState(runId);
  const [body, setBody] = useState("");
  // 그림 공개는 글마다 직접 고른다. 기본은 비공개이고, 다른 기록을 고르면 다시 비공개로 돌아간다.
  const [showing, setShowing] = useState(false);
  const [composeError, setComposeError] = useState<Notice>();
  const [posts, setPosts] = useState<Post[]>([]);
  const [epoch, setEpoch] = useState(0);
  const [more, setMore] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [loadError, setLoadError] = useState<Notice>();
  const [preview, setPreview] = useState(false);
  const { busy, perform } = useTask(setToast, true);
  const guest = useGuest();
  const heading = useRef<HTMLHeadingElement>(null);
  const run = runs.find(r => r.id === selected);
  const drawn = showing ? run?.shape : undefined;

  const tab = params.get("tab");
  const crewId = Number(params.get("crew"));
  // 크루 정보 없이 크루 모임 주소로 들어오면(새로고침) 크루 목록에서 다시 고르게 한다
  const view: View = tab === "crews" || (tab === "meets" && crewId && crew?.id !== crewId) ? { kind: "crews" }
    : tab === "meets" ? { kind: "meets", crew: crewId ? crew : undefined } : { kind: "feed" };

  function go(next: View) {
    const team = next.kind === "meets" ? next.crew : undefined;
    if (team) setCrew(team);
    setMoved(true);
    setToast(undefined);
    history.pushState(null, "", "/community" + (next.kind === "feed" ? "" : "?tab=" + next.kind + (team ? "&crew=" + team.id : "")));
  }

  /** 보던 목록을 남긴 채 갱신만 실패했을 때. 앞선 저장 결과를 지우거나 저장 실패로 읽히지 않게 이어서 알린다. */
  function outdated(notice: Notice) {
    setToast(prev => prev?.bad ? prev : { ...notice, text: (prev ? prev.text + " " : "") + t("목록을 새로 고치지 못했어요.") + " " + notice.text });
  }

  async function list(next: Filter, before?: number) {
    const res = await request<Post[]>({ kind: "list", filter: next, before });
    setPreview(res.preview);
    setMore(res.data.length > 20);
    setPosts(prev => [...(before ? prev : []), ...res.data.slice(0, 20)]);
    if (!before) setEpoch(v => v + 1);
  }
  /** 종류를 바꾸면 이전 목록을 비우고, 같은 종류를 새로 고칠 때는 실패해도 보던 글을 남긴다. */
  async function reload(next: Filter) {
    const keep = next === filter && posts.length > 0;
    loaded.current = version;
    setFilter(next);
    setLoadError(undefined);
    if (!keep) {
      setPosts([]);
      setMore(false);
    }
    try { await list(next); }
    catch (e) {
      const notice = failure(e);
      if (keep) outdated(notice);
      else if (notice.login) setLogin(true);
      else setLoadError(notice);
    }
  }
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setRuns(loadRunLog().filter(r => r.meters > 0 && r.activeMs > 0).reverse());
      void perform(() => reload("all"));
    });
    return () => { active = false; };
    // 처음 한 번만 불러온다. 이후에는 필터와 새로고침이 맡는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 대화상자를 닫은 뒤에 갱신한다. 다른 작업 중이라 건너뛰었으면 busy가 풀릴 때 다시 실행된다.
  const shown = view.kind === "feed" && !panel;
  useEffect(() => {
    if (!shown || loaded.current === version) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      const focused = document.activeElement !== document.body;
      void perform(async () => {
        await reload(filter);
        if (focused) restoreFocus(heading);
      }, setToast, true);
    });
    return () => { active = false; };
    // 필터를 바꾸면 그때 새로 불러오므로 지켜보지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, version, busy]);

  if (login) return <div className="hub-body"><section className="hub-card feed-empty">
    <Icon name="community" size={40} />
    <h2>{t("다른 러너의 기록이 궁금한가요?")}</h2>
    <p>{t("로그인하면 기록을 공유하고, 크루와 모임에서 함께 달릴 수 있어요. 게스트 활동은 참여 6시간 뒤 자동으로 지워져요.")}</p>
    <LoginLink className="btn btn-primary wide" />
  </section></div>;

  return <div className="hub-body">
    <nav className="social-tabs" aria-label={t("커뮤니티 메뉴")}>
      {views.map(v => <button key={v.kind} aria-current={view.kind === v.kind ? "page" : undefined} onClick={() => {
        go({ kind: v.kind });
        if (v.kind === "feed" && view.kind !== "feed") void perform(() => reload(filter));
      }}><Icon name={v.icon} size={20} />{t(v.label)}</button>)}
      <button className="social-me" aria-haspopup="dialog" onClick={() => setPanel({ kind: "profile" })}><Icon name="person" size={20} />{t("내 프로필")}</button>
    </nav>
    {preview && <small>{t("개발용 피드 · 같은 서버에서만 보이고 서버를 끄면 지워져요.")}</small>}
    {guest && <p className="social-note"><Icon name="info" size={18} /><span>{t("게스트로 참여 중이에요. 프로필, 올린 글과 댓글, 만든 크루와 모임, 참여 정보는 게스트 참여 6시간 뒤 자동으로 지워져요.")}</span></p>}
    {panel && <RunnerDialog initial={panel} close={() => setPanel(undefined)} saved={() => setVersion(v => v + 1)} say={setToast} />}
    {view.kind !== "feed" ? <RunningGroups
      key={view.kind + ":" + (view.kind === "meets" ? view.crew?.id ?? "" : "")}
      view={view} version={version} paused={!!panel} outdated={outdated} moved={moved} guest={guest} say={setToast} open={setPanel} change={go} onLogin={() => setLogin(true)} /> : <>
    <section className="feed-banner">
      <div><h2 ref={heading} tabIndex={-1}>{t("오늘은 어떻게 달렸나요?")}</h2>
        <p>{runs.length ? t("달린 거리와 페이스에 한마디를 더해요.") : t("요런으로 달리기를 마치면 여기서 기록을 공유할 수 있어요.")}</p></div>
      {runs.length ? <button className="btn" aria-expanded={!!run} onClick={() => {
        setComposeError(undefined);
        setShowing(false);
        setSelected(run ? undefined : runs[0].id);
      }}>{run ? t("닫기") : t("기록 공유")}</button>
        : <Link className="btn" href="/routes">{t("코스 찾기")}</Link>}
    </section>
    {runId && !busy && !runs.some(r => r.id === runId) && <p role="status">{t("이 기기에서 선택한 기록을 찾지 못했어요.")}</p>}
    {run && <form className="hub-card feed-compose" aria-label={t("기록 공유")} onSubmit={e => {
      e.preventDefault();
      void perform(async () => {
        await request({ kind: "post", body, ...summary(run), shape: drawn });
        setSelected(undefined);
        setShowing(false);
        setBody("");
        setToast({ text: t("피드에 기록을 올렸어요.") });
        await reload("all");
        restoreFocus(heading);
      }, setComposeError);
    }}>
      <label>{t("공유할 러닝 기록")}
        <select value={selected} onChange={e => {
          setSelected(Number(e.target.value));
          setShowing(false);
        }}>
          {runs.map(r => <option key={r.id} value={r.id}>{date(r.finishedAt)} · {km(r.meters)} km · {r.onCourse ? t("그림 러닝") : t("자유 러닝")}</option>)}
        </select>
      </label>
      <Numbers run={summary(run)} />
      {run.shape ? <fieldset className="feed-choice">
        <legend>{t("달린 그림")}</legend>
        <label><input type="radio" name="shape" checked={!showing} onChange={() => setShowing(false)} />{t("공개 안 함")}</label>
        <label><input type="radio" name="shape" checked={showing} onChange={() => setShowing(true)} />{t("그림 공개")}</label>
        {drawn && <>
          <Drawing shape={drawn} label={t("공개할 그림 미리보기")} />
          <p>{t("지도와 위치는 빼고 모양만 올려요. 그래도 모양으로 달린 곳을 짐작할 수 있으니, 집 근처를 달렸다면 한 번 더 확인해 주세요.")}</p>
        </>}
      </fieldset> : <p className="feed-quiet">{t("이 기록에는 저장된 그림이 없어 숫자만 올려요. 앞으로 달리는 기록부터 그림 공개를 고를 수 있어요.")}</p>}
      <label>{t("러닝 한마디 (선택)")}
        <textarea readOnly={busy} placeholder={t("오늘 달리면서 기억에 남은 순간은요?")} maxLength={300} rows={3} value={body} onChange={e => setBody(e.target.value)} />
      </label>
      <small className="social-length" aria-hidden="true">{body.length}/300</small>
      <dl className="social-scope">
        <div><dt>{t("공개해요")}</dt><dd>{drawn
          ? t("프로필 별명, 러닝 종류, 위 통계, 달린 그림, 한마디, 게시 시각을 로그인한 모든 러너(게스트 포함)가 볼 수 있어요.")
          : t("프로필 별명, 러닝 종류, 위 통계, 한마디, 게시 시각을 로그인한 모든 러너(게스트 포함)가 볼 수 있어요.")}</dd></div>
        <div><dt>{t("공유하지 않아요")}</dt><dd>{drawn ? t("지도 위 위치, 운동한 날짜·시각") : t("GPS 경로와 그림, 운동한 날짜·시각")}</dd></div>
      </dl>
      <InlineError notice={composeError} />
      <button aria-disabled={busy} className="btn btn-primary">{t("피드에 올리기")}</button>
    </form>}
    <div className="social-tools">
      <div role="group" aria-label={t("피드 종류")} className="social-chips">
        {(Object.keys(filters) as Filter[]).map(f => <button key={f} aria-disabled={busy} aria-pressed={filter === f} onClick={() => perform(() => reload(f))}>{t(filters[f])}</button>)}
      </div>
      <button className="icon-btn" aria-label={t("새로고침")} aria-disabled={busy} onClick={() => perform(() => reload(filter))}><Icon name="refresh" size={20} /></button>
    </div>
    {loadError && <LoadError notice={loadError} retry={() => {
      void perform(() => reload(filter));
      restoreFocus(heading);
    }} />}
    {busy && !posts.length && <Skeleton label={t("기록을 불러오고 있어요")} />}
    {!posts.length && !busy && !loadError && <section className="hub-card feed-empty">
      <Icon name="community" size={40} />
      <h3>{t(empty[filter])}</h3>
      <p>{filter === "following" ? t("전체 피드에서 러너의 별명을 눌러 팔로우해 보세요.")
        : runs.length ? t("이 기기의 달리기 하나를 골라 공유해 보세요.") : t("코스를 골라 달리고 나면 기록을 공유할 수 있어요.")}</p>
      {filter === "following" ? <button className="btn btn-secondary" onClick={() => {
        void perform(() => reload("all"));
        restoreFocus(heading);
      }}>{t("전체 피드 보기")}</button>
        : runs.length ? !run && <button className="btn btn-primary" onClick={() => {
          setSelected(runs[0].id);
          heading.current?.focus();
        }}>{t("내 기록 고르기")}</button>
        : <Link className="btn btn-secondary" href="/routes">{t("달릴 코스 찾기")}</Link>}
    </section>}
    {posts.map(p => <FeedPost key={p.id} post={p} epoch={epoch} say={setToast} open={runner => setPanel({ kind: "profile", runner })}
      change={(id, next) => setPosts(prev => prev.map(item => item.id === id ? next(item) : item))}
      removed={id => {
        setPosts(prev => prev.filter(item => item.id !== id));
        setToast({ text: t("글을 삭제했어요.") });
        restoreFocus(heading);
      }} />)}
    {more && <button className="btn btn-secondary" aria-disabled={busy} onClick={() => perform(() => list(filter, posts.at(-1)?.id))}>{t("기록 더 보기")}</button>}
    </>}
    <Toast notice={toast} close={() => setToast(undefined)} />
  </div>;
}
