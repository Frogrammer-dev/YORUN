"use client";
// 드로잉 루트 찾기 (/routes): 지금 지도에 보이는 영역의 실제 길에서 한붓 그림 코스를 찾는다.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type * as Leaflet from "leaflet";
import { boundsSizeMeters, mapAlive, setBasemap, useLeafletMap, type Basemap } from "@/components/map/useLeafletMap";
import type { FindResult, RouteCandidate } from "@/lib/route/fit";
import type { FinderRequest, FinderResponse, ImprovedPart, MergeRequest, PartRequest, WarmRequest } from "@/lib/route/finder.worker";
import { fetchOverpassTiles, splitBBox, type BBox } from "@/lib/route/osm";
import { rankByClimb } from "@/lib/route/climb";
import { fetchElevation, slopeSegments, SLOPE_THRESHOLD, type ElevationProfile, type SlopeKind } from "@/lib/route/elevation";
import { recognizeCourses } from "@/lib/art/recognize";
import { nameRoadDiscoveries } from "@/lib/art/roadReferenceClient";
import { moveLines, pixelToLatLng } from "@/lib/route/present";
import type { ShapeGroup } from "@/lib/route/shapes";
import { artImageLayer } from "@/components/route/artImageLayer";
import { PlaceSearch } from "@/components/route/PlaceSearch";
import { AREAS, DEFAULT_SETTINGS, MAX_SIDE, MIN_SIDE, RANGES, nearbyDataBox, type AreaId, type FinderSettingsValue } from "@/components/route/finderOptions";
import { FinderSettings } from "@/components/route/FinderSettings";
import { CourseList } from "@/components/route/CourseList";
import { CourseActions, SelectedCourse, type ElevationState } from "@/components/route/SelectedCourse";
import { formatDuration, formatPace, makeTrialRecord, type TrialRecord } from "@/lib/battle/trialRecords";
import { savePlannedRoute } from "@/lib/run/storage";
import { toGpx } from "@/lib/run/tracker";
import { downloadBlob } from "@/lib/render/png";
import { Icon } from "@/components/Icon";
import { useT } from "@/lib/i18n/I18n";
import { localeTag, tr } from "@/lib/i18n/client";

const ROUTE_COLOR = "#0EA5E9";
/** 경사 색: 오르막·평지·내리막 (평지는 원래 코스 색) */
const SLOPE_COLOR: Record<SlopeKind, string> = { up: "#E5484D", flat: ROUTE_COLOR, down: "#16A34A" };
/** 이보다 오차가 큰 현재 위치(대개 IP 기반 추정)로는 지도를 옮기지 않는다 (m) */
const MAX_LOCATE_ACCURACY = 3000;
/** 러닝 코스 순위에 쓸 고도를 기다리는 최대 시간 */
const ELEVATION_WAIT_MS = 6000;

type Phase =
  | { kind: "idle" }
  | { kind: "fetching"; done: number; total: number }
  | { kind: "searching"; fraction: number; label: string }
  | { kind: "done"; candidates: RouteCandidate[]; partial: boolean; dataTimestamp: string | null; nodes: number; discover: boolean; doodleError?: boolean; naming?: boolean; interpretationMode?: "server" | "clip"; referenceError?: boolean }
  | { kind: "error"; message: string };

/** 체험 완주 시간. 5초 안에 끝나게 조금 여유를 둔다 */
const TRIAL_MS = 4600;

export function RouteFinderApp() {
  const t = useT();
  const router = useRouter();
  const mapEl = useRef<HTMLDivElement>(null);
  const { lm, basemapOk, setBasemapOk } = useLeafletMap(mapEl);
  const [settings, setSettings] = useState<FinderSettingsValue>(DEFAULT_SETTINGS);
  const { mode, shape, custom, area, range, detail, excludeSteps, avoidUnpaved, avoidMajor, preferLit, preferCarFree, avoidTunnels, branches, nearby, aiOutline, minSimilarity, maxAscent } = settings;
  const running = mode === "running";
  /** 러닝 코스 출발점 [위도, 경도] (null: 찾을 때의 지도 가운데) */
  const [start, setStart] = useState<[number, number] | null>(null);
  const [pickingStart, setPickingStart] = useState(false);
  const areaRef = useRef<AreaId>("screen");
  const areaRect = useRef<Leaflet.Rectangle | null>(null);
  /** 첫 화면에서 내 위치를 쓰지 못한 이유 (기본 지역을 왜 보여 주는지 알린다) */
  const [noLocation, setNoLocation] = useState<"denied" | "unknown" | null>(null);
  const [elev, setElev] = useState<Record<string, Exclude<ElevationState, undefined>>>({});
  const [basemap, setBasemapState] = useState<Basemap>("simple");
  /** 고른 코스 선을 경사로 칠하기 (기본은 꺼짐: 그림 모양을 먼저 보게) */
  const [slopeOn, setSlopeOn] = useState(false);
  /** 장소 검색으로 고른 곳 표시 (새로 고르면 바뀐다) */
  const placeMarker = useRef<Leaflet.CircleMarker | null>(null);
  /** 지금 결과를 찾을 때 쓴 내 그림 (이미지 겹쳐 보기용, 찾은 뒤 그림을 바꿔도 결과와 맞게 유지) */
  const searchedGroup = useRef<ShapeGroup | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  // 낙서 인식 코스는 점수 척도가 달라(모델 확신도) 유사도로 거르지 않는다
  // 오르막 상한: 고도를 아직 못 받았거나 실패한 코스는 판단할 수 없어 숨기지 않는다
  const visible = useMemo(
    () =>
      phase.kind === "done"
        ? phase.candidates.filter((c) => {
            const e = elev[c.id];
            if (c.shapeId !== "run") return c.semanticExplanation?.decision === "interpretation" || c.doodle || c.similarity >= minSimilarity;
            return maxAscent === null || typeof e !== "object" || e.ascent <= maxAscent;
          })
        : [],
    [phase, minSimilarity, maxAscent, elev],
  );
  const [selected, setSelected] = useState<string | null>(null);
  const selectedRef = useRef<string | null>(null);
  useEffect(() => { selectedRef.current = selected; }, [selected]);
  const [hover, setHover] = useState<string | null>(null);
  /** 결과를 찾은 곳이 지금 보이는 지도 밖인지 (다른 지역으로 옮겼을 때) */
  const [away, setAway] = useState(false);
  const [areaInfo, setAreaInfo] = useState<{ w: number; h: number } | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const helpersRef = useRef<Worker[]>([]);
  const helperWarmKey = useRef("");
  /** 마지막으로 받은 길 데이터 원문 (보조 Worker에 넘긴다) */
  const lastTexts = useRef<string[] | null>(null);
  const reqId = useRef(0);
  const layers = useRef<Leaflet.LayerGroup | null>(null);
  const searchedBox = useRef<{ bbox: BBox; dataBox: BBox; nearby: boolean; rect: Leaflet.Rectangle | null; fetchedKey: string; area: AreaId } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const referenceAbortRef = useRef<AbortController | null>(null);
  /** 사용자가 지도를 직접 움직였거나 탐색을 시작했으면, 늦게 도착한 첫 위치로 지도를 옮기지 않는다. */
  const userTookOver = useRef(false);
  const locMarker = useRef<Leaflet.LayerGroup | null>(null);
  const [sheetFull, setSheetFull] = useState(false);
  /** 시트에 보일 내용: 결과가 나오면 결과, 사용자가 고르면 조건·상세 (같은 스크롤에 쌓지 않는다) */
  const [sheetView, setSheetView] = useState<"settings" | "results" | "detail">("results");
  const sheetScroll = useRef<HTMLDivElement>(null);
  const mapTop = useRef<HTMLDivElement>(null);
  /** 사용자가 마지막 탐색 뒤 지도를 직접 움직였는지 (앱이 코스로 확대한 이동은 제외) */
  const userMoved = useRef(false);
  const programmatic = useRef(false);
  const fitTarget = useRef<Leaflet.LatLngBounds | null>(null);

  // 지도 영역 크기 표시 + 내 위치로 이동
  useEffect(() => {
    if (!lm) return;
    const upd = () => {
      const b = lm.map.getBounds();
      setAreaInfo(boundsSizeMeters(b));
      drawAreaRect();
      // 탐색한 영역 표시는 지도를 옮겨 화면과 달라졌을 때만 보인다 (같으면 화면 가장자리에 붙어 오류처럼 보임)
      const s = searchedBox.current;
      setAway(!!s && !lm.L.latLngBounds([s.bbox.south, s.bbox.west], [s.bbox.north, s.bbox.east]).intersects(b));
      if (s?.rect) {
        const sb = lm.L.latLngBounds([s.bbox.south, s.bbox.west], [s.bbox.north, s.bbox.east]);
        // 사용자가 지도를 직접 옮겨 탐색 영역 밖이 보일 때만 그린다 (앱의 코스 확대 이동·안쪽 확대 때는 숨김)
        if (!userMoved.current || sb.contains(b)) s.rect.remove();
        else if (!lm.map.hasLayer(s.rect)) s.rect.addTo(lm.map);
      }
    };
    upd();
    lm.map.on("moveend zoomend resize", upd);
    lm.map.on("dragstart", () => {
      setNoLocation(null);
      userTookOver.current = true;
      userMoved.current = true;
    });
    lm.map.on("zoomstart", () => {
      if (!programmatic.current) userMoved.current = true;
    });
    // 시트 높이가 바뀌어 지도 크기가 달라지면(결과 표시 등) 선택한 코스에 다시 맞춘다
    let raf = 0;
    const refit = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!userMoved.current && fitTarget.current && mapAlive(lm.map)) fitTo(fitTarget.current);
      });
    };
    lm.map.on("resize", refit);
    layers.current = lm.L.layerGroup().addTo(lm.map);
    return () => {
      lm.map.off("moveend zoomend resize", upd);
      lm.map.off("resize", refit);
      cancelAnimationFrame(raf);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 지도·ref만 쓰는 함수라 매 렌더 다시 실행할 필요가 없다 (지도 생성 시 한 번 연결)
  }, [lm]);

  const locate = useCallback((auto: boolean) => {
    if (!lm) return;
    if (!navigator.geolocation) {
      if (auto) setNoLocation("unknown");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        // 위치 확인은 늦게 끝날 수 있다. 그사이 화면을 떠나 지도가 제거됐으면 아무것도 하지 않는다.
        if (!mapAlive(lm.map)) return;
        const at: [number, number] = [p.coords.latitude, p.coords.longitude];
        // GPS·Wi-Fi 없이 IP로 추정한 위치는 수십~수백 km 틀릴 수 있다 (PC에서 흔함). 그런 값으로는 지도를 옮기지 않는다.
        if (!(p.coords.accuracy <= MAX_LOCATE_ACCURACY)) {
          if (auto && !userTookOver.current) setNoLocation("unknown");
          if (!auto) setPhase({ kind: "error", message: tr("현재 위치가 정확하지 않아요 (오차 약 {n}km). 지도를 직접 움직여 찾을 영역을 맞춰 주세요.", { n: Math.round(p.coords.accuracy / 1000) }) });
          return;
        }
        setNoLocation(null);
        if (!(auto && userTookOver.current)) lm.map.setView(at, 15);
        locMarker.current?.remove();
        locMarker.current = lm.L.layerGroup([
          lm.L.circle(at, { radius: p.coords.accuracy, color: "#1A73E8", weight: 1, opacity: 0.4, fillOpacity: 0.08, interactive: false }),
          lm.L.circleMarker(at, { radius: 8, color: "#fff", weight: 3, fillColor: "#1A73E8", fillOpacity: 1 }),
        ]).addTo(lm.map);
      },
      (e) => {
        if (!mapAlive(lm.map)) return;
        const denied = e.code === e.PERMISSION_DENIED;
        if (auto && !userTookOver.current) setNoLocation(denied ? "denied" : "unknown");
        if (!auto) setPhase({ kind: "error", message: denied ? tr("위치 권한이 꺼져 있어요. 브라우저 설정에서 이 사이트의 위치를 허용하거나, 위에서 장소를 검색해 주세요.") : tr("현재 위치를 확인하지 못했어요. 지도를 직접 움직여 찾을 영역을 맞춰 주세요.") });
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 },
    );
  }, [lm]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 위치 기능이 없는 브라우저인지는 지도가 준비된 뒤 한 번만 확인한다
    if (lm) locate(true);
  }, [lm, locate]);

  const startWorker = useCallback(() => {
    workerRef.current?.terminate();
    workerRef.current = new Worker(new URL("../../lib/route/finder.worker.ts", import.meta.url), { type: "module" });
    // 보조 Worker도 함께 멈춘다 (다음 병렬 검색에서 새로 띄우고 길 데이터를 다시 넘긴다)
    for (const h of helpersRef.current) h.terminate();
    helpersRef.current = [];
    helperWarmKey.current = "";
  }, []);
  useEffect(() => {
    startWorker();
    return () => {
      workerRef.current?.terminate();
      for (const h of helpersRef.current) h.terminate();
    };
  }, [startWorker]);
  /** 동네 추천 다듬기용 보조 Worker: 코어가 4개 이상일 때만 2개 (주 Worker까지 상위 그림 3개를 동시에) */
  const ensureHelpers = useCallback(() => {
    const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 0 : 0;
    if (cores < 4) return [];
    while (helpersRef.current.length < 2) helpersRef.current.push(new Worker(new URL("../../lib/route/finder.worker.ts", import.meta.url), { type: "module" }));
    return helpersRef.current;
  }, []);

  // 탐색 취소: 늦게 오는 응답은 버리고, 길 데이터 받기를 멈추고, 계산 중인 워커는 새로 띄운다.
  // 새 워커에는 길 데이터 캐시가 없어 다음 검색은 no_cache 처리로 다시 받아 온다.
  const cancelSearch = useCallback(() => {
    reqId.current++;
    abortRef.current?.abort();
    referenceAbortRef.current?.abort();
    startWorker();
    setPhase({ kind: "idle" });
  }, [startWorker]);

  useEffect(() => () => { reqId.current++; referenceAbortRef.current?.abort(); }, []);

  useEffect(() => {
    if (lm) void setBasemap(lm.L, lm.map, basemap).then(setBasemapOk);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lm, basemap]);

  // 후보 그리기
  const draw = useCallback(
    (cands: RouteCandidate[], sel: string | null, hover: string | null, slope: ReturnType<typeof slopeSegments> | null = null) => {
      if (!lm || !layers.current || !mapAlive(lm.map)) return;
      const g = layers.current;
      g.clearLayers();
      const active = cands.find((c) => c.id === sel) ?? null;
      const round = { lineCap: "round", lineJoin: "round" } as const;
      // 선택한 코스만 그린다 (다른 후보는 목록 썸네일로 보여 준다). 목록에 마우스를 올린 후보는 회색으로 미리보기.
      const hovered = cands.find((c) => c.id === hover && c.id !== sel);
      if (hovered) lm.L.polyline(hovered.latlngs, { ...round, color: "#4A505C", weight: 3, opacity: 0.55, interactive: false }).addTo(g);
      if (!active) for (const c of cands) lm.L.polyline(c.latlngs, { ...round, color: ROUTE_COLOR, weight: 3, opacity: 0.5 }).on("click", () => setSelected(c.id)).addTo(g);
      if (active) {
        // 이미지로 만든 그림이면 원본 이미지를 첫 획 외곽선에 맞춰 반투명하게 코스 아래에 겹친다
        const art = searchedGroup.current;
        const part = art?.parts[0];
        const toLL = active.shapeId === "custom" && art?.image && part?.frame && part.shape.points.length === active.outline.length ? pixelToLatLng(part.shape.points, active.outline, part.frame) : null;
        if (toLL && art?.image) artImageLayer(lm.L, art.image.url, [toLL(0, 0), toLL(art.image.width, 0), toLL(0, art.image.height)]).addTo(g);
        lm.L.polyline(active.latlngs, { ...round, color: "#fff", weight: 10, opacity: 0.95, interactive: false }).addTo(g);
        if (slope?.length) for (const seg of slope) lm.L.polyline(seg.latlngs, { ...round, color: SLOPE_COLOR[seg.kind], weight: 6, opacity: 1, interactive: false }).addTo(g);
        else lm.L.polyline(active.latlngs, { ...round, color: ROUTE_COLOR, weight: 6, opacity: 1, interactive: false }).addTo(g);
        // 획 사이 이동 구간: 그림이 아니므로 회색 점선으로 덮는다
        for (const mv of moveLines(active)) {
          lm.L.polyline(mv, { ...round, color: "#fff", weight: 7, opacity: 1, interactive: false }).addTo(g);
          lm.L.polyline(mv, { ...round, color: "#646B78", weight: 4, dashArray: "2 9", opacity: 1, interactive: false }).addTo(g);
        }
        for (const o of active.outlines ?? [active.outline])
          lm.L.polyline(o, { ...round, color: "#2B2F38", weight: 2.5, dashArray: "1 8", opacity: 0.7, interactive: false }).addTo(g);
        lm.L.circleMarker(active.latlngs[0], { radius: 10, color: "#fff", weight: 3, fillColor: "#12B76A", fillOpacity: 1 })
          .bindTooltip(tr("출발·도착"), { permanent: false })
          .addTo(g);
      }
    },
    [lm],
  );

  const selectedProfile = selected ? elev[selected] : undefined;
  const slope = useMemo(() => {
    const c = visible.find((x) => x.id === selected);
    return slopeOn && c && typeof selectedProfile === "object" ? slopeSegments(c.latlngs, selectedProfile) : null;
  }, [slopeOn, visible, selected, selectedProfile]);
  useEffect(() => {
    if (phase.kind === "done") draw(visible, selected, hover, slope);
  }, [phase, visible, selected, hover, draw, slope]);

  /** 코스를 찾을 영역: 지금 화면, 또는 지도 가운데 중심의 정사각형 */
  function searchBounds(id: AreaId = area): Leaflet.LatLngBounds {
    const L = lm!.L, map = lm!.map;
    const km = AREAS.find((a) => a.id === id)!.km;
    if (!km) return map.getBounds();
    const c = map.getCenter();
    const dLat = (km * 1000) / 111_195 / 2, dLon = (km * 1000) / (111_195 * Math.cos((c.lat * Math.PI) / 180)) / 2;
    return L.latLngBounds([c.lat - dLat, c.lng - dLon], [c.lat + dLat, c.lng + dLon]);
  }

  /** 정사각형 영역을 지도에 점선 사각형으로 보여 준다 (지도를 옮기면 따라 움직임) */
  function drawAreaRect() {
    if (!lm || !mapAlive(lm.map)) return;
    areaRect.current?.remove();
    areaRect.current = null;
    if (areaRef.current === "screen") return;
    areaRect.current = lm.L.rectangle(searchBounds(areaRef.current), { color: "#0A72D6", weight: 2, opacity: 0.8, fillOpacity: 0.04, dashArray: "6 6", interactive: false }).addTo(lm.map);
  }

  function chooseArea(id: AreaId) {
    setSettings((v) => ({ ...v, area: id }));
    areaRef.current = id;
    if (!lm) return;
    drawAreaRect();
    // 고른 영역이 화면보다 크면 영역이 다 보이게 축소한다
    if (id !== "screen" && !lm.map.getBounds().contains(searchBounds(id))) {
      programmatic.current = true;
      lm.map.fitBounds(searchBounds(id), { padding: [16, 16] });
      window.setTimeout(() => (programmatic.current = false), 700);
    }
  }

  async function search() {
    if (!lm || !workerRef.current) return;
    userTookOver.current = true;
    const r = RANGES[range];
    // 러닝 코스: 출발점 둘레 정사각형 (고리 지름 ≈ 거리/π, 여유를 둔다)
    const origin: [number, number] = start ?? [lm.map.getCenter().lat, lm.map.getCenter().lng];
    const half = Math.max(800, (r.max / (2 * Math.PI)) * 1.5);
    const b = running
      ? lm.L.latLngBounds([origin[0] - half / 111_195, origin[1] - half / (111_195 * Math.cos((origin[0] * Math.PI) / 180))], [origin[0] + half / 111_195, origin[1] + half / (111_195 * Math.cos((origin[0] * Math.PI) / 180))])
      : searchBounds();
    const size = boundsSizeMeters(b);
    if (!running && area === "screen" && (size.w > MAX_SIDE || size.h > MAX_SIDE)) {
      setPhase({ kind: "error", message: t("지도를 조금 더 확대해 주세요. 한 번에 찾을 수 있는 영역은 {km}km × {km}km 이하예요.", { km: MAX_SIDE / 1000 }) });
      return;
    }
    if (size.w < MIN_SIDE || size.h < MIN_SIDE) {
      setPhase({ kind: "error", message: t("영역이 너무 좁아요. 지도를 조금 축소해 주세요.") });
      return;
    }
    let bbox: BBox = { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() };
    if (!running && shape === "custom" && !custom) {
      setPhase({ kind: "error", message: t("찾고 싶은 그림을 먼저 그려 주세요.") });
      return;
    }
    const discover = !running && shape === "auto";
    const compareNearby = !running && nearby && !(shape === "custom" && custom && custom.parts.length > 1);
    const id = ++reqId.current;
    referenceAbortRef.current?.abort();
    setSelected(null);
    selectedRef.current = null;
    layers.current?.clearLayers();

    let texts: string[] | null = null;
    const previous = searchedBox.current;
    const prev = previous?.bbox;
    // App-driven zoom to a chosen route keeps the original search rectangle.
    const reuseRegion = (!running && !!prev && !userMoved.current && previous?.area === area) || (!!prev && bbox.south >= prev.south && bbox.north <= prev.north && bbox.west >= prev.west && bbox.east <= prev.east);
    if (reuseRegion && prev) bbox = prev;
    const dataBox = compareNearby ? nearbyDataBox(bbox) : bbox;
    const key = `${dataBox.south},${dataBox.west},${dataBox.north},${dataBox.east}`;
    // A changed nearby option or data extent must refresh the worker's raw data cache.
    const within = reuseRegion && previous?.nearby === compareNearby && previous.fetchedKey === key;
    userMoved.current = false;
    fitTarget.current = null;
    if (!within) {
      setPhase({ kind: "fetching", done: 0, total: splitBBox(dataBox).length });
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      try {
        // 넓은 영역은 5km 칸으로 나눠 차례로 받는다
        texts = await fetchOverpassTiles(dataBox, ac.signal, (done, total) => {
          if (id === reqId.current) setPhase({ kind: "fetching", done, total });
        });
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        if (id !== reqId.current) return;
        setPhase({
          kind: "error",
          message: String((e as Error)?.message) === "road_data_busy"
            ? t("길 데이터 서버가 붐벼요. 잠시 뒤 다시 시도해 주세요.")
            : String((e as Error)?.message) === "road_data_unavailable"
            ? t("길 데이터를 받지 못했어요. 잠시 뒤 다시 시도해 주세요.")
            : String((e as Error)?.message) === "road_area_too_large"
              ? t("길이 많은 지역이에요. 검색 범위를 줄여 주세요.")
              : t("지도 길 데이터를 받지 못했어요. 연결을 확인하고 다시 시도해 주세요."),
        });
        return;
      }
      // 길 데이터를 받는 사이 다른 화면으로 이동했으면(지도 제거) 여기서 멈춘다
      if (!mapAlive(lm.map) || id !== reqId.current) return;
      searchedBox.current?.rect?.remove();
      const rect = lm.L.rectangle(lm.L.latLngBounds([bbox.south, bbox.west], [bbox.north, bbox.east]), { color: "#111318", weight: 1.5, opacity: 0.45, fill: false, dashArray: "4 6", interactive: false });
      searchedBox.current = { bbox, dataBox, nearby: compareNearby, rect, fetchedKey: key, area };
    }
    if (id !== reqId.current) return;
    setPhase({ kind: "searching", fraction: 0, label: "" });

    const w = workerRef.current;
    searchedGroup.current = !running && shape === "custom" ? custom : null;
    const req: FinderRequest = {
      type: "find",
      reqId: id,
      texts,
      dataBox: searchedBox.current!.dataBox,
      region: searchedBox.current!.bbox,
      mode: running ? "running" : discover ? "discover" : "shape",
      start: running ? origin : undefined,
      shape: shape !== "auto" && shape !== "custom" ? shape : undefined,
      custom: shape === "custom" ? custom! : undefined,
      minMeters: r.min,
      maxMeters: r.max,
      excludeSteps,
      // 러닝 코스는 공원·강변 산책로까지 모든 보행로를 쓴다 (단순화는 그림 선을 깔끔하게 하려는 것)
      detail: running ? "detailed" : detail,
      avoidUnpaved,
      avoidMajor,
      preferLit,
      preferCarFree: running && preferCarFree,
      avoidTunnels: running && avoidTunnels,
      branches: discover && branches,
      nearby: compareNearby,
    };
    if (texts) lastTexts.current = texts;
    // 동네 추천 다듬기는 코어가 넉넉하면 보조 Worker들과 나눠 한다 (그림마다 같은 시간, 기다림만 짧게)
    const helpers = discover && !running && !compareNearby && lastTexts.current ? ensureHelpers() : [];
    req.parallel = helpers.length > 0;
    if (req.parallel) {
      const warmKey = JSON.stringify([req.dataBox, excludeSteps, detail, avoidUnpaved, avoidMajor, preferLit]);
      if (helperWarmKey.current !== warmKey) {
        for (const h of helpers) h.postMessage({ type: "warm", base: { ...req, texts: lastTexts.current } } satisfies WarmRequest);
        helperWarmKey.current = warmKey;
      }
    }
    // 병렬 다듬기 진행: 그림별 조각을 모아 끝나면 주 Worker에서 합친다
    let parallelRun: { initial: FindResult; targets: string[]; budgetMs: number; parts: (ImprovedPart | null)[]; fractions: number[]; queue: Map<Worker, number[]> } | null = null;
    const sendPart = (worker: Worker, i: number) => {
      const run = parallelRun!;
      run.queue.set(worker, [...(run.queue.get(worker) ?? []), i]);
      worker.postMessage({ type: "part", reqId: id, base: { ...req, texts: null }, initial: run.initial, shapeId: run.targets[i], budgetMs: run.budgetMs } satisfies PartRequest);
    };
    /** 그림 조각 관련 메시지면 처리하고 true (Worker는 받은 순서대로 하나씩 처리하므로 대기열 맨 앞이 지금 그림) */
    const onPartMessage = (worker: Worker, m: FinderResponse) => {
      const run = parallelRun;
      if (!run || m.reqId !== reqId.current) return false;
      const current = run.queue.get(worker)?.[0];
      if (current === undefined) return false;
      if (m.type === "progress") {
        run.fractions[current] = m.fraction;
        const mean = run.fractions.reduce((a, b) => a + b, 0) / run.fractions.length;
        setPhase({ kind: "searching", fraction: 0.3 + 0.7 * mean, label: m.label });
        return true;
      }
      if (m.type === "part" || m.type === "error") {
        run.queue.get(worker)!.shift();
        if (m.type === "error") {
          // 보조 Worker가 실패하면 그 그림은 주 Worker가 대신 다듬는다 (주 Worker 실패는 평소 오류 처리)
          if (worker === w) return false;
          sendPart(w, current);
          return true;
        }
        run.parts[current] = m.part;
        run.fractions[current] = 1;
        if (run.parts.every(Boolean)) {
          setPhase({ kind: "searching", fraction: 0.99, label: t("결과 모으는 중") });
          w.postMessage({ type: "merge", reqId: id, base: { ...req, texts: null }, initial: run.initial, parts: run.parts as ImprovedPart[] } satisfies MergeRequest);
        }
        return true;
      }
      return false;
    };
    for (const h of helpers) h.onmessage = (ev: MessageEvent<FinderResponse>) => { onPartMessage(h, ev.data); };
    w.onmessage = (ev: MessageEvent<FinderResponse>) => {
      const m = ev.data;
      if (m.reqId !== reqId.current) return;
      if (m.type === "improve") {
        parallelRun = { initial: m.initial, targets: m.targets, budgetMs: m.budgetMs, parts: m.targets.map(() => null), fractions: m.targets.map(() => 0), queue: new Map() };
        const workers = [w, ...helpers];
        m.targets.forEach((_, i) => sendPart(workers[i % workers.length], i));
        return;
      }
      if (onPartMessage(w, m)) return;
      if (m.type === "part") return;
      if (m.type === "progress") setPhase({ kind: "searching", fraction: m.fraction, label: m.label });
      else if (m.type === "error") {
        if (m.code === "no_cache") {
          searchedBox.current = null;
          void search();
        } else setPhase({ kind: "error", message: m.message });
      } else {
        const templ = m.result.candidates;
        const finish = (cands: RouteCandidate[], doodleError = false) => {
          if (id !== reqId.current) return;
          setPhase({ kind: "done", candidates: cands, partial: m.result.partial, dataTimestamp: m.graph.dataTimestamp, nodes: m.graph.nodes, discover, doodleError });
          setSheetView("results");
          setSheetFull(false);
          // 원래 영역·주변 비교 후보 모두 실제 경로 좌표에 맞춰 지도를 확대한다.
          if (cands[0]) choose(cands[0]);
        };
        if (running) {
          // 오르막까지 보고 줄을 세운 뒤 보여 준다 (보여 준 목록이 나중에 뒤바뀌지 않게). 고도가 늦으면 받은 것만 쓴다
          setPhase({ kind: "searching", fraction: 0.99, label: t("오르막 확인 중") });
          const wait = new Promise<null>((ok) => setTimeout(() => ok(null), ELEVATION_WAIT_MS));
          void Promise.all(templ.map((c) => Promise.race([loadElevation(c), wait]))).then((profiles) => {
            finish(rankByClimb(templ, (c) => profiles[templ.findIndex((x) => x.id === c.id)]?.ascent ?? null));
          });
          return;
        }
        if (!discover) return finish(templ);
        // Show connected routes immediately; server interpretation can finish in the background.
        finish(templ);
        setPhase(p => p.kind === "done" ? { ...p, naming:true } : p);
        const interpretationAbort = new AbortController();
        referenceAbortRef.current = interpretationAbort;
        void nameRoadDiscoveries(templ, [...m.result.candidates, ...(m.result.pool ?? [])], recognizeCourses, { minMeters: r.min, maxMeters: r.max, signal: interpretationAbort.signal, server: aiOutline }).then((r) => {
          if(id !== reqId.current) return;
          const chosen=templ.find(c=>c.id===selectedRef.current);
          const candidates=chosen && !r.candidates.some(c=>c.id===chosen.id) ? [...r.candidates,chosen] : r.candidates;
          setPhase(p=>p.kind === "done" ? {...p,candidates,naming:false,doodleError:r.doodleError,interpretationMode:r.interpretationMode,referenceError:r.referenceError} : p);
          if(!selectedRef.current && candidates[0])choose(candidates[0]);
        }).catch(() => {
          if (id !== reqId.current || interpretationAbort.signal.aborted) return;
          setPhase(p => p.kind === "done" ? { ...p, naming: false, doodleError: true } : p);
        });
      }
    };
    w.postMessage(req);
  }

  // 출발점 고르기: 다음 지도 클릭 한 번을 출발점으로
  useEffect(() => {
    if (!lm || !pickingStart) return;
    const el = lm.map.getContainer();
    el.style.cursor = "crosshair";
    const onClick = (e: Leaflet.LeafletMouseEvent) => {
      setStart([e.latlng.lat, e.latlng.lng]);
      setPickingStart(false);
    };
    lm.map.once("click", onClick);
    return () => {
      lm.map.off("click", onClick);
      el.style.cursor = "";
    };
  }, [lm, pickingStart]);
  // 고른 출발점 표시 (러닝 코스 모드에서만)
  useEffect(() => {
    if (!lm || !running || !start) return;
    const marker = lm.L.circleMarker(start, { radius: 9, color: "#fff", weight: 3, fillColor: "#7C3AED", fillOpacity: 1, interactive: false })
      .bindTooltip(tr("출발점"), { permanent: true, direction: "top", offset: [0, -10] })
      .addTo(lm.map);
    return () => void marker.remove();
  }, [lm, running, start]);

  const [trial, setTrial] = useState<{ pct: number; record: TrialRecord | null } | null>(null);
  const trialStop = useRef<(() => void) | null>(null);

  /** 코스 고도는 한 번만 받는다 (그림 코스는 고른 코스만, 러닝 코스는 순위를 매기려고 모든 후보) */
  const elevAsked = useRef(new Map<string, Promise<ElevationProfile | null>>());
  function loadElevation(c: RouteCandidate): Promise<ElevationProfile | null> {
    const asked = elevAsked.current.get(c.id);
    if (asked) return asked;
    setElev((m) => ({ ...m, [c.id]: "loading" }));
    const request = fetchElevation(c.latlngs)
      .then((p) => {
        setElev((m) => ({ ...m, [c.id]: p }));
        return p;
      })
      .catch(() => {
        // 실패한 코스는 다시 고르면 다시 묻는다
        elevAsked.current.delete(c.id);
        setElev((m) => ({ ...m, [c.id]: "error" }));
        return null;
      });
    elevAsked.current.set(c.id, request);
    return request;
  }
  function choose(c: RouteCandidate) {
    setSelected(c.id);
    selectedRef.current = c.id;
    void loadElevation(c);
    if (lm) {
      const b = lm.L.latLngBounds(c.latlngs);
      fitTarget.current = b;
      userMoved.current = false;
      fitTo(b);
    }
  }

  /** 앱이 하는 지도 이동: 사용자 이동으로 세지 않는다 */
  function fitTo(b: Leaflet.LatLngBounds) {
    if (!lm) return;
    programmatic.current = true;
    // 상단 뒤로·검색 줄 아래로 맞춘다 (표시만 바뀌고 탐색 영역 계산에는 쓰지 않는다)
    const top = mapTop.current ? mapTop.current.offsetTop + mapTop.current.offsetHeight + 12 : 72;
    lm.map.fitBounds(b, { paddingTopLeft: [24, top], paddingBottomRight: [68, 56], maxZoom: 16 });
    window.setTimeout(() => (programmatic.current = false), 700);
  }

  function runThis(c: RouteCandidate, dataTimestamp: string | null) {
    savePlannedRoute({
      id: c.id,
      shapeId: c.shapeId,
      shapeName: c.shapeName,
      latlngs: c.latlngs,
      outline: c.outline,
      outlines: c.outlines,
      moves: c.moves,
      moveMeters: c.moveMeters,
      lengthMeters: c.lengthMeters,
      similarity: c.similarity,
      recognitionKind: c.semanticExplanation?.decision === "interpretation" ? "reference" : c.doodle?.model === "clip" ? "clip" : undefined,
      dataTimestamp,
    });
    router.push("/run");
  }

  /** 체험 완주: 내 위치 표시가 코스를 5초 안에 지나가고, 실제 기록과 별개인 체험 기록을 남긴다 */
  function startTrial(c: RouteCandidate) {
    if (!lm || c.latlngs.length < 2) return;
    choose(c);
    setSheetFull(false);
    trialStop.current?.();
    const finish = () => {
      const record = makeTrialRecord({ id: c.id, name: c.shapeName, latlngs: c.latlngs, meters: c.lengthMeters }, Math.random, Date.now());
      setTrial({ pct: 100, record });
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finish();
      return;
    }
    // 코스 길이에 비례해 움직이도록 지점별 누적 거리를 구한다
    const dist = [0];
    for (let i = 1; i < c.latlngs.length; i++) dist.push(dist[i - 1] + lm.L.latLng(c.latlngs[i - 1]).distanceTo(c.latlngs[i]));
    const total = dist[dist.length - 1] || 1;
    // 체험 중에는 이 아이콘이 내 위치를 대신한다. 실제 위치 표시는 끝난 뒤 되돌린다
    locMarker.current?.remove();
    const marker = lm.L.circleMarker(c.latlngs[0], { radius: 9, color: "#fff", weight: 3, fillColor: "#1A73E8", fillOpacity: 1, interactive: false }).addTo(lm.map);
    const started = performance.now();
    let frame = 0, index = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      marker.remove();
      if (mapAlive(lm.map)) locMarker.current?.addTo(lm.map);
      trialStop.current = null;
    };
    trialStop.current = stop;
    setTrial({ pct: 0, record: null });
    const tick = (now: number) => {
      const fraction = Math.min(1, (now - started) / TRIAL_MS);
      const at = fraction * total;
      while (index < dist.length - 2 && dist[index + 1] < at) index++;
      const span = dist[index + 1] - dist[index] || 1, k = (at - dist[index]) / span;
      const [a, b] = [c.latlngs[index], c.latlngs[index + 1]];
      marker.setLatLng([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
      if (fraction >= 1) {
        stop();
        finish();
        return;
      }
      setTrial({ pct: Math.round(fraction * 100), record: null });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }
  useEffect(() => () => trialStop.current?.(), []);

  function exportGpx(c: RouteCandidate) {
    const gpx = toGpx(t("Yorun {shapeName} 코스", { shapeName: t(c.shapeName) }), [c.latlngs.map(([lat, lon]) => ({ lat, lon }))]);
    downloadBlob(new Blob([gpx], { type: "application/gpx+xml" }), `yorun-${c.shapeId}-course.gpx`);
  }


  // 넓이 제한은 '지금 화면'으로 찾을 때만 (정사각형 영역을 고르면 지도가 그 영역을 보이려고 축소된다)
  const tooBig = area === "screen" && !!areaInfo && (areaInfo.w > MAX_SIDE || areaInfo.h > MAX_SIDE);
  const sel = visible.find((c) => c.id === selected);
  const view = phase.kind !== "done" ? "settings" : sheetView === "detail" && !sel ? "results" : sheetView;
  useEffect(() => {
    sheetScroll.current?.scrollTo(0, 0);
  }, [view]);

  /** 결과 아래 버튼. 다른 지역을 보고 있으면 이전 지역 코스로 달리기를 시작하지 않게, 다시 찾기를 먼저 권한다 */
  const actions = (c: RouteCandidate, dataTimestamp: string | null) =>
    away ? (
      <div className="sheet-cta sheet-cta-away">
        <button type="button" className="btn btn-secondary btn-lg" onClick={() => {
          userMoved.current = false;
          if (lm) fitTo(lm.L.latLngBounds(c.latlngs));
        }}>
          {t("코스 위치로")}
        </button>
        <button type="button" className="btn btn-primary btn-lg" onClick={() => void search()}>
          {t("이 지역에서 다시 찾기")}
        </button>
      </div>
    ) : (
      <CourseActions onRun={() => runThis(c, dataTimestamp)} onExport={() => exportGpx(c)} onTrial={() => startTrial(c)} />
    );

  function goSettings() {
    setSheetView("settings");
    setSheetFull(true);
  }

  const settingsPanel = (
    <FinderSettings
      value={settings}
      onChange={(patch) => {
        // 종류를 바꾸면 이전 결과는 지운다 (드로잉 결과와 러닝 결과는 기준이 다르다)
        if (patch.mode && patch.mode !== mode) {
          reqId.current++;
          referenceAbortRef.current?.abort();
          setPhase({ kind: "idle" });
          setSelected(null);
          layers.current?.clearLayers();
          setPickingStart(false);
        }
        setSettings((v) => ({ ...v, ...patch }));
        // 내 그림을 고르면 그리기 칸이 찾기 버튼 아래에 숨지 않게 시트를 펼치고 칸을 보여 준다
        if (patch.shape === "custom" && settings.shape !== "custom") {
          setSheetFull(true);
          setTimeout(() => sheetScroll.current?.querySelector(".draw-foot")?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 250);
        }
      }}
      onChooseArea={chooseArea}
      progress={phase.kind === "fetching" || phase.kind === "searching" ? phase : null}
      ready={!!lm}
      tooBig={!!tooBig}
      hasResults={phase.kind === "done"}
      onSearch={() => void search()}
      onCancel={cancelSearch}
      start={start}
      pickingStart={pickingStart}
      onPickStart={() => setPickingStart((p) => !p)}
      onClearStart={() => {
        setStart(null);
        setPickingStart(false);
      }}
    />
  );

  return (
    <main className="finder">
      <div className="finder-layout">
        <div className="finder-map">
          <div ref={mapEl} className="map" role="application" aria-label={t("지도. 움직이거나 확대해 코스를 찾을 영역을 맞춰 주세요.")} />
          <div className="map-tl" ref={mapTop}>
            <Link href="/running" className="map-fab" aria-label={t("달리기 화면으로 돌아가기")} title={t("달리기 화면으로 돌아가기")}>
              <Icon name="back" size={22} />
            </Link>
            <PlaceSearch
              onPick={(p) => {
                if (!lm) return;
                userTookOver.current = true;
                userMoved.current = true;
                setNoLocation(null);
                lm.map.setView([p.lat, p.lon], 15);
                if (running) setStart([p.lat, p.lon]);
                placeMarker.current?.remove();
                placeMarker.current = lm.L.circleMarker([p.lat, p.lon], { radius: 9, color: "#fff", weight: 3, fillColor: "#E5484D", fillOpacity: 1 })
                  .bindTooltip(p.name, { permanent: true, direction: "top", offset: [0, -10] })
                  .addTo(lm.map);
              }}
            />
          </div>
          <div className="map-fabs">
            <button type="button" className="map-fab" onClick={() => locate(false)} aria-label={t("내 위치로 이동")} title={t("내 위치로 이동")}>
              <Icon name="locate" size={22} />
            </button>
            <button
              type="button"
              className="map-fab"
              aria-label={basemap === "simple" ? t("기본 지도로 바꾸기") : t("단순 지도로 바꾸기")}
              title={basemap === "simple" ? t("기본 지도로 보기") : t("단순 지도로 보기")}
              onClick={() => setBasemapState((b) => (b === "simple" ? "standard" : "simple"))}
            >
              <Icon name="layers" size={22} />
            </button>
            {phase.kind === "done" && selected && (
              <button
                type="button"
                className="map-fab"
                aria-pressed={slopeOn}
                aria-label={slopeOn ? t("코스 경사 색 끄기") : t("코스를 경사로 색칠하기")}
                title={slopeOn ? t("경사 색 끄기") : t("경사 색 보기")}
                onClick={() => setSlopeOn((v) => !v)}
              >
                <Icon name="mountain" size={22} />
              </button>
            )}
          </div>
          <div className="map-badges">
            {slopeOn && phase.kind === "done" && selected && (
              <span className="badge map-glass slope-legend" role="status">
                {selectedProfile === "loading" ? t("고도 받는 중…") : selectedProfile === "error" ? t("고도를 받지 못했어요") : (
                  <>
                    <i style={{ background: SLOPE_COLOR.up }} />{t("오르막 {SLOPE_THRESHOLD}%↑", { SLOPE_THRESHOLD })}<i style={{ background: SLOPE_COLOR.flat }} />{t("평지")}<i style={{ background: SLOPE_COLOR.down }} />{t("내리막")}
                  </>
                )}
              </span>
            )}
            {basemapOk === false && <span className="badge badge-failed map-glass">{t("바탕 지도 없음 · 코스 찾기는 돼요")}</span>}
            {areaInfo && (
              <span className={`badge map-glass ${tooBig ? "badge-failed" : ""} ${phase.kind === "done" && !tooBig ? "visually-hidden" : ""}`}>
                {t("화면 영역 {w}×{h}km", { w: (areaInfo.w / 1000).toFixed(1), h: (areaInfo.h / 1000).toFixed(1) })}{tooBig ? " " + t("· 확대 필요") : ""}
              </span>
            )}
          </div>
        </div>

        <aside className={`finder-side ${sheetFull ? "sheet-full" : ""} ${phase.kind === "done" ? "has-results" : ""}`} aria-label={t("코스 찾기 설정과 결과")}>
          <button type="button" className="sheet-handle" aria-label={sheetFull ? t("시트 접기") : t("시트 펼치기")} aria-expanded={sheetFull} onClick={() => setSheetFull((v) => !v)} />
          <div className="sheet-scroll" ref={sheetScroll}>
            {phase.kind === "error" && (
              <p className="banner banner-error" role="alert" style={{ margin: "0 0 16px" }}>
                <Icon name="warn" size={18} />
                {t(phase.message)}
              </p>
            )}

            {noLocation && phase.kind === "idle" && (
              <div className="banner banner-info no-location" role="status">
                <Icon name="info" size={18} />
                <p>
                  {noLocation === "denied" ? t("위치 권한이 꺼져 있어 부산 광안리를 보여 드려요.") : t("현재 위치를 찾지 못해 부산 광안리를 보여 드려요.")}{" "}
                  {t("달릴 곳을 검색하거나 지도를 옮겨 주세요.")}
                </p>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => document.querySelector<HTMLInputElement>(".place-search input")?.focus()}>
                  {t("장소 검색")}
                </button>
              </div>
            )}

            {trial && (
              <section className="trial-panel" aria-label={t("체험 완주")}>
                {trial.record ? (
                  <>
                    <h2>{t("체험 완주!")}</h2>
                    <p role="status">{t("{name} 코스를 미리 달려 봤어요. 실제 달리기 기록에는 넣지 않아요.", { name: t(trial.record.name) })}</p>
                    <dl className="trial-facts">
                      <div><dt>{t("거리")}</dt><dd>{(trial.record.meters / 1000).toFixed(2)}km</dd></div>
                      <div><dt>{t("페이스")}</dt><dd>{formatPace(trial.record.paceSecPerKm)}</dd></div>
                      <div><dt>{t("기록")}</dt><dd>{formatDuration((trial.record.meters / 1000) * trial.record.paceSecPerKm)}</dd></div>
                    </dl>
                    <Link href="/room" className="btn btn-primary btn-lg wide">{t("작품방으로 가기")}</Link>
                    <button type="button" className="btn btn-secondary wide" onClick={() => setTrial(null)}>{t("다른 코스 보기")}</button>
                  </>
                ) : (
                  <>
                    <h2>{t("체험 완주 중")}</h2>
                    <div className="trial-bar" role="progressbar" aria-label={t("체험 완주 진행률")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={trial.pct}><i style={{ transform: `scaleX(${trial.pct / 100})` }} /></div>
                  </>
                )}
              </section>
            )}

            {phase.kind === "done" && view === "results" && !trial && (
              <section className="sheet-section" aria-label={t("찾은 코스")}>
                <div className="sheet-head">
                  <h2>
                    {t("찾은 코스 {count}개", { count: visible.length })}
                    {visible.length > 1 && (
                      <span className="cands-pos">
                        {t("· {n}/{count} 옆으로 넘겨 보기", { n: Math.max(0, visible.findIndex((c) => c.id === selected)) + 1, count: visible.length })}
                      </span>
                    )}
                  </h2>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={goSettings}>
                    {t("조건 바꾸기")}
                  </button>
                </div>
                {away && (
                  <p className="banner banner-info" role="status" style={{ margin: "0 0 12px" }}>
                    <Icon name="info" size={18} />
                    {t("지금 보이는 지도와 다른 지역에서 찾은 코스예요.")}
                  </p>
                )}
                {visible.length === 0 && phase.candidates.length > 0 && (
                  <p className="empty">
                    {phase.candidates[0].shapeId === "run"
                      ? t("오르막 {maxAscent}m 이하인 코스가 없어요. 조건에서 오르막 기준을 늘리면 숨긴 {count}개를 볼 수 있어요.", { maxAscent, count: phase.candidates.length })
                      : t("유사도 {minSimilarity} 이상인 코스가 없어요. 조건에서 최소 유사도를 낮추면 숨긴 {count}개를 볼 수 있어요.", { minSimilarity, count: phase.candidates.length })}
                  </p>
                )}
                {phase.candidates.length === 0 && (
                  <>
                    <p className="empty">
                      {t("이 영역·거리 조건에서는 그림이 잘 나오는 연결 코스를 찾지 못했어요.")}{" "}
                      {phase.discover ? t("하트·별처럼 정해진 그림을 고르면 같은 지도에서도 코스가 나올 수 있어요.") : t("지도를 옮기거나 거리 범위·그림·길 단순화를 바꿔 보세요.")}{" "}
                      {t("(끊긴 곳을 가짜 선으로 잇지 않아요.)")}
                    </p>
                    <button type="button" className="btn btn-secondary wide" onClick={goSettings}>
                      {t("다른 그림 고르기")}
                    </button>
                  </>
                )}
                <CourseList candidates={visible} elev={elev} selected={selected} discover={phase.discover} onChoose={choose} onHover={setHover} />
                {sel && (
                  <button
                    type="button"
                    className="more-toggle"
                    onClick={() => {
                      setSheetView("detail");
                      setSheetFull(true);
                    }}
                  >
                    <span>{t("코스 자세히")}</span>
                    <small>{t("길 정보·고도")}</small>
                    <Icon name="chevronRight" size={18} />
                  </button>
                )}
                {visible.length > 0 && visible[0].shapeId !== "run" && !visible[0].semanticExplanation && !visible[0].doodle && visible[0].similarity < 65 && (
                  <p className="hint">{t("그림이 또렷하지 않다면: 거리를 늘리면 그림이 커져 길 간격에 덜 뭉개지고, 바둑판처럼 반듯한 길이 많은 동네일수록 잘 나와요.")}</p>
                )}
                <p className="hint">
                  {t("저장된 한국 지도 데이터 기준 {date} · OpenStreetMap. 실제 통행 가능 여부, 공사·임시 통제, 보도 유무, 야간 조명은 확인하지 않았어요. 현장 안전을 먼저 확인해 주세요.", { date: phase.dataTimestamp ? new Date(phase.dataTimestamp).toLocaleString(localeTag()) : t("시각 미확인") })}
                  {phase.partial && (" " + t("시간 제한으로 일부 조합만 탐색했어요."))}
                  {phase.doodleError && (" " + t("모양 인식을 사용할 수 없어 도형과 닮은 코스만 보여 줘요."))}
                  {phase.naming && (" " + t("코스는 먼저 보여 드리고, 어떤 모양처럼 보이는지 더 살펴보고 있어요."))}
                  {phase.discover && !phase.naming && phase.interpretationMode === "server" && (" " + t("AI가 위치 정보를 제외한 선 그림을 보고 이름과 참고 그림을 함께 만든 실험 추천이에요. 선 그림은 외부 AI 서버에서 처리해요."))}
                  {phase.referenceError && (" " + t("참고 그림 생성을 사용할 수 없어 기존 모양 인식으로 살펴봤어요."))}
                  {phase.discover && !phase.naming && !phase.doodleError && phase.interpretationMode === "clip" && (" " + t("'처럼 보이는 코스'는 CLIP이 해석한 실험 추천이에요. 위치를 제외한 외곽선만 앱 서버에서 처리해요."))}
                </p>
                {sel && actions(sel, phase.dataTimestamp)}
              </section>
            )}

            {phase.kind === "done" && view === "detail" && sel && !trial && (
              <section className="sheet-section" aria-label={t("고른 코스 자세히")}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm sheet-back"
                  onClick={() => {
                    setSheetView("results");
                    setSheetFull(false);
                  }}
                >
                  <Icon name="back" size={18} />
                  {t("찾은 코스 {count}개", { count: visible.length })}
                </button>
                <SelectedCourse c={sel} elev={elev[sel.id]} actions={actions(sel, phase.dataTimestamp)} />
              </section>
            )}

            {/* 조건은 숨겨도 마운트를 유지한다: 그리던 그림·펼침 상태를 잃지 않게 */}
            <div hidden={view !== "settings" || !!trial}>
              {phase.kind === "done" && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm sheet-back"
                  onClick={() => {
                    setSheetView("results");
                    setSheetFull(false);
                  }}
                >
                  <Icon name="back" size={18} />
                  {t("찾은 코스 {count}개", { count: visible.length })}
                </button>
              )}
              {settingsPanel}
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}
