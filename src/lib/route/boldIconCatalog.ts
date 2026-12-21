// E3 실험용 어휘 B (reports/discovery-review-20261108/protocol-e3.md).
// 기존 25종(diversityCatalog, 동결)은 바꾸지 않는다. 유지 11종은 같은 틀 객체를 그대로 쓰고,
// 새 14종은 단위 좌표 다각형으로 그린 실루엣 가설이다. 사람이 알아본다는 측정값이 아니다.
import { DIVERSITY_CATALOG, type DiversityItem } from './diversityCatalog';
import { polylineLength, sharpVertices, type ShapeDef } from './shapes';

type XY = [number, number];

/** 사전 등록 규칙으로 정한 유지 11종 (대상 일치 명확 기록이 있는 종) */
export const KEPT_KEYS = ['fish', 'dog', 'giraffe', 'duck', 'tree', 'car', 'airplane', 'tshirt', 'pants', 'hammer', 'chair'] as const;

/** 반원·호를 다각형 점으로 (중심, 반지름, 시작·끝 각도 도) */
function arc(cx: number, cy: number, rx: number, ry: number, fromDeg: number, toDeg: number, steps: number): XY[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = ((fromDeg + ((toDeg - fromDeg) * i) / steps) * Math.PI) / 180;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)] as XY;
  });
}

const NEW_ICONS: { key: string; name: string; kind: 'animal' | 'object'; points: XY[]; features: string; names: string[] }[] = [
  { key: 'boot', name: '장화', kind: 'object', features: '세로 목과 앞으로 뻗은 발',
    points: [[-0.32, 0.5], [0.06, 0.5], [0.06, -0.12], [0.4, -0.2], [0.5, -0.32], [0.5, -0.5], [-0.32, -0.5]],
    names: ['장화', '부츠', '신발', '구두', 'boot'] },
  { key: 'tooth', name: '어금니', kind: 'object', features: '울퉁불퉁한 머리와 두 뿌리',
    points: [[-0.4, 0.32], [-0.22, 0.5], [0, 0.4], [0.22, 0.5], [0.4, 0.32], [0.36, -0.02], [0.24, -0.5], [0.1, -0.5], [0, -0.14], [-0.1, -0.5], [-0.24, -0.5], [-0.36, -0.02]],
    names: ['어금니', '치아', '이빨', '이', 'tooth', 'molar'] },
  { key: 'pig', name: '돼지', kind: 'animal', features: '통통한 몸통·납작한 코·귀·짧은 다리',
    points: [[-0.45, 0.12], [-0.34, 0.28], [0.12, 0.3], [0.18, 0.42], [0.27, 0.3], [0.4, 0.22], [0.5, 0.12], [0.5, -0.04], [0.38, -0.06], [0.33, -0.16], [0.3, -0.36], [0.17, -0.36], [0.14, -0.18], [-0.2, -0.18], [-0.23, -0.36], [-0.36, -0.36], [-0.4, -0.1], [-0.5, -0.02]],
    names: ['돼지', 'pig'] },
  { key: 'sailboat', name: '돛단배', kind: 'object', features: '삼각 돛과 사다리꼴 선체',
    points: [[-0.5, -0.18], [-0.06, -0.18], [-0.06, 0.5], [0.4, -0.08], [0.06, -0.08], [0.06, -0.18], [0.5, -0.18], [0.34, -0.46], [-0.34, -0.46]],
    names: ['배', '돛단배', '요트', '보트', '범선', '선박', 'boat', 'sailboat'] },
  { key: 'seal', name: '물개', kind: 'animal', features: '치켜든 머리·지느러미·꼬리',
    points: [[0.28, 0.5], [0.42, 0.42], [0.48, 0.3], [0.32, 0.24], [0.3, 0.0], [0.42, -0.26], [0.24, -0.3], [-0.22, -0.3], [-0.42, -0.2], [-0.5, -0.36], [-0.5, -0.04], [-0.34, -0.1], [0.04, 0.04], [0.16, 0.3], [0.18, 0.44]],
    names: ['물개', '바다표범', 'seal'] },
  { key: 'cow', name: '소', kind: 'animal', features: '뿔·긴 다리·꼬리',
    points: [[-0.45, 0.25], [0.25, 0.25], [0.3, 0.4], [0.35, 0.27], [0.5, 0.2], [0.5, 0.04], [0.32, 0.02], [0.3, -0.45], [0.2, -0.45], [0.18, -0.12], [-0.25, -0.12], [-0.27, -0.45], [-0.37, -0.45], [-0.42, 0.0], [-0.5, -0.16], [-0.47, 0.1]],
    names: ['소', '젖소', '황소', 'cow'] },
  { key: 'castle', name: '성', kind: 'object', features: '양쪽 탑의 성가퀴와 아래 문',
    points: [[-0.5, -0.5], [-0.1, -0.5], [-0.1, -0.24], [0.1, -0.24], [0.1, -0.5], [0.5, -0.5], [0.5, 0.5], [0.37, 0.5], [0.37, 0.38], [0.26, 0.38], [0.26, 0.5], [0.15, 0.5], [0.15, 0.12], [-0.15, 0.12], [-0.15, 0.5], [-0.26, 0.5], [-0.26, 0.38], [-0.37, 0.38], [-0.37, 0.5], [-0.5, 0.5]],
    names: ['성', '성채', '요새', 'castle'] },
  { key: 'hanger', name: '옷걸이', kind: 'object', features: '넓은 삼각형과 위의 고리',
    points: [[-0.5, -0.3], [0.5, -0.3], [0.06, 0.04], [0.06, 0.34], [0.2, 0.34], [0.2, 0.5], [-0.06, 0.5], [-0.06, 0.04]],
    names: ['옷걸이', 'hanger'] },
  { key: 'deer', name: '사슴', kind: 'animal', features: '갈라진 뿔·목·긴 다리',
    points: [[-0.42, 0.0], [0.14, 0.0], [0.18, 0.24], [0.1, 0.36], [0.06, 0.5], [0.18, 0.42], [0.24, 0.5], [0.28, 0.38], [0.46, 0.3], [0.32, 0.2], [0.3, -0.04], [0.32, -0.5], [0.22, -0.5], [0.2, -0.2], [-0.25, -0.2], [-0.27, -0.5], [-0.37, -0.5], [-0.42, -0.12]],
    names: ['사슴', '순록', 'deer'] },
  { key: 'balloon', name: '풍선', kind: 'object', features: '둥근 몸과 아래 매듭·줄',
    points: [...arc(0, 0.16, 0.3, 0.34, -70, 250, 16), [-0.03, -0.26], [-0.03, -0.5], [0.03, -0.5], [0.03, -0.26]],
    names: ['풍선', 'balloon'] },
  { key: 'umbrella', name: '우산', kind: 'object', features: '둥근 덮개와 J자 손잡이',
    points: [...arc(0, 0.04, 0.5, 0.46, 180, 0, 12), [0.05, 0.04], [0.05, -0.4], [-0.12, -0.5], [-0.26, -0.4], [-0.18, -0.34], [-0.11, -0.41], [-0.05, -0.38], [-0.05, 0.04]],
    names: ['우산', '양산', 'umbrella'] },
  { key: 'mushroom', name: '버섯', kind: 'object', features: '넓은 갓과 굵은 기둥',
    points: [...arc(0, -0.02, 0.5, 0.5, 180, 0, 12), [0.18, -0.02], [0.2, -0.5], [-0.2, -0.5], [-0.18, -0.02]],
    names: ['버섯', 'mushroom'] },
  { key: 'mitten', name: '벙어리장갑', kind: 'object', features: '네 손가락 덩어리와 옆 엄지',
    points: [[-0.28, -0.5], [0.32, -0.5], [0.32, 0.3], [0.17, 0.5], [-0.13, 0.5], [-0.28, 0.3], [-0.28, 0.2], [-0.4, 0.32], [-0.5, 0.22], [-0.28, -0.06]],
    names: ['벙어리장갑', '장갑', '손모아장갑', 'mitten', 'glove'] },
  { key: 'bell', name: '종', kind: 'object', features: '벌어진 아래·좁은 위·추',
    points: [[-0.46, -0.34], [-0.08, -0.34], [-0.06, -0.48], [0.06, -0.48], [0.08, -0.34], [0.46, -0.34], [0.34, -0.22], [0.3, 0.2], [0.12, 0.4], [0.06, 0.5], [-0.06, 0.5], [-0.12, 0.4], [-0.3, 0.2], [-0.34, -0.22]],
    names: ['종', '벨', '방울', 'bell'] },
];

/** objectTemplates.ts와 같은 정규화: 외접 사각형 중심 0, 긴 변 1, 닫힌 고리 */
function toShape(name: string, raw: XY[]): ShapeDef {
  const xs = raw.map((p) => p[0]), ys = raw.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const extent = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const points: XY[] = raw.map(([x, y]) => [(x - cx) / extent, (y - cy) / extent]);
  points.push([...points[0]]);
  return { id: 'custom', name, emoji: '', kind: 'object', corners: true, points, perimeter: polylineLength(points), features: sharpVertices(points) };
}

export const NEW_ICON_ITEMS: DiversityItem[] = NEW_ICONS.map((icon) => ({
  key: icon.key, kind: icon.kind, shape: toShape(icon.name, icon.points), aliases: [icon.key],
  freeNameAliases: icon.names, identifyingFeatures: icon.features,
  roadRisk: 'E3 신규 틀: 도로 위험 미검토', ambiguity: 'E3 신규 틀: 이상적 틀의 판독성은 대조 그림으로 따로 잰다',
}));

export const BOLD_ICON_CATALOG: DiversityItem[] = [
  ...KEPT_KEYS.map((key) => {
    const item = DIVERSITY_CATALOG.find((c) => c.key === key);
    if (!item) throw new Error(`Missing kept icon: ${key}`);
    return item;
  }),
  ...NEW_ICON_ITEMS,
];
