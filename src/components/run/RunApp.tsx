"use client";
// 달리기 (/run): 선택한 그림 코스를 GPS로 안내하고 기록한다. 기록은 이 기기 안에만 남는다.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type * as Leaflet from "leaflet";
import { useLeafletMap } from "@/components/map/useLeafletMap";
import { buildArtwork } from "@/lib/art/artwork";
import { attachRoadMap } from "@/lib/art/roadMap";
import { describeImportError } from "@/lib/gpx/errors";
import type { GpxTrack } from "@/lib/gpx/parser";
import { addPendingArtwork } from "@/lib/client/pending";
import { downloadBlob } from "@/lib/render/png";
import { Icon, PathThumb, latlngToXY, type IconName } from "@/components/Icon";
import { feedShape } from "@/lib/art/feedShape";
import { linkRunArtwork, awardRun, removeRunLog, saveRunLog, loadActiveRun, loadPlannedRoute, loadWallet, plannedRouteBadge, recoverRecord, saveActiveRun, type PlannedRoute } from "@/lib/run/storage";
import { capPhrase, offRoutePhrase, kmPhrase, pointsPhrase } from "@/lib/run/spoken";
import { selectVoice, selectedVoice, stopVoice, type RunVoice, loadVoicePref, primeVoice, saveVoicePref, speak, voiceSupported } from "@/lib/run/voice";
import { DAILY_POINT_CAP, POINTS_PER_CHECKPOINT, SHOW_POINTS, cappedPoints, collectedCount, emptyRewards, isMissed, placeCheckpoints, stepRewards, type RewardState } from "@/lib/run/rewards";
import {
  ON_COURSE_M,
  RouteTracker,
  TURN_LABEL,
  turnPhrase,
  addFix,
  elapsedMs,
  emptyRecord,
  formatDuration,
  spokenDuration,
  formatPace,
  pause,
  startOrResume,
  toGpx,
  type RunRecord,
} from "@/lib/run/tracker";

import { nativeRecorder, nativeRequest } from "@/lib/run/nativeRecorder";
import type { Fix } from "@/lib/run/tracker";
import { useLocale, useT } from "@/lib/i18n/I18n";
import { localeTag, tr } from "@/lib/i18n/client";

type Status = "ready" | "running" | "paused" | "finished";


export function RunApp() {
  const tl = useT();
  const locale = useLocale();
  const router = useRouter();
  const mapEl = useRef<HTMLDivElement>(null);
  // 회색 단순 지도: 분홍 코스가 햇빛 아래에서도 바로 보이게
  const { lm, basemapOk } = useLeafletMap(mapEl, { zoom: 16, basemap: "simple" });
  const [route, setRoute] = useState<PlannedRoute | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState<Status>("ready");
  const [record, setRecord] = useState<RunRecord>(emptyRecord);
  const recordRef = useRef(record);
  const [now, setNow] = useState(() => Date.now());
  const [pos, setPos] = useState<{ lat: number; lon: number; accuracy: number } | null>(null);
  const [gpsState, setGpsState] = useState<"waiting" | "ok" | "weak" | "denied" | "unsupported">("waiting");
  const [guide, setGuide] = useState<ReturnType<RouteTracker["update"]> | null>(null);
  const [offStreak, setOffStreak] = useState(0);
  const [follow, setFollow] = useState(true);
  const [resumeOffer, setResumeOffer] = useState<RunRecord | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const isWide = useMediaQuery("(min-width: 861px)");
  // 시작할 때마다 새 추적기: 시작 전 위치가 진행률에 섞이지 않게 한다.
  const [trackerKey, setTrackerKey] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 달리기를 새로 시작할 때(trackerKey 증가) 추적기를 새로 만든다
  const tracker = useMemo(() => (route ? new RouteTracker(route.latlngs) : null), [route, trackerKey]);
  const layers = useRef<{ me?: Leaflet.CircleMarker; acc?: Leaflet.Circle; track?: Leaflet.Polyline; casing?: Leaflet.Polyline; guide?: Leaflet.Polyline } | null>(null);
  const wakeLock = useRef<{ release: () => Promise<void> } | null>(null);
  const lastSave = useRef(0);
  // 포인트: 코스 달리기는 그림 구간 100m마다 놓인 객체, 자유 달리기는 달린 거리 100m마다
  const checkpoints = useMemo(() => (route ? placeCheckpoints(route.latlngs, route.moves) : []), [route]);
  const checkpointsRef = useRef(checkpoints);
  const [rewards, setRewards] = useState<RewardState>(() => emptyRewards(0));
  const rewardsRef = useRef(rewards);
  const resumeRewards = useRef<RewardState | null>(null);
  const [todayPoints, setTodayPoints] = useState(0);
  const [award, setAward] = useState<{ points: number; collected: number } | null>(null);
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);
  // 종료는 두 번 눌러야 한다 (주머니·손바닥에 닿아 끝나지 않게)
  const [endArmed, setEndArmed] = useState(false);
  // 앱이 꺼졌다 켜져 되살린 결과 화면의 그림 이름 (그사이 다른 코스를 골랐을 수 있다)
  const [finishedShape, setFinishedShape] = useState<string | null | undefined>(undefined);
  /** 끝낸 달리기가 코스를 지나간 비율 (코스 없이 달렸으면 null) */
  const [finishedProgress, setFinishedProgress] = useState<number | null>(null);
  const [voiceOn, setVoiceOn] = useState(loadVoicePref);
  const [runVoice, setRunVoice] = useState<RunVoice>(selectedVoice);
  const voiceRef = useRef(voiceOn);
  const nativeCursor = useRef(0);

  const setRec = useCallback((r: RunRecord) => {
    recordRef.current = r;
    setRecord(r);
  }, []);
  const setRew = useCallback((s: RewardState) => {
    rewardsRef.current = s;
    setRewards(s);
  }, []);
  useEffect(() => {
    checkpointsRef.current = checkpoints;
  }, [checkpoints]);

  // 코스·진행 중 기록 불러오기
  useEffect(() => {
    const r = loadPlannedRoute();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 브라우저 전용 값(저장소·위치·로그인 세션)은 서버 렌더와 어긋나지 않게 첫 화면 뒤 효과에서 읽는다
    setRoute(r);
    const active = loadActiveRun();
    if (active?.finished && active.record.segments.length) {
      // 종료 뒤 작품방에 걸기 전에 앱이 꺼졌다: 결과 화면을 그대로 되살린다
      setRec(active.record);
      if (active.rewards) setRew(active.rewards);
      setAward({ points: active.finished.points, collected: active.finished.collected });
      setFinishedShape(active.finished.shapeName);
      setFinishedProgress(active.finished.progress ?? null);
      setStatus("finished");
    } else if (active && active.record.segments.length && (active.routeId === (r?.id ?? null))) {
      if (nativeRecorder() && active.record.resumedAt !== null) {
        setRec(active.record);
        if (active.rewards) setRew(active.rewards);
        nativeCursor.current = active.record.segments.at(-1)?.at(-1)?.time ?? active.record.resumedAt - 1;
        setStatus("running");
      } else setResumeOffer(recoverRecord(active));
      resumeRewards.current = active.rewards ?? null;
    }
    setTodayPoints(loadWallet(Date.now()).dayPoints);
    setLoaded(true);
  }, [setRec, setRew]);

  useEffect(() => {
    voiceRef.current = voiceOn;
  }, [voiceOn]);
  useEffect(() => {
    if (!endArmed) return;
    const t = setTimeout(() => setEndArmed(false), 3000);
    return () => clearTimeout(t);
  }, [endArmed]);

  // 지도에 코스 그리기
  useEffect(() => {
    if (!lm) return;
    const { L, map } = lm;
    const g = L.layerGroup().addTo(map);
    const round = { lineCap: "round", lineJoin: "round" } as const;
    let guideLine: Leaflet.Polyline | undefined;
    // 출발점은 내 위치 점보다 위에 그린다 (출발 전 내 위치가 출발점을 덮지 않게)
    const startPane = map.getPane("start") ? "start" : (map.createPane("start").style.zIndex = "460", "start");
    if (route) {
      // 그림을 알아보는 것이 핵심이라 계획 코스를 또렷하게 그린다 (달린 선은 검정 계열로 구분)
      L.polyline(route.latlngs, { ...round, color: "#fff", weight: 10, opacity: 1, interactive: false }).addTo(g);
      L.polyline(route.latlngs, { ...round, color: "#0866C2", weight: 6, opacity: 1, interactive: false }).addTo(g);
      // 여러 획 그림의 이동 구간: 그림이 아니라 다음 획으로 가는 길이라 회색 점선
      for (const [a, b] of route.moves ?? []) {
        const mv = route.latlngs.slice(a, b + 1);
        L.polyline(mv, { ...round, color: "#fff", weight: 9, opacity: 0.9, interactive: false }).addTo(g);
        L.polyline(mv, { ...round, color: "#646B78", weight: 4, dashArray: "2 9", opacity: 1, interactive: false }).addTo(g);
      }
      guideLine = L.polyline(route.outlines ?? route.outline, { ...round, color: "#2B2F38", weight: 2.5, dashArray: "1 8", opacity: 0, interactive: false }).addTo(g);
      L.circleMarker(route.latlngs[0], { radius: 12, color: "#fff", weight: 3, fillColor: "#12B76A", fillOpacity: 1, pane: startPane }).bindTooltip(tr("출발·도착")).addTo(g);
      map.invalidateSize({ pan: false });
      map.fitBounds(L.latLngBounds(route.latlngs), { paddingTopLeft: [24, 80], paddingBottomRight: [68, 48], animate: false });
    }
    const casing = L.polyline([], { ...round, color: "#fff", weight: 9, opacity: 0.9, interactive: false }).addTo(g);
    const track = L.polyline([], { ...round, color: "#111318", weight: 5, opacity: 1, interactive: false }).addTo(g);
    layers.current = { track, casing, guide: guideLine };
    map.on("dragstart", () => setFollow(false));
    return () => {
      map.off("dragstart");
      g.remove();
    };
  }, [lm, route]);

  // 포인트 객체: 주울 것(주황) · 주운 것(초록, 작게) · 지나쳐 놓친 것·오늘 한도를 넘은 것(회색)
  const cpMarkers = useRef<Leaflet.CircleMarker[]>([]);
  useEffect(() => {
    if (!lm || !SHOW_POINTS) return;
    const g = lm.L.layerGroup().addTo(lm.map);
    cpMarkers.current = checkpoints.map((c, i) =>
      lm.L.circleMarker([c.lat, c.lon], { radius: 4, color: "#fff", weight: 1.5, fillColor: "#F59E0B", fillOpacity: 1 }).bindTooltip(tr("{n}m 지점 · {POINTS_PER_CHECKPOINT}P", { n: (i + 1) * POINTS_PER_CHECKPOINT, POINTS_PER_CHECKPOINT })).addTo(g),
    );
    return () => {
      g.remove();
      cpMarkers.current = [];
    };
  }, [lm, checkpoints]);
  const capReached = cappedPoints(collectedCount(rewards), todayPoints) >= DAILY_POINT_CAP - todayPoints;
  useEffect(() => {
    cpMarkers.current.forEach((m, i) => {
      const got = rewards.got[i];
      const grey = !got && (isMissed(rewards, i) || capReached);
      m.setStyle({ radius: got ? 2.5 : 4, fillColor: got ? "#12B76A" : grey ? "#9CA3AF" : "#F59E0B", fillOpacity: got ? 0.8 : 1 });
    });
  }, [rewards, capReached, checkpoints]);

  // 목표 그림 밑그림은 출발 전에만 보여 준다 (달리는 중에는 달린 선과 경쟁하지 않게)
  useEffect(() => {
    layers.current?.guide?.setStyle({ opacity: status === "ready" ? 0.5 : 0 });
  }, [status, lm, route]);

  const [nativeHealth, setNativeHealth] = useState("");
  const nativeBusy = useRef(false);
  const receiveFix = useCallback((fix: Fix) => {
        setPos(fix);
        setGpsState(fix.accuracy <= 35 ? "ok" : "weak");
        const before = recordRef.current;
        const res = addFix(before, fix);
        if (!res.accepted) {
          if (res.record !== before) setRec(res.record);
          return;
        }
        setRec(res.record);
        const seg = res.record.segments[res.record.segments.length - 1];
        if (seg.length === 1 && before.segments.length < res.record.segments.length) {
          setRew({ ...rewardsRef.current, last: fix, sinceMeters: 0, sinceTime: fix.time });
          return;
        }
        setRew(stepRewards(rewardsRef.current, checkpointsRef.current, fix, res.record.distanceMeters - before.distanceMeters, seg.length === 1).state);
  }, [setRec, setRew]);

  const syncNative = useCallback(async (id: number) => {
    const result = await nativeRequest("read", id, { after: nativeCursor.current });
    if (recordRef.current.startedAt !== id || recordRef.current.resumedAt === null) return;
    for (const point of result.points ?? []) {
      if (point.time <= nativeCursor.current) continue;
      receiveFix(point);
      nativeCursor.current = point.time;
    }
    const h = result.health;
    const state = result.error || (!result.service ? tr("위치 수집 중단") : h?.state !== "정상" ? h?.state : Date.now() - (h?.received ?? 0) > 60000 ? tr("GPS 수신 지연") : tr("GPS 정상"));
    setNativeHealth([state, tr("{count}점 저장", { count: h?.count ?? 0 }),
      tr("마지막 수신 {time}", { time: h?.received ? new Date(h.received).toLocaleTimeString(localeTag()) : tr("대기") }),
      tr("마지막 저장 {time}", { time: h?.saved ? new Date(h.saved).toLocaleTimeString(localeTag()) : tr("대기") })].join(" · "));
  }, [receiveFix]);
  useEffect(() => {
    const id = recordRef.current.startedAt;
    if (!nativeRecorder() || status !== "running" || id === null) return;
    let pending = false;
    const refresh = async () => {
      if (pending || nativeBusy.current) return;
      pending = true;
      try { await syncNative(id); } catch (error) { setNativeHealth(String(error)); }
      finally { pending = false; }
    };
    void refresh();
    const timer = setInterval(refresh, 4000);
    document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [status, syncNative]);

  // 위치 추적 (화면이 켜져 있는 동안. 웹 앱은 백그라운드 위치 기록이 제한된다)
  useEffect(() => {
    if (!("geolocation" in navigator)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 브라우저 전용 값(저장소·위치·로그인 세션)은 서버 렌더와 어긋나지 않게 첫 화면 뒤 효과에서 읽는다
      setGpsState("unsupported");
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const fix = { lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, time: p.timestamp || Date.now() };
        if (!nativeRecorder() || recordRef.current.resumedAt === null) receiveFix(fix);
      },
      (e) => setGpsState(e.code === e.PERMISSION_DENIED ? "denied" : "weak"),
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [receiveFix]);

  // 안내 갱신
  useEffect(() => {
    if (!pos || !tracker || status === "ready") return;
    const g = tracker.update(pos.lat, pos.lon);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 새 GPS 위치(외부 입력)가 올 때마다 추적기를 한 번 갱신한 결과다. 추적기는 상태를 가지므로 렌더 중 계산할 수 없다
    setGuide(g);
    if (status === "running") {
      setOffStreak((s) => {
        const n = g.offRouteMeters > ON_COURSE_M ? s + 1 : 0;
        if (n === 3) navigator.vibrate?.([200, 100, 200]);
        return n;
      });
    }
  }, [pos, tracker, status]);

  // 자유 달리기: 첫 위치를 받으면 지도를 내 위치로 옮긴다 (기본 지역에 머물지 않게)
  const centered = useRef(false);
  useEffect(() => {
    if (!lm || !pos || !loaded || route || centered.current) return;
    centered.current = true;
    if (status === "ready") lm.map.setView([pos.lat, pos.lon], 16, { animate: false });
  }, [lm, pos, loaded, route, status]);

  // 코스 진행률: 기록이 늘 때마다 새로 지나간 구간만 더한다 (이어 달리면 처음부터 다시 센다)
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 추적기는 상태를 가지므로 렌더 중 계산할 수 없다
    if (tracker && status !== "ready") setProgress(tracker.coverage(record.segments));
  }, [tracker, record, status]);

  // 달리는 중 뒤로 가기: 기록이 멈춘다는 것을 먼저 확인한다 (앱은 화면을 떠나도 계속 기록한다)
  const guarded = useRef(false);
  const running = useRef(false);
  useEffect(() => {
    running.current = status === "running" && !nativeRecorder();
    if (!running.current || guarded.current) return;
    window.history.pushState(null, "", window.location.href);
    guarded.current = true;
  }, [status]);
  useEffect(() => {
    const onBack = () => {
      if (!guarded.current) return;
      if (running.current && !confirm(tr("지금 나가면 달리기 기록이 멈춰요. 나갈까요?"))) {
        window.history.pushState(null, "", window.location.href);
        return;
      }
      guarded.current = false;
      window.history.back();
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, []);

  // 지도 표시 갱신
  useEffect(() => {
    if (!lm || !layers.current) return;
    const { L, map } = lm;
    if (pos) {
      const ll: [number, number] = [pos.lat, pos.lon];
      if (!layers.current.me) {
        layers.current.acc = L.circle(ll, { radius: pos.accuracy, color: "#1A73E8", weight: 0, fillOpacity: 0.1, interactive: false }).addTo(map);
        layers.current.me = L.circleMarker(ll, { radius: 8, color: "#fff", weight: 3, fillColor: "#1A73E8", fillOpacity: 1 }).addTo(map);
      } else {
        layers.current.me.setLatLng(ll);
        layers.current.acc?.setLatLng(ll).setRadius(pos.accuracy);
      }
      if (follow && status === "running") {
        // 모바일은 위쪽 방향 카드(약 100px)를 피해, 보이는 지도 한가운데에 내 위치가 오게 중심을 조금 위로 둔다
        const z = map.getZoom();
        map.panTo(isWide ? ll : map.unproject(map.project(ll, z).subtract(L.point(0, 50)), z), { animate: true });
      }
    }
    const lines = record.segments.map((s) => s.map((p) => [p.lat, p.lon] as [number, number]));
    layers.current.casing?.setLatLngs(lines);
    layers.current.track?.setLatLngs(lines);
  }, [lm, pos, record, follow, status, isWide]);

  // 시계 + 기기 보관 (5초마다)
  useEffect(() => {
    if (status !== "running") return;
    const save = () => {
      if (recordRef.current.resumedAt === null) return;
      lastSave.current = Date.now();
      saveActiveRun({ routeId: route?.id ?? null, record: recordRef.current, rewards: rewardsRef.current, savedAt: lastSave.current });
    };
    const saveWhenHidden = () => { if (document.visibilityState === "hidden") save(); };
    document.addEventListener("visibilitychange", saveWhenHidden);
    window.addEventListener("pagehide", save);
    const t = setInterval(() => {
      setNow(Date.now());
      if (Date.now() - lastSave.current > 5000) {
        save();
      }
    }, 1000);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", saveWhenHidden);
      window.removeEventListener("pagehide", save);
    };
  }, [status, route]);

  // 달리는 중 화면을 떠나면(뒤로가기 등) 5초 주기를 기다리지 않고 바로 저장한다
  const saveOnLeave = useRef<() => void>(() => undefined);
  useEffect(() => {
    saveOnLeave.current = () => {
      if (status === "running") saveActiveRun({ routeId: route?.id ?? null, record: recordRef.current, rewards: rewardsRef.current, savedAt: Date.now() });
    };
  }, [status, route]);
  useEffect(() => () => saveOnLeave.current(), []);

  // 화면 꺼짐 방지
  useEffect(() => {
    if (status !== "running") {
      void wakeLock.current?.release().catch(() => undefined);
      wakeLock.current = null;
      return;
    }
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    const req = () => void nav.wakeLock?.request("screen").then((l) => (wakeLock.current = l)).catch(() => undefined);
    req();
    // 다른 앱에 다녀오면 브라우저가 잠금을 풀어 버리므로, 화면이 다시 보일 때 다시 요청한다
    const onVis = () => document.visibilityState === "visible" && req();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [status]);

  async function start() {
    if (nativeBusy.current) return;
    const now = Date.now();
    const next = startOrResume(resumeOffer ?? recordRef.current, now);
    if (nativeRecorder()) {
      nativeBusy.current = true;
      try {
        await nativeRequest("begin", next.startedAt!, { since: now, turns: voiceRef.current ? tracker?.voiceWaypoints().map(turn => ({ ...turn, voice: runVoice })) ?? [] : [] });
        nativeCursor.current = now - 1;
        setMessage(null);
      } catch (error) { setMessage(String(error)); return; }
      finally { nativeBusy.current = false; }
    }
    primeVoice();
    if (status === "ready") {
      setProgress(0);
      setTrackerKey((k) => k + 1);
      setGuide(null);
      const saved = resumeOffer ? resumeRewards.current : null;
      setRew(saved && saved.got.length === checkpoints.length ? saved : emptyRewards(checkpoints.length));
      resumeRewards.current = null;
    }
    setRec(next);
    saveActiveRun({routeId: route?.id ?? null, record: next, rewards: rewardsRef.current, savedAt: now});
    setResumeOffer(null);
    setStatus("running");
    setFollow(true);
    setNow(Date.now());
  }
  async function stopNative() {
    const id = recordRef.current.startedAt;
    if (!nativeRecorder() || id === null) return true;
    if (nativeBusy.current) return false;
    nativeBusy.current = true;
    try { await nativeRequest("stop", id); await syncNative(id); return true; }
    catch (error) { setMessage(String(error)); return false; }
    finally { nativeBusy.current = false; }
  }
  async function doPause() {
    if (!await stopNative()) return;
    const r = pause(recordRef.current, Date.now());
    setRec(r);
    saveActiveRun({ routeId: route?.id ?? null, record: r, rewards: rewardsRef.current, savedAt: Date.now() });
    setStatus("paused");
  }
  async function finish() {
    if (!await stopNative()) return;
    const r = pause(recordRef.current, Date.now());
    setRec(r);
    const collected = collectedCount(rewardsRef.current);
    const { points, wallet } = awardRun(r.startedAt ?? Date.now(), collected, Date.now());
    setAward({ points, collected });
    if (r.startedAt !== null && r.distanceMeters > 0) saveRunLog({ id: r.startedAt, finishedAt: Date.now(), meters: r.distanceMeters, activeMs: r.activeMs, onCourse: !!route, shape: feedShape(r.segments) });
    setTodayPoints(wallet.dayPoints);
    const done = tracker ? tracker.coverage(r.segments) : null;
    setFinishedProgress(done);
    setMessage(null);
    // 작품방에 걸거나 버릴 때까지 기기에 남긴다 (결과 화면에서 앱이 꺼져도 기록을 잃지 않게)
    saveActiveRun({ routeId: route?.id ?? null, record: r, rewards: rewardsRef.current, savedAt: Date.now(), finished: { points, collected, shapeName: route?.shapeName ?? null, progress: done } });
    setFinishedShape(undefined);
    setStatus("finished");
  }
  /** 기록 버리기: 그림과 함께 통계에서도 뺀다 */
  function discard() {
    if (!confirm(tl("이 달리기의 그림과 거리·시간 기록을 모두 지울까요? 되돌릴 수 없어요."))) return;
    const id = (resumeOffer ?? recordRef.current).startedAt;
    if (id !== null) removeRunLog(id);
    reset();
  }
  /** 새로 달리기: 거리·시간 기록은 남기고, 걸지 않은 그림이 사라지는 것만 확인한다 */
  function runAgain() {
    if (!tooShort && !confirm(tl("아직 작품방에 걸지 않은 그림은 사라져요. 거리와 시간 기록은 남아요. 새로 달릴까요?"))) return;
    reset();
  }
  function reset() {
    saveActiveRun(null);
    setMessage(null);
    setRec(emptyRecord());
    setRew(emptyRewards(checkpoints.length));
    resumeRewards.current = null;
    setAward(null);
    setResumeOffer(null);
    setGuide(null);
    setFinishedShape(undefined);
    setFinishedProgress(null);
    setStatus("ready");
  }

  const shapeName = finishedShape !== undefined ? finishedShape : (route?.shapeName ?? null);
  function toggleVoice() {
    const on = !voiceOn;
    setVoiceOn(on);
    saveVoicePref(on);
    if (on) {
      primeVoice();
      speak(tl("음성 안내를 켰어요"));
    } else stopVoice();
  }

  function toArtworkRoom() {
    if (!navigator.onLine) {
      setMessage(tl("인터넷 연결이 끊겨 작품방을 열 수 없어요. 기록은 이 기기에 남아 있으니 연결된 뒤 다시 눌러 주세요."));
      return;
    }
    const segs = record.segments.filter((s) => s.length > 0);
    const track: GpxTrack = { index: 0, name: null, segments: segs.map((s) => s.map((p) => ({ lat: p.lat, lon: p.lon }))), pointCount: segs.reduce((a, s) => a + s.length, 0) };
    try {
      const d = new Date(record.startedAt ?? Date.now());
      const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const { view } = buildArtwork(track, { title: shapeName ? tl("{shapeName} 러닝", { shapeName: tl(shapeName) }) : tl("나의 러닝 그림"), recordedDate: date });
      // 작품 아래 흐린 도로망: 뒤에서 받아 이 기기에만 보관한다. 못 받으면 지도 없이 그대로.
      attachRoadMap(view.id, track.segments);
      const kept = addPendingArtwork(view);
      if (record.startedAt !== null) linkRunArtwork(record.startedAt, view.id);
      // 작품을 기기에 남기지 못했으면 원본 기록을 지우지 않는다
      if (kept) saveActiveRun(null);
      router.push("/room");
    } catch (e) {
      setMessage(describeImportError(e).title);
    }
  }

  function exportRecord() {
    const gpx = toGpx(shapeName ? tl("Yorun {shapeName} 러닝 기록", { shapeName: tl(shapeName) }) : tl("Yorun 러닝 기록"), record.segments);
    downloadBlob(new Blob([gpx], { type: "application/gpx+xml" }), "yorun-run.gpx");
  }

  const elapsed = elapsedMs(record, now);
  const startDist = pos && tracker ? tracker.distanceToStart(pos.lat, pos.lon) : null;
  // 아직 코스에 오르지 않았으면 회전·이탈 안내 대신 출발점을 알려 준다 (코스 중간에 올라서도 끝난다)
  const approach = status === "running" && !!guide && progress === 0 && startDist !== null && startDist > ON_COURSE_M && guide.offRouteMeters > ON_COURSE_M;
  const offRoute = status === "running" && !approach && offStreak >= 3;
  const pct = status === "finished" ? (finishedProgress ?? 0) : progress;
  const active = status === "running" || status === "paused";
  const tooShort = record.segments.every((s) => s.length < 2);

  // ── 스크린리더 안내: 보이는 숫자는 계속 바뀌므로 aria-live를 달지 않고, 의미 있는 순간에만 따로 알린다.
  const [sayPolite, setSayPolite] = useState("");
  const [sayAlert, setSayAlert] = useState("");
  const lastKm = useRef(0);
  const lastTurn = useRef<{ key: string; stage: number } | null>(null);
  const wasOff = useRef(false);
  const lastStatus = useRef<Status>(status);
  const lastGps = useRef(gpsState);
  // 같은 문장을 다시 넣어도 낭독되도록 한 번 비웠다가 넣는다
  // say: 음성으로도 말할지 (urgent는 앞선 말을 끊고 바로)
  // spoken: 소리로는 더 짧게 말할 때. 화면 낭독에는 text 전체가 전달된다
  const announce = useCallback((set: (v: string) => void, text: string, say?: "polite" | "urgent", spoken: string = text) => {
    set("");
    requestAnimationFrame(() => set(text));
    if (say && voiceRef.current) speak(spoken, say === "urgent");
  }, []);

  useEffect(() => {
    const km = Math.floor(record.distanceMeters / 1000);
    if (status === "running" && km > lastKm.current) announce(setSayPolite, tr("{km}킬로미터, {spokenDuration}", { km, spokenDuration: spokenDuration(elapsed) }), "polite", kmPhrase(km));
    lastKm.current = km;
  }, [record.distanceMeters, status, elapsed, announce]);

  // 객체를 주울 때: 진동 + "+100P" 표시 + 낭독
  const collected = collectedCount(rewards);
  const livePoints = cappedPoints(collected, todayPoints);
  const lastCollected = useRef(collected);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const prev = lastCollected.current;
    lastCollected.current = collected;
    if (!SHOW_POINTS || status !== "running" || collected <= prev) return;
    const gained = livePoints - cappedPoints(prev, todayPoints);
    navigator.vibrate?.(80);
    const text = gained > 0 ? `+${gained}P` : tr("오늘 적립 완료");
    setToast({ text, key: collected });
    announce(setSayPolite, gained > 0 ? tr("{gained}포인트 획득, 이번 달리기 {livePoints}포인트", { gained, livePoints }) : tr("오늘 적립 한도 {DAILY_POINT_CAP}포인트를 채웠어요", { DAILY_POINT_CAP }), "polite", gained > 0 ? pointsPhrase(gained) : capPhrase());
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 1600);
  }, [collected, livePoints, todayPoints, status, announce]);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  useEffect(() => {
    const prev = lastStatus.current;
    lastStatus.current = status;
    if (prev === status) return;
    if (status === "paused") announce(setSayPolite, tr("일시정지했어요"), "polite");
    else if (status === "running" && prev === "paused") announce(setSayPolite, tr("다시 시작했어요"), "polite");
    else if (status === "running") announce(setSayPolite, tr("달리기를 시작했어요"), "polite");
    else if (status === "finished" && prev !== "ready") announce(setSayPolite, tr("달리기를 마쳤어요"), "polite");
  }, [status, announce]);

  useEffect(() => {
    if (status !== "running" || !guide?.nextTurn || offRoute || approach) return;
    const t = guide.nextTurn;
    const key = `${t.dir}@${Math.round(t.atMeters)}`; // 코스 위 회전 지점의 절대 위치: GPS 흔들림에 바뀌지 않는다
    const stage = t.inMeters <= 20 ? 2 : t.inMeters <= 105 ? 1 : 0;
    if (!stage) return;
    const prev = lastTurn.current;
    if (!prev || prev.key !== key || stage > prev.stage) {
      const direction = turnPhrase(t.dir);
      const distance = Math.max(10, Math.round(t.inMeters / 10) * 10);
      announce(setSayAlert, stage === 2 ? tr("잠시 후 {direction}.", { direction }) : tr("약 {distance}미터 후 {direction}.", { distance, direction }), nativeRecorder() ? undefined : "urgent");
      lastTurn.current = { key, stage };
    }
  }, [guide, status, offRoute, approach, announce]);

  useEffect(() => {
    if (approach) announce(setSayPolite, tr("먼저 출발점으로 가 주세요"), "polite");
  }, [approach, announce]);

  useEffect(() => {
    if (offRoute && !wasOff.current) announce(setSayAlert, tr("코스에서 {n}미터 벗어났어요. 코스 쪽으로 돌아가 주세요.", { n: Math.round(guide?.offRouteMeters ?? 0) }), "urgent", offRoutePhrase());
    else if (!offRoute && wasOff.current && status === "running") announce(setSayAlert, tr("코스로 돌아왔어요"), "urgent");
    wasOff.current = offRoute;
  }, [offRoute, guide, status, announce]);

  useEffect(() => {
    if (lastGps.current === gpsState) return;
    lastGps.current = gpsState;
    if (gpsState === "ok") announce(setSayPolite, tr("GPS 신호가 양호해요"));
    else if (gpsState === "weak") announce(setSayPolite, tr("GPS 신호가 약해요"));
  }, [gpsState, announce]);

  if (!loaded) return <main className="run-page"><p role="status" style={{ padding: 24 }}>{tl("불러오는 중…")}</p></main>;

  const gpsLabel =
    gpsState === "ok" ? tl("GPS 양호 ±{n}m", { n: Math.round(pos!.accuracy) }) : gpsState === "weak" ? tl("GPS 약함") : gpsState === "denied" ? tl("GPS 권한 없음") : gpsState === "unsupported" ? tl("GPS 지원 안 됨") : tl("GPS 찾는 중");
  const gpsTone = gpsState === "ok" ? "ok" : gpsState === "waiting" ? "" : gpsState === "weak" ? "weak" : "bad";

  // 지도 위 안내 카드: 오류 > 이탈 경고 > 방향 안내 (같은 자리에서 바뀌어 아래 요소가 밀리지 않게)
  let topCard: React.ReactNode = null;
  if (gpsState === "denied") {
    topCard = (
      <div className="turn-card alert-error" role="alert">
        <span className="turn-icon"><Icon name="warn" size={34} /></span>
        <span className="turn-text"><span>{tl("위치 권한이 없어 기록할 수 없어요. 브라우저 설정에서 이 사이트의 위치 권한을 허용해 주세요.")}</span></span>
      </div>
    );
  } else if (message && status !== "finished") {
    topCard = (
      <div className="turn-card alert-error" role="alert">
        <span className="turn-icon"><Icon name="warn" size={34} /></span>
        <span className="turn-text"><span>{message}</span></span>
      </div>
    );
  } else if (approach) {
    topCard = (
      <div className="turn-card to-start">
        <span className="turn-icon"><span style={{ display: "grid", transform: `rotate(${Math.round(tracker!.bearingToStart(pos!.lat, pos!.lon))}deg)` }}><Icon name="arrowUp" size={36} strokeWidth={2.4} /></span></span>
        <span className="turn-text">
          <span>{tl("출발점까지 {n}", { n: startDist! < 1000 ? `${Math.round(startDist!)}m` : `${(startDist! / 1000).toFixed(1)}km` })}</span>
          <small>{tl("화살표는 지도에서 출발점이 있는 방향이에요")}</small>
        </span>
      </div>
    );
  } else if (offRoute) {
    topCard = (
      <div className="turn-card alert-warn">
        <span className="turn-icon"><Icon name="warn" size={36} /></span>
        <span className="turn-text">
          <span>{tl("코스에서 {n}m 벗어났어요", { n: Math.round(guide!.offRouteMeters) })}</span>
          <small>{tl("파란 코스 쪽으로 돌아가 주세요")}</small>
        </span>
      </div>
    );
  } else if (route && status === "running" && guide) {
    const t = guide.nextTurn;
    const icon: IconName = guide.nearEnd || !t ? "flag" : t.dir === "left" ? "turnLeft" : t.dir === "right" ? "turnRight" : "uturn";
    topCard = (
      <p className="turn-card next-turn">
        <span className="turn-icon"><Icon name={icon} size={40} strokeWidth={2.4} /></span>
        <span className="turn-text">
          {guide.nearEnd ? (
            <span>{tl("거의 다 왔어요! 출발점이 도착점이에요.")}</span>
          ) : t ? (
            <>
              <strong>{Math.max(0, Math.round(t.inMeters / 10) * 10)}m</strong> <span>{tl("앞 {n}", { n: tl(TURN_LABEL[t.dir]) })}</span>
            </>
          ) : (
            <>
              <span>{tl("남은 거리")}</span> <strong>{(guide.remainingMeters / 1000).toFixed(2)}km</strong>
            </>
          )}
        </span>
      </p>
    );
  }

  return (
    <main className={`run-page ${status === "paused" ? "hud-paused" : ""} ${status === "running" ? "hud-running" : ""}`}>
      <p className="visually-hidden" aria-live="polite">
        {sayPolite}
      </p>
      <p className="visually-hidden" role="alert">
        {sayAlert}
      </p>
      <div className="run-map">
        <div ref={mapEl} className="map" role="application" aria-label={tl("달리기 지도")} />
        <div className="run-top">
          <div className="run-top-row">
            {!active && (
              <Link href={route ? "/routes" : "/running"} className="map-fab" aria-label={route ? tl("코스 찾기로 돌아가기") : tl("달리기 화면으로 돌아가기")} title={route ? tl("코스 찾기로 돌아가기") : tl("달리기 화면으로 돌아가기")}>
                <Icon name="back" size={22} />
              </Link>
            )}
            {loaded && status === "ready" && locale === "ko" && <label className="voice-pick map-glass">{tl("안내 목소리")} <select aria-label={tl("안내 목소리")} value={runVoice} onChange={event => {
              const choice = event.target.value === "male" ? "male" : "female";
              setRunVoice(choice);
              selectVoice(choice);
            }}><option value="female">{tl("여성")}</option><option value="male">{tl("남성")}</option></select></label>}
            {voiceSupported() && (
              <button type="button" className="map-fab" aria-pressed={voiceOn} aria-label={voiceOn ? tl("음성 안내 끄기") : tl("음성 안내 켜기")} title={voiceOn ? tl("음성 안내 끄기") : tl("음성 안내 켜기")} onClick={toggleVoice}>
                <Icon name={voiceOn ? "volume" : "volumeOff"} size={22} />
              </button>
            )}
            {active && nativeHealth && <span role="status">{nativeHealth}</span>}
            {!(active && gpsState === "ok") && (
              <span className={`badge gps-badge ${gpsTone}`}>
                {gpsLabel}
              </span>
            )}
            {basemapOk === false && <span className="badge badge-failed map-glass">{tl("바탕 지도를 불러오지 못했어요 · 안내·기록은 돼요")}</span>}
          </div>
          {!isWide && topCard}
        </div>
        {toast && (
          <span key={toast.key} className="point-toast" aria-hidden="true">
            {toast.text}
          </span>
        )}
        {!follow && status === "running" && (
          <button type="button" className="btn map-recenter" onClick={() => setFollow(true)}>
            <Icon name="locate" size={20} />
            {tl("내 위치 따라가기")}
          </button>
        )}
      </div>

      <section className="hud-sheet" aria-label={tl("달리기 기록")}>
        {isWide && topCard}
        {active ? (
          <>
            <div className="hud-hero">
              <div className="hud-hero-row">
                <span className="hud-label">{tl("거리")}</span>
                <span className="hud-hero-side">
                  {SHOW_POINTS && (
                    <span className="hud-points" data-stat="points" title={tl("오늘 {n} / {DAILY_POINT_CAP}P", { n: (todayPoints + livePoints).toLocaleString(), DAILY_POINT_CAP: DAILY_POINT_CAP.toLocaleString() })}>
                      {livePoints.toLocaleString()}P
                    </span>
                  )}
                  {status === "paused" && <span className="badge pause-badge">{tl("일시정지됨")}</span>}
                  {gpsState === "ok" && <span className="hud-gps">{gpsLabel}</span>}
                </span>
              </div>
              <div className="hud-big" data-stat="distance">
                {(record.distanceMeters / 1000).toFixed(2)}
                <span className="unit">km</span>
              </div>
            </div>
            {route && (
              <div className="hud-progress" role="progressbar" aria-label={tl("코스 진행")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                <i style={{ width: `${pct}%` }} />
              </div>
            )}
            <div className="hud-grid">
              <div className="hud-stat">
                <span className="hud-label">{tl("시간")}</span>
                <strong data-stat="time">{formatDuration(elapsed)}</strong>
              </div>
              <div className="hud-stat">
                <span className="hud-label">{tl("평균 페이스")}</span>
                <strong data-stat="pace">{formatPace(elapsed, record.distanceMeters)}</strong>
              </div>
              <div className="hud-stat">
                <span className="hud-label">{route ? tl("코스 진행") : tl("구간")}</span>
                <strong data-stat="progress">
                  {route ? (
                    <>
                      {pct}
                      <span className="unit">%</span>
                    </>
                  ) : (
                    record.segments.length
                  )}
                </strong>
              </div>
            </div>
            <div className="run-btns">
              {status === "running" ? (
                <button type="button" className="btn btn-run hold" onClick={doPause}>
                  <Icon name="pause" size={24} />
                  {tl("일시정지")}
                </button>
              ) : (
                <button type="button" className="btn btn-run go" onClick={start}>
                  <Icon name="play" size={24} />
                  {tl("다시 시작")}
                </button>
              )}
              <button
                type="button"
                className={`btn btn-run end ${endArmed ? "armed" : ""}`}
                aria-label={endArmed ? tl("한 번 더 눌러 종료") : tl("종료")}
                onClick={() => {
                  if (!endArmed) return setEndArmed(true);
                  setEndArmed(false);
                  finish();
                }}
              >
                <Icon name="stop" size={22} />
                {endArmed ? tl("한 번 더") : tl("종료")}
              </button>
            </div>
          </>
        ) : (
          <>
            {route ? (
              <div className="route-info">
                <span className="route-thumb">
                  <PathThumb lines={[latlngToXY(route.latlngs)]} size={48} pad={4} width={3} stroke="#38BDF8" />
                </span>
                <div>
                  <span className="hud-label">{tl("그림 코스")}</span>
                  <h2>{tl(route.shapeName)}</h2>
                  <p>
                    {tl("{shapeName} 코스 · {n}km", { shapeName: tl(route.shapeName), n: (route.lengthMeters / 1000).toFixed(2) })} · {plannedRouteBadge(route)}
                    {startDist !== null && ` ${tl("· 출발점까지 {n}", { n: startDist < 1000 ? `${Math.round(startDist)}m` : `${(startDist / 1000).toFixed(1)}km` })}`}
                  </p>
                  {SHOW_POINTS && (
                    <p>
                      {tl("포인트 객체 {count}개 · 최대 {n}P", { count: checkpoints.length, n: (checkpoints.length * POINTS_PER_CHECKPOINT).toLocaleString() })}
                      {todayPoints > 0 && ` ${tl("· 오늘 적립 {todayPoints} / {DAILY_POINT_CAP}P", { todayPoints: todayPoints.toLocaleString(), DAILY_POINT_CAP: DAILY_POINT_CAP.toLocaleString() })}`}
                    </p>
                  )}
                  {route.moves?.length ? (
                    <p>
                      {tl("획 {count}개 · 점선 이동 구간 {km}km는 그림이 아니에요. 한 획을 다 그리면 일시정지하고 다음 획 출발점까지 이동한 뒤 다시 시작하세요.", { count: route.moves.length + 1, km: ((route.moveMeters ?? 0) / 1000).toFixed(1) })}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="route-info">
                <span className="route-thumb">
                  <Icon name="run" size={28} />
                </span>
                <div>
                  <h2>{tl("자유 달리기")}</h2>
                  <p>
                    {tl("선택한 그림 코스가 없어요.")} <Link href="/routes">{tl("코스를 먼저 찾거나")}</Link>{tl(", 코스 없이 달려 그림을 그릴 수도 있어요.")}
                  </p>
                  {SHOW_POINTS && (
                    <p>
                      {tl("100m 달릴 때마다 {POINTS_PER_CHECKPOINT}P · 하루 최대 {DAILY_POINT_CAP}P", { POINTS_PER_CHECKPOINT, DAILY_POINT_CAP: DAILY_POINT_CAP.toLocaleString() })}
                      {todayPoints > 0 && ` ${tl("(오늘 {todayPoints}P 적립)", { todayPoints: todayPoints.toLocaleString() })}`}
                    </p>
                  )}
                </div>
              </div>
            )}
            {resumeOffer ? (
              <div className="resume">
                <p>{tl("이 기기에 끝내지 않은 달리기({n}km)가 있어요.", { n: (resumeOffer.distanceMeters / 1000).toFixed(2) })}</p>
                <button type="button" className="btn btn-run go" onClick={start}>
                  <Icon name="play" size={24} />
                  {tl("이어 달리기")}
                </button>
                <button type="button" className="btn btn-link" onClick={discard}>
                  {tl("버리기")}
                </button>
              </div>
            ) : (
              <div className="run-btns single">
                <button type="button" className="btn btn-run go" onClick={start} disabled={!nativeRecorder() && (gpsState === "denied" || gpsState === "unsupported")}>
                  <Icon name="play" size={24} />
                  {tl("시작")}
                </button>
              </div>
            )}
            <details className="run-note">
              <summary>
                <Icon name="info" size={16} />
                {tl("달리는 동안 화면을 켜 두세요")}
                <Icon name="chevronDown" size={14} />
              </summary>
              <p>{nativeRecorder() ? tl("위치 권한을 허용하면 화면 잠금 중에도 이 기기에 기록해요. 복귀하면 저장된 지점을 경로에 반영해요.") : tl("웹에서는 화면을 잠그면 위치 기록이 멈출 수 있어요. 60초 넘게 위치를 받지 못한 구간은 연결하지 않아요.")}</p>
            </details>
          </>
        )}
      </section>

      {status === "finished" && (
        <div className="done-page" style={{ position: "fixed", inset: 0, zIndex: 1000, overflowY: "auto" }}>
          <div className="done-wrap">
            <div>
              <p className="done-date">{formatDate(record.startedAt)}</p>
              <div className="done-title">
                <h2>{tl("달리기 완료")}</h2>
                {pct >= 90 && <span className="badge volt">{tl("그림 완성")}</span>}
              </div>
            </div>
            <div className="done-art" role="img" aria-label={tooShort ? tl("기록된 선이 없어요") : tl("달린 선 미리보기")}>
              {tooShort ? <p>{tl("기록된 선이 없어요")}</p> : <RunPreview segments={record.segments} outline={route?.latlngs ?? null} />}
            </div>
            <div>
              <span className="hud-label">{tl("거리")}</span>
              <div className="done-big">
                {(record.distanceMeters / 1000).toFixed(2)}
                <span className="unit">km</span>
              </div>
            </div>
            <div className="done-stats">
              <div className="hud-stat">
                <span className="hud-label">{tl("시간")}</span>
                <strong>{formatDuration(record.activeMs)}</strong>
              </div>
              <div className="hud-stat">
                <span className="hud-label">{tl("평균 페이스")}</span>
                <strong>{formatPace(record.activeMs, record.distanceMeters)}</strong>
              </div>
              {finishedProgress !== null && (
                <div className="hud-stat">
                  <span className="hud-label">{tl("코스 진행")}</span>
                  <strong>{pct}%</strong>
                </div>
              )}
            </div>
            {finishedProgress !== null && (
              <div className="hud-progress">
                <i style={{ width: `${pct}%` }} />
              </div>
            )}
            {SHOW_POINTS && award && (
              <div className="done-points">
                <span className="hud-label">{tl("적립 포인트")}</span>
                <strong data-stat="award">+{award.points.toLocaleString()}P</strong>
                <p>
                  {route ? tl("포인트 객체 {collected}/{count}개", { collected: award.collected, count: checkpoints.length }) : tl("{n}m 적립", { n: award.collected * 100 })}
                  {award.points < award.collected * POINTS_PER_CHECKPOINT && ` ${tl("· 하루 최대 {DAILY_POINT_CAP}P까지만 적립돼요", { DAILY_POINT_CAP: DAILY_POINT_CAP.toLocaleString() })}`}
                  {` ${tl("· 오늘 {todayPoints}P", { todayPoints: todayPoints.toLocaleString() })}`}
                </p>
              </div>
            )}
            <div className="done-actions">
              {message && (
                <p className="done-reason" role="alert">
                  <Icon name="warn" size={16} />
                  {message}
                </p>
              )}
              {tooShort && (
                <p className="done-reason">
                  <Icon name="info" size={16} />
                  {tl("기록된 선이 너무 짧아 작품을 만들 수 없어요. GPS가 잡힌 상태로 조금 더 달려 주세요.")}
                </p>
              )}
              <div className="row">
                <button type="button" className="btn btn-dark2" onClick={exportRecord} disabled={record.segments.every((s) => s.length === 0)}>
                  <Icon name="download" size={18} />
                  {tl("GPX로 저장")}
                </button>
                <button type="button" className="btn btn-dark2" onClick={runAgain}>
                  {tl("새로 달리기")}
                </button>
              </div>
              {record.startedAt !== null && record.distanceMeters > 0 && (
                <Link className="btn btn-secondary wide" href={`/community?run=${record.startedAt}`}>{tl("커뮤니티에 기록 공유하기")}</Link>
              )}
              <p className="done-note">{tl("작품은 실제로 달린 GPS 선 그대로 만들어요. 계획 코스로 빈 곳을 메우지 않아요.")}</p>
              <button type="button" className="btn btn-link done-discard" onClick={discard}>
                {tl("기록 버리기")}
              </button>
            </div>
            <div className="done-cta">
              <button type="button" className="btn btn-primary btn-lg wide" onClick={toArtworkRoom} disabled={tooShort}>
                <Icon name="frame" size={20} />
                {tl("달린 그림을 작품방에 걸기")}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function formatDate(t: number | null) {
  const d = new Date(t ?? Date.now());
  return d.toLocaleString(localeTag(), { year: "numeric", month: "long", day: "numeric", weekday: "short", hour: "numeric", minute: "2-digit" });
}

/** 완료 화면: 계획 코스(옅게) 위에 실제로 달린 선(진하게) */
function RunPreview({ segments, outline }: { segments: { lat: number; lon: number }[][]; outline: [number, number][] | null }) {
  const segs = segments.filter((s) => s.length > 1).map((s) => s.map((p) => [p.lat, p.lon] as [number, number]));
  const all = [...segs.flat(), ...(outline ?? [])];
  const k = Math.cos((all[0][0] * Math.PI) / 180);
  const xs = all.map((p) => p[1] * k), ys = all.map((p) => p[0]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const s = Math.max(maxX - minX, maxY - minY) || 1;
  const S = 100;
  const ox = (S - ((maxX - minX) / s) * S) / 2, oy = (S - ((maxY - minY) / s) * S) / 2;
  const d = (line: [number, number][]) => line.map(([lat, lon], i) => `${i ? "L" : "M"}${(ox + ((lon * k - minX) / s) * S).toFixed(2)} ${(oy + ((maxY - lat) / s) * S).toFixed(2)}`).join("");
  return (
    <svg viewBox="-4 -4 108 108" aria-hidden="true">
      {outline && <path d={d(outline)} fill="none" stroke="#0A72D6" strokeOpacity={0.18} strokeWidth={3.2} strokeLinejoin="round" strokeLinecap="round" />}
      {segs.map((l, i) => (
        <path key={i} className="run-line" pathLength={1} d={d(l)} fill="none" stroke="#075985" strokeWidth={2.6} strokeLinejoin="round" strokeLinecap="round" />
      ))}
    </svg>
  );
}

function useMediaQuery(q: string) {
  const [match, setMatch] = useState(false);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setMatch(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [q]);
  return match;
}
