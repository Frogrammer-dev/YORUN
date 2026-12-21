export const regions = ["서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종", "경기", "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주"] as const;
export type Runner = { runner: string; nickname: string; region: string };
export type Profile = Runner & { bio: string; mine: boolean; followed: boolean; followers: number; following: number; posts: number; meters: number };
type Group = Runner & { id: number; title: string; members: number; mine: boolean; joined: boolean };
export type Crew = Group & { intro: string };
export type Meet = Group & { starts: string; km: number; capacity: number; place: string; crew: number | null; club: string | null };

export async function request<T>(action: object) {
  const res = await fetch("/api/community", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action),
  });
  if (res.status === 401) throw new Error("login");
  const json = await res.json();
  if (!res.ok) throw new Error(json.message || "다시 시도해 주세요.");
  return json as { data: T; preview: boolean };
}
