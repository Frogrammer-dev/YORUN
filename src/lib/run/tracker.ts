// 달리기 중 코스 안내·기록 (순수 함수, 브라우저 API 없음 → 단위 시험 가능)
// GPS 기록은 기기 안에서만 다루며 서버로 보내지 않는다.

import { pointSegDist } from "@/lib/route/graph";
import { rdpIndices } from "@/lib/art/rdp";
import { haversineMeters } from "@/lib/gpx/metrics";
import { tr } from "@/lib/i18n/client";

const R = 6_371_000;
const RAD = Math.PI / 180;

export type TurnDir = "left" | "right" | "uturn";
export interface Turn {
  atMeters: number;
  dir: TurnDir;
  angle: number;
}

export const TURN_LABEL: Record<TurnDir, string> = { left: "좌회전", right: "우회전", uturn: "되돌아가기" };
const TURN_PHRASE: Record<TurnDir, string> = { left: "좌회전이에요", right: "우회전이에요", uturn: "돌아서 주세요" };
/** 음성·낭독 안내에 끼워 넣는 방향 */
export const turnPhrase = (dir: TurnDir) => tr(TURN_PHRASE[dir]);

/** 이보다 멀면 코스를 벗어난 것으로 본다 */
export const ON_COURSE_M = 40;
/** 지나간 구간을 세는 칸 크기 */
const PASS_M = 10;

/** 코스 위 진행 추적: 진행 거리·이탈 거리·다음 방향 안내 */
export class RouteTracker {
  readonly total: number;
  readonly turns: Turn[];
  private xs: number[];
  private ys: number[];
  private cum: number[];
  private lat0: number;
  private lon0: number;
  private cos0: number;
  private seg = 0;
  private progress = 0;
  /** 실제로 지나간 코스 (10m 칸마다) */
  private passed: Uint8Array;
  private passedCount = 0;
  private cursor = { segment: 0, point: 0 };
  /** 직전 기록 지점과 그때의 코스 위 위치 (코스 밖이면 null) */
  private lastPoint: { x: number; y: number; along: number | null } | null = null;
  private heading: 1 | -1 = 1;

  constructor(route: [number, number][]) {
    this.lat0 = route[0][0];
    this.lon0 = route[0][1];
    this.cos0 = Math.cos(this.lat0 * RAD);
    this.xs = [];
    this.ys = [];
    this.cum = [0];
    for (const [lat, lon] of route) {
      const [x, y] = this.proj(lat, lon);
      this.xs.push(x);
      this.ys.push(y);
    }
    for (let i = 1; i < route.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(this.xs[i] - this.xs[i - 1], this.ys[i] - this.ys[i - 1]));
    this.total = this.cum[this.cum.length - 1];
    this.turns = detectTurns(this.xs, this.ys, this.cum);
    this.passed = new Uint8Array(Math.max(1, Math.ceil(this.total / PASS_M)));
  }

  private proj(lat: number, lon: number): [number, number] {
    return [R * this.cos0 * (lon - this.lon0) * RAD, R * (lat - this.lat0) * RAD];
  }

  private nearestIn(x: number, y: number, from: number, to: number) {
    let best = { d: Infinity, seg: from, along: 0 };
    for (let i = Math.max(0, from); i < Math.min(this.xs.length - 1, to); i++) {
      const ax = this.xs[i], ay = this.ys[i], bx = this.xs[i + 1], by = this.ys[i + 1];
      const d = pointSegDist(x, y, ax, ay, bx, by);
      if (d < best.d) {
        const l2 = (bx - ax) ** 2 + (by - ay) ** 2;
        const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2)) : 0;
        best = { d, seg: i, along: this.cum[i] + t * Math.sqrt(l2) };
      }
    }
    return best;
  }

  /**
   * 현재 위치 반영. 왕복·교차 구간에서 뒤로 튀지 않도록 직전 위치 주변 구간을 먼저 찾고,
   * 그 안에서 멀면(코스 이탈 후 복귀) 전체에서 다시 찾는다.
   */
  update(lat: number, lon: number) {
    const [x, y] = this.proj(lat, lon);
    let best = this.nearestIn(x, y, this.seg - 3, this.seg + 80);
    if (best.d > 60) {
      const global = this.nearestIn(x, y, 0, this.xs.length);
      if (global.d < best.d - 20) best = global;
    }
    if (best.d <= 60) {
      this.seg = best.seg;
      // 작은 GPS 흔들림으로 진행이 줄지 않게 단조 증가 (크게 되돌아간 경우만 반영)
      if (best.along > this.progress || this.progress - best.along > 150) this.progress = best.along;
    }
    const next = this.turns.find((t) => t.atMeters > this.progress + 5) ?? null;
    return {
      offRouteMeters: best.d,
      progressMeters: this.progress,
      remainingMeters: Math.max(0, this.total - this.progress),
      nextTurn: next ? { ...next, inMeters: next.atMeters - this.progress } : null,
      nearEnd: this.total - this.progress < 40 && Math.hypot(x - this.xs[this.xs.length - 1], y - this.ys[this.ys.length - 1]) < 50,
    };
  }

  /**
   * 기록을 따라가며 코스를 실제로 지나간 비율(0~100)을 구한다. 새로 더해진 지점만 처리하므로 위치가 올 때마다 불러도 된다.
   * 코스 중간에서 시작하거나 다른 구간으로 건너뛰면, 지나지 않은 구간은 세지 않는다.
   */
  coverage(segments: Array<Array<{ lat: number; lon: number }>>): number {
    for (; this.cursor.segment < segments.length; this.cursor = { segment: this.cursor.segment + 1, point: 0 }) {
      const points = segments[this.cursor.segment];
      if (this.cursor.point === 0) this.lastPoint = null;
      for (; this.cursor.point < points.length; this.cursor.point++) this.pass(points[this.cursor.point]);
      if (this.cursor.segment === segments.length - 1) break;
    }
    const left = this.total - this.passedCount * PASS_M;
    // 출발·도착점과 모퉁이에서 생기는 작은 틈은 완주로 본다
    return left <= Math.min(50, this.total * 0.03) ? 100 : Math.min(99, Math.round((this.passedCount * PASS_M * 100) / this.total));
  }

  private pass({ lat, lon }: { lat: number; lon: number }) {
    const [x, y] = this.proj(lat, lon);
    const last = this.lastPoint;
    const moved = last ? Math.hypot(x - last.x, y - last.y) : 0;
    let along: number | null = null, joined = false;
    if (last && last.along !== null) {
      // 왕복·교차 구간에서 다른 줄기로 튀지 않게, 방금 움직인 만큼 떨어진 곳부터 찾는다
      const reach = moved * 2 + PASS_M * 2;
      const near = this.nearestAlong(x, y, last.along, reach);
      if (near.d <= ON_COURSE_M) {
        along = near.along;
        if (Math.abs(along - last.along) > 1) this.heading = along > last.along ? 1 : -1;
        joined = true;
      }
    }
    if (along === null) {
      const any = this.nearestIn(x, y, 0, this.xs.length);
      if (any.d <= ON_COURSE_M) along = any.along;
    }
    if (along !== null) {
      const from = joined ? Math.min(last!.along!, along) : along, to = joined ? Math.max(last!.along!, along) : along;
      for (let i = Math.floor(from / PASS_M); i <= Math.min(this.passed.length - 1, Math.floor(to / PASS_M)); i++) {
        if (!this.passed[i]) this.passedCount++;
        this.passed[i] = 1;
      }
    }
    this.lastPoint = { x, y, along };
  }

  /** 직전 위치 앞뒤에서 가장 가까운 곳. 왕복 코스의 반환점처럼 둘이 겹치면 가던 방향을 고른다 */
  private nearestAlong(x: number, y: number, last: number, reach: number) {
    const from = last - reach, to = last + reach;
    let best = { d: Infinity, cost: Infinity, along: 0 };
    for (let i = 0; i < this.xs.length - 1; i++) {
      const length = this.cum[i + 1] - this.cum[i];
      if (this.cum[i + 1] < from || this.cum[i] > to || !length) continue;
      const dx = this.xs[i + 1] - this.xs[i], dy = this.ys[i + 1] - this.ys[i];
      const t = ((x - this.xs[i]) * dx + (y - this.ys[i]) * dy) / (length * length);
      const k = Math.max(0, (from - this.cum[i]) / length, Math.min(1, (to - this.cum[i]) / length, t));
      const d = Math.hypot(x - this.xs[i] - k * dx, y - this.ys[i] - k * dy);
      const along = this.cum[i] + k * length;
      const cost = d + ((along - last) * this.heading < -1 ? 5 : 0);
      if (cost < best.cost) best = { d, cost, along };
    }
    return best;
  }

  /** 출발점 방향 (북쪽 0°, 시계 방향) */
  bearingToStart(lat: number, lon: number) {
    const [x, y] = this.proj(lat, lon);
    return (Math.atan2(-x, -y) * 180) / Math.PI;
  }

  distanceToStart(lat: number, lon: number) {
    return haversineMeters({ lat, lon }, { lat: this.lat0, lon: this.lon0 });
  }

  voiceWaypoints() {
    return this.turns.flatMap((turn, i) => {
      const direction = turnPhrase(turn.dir);
      const previous = this.turns[i - 1]?.atMeters ?? 0;
      const offsets = turn.atMeters - previous >= 120 ? [100, 0] : [0];
      return offsets.map(offset => {
        const at = turn.atMeters - offset;
        const end = Math.max(1, this.cum.findIndex(meters => meters >= at));
        const start = end - 1;
        const fraction = (at - this.cum[start]) / (this.cum[end] - this.cum[start] || 1);
        const x = this.xs[start] + fraction * (this.xs[end] - this.xs[start]);
        const y = this.ys[start] + fraction * (this.ys[end] - this.ys[start]);
        return { lat: this.lat0 + y / (R * RAD), lon: this.lon0 + x / (R * RAD * this.cos0),
          radius: offset ? 12 : 20, label: offset ? tr("약 100미터 후 {direction}.", { direction }) : tr("잠시 후 {direction}.", { direction }) };
      });
    });
  }
}

/** 코스에서 40° 이상 꺾이는 지점을 방향 안내로 만든다 (y = 북쪽, 반시계 = 좌회전). */
export function detectTurns(xs: number[], ys: number[], cum: number[]): Turn[] {
  const pts = xs.map((x, i) => [x, ys[i]] as const);
  const keep = rdpIndices(pts, 8);
  const raw: Turn[] = [];
  for (let k = 1; k < keep.length - 1; k++) {
    const a = keep[k - 1], b = keep[k], c = keep[k + 1];
    const h1 = Math.atan2(ys[b] - ys[a], xs[b] - xs[a]);
    const h2 = Math.atan2(ys[c] - ys[b], xs[c] - xs[b]);
    let ang = ((h2 - h1) * 180) / Math.PI;
    while (ang > 180) ang -= 360;
    while (ang < -180) ang += 360;
    if (Math.abs(ang) < 40) continue;
    raw.push({ atMeters: cum[b], dir: Math.abs(ang) > 150 ? "uturn" : ang > 0 ? "left" : "right", angle: Math.round(ang) });
  }
  const merged: Turn[] = [];
  for (const t of raw) {
    const last = merged[merged.length - 1];
    if (last && t.atMeters - last.atMeters < 20) {
      if (Math.abs(t.angle) > Math.abs(last.angle)) merged[merged.length - 1] = t;
    } else merged.push(t);
  }
  return merged;
}

// ───────────────────────── 기록 ─────────────────────────

export interface Fix {
  lat: number;
  lon: number;
  accuracy: number;
  time: number;
}

export interface RunRecord {
  /** 일시정지마다 새 구간. 구간 사이는 연결하지 않는다. */
  segments: Array<Array<{ lat: number; lon: number; time: number }>>;
  distanceMeters: number;
  activeMs: number;
  /** 진행 중이면 마지막 재개 시각 */
  resumedAt: number | null;
  startedAt: number | null;
  lastValidAt?: number;
}

export const emptyRecord = (): RunRecord => ({ segments: [], distanceMeters: 0, activeMs: 0, resumedAt: null, startedAt: null });

export const MAX_ACCURACY_M = 35;
/** 사람이 달릴 수 없는 순간 이동은 GPS 튐으로 보고 버린다 (≈ 1km 2분) */
export const MAX_SPEED_MS = 8.5;
export const GPS_GAP_MS = 60_000;

export function startOrResume(r: RunRecord, now: number): RunRecord {
  if (r.resumedAt !== null) return r;
  return { ...r, segments: [...r.segments, []], resumedAt: now, startedAt: r.startedAt ?? now, lastValidAt: undefined };
}

export function pause(r: RunRecord, now: number): RunRecord {
  if (r.resumedAt === null) return r;
  return { ...r, activeMs: r.activeMs + (now - r.resumedAt), resumedAt: null };
}

export function elapsedMs(r: RunRecord, now: number) {
  return r.activeMs + (r.resumedAt !== null ? now - r.resumedAt : 0);
}

/** 위치 하나를 기록에 반영. 반환: 갱신된 기록과 채택 여부 */
export function addFix(r: RunRecord, f: Fix): { record: RunRecord; accepted: boolean; reason?: "paused" | "accuracy" | "jump" | "still" } {
  if (r.resumedAt === null) return { record: r, accepted: false, reason: "paused" };
  if (!(f.accuracy >= 0 && f.accuracy <= MAX_ACCURACY_M && Math.abs(f.lat) <= 90 && Math.abs(f.lon) <= 180 && Number.isFinite(f.time))) return { record: r, accepted: false, reason: "accuracy" };
  if (f.time < r.resumedAt) return { record: r, accepted: false, reason: "jump" };
  const seg = r.segments[r.segments.length - 1];
  const last = seg[seg.length - 1];
  let add = 0;
  if (last) {
    const previousTime = r.lastValidAt ?? last.time;
    const interval = f.time - previousTime;
    if (interval <= 0) return { record: r, accepted: false, reason: "jump" };
    if (interval > GPS_GAP_MS) {
      const point = { lat: f.lat, lon: f.lon, time: f.time };
      return { accepted: true, record: { ...r, segments: [...r.segments, [point]],
        activeMs: r.activeMs + previousTime - r.resumedAt, resumedAt: f.time, lastValidAt: f.time } };
    }
    add = haversineMeters({ lat: last.lat, lon: last.lon }, { lat: f.lat, lon: f.lon });
    const dt = (f.time - last.time) / 1000;
    if (dt > 0 && add / dt > MAX_SPEED_MS) return { record: r, accepted: false, reason: "jump" };
    // 이 이동 앞에 마지막 수신 지점을 끼워 넣는 경우, 그 지점 기준 속도도 대결 검증과 맞춘다
    if (f.time - last.time > GPS_GAP_MS && previousTime > last.time && add / (interval / 1000) > MAX_SPEED_MS) return { record: r, accepted: false, reason: "jump" };
    if (add < 3) {
      // Keep evidence of a live stationary GPS fix without adding movement or rewards.
      const segments = f.time - last.time >= GPS_GAP_MS / 2
        ? [...r.segments.slice(0,-1), [...seg, ...(f.time-last.time>GPS_GAP_MS ? [{lat:last.lat,lon:last.lon,time:previousTime}] : []), {lat:last.lat,lon:last.lon,time:f.time}]]
        : r.segments;
      return { record: { ...r, segments, lastValidAt:f.time }, accepted:false, reason:"still" };
    }
  }
  const observed = last && f.time-last.time>GPS_GAP_MS && r.lastValidAt && r.lastValidAt>last.time
    ? [...seg,{lat:last.lat,lon:last.lon,time:r.lastValidAt}] : seg;
  const segments = r.segments.slice(0, -1).concat([[...observed, { lat: f.lat, lon: f.lon, time: f.time }]]);
  return { record: { ...r, segments, distanceMeters: r.distanceMeters + add, lastValidAt: f.time }, accepted: true };
}

export function formatDuration(ms: number) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

/** 음성 안내용 시간 ("1시간 2분 5초") */
export function spokenDuration(ms: number) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return [h && tr("{h}시간", { h }), m && tr("{m}분", { m }), (sec || !(h || m)) && tr("{sec}초", { sec })].filter(Boolean).join(" ");
}

/** 페이스 (분:초 /km) */
export function formatPace(ms: number, meters: number) {
  if (meters < 50) return "-'--\"";
  const secPerKm = ms / 1000 / (meters / 1000);
  if (!Number.isFinite(secPerKm) || secPerKm > 3600) return "-'--\"";
  return `${Math.floor(secPerKm / 60)}'${String(Math.round(secPerKm % 60)).padStart(2, "0")}"`;
}

// ───────────────────────── GPX 내보내기 ─────────────────────────

const esc = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);

export function toGpx(name: string, segments: Array<Array<{ lat: number; lon: number; time?: number }>>): string {
  const segXml = segments
    .filter((s) => s.length)
    .map(
      (s) =>
        `<trkseg>${s.map((p) => `<trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}">${p.time ? `<time>${new Date(p.time).toISOString()}</time>` : ""}</trkpt>`).join("")}</trkseg>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Yorun" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${esc(name)}</name>${segXml}</trk></gpx>\n`;
}
