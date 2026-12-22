"use client";

import { useId, useState } from "react";
import type { RouteCandidate } from "@/lib/route/fit";
import { latlngToXY } from "@/components/Icon";
import { commandsToSvgPath, normalizeRoadReferenceInput, normalizeRoadReferenceRenderLine } from "@/lib/art/roadReference";
import { useT } from "@/lib/i18n/I18n";

/** Illustration only: route coordinates, route storage and GPX are never modified. */
export function ShapeExplanation({ c }: { c: RouteCandidate }) {
  return c.semanticExplanation?.decision === "interpretation" ? <GeneratedShapeExplanation c={c} /> : <LegacyShapeExplanation c={c} />;
}

function GeneratedShapeExplanation({ c }: { c: RouteCandidate }) {
  const t = useT();
  const [showRoute, setShowRoute] = useState(true);
  const [showReference, setShowReference] = useState(true);
  const [showImagined, setShowImagined] = useState(true);
  const proposal = c.semanticExplanation;
  if (proposal?.decision !== "interpretation") return null;
  let route: string, reference: string, details: Array<{ name: string; path: string }>;
  try {
    const candidate = { id: proposal.candidateId, latlngs: c.latlngs };
    if (normalizeRoadReferenceInput(candidate).fingerprint !== proposal.provenance.sourceFingerprint) return null;
    route = normalizeRoadReferenceRenderLine(candidate).map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ");
    reference = commandsToSvgPath(proposal.reference.commands);
    details = proposal.reference.imaginedParts.map(part => ({ name: part.name, path: commandsToSvgPath(part.commands) }));
  } catch { return null; }
  return <section className="shape-explanation" aria-label={t("AI가 만든 경로 참고 그림")}>
    <div className="shape-explanation-head"><strong>{t("{ko}로 해석해 보기", { ko: proposal.label.ko })}</strong><span className="hint">{t("AI 해석 · 실험")}</span></div>
    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 14px", fontSize: 12, marginTop: 8 }}>
      <label><input type="checkbox" checked={showRoute} onChange={e => setShowRoute(e.target.checked)} /> {t("실제 경로")}</label>
      <label><input type="checkbox" checked={showReference} onChange={e => setShowReference(e.target.checked)} /> {t("참고 그림")}</label>
      {details.length > 0 && <label><input type="checkbox" checked={showImagined} onChange={e => setShowImagined(e.target.checked)} /> {t("꾸밈선")}</label>}
    </div>
    <svg viewBox="0 0 1 1" role="img" aria-label={t("{ko} 해석. 파란 실선은 실제 경로, 주황 점선은 참고 그림, 보라 점선은 상상한 특징입니다.", { ko: proposal.label.ko })}>
      {showReference && <path data-layer="reference" d={reference} fill="none" stroke="#E89424" strokeWidth="0.009" strokeDasharray="0.02 0.015" strokeLinejoin="round" />}
      {showRoute && <path data-layer="native-route" d={route} fill="none" stroke="#0EA5E9" strokeWidth="0.012" strokeLinejoin="round" strokeLinecap="round" />}
      {showImagined && <g data-layer="imagined" stroke="#9864C6" strokeWidth="0.008" strokeDasharray="0.012 0.014" fill="none" strokeLinecap="round">{details.map((part, i) => <path key={i} d={part.path}><title>{part.name}</title></path>)}</g>}
    </svg>
    <p>{proposal.explanation}</p>
    <p><strong>{t("길에서 떠올린 부분:")}</strong> {proposal.reference.observedParts.map(part => part.name).join(" · ")}</p>
    {details.length > 0 && <p><strong>{t("상상해서 더한 특징:")}</strong> {details.map(part => part.name).join(" · ")}</p>}
    {proposal.missingFeatures.length > 0 && <p><strong>{t("길에서 보이지 않는 특징:")}</strong> {proposal.missingFeatures.join(" · ")}</p>}
    <p className="hint">{t("파란 실선만 달릴 길이에요. 주황 참고 그림과 보라 꾸밈선은 해석을 돕는 그림이에요. 닮았다는 판단은 사람마다 다를 수 있어요.")}</p>
  </section>;
}

function LegacyShapeExplanation({ c }: { c: RouteCandidate }) {
  const t = useT();
  const [enabled, setEnabled] = useState(true);
  const clipId = useId().replace(/:/g, "");
  const key = c.doodle?.name ?? c.shapeId;
  const rectangle = key === "square" || c.shapeName === "네모";
  const kind = rectangle || ["bread", "toast"].includes(key) ? "toast"
    : ["cell_phone", "phone", "door", "toaster", "hammer", "knife", "sword", "saw", "seesaw", "star", "crown"].includes(key) ? key : null;
  if (!kind || c.latlngs.length < 2) return null;
  const xy = latlngToXY(c.latlngs), xs = xy.map(p => p[0]), ys = xy.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX-minX, maxY-minY) || 1;
  const points = xy.map(([x,y]) => [150+(x-(minX+maxX)/2)/span*240,150-(y-(minY+maxY)/2)/span*240]);
  const route = points.map(([x,y],i)=>`${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" ");
  const left = Math.min(...points.map(p=>p[0])), top = Math.min(...points.map(p=>p[1]));
  const w = Math.max(...points.map(p=>p[0]))-left, h = Math.max(...points.map(p=>p[1]))-top;
  const x = (v:number)=>left+w*v, y=(v:number)=>top+h*v;
  const title = rectangle ? t("토스트로 상상해 보기") : t("{shapeName}로 해석해 보기", { shapeName: t(c.shapeName) });
  const explanation = kind === "toast" ? t("외곽선을 빵의 가장자리로 보고, 안쪽에 빵 테두리와 작은 기공을 상상해 보세요.")
    : kind === "hammer" ? t("넓은 부분을 망치 머리, 길고 좁은 부분을 손잡이로 보는 해석이에요.")
    : ["knife","sword","saw"].includes(kind) ? t("길게 뻗은 부분을 날로 보는 해석이에요. 안쪽 선은 날과 손잡이를 상상하도록 돕는 표시예요.")
    : kind === "seesaw" ? t("긴 부분을 시소 판, 아래로 뻗은 부분을 받침으로 보는 해석이에요.")
    : t("실제 외곽선에 내부 특징을 상상해 더한 설명 그림이에요.");
  return <section className="shape-explanation" aria-label={t("경로 모양 해석")}>
    <div className="shape-explanation-head"><strong>{title}</strong><label><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)} /> {t("꾸밈선")}</label></div>
    <svg viewBox="0 0 300 300" role="img" aria-label={t("{title}. 파란 실선은 실제 경로, 보라색 점선은 상상한 특징입니다.", { title })}>
      <defs><clipPath id={clipId}><path d={`${route} Z`} /></clipPath></defs>
      <path d={route} fill="none" stroke="#0EA5E9" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
      {enabled && <g stroke="#9864C6" strokeWidth="2" strokeDasharray="4 5" fill="none" strokeLinecap="round" clipPath={`url(#${clipId})`}>
        {kind === "toast" && <><rect x={x(.12)} y={y(.12)} width={w*.76} height={h*.76} rx={Math.min(w,h)*.13} />{[[.3,.3],[.65,.27],[.45,.5],[.7,.65],[.27,.73]].map(([a,b],i)=><circle key={i} cx={x(a)} cy={y(b)} r="3" />)}</>}
        {["cell_phone","phone","door"].includes(kind) && <><rect x={x(.14)} y={y(.13)} width={w*.72} height={h*.68} rx="4" /><circle cx={x(.5)} cy={y(.89)} r="4" /></>}
        {kind === "toaster" && <><path d={`M${x(.2)} ${y(.2)} H${x(.8)} M${x(.2)} ${y(.29)} H${x(.8)}`} /><circle cx={x(.8)} cy={y(.75)} r="6" /></>}
        {kind === "hammer" && <>{[.68,.76,.84].map(v=><path key={v} d={`M${x(.32)} ${y(v)} H${x(.68)}`} />)}</>}
        {["knife","sword","saw"].includes(kind) && <path d={`M${x(.22)} ${y(.78)} L${x(.8)} ${y(.22)}`} />}
        {kind === "seesaw" && <path d={`M${x(.18)} ${y(.7)} L${x(.82)} ${y(.3)}`} />}
        {["star","crown"].includes(kind) && <>{[.35,.5,.65].map(v=><circle key={v} cx={x(v)} cy={y(.75)} r="4" />)}</>}
      </g>}
    </svg>
    <p>{explanation}</p><p className="hint">{t("파란 실선: 달릴 길 · 보라색 점선: 꾸밈선(달리는 길이 아니에요).")}{rectangle && " " + t("토스트는 인식 결과가 아닌 상상 예시예요.")}</p>
  </section>;
}
