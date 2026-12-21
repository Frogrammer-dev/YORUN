"use client";

import { request } from "@/lib/community";
import { RunnerDialog, type Panel } from "./RunnerDialog";
import { RunningGroups, type Directory } from "./RunningGroups";
import Link from "next/link";
import { useEffect, useState } from "react";
import { loadRunLog } from "@/lib/run/storage";
import { formatPaceShort, type RunLogEntry } from "@/lib/run/history";
import { Icon } from "./Icon";

type Stats = { meters: number; seconds: number; drawing: boolean };
type Reply = { runner: string; id: number; nickname: string; mine: boolean; body: string };
type Post = Reply & Stats & { created: string; cheers: number; liked: boolean; comments: number };
const filters = { all: "전체", following: "팔로잉", drawing: "그림 러닝", mine: "내 글" };
type Filter = keyof typeof filters;
const date = (value: string | number) => new Date(value).toLocaleString("ko-KR", {
  month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
});
const km = (meters: number) => (meters / 1000).toFixed(2);
const summary = (r: RunLogEntry): Stats => ({
  meters: Math.max(1, Math.round(r.meters)), seconds: Math.max(1, Math.round(r.activeMs / 1000)), drawing: r.onCourse,
});

function Numbers({ run }: { run: Stats }) {
  const { meters, seconds } = run;
  const pad = (n: number) => String(n).padStart(2, "0");
  return <dl className="feed-numbers">
    <div><dt>거리</dt><dd>{km(meters)} <small>km</small></dd></div>
    <div><dt>운동 시간</dt><dd>{seconds >= 3600 && Math.floor(seconds / 3600) + ":"}{pad(Math.floor(seconds / 60) % 60)}:{pad(seconds % 60)}</dd></div>
    <div><dt>평균 페이스</dt><dd>{formatPaceShort(seconds * 1000 / meters)} <small>/km</small></dd></div>
  </dl>;
}

export function Community({ runId }: { runId?: number }) {
  const [view, setView] = useState<Directory | { kind: "feed" }>({ kind: "feed" });
  const [panel, setPanel] = useState<Panel>();
  const [version, setVersion] = useState(0);
  const [runs, setRuns] = useState<RunLogEntry[]>([]);
  const [selected, setSelected] = useState(runId);
  const [body, setBody] = useState("");
  const [posts, setPosts] = useState<Post[]>([]);
  const [more, setMore] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [thread, setThread] = useState<number>();
  const [replies, setReplies] = useState<Reply[]>([]);
  const [older, setOlder] = useState(false);
  const [comment, setComment] = useState("");
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const run = runs.find(r => r.id === selected);

  function fail(e: unknown) {
    setError(e instanceof Error && e.name === "Error" ? e.message : "연결을 확인하고 다시 시도해 주세요.");
  }
  async function perform(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await work(); } catch (e) { fail(e); } finally { setBusy(false); }
  }
  function show(data: Post[], next: Filter, append = false) {
    setMore(data.length > 20);
    setPosts(prev => [...(append ? prev : []), ...data.slice(0, 20)]);
    setFilter(next);
    if (!append) setThread(undefined);
  }
  async function list(next: Filter, before?: number) {
    const res = await request<Post[]>({ kind: "list", filter: next, before });
    setPreview(res.preview);
    show(res.data, next, !!before);
  }
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      setRuns(loadRunLog().filter(r => r.meters > 0 && r.activeMs > 0).reverse());
      const res = await request<Post[]>({ kind: "list", filter: "all" });
      if (active) {
        setPreview(res.preview);
        show(res.data, "all");
      }
    }).catch(e => { if (active) fail(e); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);

  function update(id: number, change: Partial<Post>) {
    setPosts(prev => prev.map(p => p.id === id ? { ...p, ...change } : p));
  }
  async function discussion(id: number, before?: number) {
    const { data } = await request<Reply[]>({ kind: "thread", id, before });
    setThread(id);
    setOlder(data.length > 50);
    setReplies(prev => [...data.slice(-50), ...(before ? prev : [])]);
    if (!before) setComment("");
  }

  if (error === "login") return <div className="hub-body"><section className="hub-card">
    <h2>다른 러너의 기록이 궁금한가요?</h2>
    <p>로그인하면 기록을 공유하고 서로 응원할 수 있어요.</p>
    <Link className="btn btn-primary wide" href={"/login?next=" + encodeURIComponent("/community" + (runId ? "?run=" + runId : ""))}>로그인하기</Link>
  </section></div>;

  return <div className="hub-body">
    <nav className="social-tabs" aria-label="커뮤니티 메뉴">
      <button disabled={busy} aria-pressed={view.kind === "feed"} onClick={() => {
        if (view.kind !== "feed") void perform(() => list(filter));
        setView({ kind: "feed" });
      }}>러닝 피드</button>
      <button disabled={busy} aria-pressed={view.kind === "crews"} onClick={() => setView({ kind: "crews" })}>지역 크루</button>
      <button disabled={busy} aria-pressed={view.kind === "meets"} onClick={() => setView({ kind: "meets" })}>함께 달리기</button>
      <button disabled={busy} onClick={() => setPanel({ kind: "profile" })}>내 프로필</button>
    </nav>
    {preview && <small>개발용 피드 · 같은 서버에서만 보이고 서버를 끄면 지워져요.</small>}
    {panel && <RunnerDialog initial={panel} close={changed => {
      setPanel(undefined);
      if (changed && view.kind === "feed") void perform(() => list(filter));
      else if (changed) setVersion(v => v+1);
    }} />}
    {view.kind !== "feed" ? <RunningGroups
      key={view.kind + ":" + (view.kind === "meets" ? view.crew?.id : "") + ":" + version}
      view={view} open={setPanel} change={setView} /> : <>
    <section className="feed-banner">
      <div><h2>오늘은 어떻게 달렸나요?</h2><p>달린 거리와 페이스에 한마디를 더해요.</p></div>
      {runs.length ? <button className="btn btn-sm" disabled={busy} aria-expanded={!!run}
        onClick={() => setSelected(run ? undefined : runs[0].id)}>{run ? "닫기" : "기록 공유"}</button>
        : <Link className="btn btn-sm" href="/routes">코스 찾기</Link>}
    </section>
    {runId && !busy && !runs.some(r => r.id === runId) && <p role="status">이 기기에서 선택한 기록을 찾지 못했어요.</p>}
    {run && <form className="hub-card feed-compose" onSubmit={e => {
      e.preventDefault();
      void perform(async () => {
        await request({ kind: "post", body, ...summary(run) });
        setSelected(undefined);
        setBody("");
        await list("all");
      });
    }}>
      <label>공유할 러닝 기록
        <select disabled={busy} value={selected} onChange={e => setSelected(Number(e.target.value))}>
          {runs.map(r => <option key={r.id} value={r.id}>{date(r.finishedAt)} · {km(r.meters)} km · {r.onCourse ? "그림 러닝" : "자유 러닝"}</option>)}
        </select>
      </label>
      <Numbers run={summary(run)} />
      <textarea disabled={busy} aria-label="러닝 한마디" placeholder="오늘 달리면서 기억에 남은 순간은요?" maxLength={300} rows={3} value={body} onChange={e => setBody(e.target.value)} />
      <small>러닝 종류와 위 통계, 한마디만 프로필 별명으로 회원에게 공개해요. GPS 경로와 운동 날짜는 공유하지 않아요.</small>
      <button disabled={busy} className="btn btn-primary">피드에 올리기</button>
    </form>}
    <div className="feed-line feed-filters">
      {(Object.keys(filters) as Filter[]).map(f => <button key={f} disabled={busy} aria-pressed={filter === f} onClick={() => perform(() => list(f))}>{filters[f]}</button>)}
      <button className="feed-end" disabled={busy} onClick={() => perform(() => list(filter))}>새로고침</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {busy && !posts.length && <p role="status">기록을 불러오고 있어요…</p>}
    {!posts.length && !busy && !error && <section className="hub-card feed-empty">
      <Icon name="community" size={40} />
      <h2>{filter === "following" ? "팔로우한 러너의 새 기록이 없어요" : filter === "mine" ? "아직 올린 기록이 없어요" : "첫 번째 러닝을 기다리고 있어요"}</h2>
      <p>{filter === "following" ? "전체 피드에서 러너의 별명을 눌러 팔로우해 보세요." : runs.length ? "기록 공유에서 달리기 하나를 골라 보세요." : "요런으로 달리기를 마치면 여기서 기록을 공유할 수 있어요."}</p>
    </section>}
    {posts.map(p => <article key={p.id} className="hub-card feed-post">
      <header className="feed-line">
        <span className="feed-avatar"><Icon name="route" size={20} /></span>
        <div><button className="runner-name" disabled={busy} onClick={() => setPanel({ kind: "profile", runner: p.runner })}>{p.nickname}{p.mine && " · 나"}</button><small>{p.drawing ? "그림 러닝" : "자유 러닝"} · {date(p.created)} 게시</small></div>
        {p.mine && <button className="feed-end" disabled={busy} onClick={() => {
          if (confirm("이 기록과 댓글을 피드에서 삭제할까요? 기기의 러닝 기록은 남아요.")) void perform(async () => {
            await request({ kind: "remove", id: p.id });
            setPosts(prev => prev.filter(item => item.id !== p.id));
          });
        }}>글 삭제</button>}
      </header>
      <Numbers run={p} />
      {p.body && <p>{p.body}</p>}
      <div className="feed-line">
        <button disabled={busy} aria-pressed={p.liked} onClick={() => perform(async () => {
          await request({ kind: "cheer", id: p.id, on: !p.liked });
          update(p.id, { liked: !p.liked, cheers: p.cheers + (p.liked ? -1 : 1) });
        })}><Icon name="cheer" size={19} />응원 {p.cheers}</button>
        <button disabled={busy} aria-expanded={thread === p.id} onClick={() => thread === p.id ? setThread(undefined) : perform(() => discussion(p.id))}>
          <Icon name="community" size={19} />댓글 {p.comments}</button>
      </div>
      {thread === p.id && <section className="feed-thread">
        {older && <button disabled={busy} onClick={() => perform(() => discussion(p.id, replies[0].id))}>이전 댓글 보기</button>}
        {replies.map(c => <div key={c.id}><button className="runner-name" disabled={busy} onClick={() => setPanel({ kind: "profile", runner: c.runner })}>{c.nickname}</button> {c.body}
          {c.mine && <button disabled={busy} onClick={() => perform(async () => {
            await request({ kind: "eraseComment", id: c.id });
            if (older && replies.length === 1) await discussion(p.id);
            else setReplies(prev => prev.filter(r => r.id !== c.id));
            update(p.id, { comments: Math.max(0, p.comments - 1) });
          })}>댓글 삭제</button>}</div>)}
        <form className="feed-line" onSubmit={e => {
          e.preventDefault();
          void perform(async () => {
            await request({ kind: "comment", id: p.id, body: comment });
            setComment("");
            update(p.id, { comments: p.comments + 1 });
            await discussion(p.id);
          });
        }}>
          <input aria-label="댓글" placeholder="응원의 한마디" disabled={busy} maxLength={150} value={comment} onChange={e => setComment(e.target.value)} />
          <button className="btn btn-primary btn-sm" disabled={busy || !comment.trim()}>등록</button>
        </form>
      </section>}
    </article>)}
    {more && <button className="btn btn-secondary" disabled={busy} onClick={() => perform(() => list(filter, posts.at(-1)?.id))}>기록 더 보기</button>}
    </>}
  </div>;
}
