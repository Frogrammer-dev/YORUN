// 작품 한 점을 SNS에 올리기 좋은 비율의 카드로 그린다. 브라우저 안에서만 실행하고, 고른 사진도 서버로 보내지 않는다.
import type { Pt } from "@/lib/contracts/types";
import { tr } from "@/lib/i18n/client";

export const CARD_SIZES = {
  story: { label: "스토리", ratio: "9:16", width: 1080, height: 1920 },
  feed: { label: "피드", ratio: "4:5", width: 1080, height: 1350 },
  square: { label: "정사각", ratio: "1:1", width: 1080, height: 1080 },
} as const;
export type CardSize = keyof typeof CARD_SIZES;

export const CARD_BACKGROUNDS = { light: "밝게", dark: "어둡게", clear: "투명", photo: "내 사진" } as const;
export type CardBackground = keyof typeof CARD_BACKGROUNDS;

export interface CardInput {
  size: CardSize;
  background: CardBackground;
  photo?: HTMLImageElement;
  lines: Pt[][];
  rotationDeg: number;
  strokeColor: string;
  title?: string;
  /** 숫자를 크게, 단위를 작게 쓴다 */
  distance?: { value: string; unit: string };
  facts: Array<{ label: string; value: string }>;
  /** 실제로 달린 기록이 아닌 작품 */
  demo: boolean;
}

export interface Box { x: number; y: number; width: number; height: number }

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const PAPER = "#F7F5F0", INK = "#14171D";

/** 배경에 묻히는 선 색은 글자색으로 바꾼다 (흰 선을 밝은 카드에, 검은 선을 어두운 카드에 쓸 때) */
export function cardStroke(color: string, background: CardBackground): string {
  const light = background === "light";
  if (!/^#[0-9A-Fa-f]{6}$/.test(color)) return light ? "#0A72D6" : "#FFFFFF";
  return contrast(color, light ? PAPER : INK) < 2 ? (light ? INK : "#FFFFFF") : color;
}

/** 방에서 돌려 둔 각도를 그대로 살려 box 안에 꽉 차게 맞춘다 */
export function fitLines(lines: Pt[][], rotationDeg: number, box: Box): Pt[][] {
  const a = (rotationDeg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const turned = lines.map((l) => l.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos] as Pt));
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of turned.flat()) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  if (minX === Infinity) return [];
  const w = maxX - minX, h = maxY - minY;
  const scale = Math.min(w > 0 ? box.width / w : Infinity, h > 0 ? box.height / h : Infinity);
  const s = Number.isFinite(scale) ? scale : 1;
  const ox = box.x + (box.width - w * s) / 2, oy = box.y + (box.height - h * s) / 2;
  return turned.map((l) => l.map(([x, y]) => [ox + (x - minX) * s, oy + (y - minY) * s] as Pt));
}

function cutText(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text;
  const chars = [...text];
  while (chars.length && ctx.measureText(chars.join("") + "…").width > max) chars.pop();
  return chars.join("") + "…";
}

export function drawCard(canvas: HTMLCanvasElement, input: CardInput) {
  const { width: W, height: H } = CARD_SIZES[input.size];
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas_unavailable");
  const style = getComputedStyle(document.body);
  const sans = style.fontFamily || "sans-serif";
  const num = style.getPropertyValue("--font-num").trim() || sans;
  const light = input.background === "light";
  const text = light ? INK : "#FFFFFF", sub = light ? "#5B5F68" : "rgba(255,255,255,.82)";

  if (light || input.background === "dark") {
    ctx.fillStyle = light ? PAPER : INK;
    ctx.fillRect(0, 0, W, H);
  } else if (input.background === "photo" && input.photo) {
    const p = input.photo, k = Math.max(W / p.width, H / p.height);
    ctx.drawImage(p, (W - p.width * k) / 2, (H - p.height * k) / 2, p.width * k, p.height * k);
    // 밝은 사진 위에서도 선과 글자가 읽히게 어둡게 덮는다
    ctx.fillStyle = "rgba(0,0,0,.28)";
    ctx.fillRect(0, 0, W, H);
    const shade = ctx.createLinearGradient(0, H * 0.5, 0, H);
    shade.addColorStop(0, "rgba(0,0,0,0)");
    shade.addColorStop(1, "rgba(0,0,0,.6)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, H);
  }
  if (input.background === "clear" || input.background === "photo") {
    ctx.shadowColor = "rgba(0,0,0,.45)";
    ctx.shadowBlur = 14;
  }

  const M = 84;
  // 스토리는 위아래가 앱 버튼에 가려지므로 넉넉히 비운다
  const story = input.size === "story";
  const top = story ? 230 : M, bottom = H - (story ? 270 : M);

  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = text;
  ctx.font = `800 44px ${sans}`;
  ctx.fillText(tr("요런"), M, top + 36);
  if (input.demo) {
    ctx.font = `600 32px ${sans}`;
    ctx.fillStyle = sub;
    ctx.textAlign = "right";
    ctx.fillText(tr("예시 코스"), W - M, top + 34);
    ctx.textAlign = "left";
  }

  // 글자는 아래에서 위로 쌓고, 남은 자리를 그림에 준다
  let y = bottom;
  if (input.facts.length) {
    const col = (W - M * 2) / 3;
    input.facts.slice(0, 3).forEach((f, i) => {
      ctx.fillStyle = text;
      ctx.font = `700 54px ${num}`;
      ctx.fillText(f.value, M + col * i, y);
      ctx.fillStyle = sub;
      ctx.font = `600 28px ${sans}`;
      ctx.fillText(f.label, M + col * i, y - 58);
    });
    y -= 128;
  }
  if (input.distance) {
    ctx.fillStyle = text;
    ctx.font = `700 176px ${num}`;
    ctx.fillText(input.distance.value, M - 4, y);
    const w = ctx.measureText(input.distance.value).width;
    ctx.font = `700 64px ${num}`;
    ctx.fillText(input.distance.unit, M + w + 14, y);
    y -= 164;
  }
  if (input.title) {
    ctx.fillStyle = text;
    ctx.font = `800 52px ${sans}`;
    ctx.fillText(cutText(ctx, input.title, W - M * 2), M, y);
    y -= 60;
  }

  const stroke = 16, artTop = top + 90;
  const art = { x: M + stroke, y: artTop, width: W - (M + stroke) * 2, height: Math.max(120, y - 40 - artTop) };
  ctx.strokeStyle = ctx.fillStyle = cardStroke(input.strokeColor, input.background);
  ctx.lineWidth = stroke;
  ctx.lineCap = ctx.lineJoin = "round";
  // 구간마다 따로 그린다. 끊긴 곳을 이어 달린 것처럼 보이게 하지 않는다.
  for (const line of fitLines(input.lines, input.rotationDeg, art)) {
    ctx.beginPath();
    if (line.every(([x, v]) => x === line[0][0] && v === line[0][1])) {
      ctx.arc(line[0][0], line[0][1], stroke * 0.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      line.forEach(([x, v], i) => (i ? ctx.lineTo(x, v) : ctx.moveTo(x, v)));
      ctx.stroke();
    }
  }
}

export const canvasPng = (canvas: HTMLCanvasElement) =>
  new Promise<File>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(new File([b], "yorun-card.png", { type: "image/png" })) : reject(new Error("png_encode_failed"))), "image/png"),
  );
