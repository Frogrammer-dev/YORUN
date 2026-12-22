"use client";
// 커뮤니티 화면이 함께 쓰는 비동기 처리와 안내. 작업 결과는 화면 아래 알림이나 폼 안에 띄운다.

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { failure, type Notice } from "@/lib/community";
import { browserSupabase } from "@/lib/client/supabaseBrowser";
import { Icon } from "./Icon";
import { useT } from "@/lib/i18n/I18n";

export type Say = (notice?: Notice) => void;

/**
 * 한 번에 하나씩 실행한다. 처리 중인 버튼은 disabled 대신 aria-disabled로 표시해 키보드 초점을 잃지 않는다.
 * fail로 실패 안내를 받을 곳을 바꿀 수 있다 (폼 안 등). quiet면 떠 있는 안내를 지우지 않고 시작한다 (자동 갱신).
 */
export function useTask(say: Say, startBusy = false) {
  const lock = useRef(false);
  const [busy, setBusy] = useState(startBusy);
  async function perform(work: () => Promise<unknown>, fail: Say = say, quiet = false) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    if (!quiet) {
      say(undefined);
      if (fail !== say) fail(undefined);
    }
    try { await work(); }
    catch (e) { fail(failure(e)); }
    finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, perform };
}

/** 누른 버튼이 화면에서 사라졌으면 제목으로 초점을 옮긴다. 다른 곳에 초점이 있으면 그대로 둔다. */
export function restoreFocus(target: { current: HTMLElement | null }) {
  setTimeout(() => {
    if (document.activeElement === document.body) target.current?.focus();
  });
}

const loginHref = () => "/login?next=" + encodeURIComponent(location.pathname + location.search);

export function LoginLink({ className }: { className?: string }) {
  const t = useT();
  return <Link className={className} href={loginHref()}>{t("로그인하기")}</Link>;
}

/** 폼이나 대화상자 안에 띄우는 실패 안내 */
export function InlineError({ notice }: { notice?: Notice }) {
  return notice ? <p role="alert" className="social-error"><Icon name="warn" size={18} /><span>
    {notice.text} {notice.login && <LoginLink />}
  </span></p> : null;
}

/** 목록을 불러오지 못했을 때 목록 자리에 띄운다 */
export function LoadError({ notice, retry }: { notice: Notice; retry: () => void }) {
  const t = useT();
  return <section className="hub-card feed-empty">
    <Icon name="warn" size={36} />
    <h3>{t("목록을 불러오지 못했어요")}</h3>
    <p role="alert">{notice.text}</p>
    <button className="btn btn-secondary" onClick={retry}>{t("다시 시도")}</button>
  </section>;
}

/** 읽어 줄 영역은 미리 그려 두고 내용만 바꾼다. 성공 안내는 잠시 뒤 닫힌다. */
export function Toast({ notice, close }: { notice?: Notice; close: () => void }) {
  const t = useT();
  const latest = useRef(close);
  useEffect(() => { latest.current = close; });
  useEffect(() => {
    if (!notice || notice.bad) return;
    const timer = setTimeout(() => latest.current(), 7000);
    return () => clearTimeout(timer);
  }, [notice]);
  return <div className={"social-toast" + (notice ? " on" : "") + (notice?.bad ? " bad" : "")}>
    <div role="status">{notice && !notice.bad && <><Icon name="check" size={20} /><span>{notice.text}</span></>}</div>
    <div role="alert">{notice?.bad && <><Icon name="warn" size={20} /><span>{notice.text} {notice.login && <LoginLink />}</span></>}</div>
    {notice && <button className="icon-btn" aria-label={t("알림 닫기")} onClick={close}><Icon name="close" size={18} /></button>}
  </div>;
}

export function Skeleton({ label }: { label: string }) {
  return <>
    <p role="status" className="visually-hidden">{label}</p>
    {[0, 1].map(i => <div key={i} className="hub-card social-skeleton" aria-hidden="true"><i /><i /><i /></div>)}
  </>;
}

/** 게스트(익명 계정)인지 확인한다. 안내에만 쓰며 권한은 서버가 판단한다. */
export function useGuest() {
  const [guest, setGuest] = useState(false);
  useEffect(() => {
    const auth = browserSupabase()?.auth;
    if (!auth) return;
    const { data } = auth.onAuthStateChange((_event, session) => setGuest(!!session?.user.is_anonymous));
    return () => data.subscription.unsubscribe();
  }, []);
  return guest;
}
