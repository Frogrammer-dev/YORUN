// 다른 화면에서 만든 작품을 /room으로 넘긴다. 연결이 끊기거나 앱이 꺼져도 잃지 않게, 작품방이 받을 때까지 기기에 남긴다.
// 위치를 뺀 작품 모양만 담는다 (원래 위경도·시각은 작품에 없다).
import type { ArtworkView } from "@/lib/contracts/types";

const KEY = "runcanvas.pendingArt";
/** 저장소를 쓸 수 없을 때도 같은 탭 안에서는 넘어가게 한다 */
let memory: ArtworkView[] = [];

function stored(): ArtworkView[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? (v as ArtworkView[]) : [];
  } catch {
    return [];
  }
}
function store(list: ArtworkView[]): boolean {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
    else localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

/** 반환: 기기에 남겼는가. false면 원본 기록을 지우면 안 된다 */
export function addPendingArtwork(v: ArtworkView): boolean {
  memory = [...memory.filter((a) => a.id !== v.id), v];
  return store([...stored().filter((a) => a.id !== v.id), v]);
}

export function pendingArtworks(): ArtworkView[] {
  const saved = stored();
  return [...saved, ...memory.filter((a) => !saved.some((s) => s.id === a.id))];
}

/** 작품방에 저장된 뒤에만 부른다 */
export function settlePendingArtwork(id: string) {
  memory = memory.filter((a) => a.id !== id);
  store(stored().filter((a) => a.id !== id));
}
