import type { FeedShape } from "@/lib/art/feedShape";
import { localeTag, tr } from "@/lib/i18n/client";

export const regions = ["서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종", "경기", "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주"] as const;
export type Runner = { runner: string; nickname: string; region: string };
export type Profile = Runner & { bio: string; mine: boolean; followed: boolean; followers: number; following: number; posts: number; meters: number };
type Group = Runner & { id: number; title: string; members: number; mine: boolean; joined: boolean };
export type Crew = Group & { intro: string };
export type Meet = Group & { starts: string; km: number; capacity: number; place: string; crew: number | null; club: string | null };
export type Stats = { meters: number; seconds: number; drawing: boolean };
export type Reply = { runner: string; id: number; nickname: string; mine: boolean; body: string };
export type Post = Reply & Stats & { created: string; cheers: number; liked: boolean; comments: number; shape?: FeedShape | null };

/** 별명을 정하지 않은 러너에게 DB가 붙인 이름(0012_community.sql)만 화면 언어로 바꾼다. 직접 지은 별명은 그대로 둔다 */
const localName = (key: string, value: unknown) => {
  const id = key === "nickname" && typeof value === "string" && /^러너 ([0-9A-F]{6})$/.exec(value)?.[1];
  return id ? tr("러너 {id}", { id }) : value;
};

export async function request<T>(action: object) {
  const res = await fetch("/api/community", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action),
  });
  if (res.status === 401) throw new Error("login");
  const json = JSON.parse(await res.text(), localName);
  if (!res.ok) throw new Error(tr(json.message || "다시 시도해 주세요."));
  return json as { data: T; preview: boolean };
}

/** 화면에 띄울 안내. login이면 로그인 링크를 함께 보여 준다. */
export type Notice = { text: string; bad?: boolean; login?: boolean };

export function failure(e: unknown): Notice {
  if (e instanceof Error && e.message === "login") return { bad: true, login: true, text: tr("로그인이 필요해요.") };
  // fetch 실패(TypeError)와 JSON이 아닌 응답(SyntaxError)은 원문 대신 연결 안내를 보여 준다
  return { bad: true, text: e instanceof Error && e.name === "Error" ? e.message : tr("연결을 확인하고 다시 시도해 주세요.") };
}

export const initial = (nickname: string) => Array.from(nickname.trim())[0] ?? "";

/** 게시 시각: 일주일 안이면 "3시간 전", 그 뒤로는 날짜 */
export function ago(value: string, now = Date.now()) {
  const minutes = Math.floor((now - Date.parse(value)) / 60000);
  if (minutes < 1) return tr("방금");
  if (minutes < 60) return tr("{n}분 전", { n: minutes });
  if (minutes < 1440) return tr("{n}시간 전", { n: Math.floor(minutes / 60) });
  if (minutes < 10080) return tr("{n}일 전", { n: Math.floor(minutes / 1440) });
  return new Date(value).toLocaleDateString(localeTag(), { year: "numeric", month: "long", day: "numeric" });
}

const KST = 9 * 3600000;
const kst = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(localeTag(), { timeZone: "Asia/Seoul", ...options });

/** 모임 출발 일시를 한국 시간으로 나눠 적는다. 날짜 차이도 한국 날짜 기준이다. */
export function meetTime(starts: string, now = Date.now()) {
  const at = new Date(starts);
  const local = new Date(at.getTime() + KST);
  const days = Math.floor(local.getTime() / 86400000) - Math.floor((now + KST) / 86400000);
  return {
    month: kst({ month: "long" }).format(at), day: local.getUTCDate(), weekday: kst({ weekday: "long" }).format(at), time: kst({ hour: "numeric", minute: "2-digit" }).format(at),
    left: days <= 0 ? tr("오늘") : days === 1 ? tr("내일") : tr("{n}일 뒤", { n: days }),
  };
}

/** datetime-local 입력의 최솟값 (한국 시간) */
export const kstInput = (now = Date.now()) => new Date(now + KST).toISOString().slice(0, 16);
