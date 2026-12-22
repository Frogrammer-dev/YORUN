"use client";

import { useId, useRef, useState } from "react";
import { ago, failure, initial, request, type Notice, type Post, type Reply, type Stats } from "@/lib/community";
import type { FeedShape } from "@/lib/art/feedShape";
import { formatPaceShort } from "@/lib/run/history";
import { InlineError, useTask, type Say } from "./CommunityNotice";
import { Icon } from "./Icon";
import { useT } from "@/lib/i18n/I18n";
import { localeTag } from "@/lib/i18n/client";

export const km = (meters: number) => (meters / 1000).toFixed(2);

export function Numbers({ run }: { run: Stats }) {
  const t = useT();
  const { meters, seconds } = run;
  const pad = (n: number) => String(n).padStart(2, "0");
  return <dl className="feed-numbers">
    <div><dt>{t("거리")}</dt><dd>{km(meters)} <small>km</small></dd></div>
    <div><dt>{t("운동 시간")}</dt><dd>{seconds >= 3600 && Math.floor(seconds / 3600) + ":"}{pad(Math.floor(seconds / 60) % 60)}:{pad(seconds % 60)}</dd></div>
    <div><dt>{t("평균 페이스")}</dt><dd>{formatPaceShort(seconds * 1000 / meters)} <small>/km</small></dd></div>
  </dl>;
}

/** 위치를 뺀 달린 그림. 끊긴 구간은 잇지 않는다. */
export function Drawing({ shape, label }: { shape: FeedShape; label: string }) {
  const xs = shape.flat().map(p => p[0]), ys = shape.flat().map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys), pad = 40;
  return <svg className="feed-drawing" role="img" aria-label={label}
    viewBox={[x - pad, y - pad, Math.max(...xs) - x + pad * 2, Math.max(...ys) - y + pad * 2].join(" ")}>
    {shape.map((line, i) => <polyline key={i} points={line.join(" ")} vectorEffect="non-scaling-stroke" />)}
  </svg>;
}

/** 피드 글 하나. epoch가 바뀌면(목록 새로고침) 열어 둔 댓글을 접어 오래된 내용을 남기지 않는다. */
export function FeedPost({ post, epoch, say, open, change, removed }: {
  post: Post; epoch: number; say: Say; open: (runner: string) => void;
  change: (id: number, next: (post: Post) => Post) => void; removed: (id: number) => void;
}) {
  const t = useT();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const { busy, perform } = useTask(say);
  const [openedAt, setOpenedAt] = useState<number>();
  const [replies, setReplies] = useState<Reply[]>([]);
  const [older, setOlder] = useState(false);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<Notice>();
  const [stale, setStale] = useState(false);
  const opened = openedAt === epoch;

  async function discussion(before?: number) {
    const { data } = await request<Reply[]>({ kind: "thread", id: post.id, before });
    setOlder(data.length > 50);
    setReplies(prev => [...data.slice(-50), ...(before ? prev : [])]);
    setOpenedAt(epoch);
    if (before) return;
    setStale(false);
    setError(undefined);
  }
  /** 댓글을 저장하거나 삭제한 뒤의 갱신. 실패해도 앞선 작업은 끝났으므로 구분해서 알리고 갱신만 다시 하게 한다. */
  async function refresh(result: string) {
    try { await discussion(); }
    catch (e) {
      const notice = failure(e);
      setStale(true);
      setError({ ...notice, text: `${result} ${t("대화를 새로 불러오지 못했어요.")} ${notice.text}` });
    }
  }

  const cheer = () => perform(async () => {
    const on = !post.liked;
    const mark = (liked: boolean) => change(post.id, p => p.liked === liked ? p : { ...p, liked, cheers: Math.max(0, p.cheers + (liked ? 1 : -1)) });
    mark(on);
    try { await request({ kind: "cheer", id: post.id, on }); }
    catch (e) { mark(!on); throw e; }
  });

  return <article className="hub-card feed-post" aria-labelledby={id + "who"}>
    <header className="feed-line">
      <span className="feed-avatar" aria-hidden="true">{initial(post.nickname)}</span>
      <div className="feed-who">
        <button id={id + "who"} className="runner-name" aria-haspopup="dialog" onClick={() => open(post.runner)}>{post.nickname}{post.mine && " " + t("· 나")}</button>
        <small>
          <span className={post.drawing ? "feed-kind drawing" : "feed-kind"}>{post.drawing ? t("그림 러닝") : t("자유 러닝")}</span>
          <time dateTime={post.created} title={new Date(post.created).toLocaleString(localeTag())}>{t("{ago} 게시", { ago: ago(post.created) })}</time>
        </small>
      </div>
      {post.mine && <button className="feed-end" aria-disabled={busy} onClick={() => {
        if (!busy && confirm(t("이 기록과 댓글을 피드에서 삭제할까요? 기기의 러닝 기록은 남아요."))) void perform(async () => {
          await request({ kind: "remove", id: post.id });
          removed(post.id);
        });
      }}>{t("글 삭제")}</button>}
    </header>
    {post.body && <p className="feed-body">{post.body}</p>}
    {post.shape && <figure className="feed-figure">
      <Drawing shape={post.shape} label={t("{nickname}님이 달린 그림", { nickname: post.nickname })} />
      {post.mine && <button className="social-link" aria-disabled={busy} onClick={() => {
        if (!busy && confirm(t("이 글에서 그림만 숨길까요? 숨긴 그림은 다시 붙일 수 없어요."))) void perform(async () => {
          await request({ kind: "hideShape", id: post.id });
          change(post.id, p => ({ ...p, shape: null }));
          say({ text: t("그림을 숨겼어요. 글은 그대로 있어요.") });
        });
      }}>{t("그림 숨기기")}</button>}
    </figure>}
    <Numbers run={post} />
    <div className="feed-actions">
      <button aria-pressed={post.liked} onClick={cheer}><Icon name="cheer" size={20} />{t("응원 {cheers}", { cheers: post.cheers })}</button>
      <button aria-expanded={opened} aria-controls={opened ? id + "thread" : undefined} aria-disabled={busy}
        onClick={() => opened ? setOpenedAt(undefined) : perform(() => discussion())}>
        <Icon name="community" size={20} />{t("댓글 {comments}", { comments: post.comments })}</button>
    </div>
    {opened && <section id={id + "thread"} className="feed-thread" aria-label={t("{nickname}님 기록의 대화", { nickname: post.nickname })}>
      {older && <button className="social-link" aria-disabled={busy} onClick={() => perform(async () => {
        await discussion(replies[0].id);
        input.current?.focus({ preventScroll: true });
      })}>{t("이전 댓글 보기")}</button>}
      {replies.length ? <ul>{replies.map(c => <li key={c.id}>
        <div className="feed-line">
          <button className="runner-name" aria-haspopup="dialog" onClick={() => open(c.runner)}>{c.nickname}{c.mine && " " + t("· 나")}</button>
          {c.mine && <button className="feed-end" aria-disabled={busy} onClick={() => perform(async () => {
            await request({ kind: "eraseComment", id: c.id });
            change(post.id, p => ({ ...p, comments: Math.max(0, p.comments - 1) }));
            setReplies(prev => prev.filter(r => r.id !== c.id));
            input.current?.focus({ preventScroll: true });
            say({ text: t("댓글을 삭제했어요.") });
            if (older && replies.length === 1) await refresh(t("댓글은 삭제됐지만"));
          })}>{t("댓글 삭제")}</button>}
        </div>
        <p>{c.body}</p>
      </li>)}</ul> : !stale && <p className="feed-quiet">{t("아직 남긴 말이 없어요. 첫 응원을 건네 보세요.")}</p>}
      <InlineError notice={error} />
      {stale && <button className="social-link" aria-disabled={busy} onClick={() => perform(async () => {
        await discussion();
        input.current?.focus({ preventScroll: true });
      }, setError)}>{t("댓글 다시 불러오기")}</button>}
      <form className="feed-line" onSubmit={e => {
        e.preventDefault();
        if (!comment.trim()) return;
        void perform(async () => {
          await request({ kind: "comment", id: post.id, body: comment });
          setComment("");
          change(post.id, p => ({ ...p, comments: p.comments + 1 }));
          say({ text: t("댓글을 남겼어요.") });
          await refresh(t("댓글은 저장됐지만"));
        }, setError);
      }}>
        <input ref={input} aria-label={t("댓글")} placeholder={t("응원의 한마디")} autoComplete="off" readOnly={busy} maxLength={150} value={comment} onChange={e => setComment(e.target.value)} />
        <button className="btn btn-primary" aria-disabled={busy || !comment.trim()}>{t("등록")}</button>
      </form>
    </section>}
  </article>;
}
