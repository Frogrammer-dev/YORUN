"use client";

import { useEffect, useRef, useState } from "react";
import { failure, initial, kstInput, meetTime, request, type Crew, type Meet, type Notice } from "@/lib/community";
import { InlineError, LoadError, Skeleton, restoreFocus, useTask, type Say } from "./CommunityNotice";
import { Icon } from "./Icon";
import { RegionOptions, type Panel } from "./RunnerDialog";
import { useT } from "@/lib/i18n/I18n";

export type Directory = { kind: "crews" } | { kind: "meets"; crew?: Crew };
type Query = { region: string; joined: boolean; offset: number };
const first: Query = { region: "", joined: false, offset: 0 };

function MeetInfo({ meet }: { meet: Meet }) {
  const t = useT();
  const at = meetTime(meet.starts);
  return <div className="meet-when">
    <time className="meet-date" dateTime={meet.starts}>
      <small>{at.month}</small> <strong>{at.day}</strong> <small>{at.weekday}</small>
    </time>
    <dl className="meet-info">
      <div><dt>{t("출발")}</dt><dd><strong>{at.time}</strong> <span className="meet-left">{at.left}</span></dd></div>
      <div><dt>{t("거리")}</dt><dd>{meet.km} km</dd></div>
      <div><dt>{t("장소")}</dt><dd>{meet.place}</dd></div>
    </dl>
  </div>;
}

export function RunningGroups({ view, version, paused, moved, guest, say, outdated, open, change, onLogin }: {
  view: Directory; version: number; paused: boolean; moved: boolean; guest: boolean; say: Say; outdated: (notice: Notice) => void;
  open: (panel: Panel) => void; change: (next: Directory) => void; onLogin: () => void;
}) {
  const t = useT();
  const filled = { pattern: ".*\\S.*", title: t("한 글자 이상 적어 주세요.") };
  const crews = view.kind === "crews";
  const team = view.kind === "meets" ? view.crew : undefined;
  const [query, setQuery] = useState(first);
  const [items, setItems] = useState<(Crew | Meet)[]>([]);
  const [more, setMore] = useState(false);
  const [creating, setCreating] = useState(false);
  const [earliest, setEarliest] = useState("");
  const [formError, setFormError] = useState<Notice>();
  const [loadError, setLoadError] = useState<Notice>();
  const { busy, perform } = useTask(say, true);
  const heading = useRef<HTMLHeadingElement>(null);
  const loaded = useRef<number>(undefined);

  /** 조건을 바꾸면 이전 목록을 비우고, 같은 조건을 새로 고칠 때는 실패해도 보던 목록을 남긴다. */
  async function load(next: Query) {
    const keep = items.length > 0 && next.region === query.region && next.joined === query.joined && next.offset === query.offset;
    loaded.current = version;
    setQuery(next);
    setLoadError(undefined);
    if (!keep) {
      setItems([]);
      setMore(false);
    }
    try {
      const { data } = await request<(Crew | Meet)[]>({ kind: view.kind, crew: team?.id, ...next });
      setItems(data.slice(0, 20));
      setMore(data.length > 20);
    } catch (e) {
      const notice = failure(e);
      if (keep) outdated(notice);
      else if (notice.login) onLogin();
      else setLoadError(notice);
    }
  }

  useEffect(() => {
    const started = loaded.current !== undefined;
    if (loaded.current === version || (started && paused)) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      void perform(() => load(query), say, true);
      if (moved && !started) restoreFocus(heading);
    });
    return () => { active = false; };
    // 종류와 크루가 바뀌면 상위에서 새로 마운트하고, 프로필에서 바뀐 내용은 version으로 알린다.
    // 대화상자가 열려 있으면 닫힌 뒤에, 다른 작업 중이라 건너뛰었으면 busy가 풀릴 때 다시 실행된다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, paused, busy]);

  function toggleForm(next: boolean) {
    setEarliest(kstInput());
    setFormError(undefined);
    setCreating(next);
  }

  function create(form: HTMLFormElement) {
    const values = Object.fromEntries(new FormData(form));
    void perform(async () => {
      await request(crews ? { kind: "createCrew", ...values } : {
        kind: "createMeet", ...values, crew: team?.id,
        starts: new Date(values.starts + "+09:00").toISOString(),
        km: Number(values.km), capacity: Number(values.capacity),
      });
      setCreating(false);
      say({ text: crews ? t("크루를 만들었어요. 크루 모임에서 첫 러닝을 모집해 보세요.") : t("모집을 시작했어요. 내 일정에서도 확인할 수 있어요.") });
      await load({ ...first, region: String(values.region), joined: true });
      restoreFocus(heading);
    }, setFormError);
  }

  function act(action: object, message: string, confirmText?: string) {
    if (busy || (confirmText && !confirm(confirmText))) return;
    void perform(async () => {
      try { await request(action); }
      catch (e) {
        // 그사이 마감되거나 사라진 모임일 수 있으므로 목록도 최신으로 맞춘다
        if (!failure(e).login) await load(query);
        throw e;
      }
      say({ text: message });
      await load({ ...query, offset: items.length === 1 ? Math.max(0, query.offset - 20) : query.offset });
      restoreFocus(heading);
    });
  }

  function page(offset: number) {
    void perform(async () => {
      await load({ ...query, offset });
      heading.current?.focus();
    });
  }

  return <>
    {team && <button className="social-link back-crews" onClick={() => change({ kind: "crews" })}><Icon name="back" size={18} />{t("지역 크루로 돌아가기")}</button>}
    <section className="feed-banner">
      <div><h2 ref={heading} tabIndex={-1}>{team ? team.title : crews ? t("우리 동네 러닝 크루") : t("함께 달리기")}</h2>
        <p>{team ? t("크루 멤버끼리 달릴 약속을 잡아요.") : crews ? t("자주 달리는 지역에서 러닝 친구를 찾아요.") : t("공개 모임과 가입한 크루의 일정을 모아 봐요.")}</p>
      </div>
      <button className="btn" aria-expanded={creating} onClick={() => toggleForm(!creating)}>{creating ? t("닫기") : crews ? t("크루 만들기") : t("모집하기")}</button>
    </section>
    {creating && <form className="hub-card social-form" aria-labelledby="group-form" onSubmit={e => {
      e.preventDefault();
      create(e.currentTarget);
    }}>
      <h3 id="group-form">{crews ? t("새 크루") : team ? t("크루 전용 모집") : t("공개 모집")}</h3>
      <label>{crews ? t("크루 이름") : t("모임 이름")}<input name="title" required {...filled} maxLength={crews ? 30 : 40} placeholder={crews ? t("예) 광안리 아침 러너스") : t("예) 퇴근 후 천천히 5km")} /></label>
      <label>{t("지역")}<select aria-label={t("지역")} name="region" required defaultValue={team?.region || query.region}><option value="">{t("지역 선택")}</option><RegionOptions /></select></label>
      {crews ? <label>{t("크루 소개 (선택)")}<textarea name="intro" rows={3} maxLength={150} placeholder={t("주로 달리는 곳, 시간, 페이스를 소개해 주세요.")} /></label> : <>
        <label>{t("출발 일시 (한국 시간)")}<input name="starts" type="datetime-local" min={earliest} required /></label>
        <label>{t("만나는 곳")}<input name="place" maxLength={60} required {...filled} placeholder={t("예) 광안리 해수욕장 만남의 광장")} /></label>
        <div className="social-pair">
          <label>{t("거리 (km)")}<input name="km" type="number" inputMode="decimal" min="0.1" max="200" step="0.1" required defaultValue="5" /></label>
          <label>{t("주최자 포함 정원")}<input name="capacity" type="number" inputMode="numeric" min="2" max="50" required defaultValue="6" /></label>
        </div>
      </>}
      <small>{team ? t("크루 멤버에게만 보여요.") : t("로그인한 모든 러너(게스트 포함)에게 보여요.")} {crews ? t("멤버 명단은 가입한 러너만 볼 수 있어요.") : t("참가자 명단은 참여한 러너만 볼 수 있어요.")} {t("연락처나 집 주소를 적지 마세요.")}</small>
      {guest && <small className="social-warn">{crews ? t("게스트가 만든 크루는 소속 모임, 멤버 명단과 함께 게스트 참여 6시간 뒤 지워져요.") : t("게스트가 만든 모임은 출발 전이라도 참가 명단과 함께 게스트 참여 6시간 뒤 지워져요.")}</small>}
      <InlineError notice={formError} />
      <button className="btn btn-primary" aria-disabled={busy}>{crews ? t("크루 개설") : t("모집 등록")}</button>
    </form>}
    <div className="social-tools">
      <select aria-label={t("지역 필터")} value={query.region} aria-disabled={busy} onChange={e => {
        const region = e.target.value;
        void perform(() => load({ ...query, region, offset: 0 }));
      }}><option value="">{t("전국")}</option><RegionOptions /></select>
      <div className="social-chips">
        <button aria-pressed={query.joined} aria-disabled={busy} onClick={() => perform(() => load({ ...query, joined: !query.joined, offset: 0 }))}>{crews ? t("내 크루") : t("내 일정")}</button>
      </div>
      <button className="icon-btn" aria-label={t("새로고침")} aria-disabled={busy} onClick={() => perform(() => load(query))}><Icon name="refresh" size={20} /></button>
    </div>
    {loadError && <LoadError notice={loadError} retry={() => {
      void perform(() => load(query));
      restoreFocus(heading);
    }} />}
    {busy && !items.length && <Skeleton label={crews ? t("크루를 불러오고 있어요") : t("모임을 불러오고 있어요")} />}
    {!items.length && !busy && !loadError && <section className="hub-card feed-empty">
      <Icon name={crews ? "duo" : "run"} size={40} />
      <h3>{query.joined ? crews ? t("가입한 크루가 없어요") : t("예정된 일정이 없어요") : crews ? query.region ? t("아직 이 지역에 크루가 없어요") : t("아직 만들어진 크루가 없어요") : t("예정된 러닝 모임이 없어요")}</h3>
      <p>{crews ? t("다른 지역을 보거나 첫 크루를 만들어 보세요.") : t("원하는 시간과 거리를 정해 함께 달릴 러너를 모집해 보세요.")}</p>
      <div className="social-actions">
        {(query.region || query.joined) && <button className="btn btn-secondary" onClick={() => {
          void perform(() => load(first));
          restoreFocus(heading);
        }}>{crews ? t("전체 크루 보기") : t("전체 모임 보기")}</button>}
        {!creating && <button className="btn btn-primary" onClick={() => {
          toggleForm(true);
          heading.current?.focus();
        }}>{crews ? t("새 크루 열기") : t("새 모임 열기")}</button>}
      </div>
    </section>}
    {items.map(item => {
      const meet = "starts" in item ? item : undefined;
      const intro = "intro" in item ? item.intro : "";
      const left = meet ? Math.max(0, meet.capacity - meet.members) : 0;
      const full = !!meet && !left;
      const status = item.mine ? meet ? t("내가 주최") : t("크루장") : item.joined ? meet ? t("참여 중") : t("가입 중") : full ? t("마감") : meet ? t("모집 중") : "";
      const count = meet ? t("참가자 {members}/{capacity}명", { members: item.members, capacity: meet.capacity }) : t("멤버 {members}명", { members: item.members });
      const title = view.kind + "-" + item.id;
      return <article key={item.id} className="hub-card social-card" aria-labelledby={title}>
        <div className="social-row">
          <span className="social-badge">{t(item.region)} · {meet ? meet.club ? `${t("크루 전용")} · ${meet.club}` : t("공개 모임") : t("러닝 크루")}</span>
          {status && <span className={"badge" + (item.joined ? " badge-ok" : full ? " badge-warn" : "")}>{status}</span>}
        </div>
        <h3 id={title}>{item.title}</h3>
        {meet && <MeetInfo meet={meet} />}
        {intro && <p>{intro}</p>}
        <div className="social-row social-people">
          <button className="social-link" aria-haspopup="dialog" onClick={() => open({ kind: "profile", runner: item.runner })}>
            <span className="feed-avatar small" aria-hidden="true">{initial(item.nickname)}</span><span>{meet ? t("주최") : t("크루장")} · {item.nickname}</span></button>
          <div className="social-count">
            {item.joined ? <button className="social-link" aria-haspopup="dialog" onClick={() => open({ kind: "people", group: meet ? "meet" : "crew", id: item.id })}>
              {count}<Icon name="chevronRight" size={16} />
            </button> : <span>{count}</span>}
            {meet && <small className={full ? "social-warn" : undefined}>{full ? t("정원이 찼어요") : t("{left}자리 남았어요", { left })}</small>}
          </div>
        </div>
        <div className="social-actions">
          {!meet && item.joined && <button className="btn btn-primary" onClick={() => change({ kind: "meets", crew: item as Crew })}>{t("크루 모임")}</button>}
          {item.mine ? <button className="btn btn-danger" aria-disabled={busy} onClick={() => act(
            { kind: meet ? "cancelMeet" : "disband", id: item.id }, meet ? t("모임을 취소했어요.") : t("크루를 해산했어요."),
            meet ? t("모임을 취소하고 참가 명단을 삭제할까요?") : t("크루와 소속 모임, 참가 명단을 모두 삭제할까요?")
          )}>{meet ? t("모임 취소") : t("크루 해산")}</button> :
          <button className={item.joined ? "btn btn-secondary" : "btn btn-primary"} disabled={full && !item.joined} aria-disabled={busy || undefined} onClick={() => act(
            { kind: meet ? "attend" : "membership", id: item.id, on: !item.joined },
            item.joined ? meet ? t("참여를 취소했어요.") : t("크루를 탈퇴했어요.") : meet ? t("참여했어요. 내 일정에서 확인하세요.") : t("가입했어요. 크루 모임을 확인해 보세요."),
            !meet && item.joined ? t("크루를 탈퇴하면 앞으로 열릴 크루 모임 참여도 취소돼요. 탈퇴할까요?") : undefined
          )}>{item.joined ? meet ? t("참여 취소") : t("크루 탈퇴") : meet ? full ? t("모집 마감") : t("참여하기") : t("가입하기")}</button>}
        </div>
      </article>;
    })}
    {(query.offset > 0 || more) && <nav className="social-actions" aria-label={t("목록 넘기기")}>
      {query.offset > 0 && <button className="btn btn-secondary" aria-disabled={busy} onClick={() => page(query.offset - 20)}>{t("이전 목록")}</button>}
      {more && <button className="btn btn-secondary" aria-disabled={busy} onClick={() => page(query.offset + 20)}>{t("다음 목록")}</button>}
    </nav>}
  </>;
}
