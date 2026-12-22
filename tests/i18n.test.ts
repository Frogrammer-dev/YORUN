import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { DOODLE_KO } from "@/lib/art/doodleNames";
import { COMPOSED, pickLocale, translate } from "@/lib/i18n/core";
import { en } from "@/lib/i18n/messages/en";
import { ja } from "@/lib/i18n/messages/ja";

const HANGUL = /[가-힣]/;
/** 화면에 나오지 않는 한국어: 종료된 게임, 평가·연구 자료, 입력 검사 규칙, 개발자용 검증 문구 */
const SKIP = /lib\/battle\/(?!trialRecords)|components\/(battle|derby)\/|api\/(duel|derby|battle-run|booth|retired)\/|lib\/eval\/|lib\/i18n\/|doodleNames|objectTemplates|diversityCatalog|boldIconCatalog|contracts\/schemas|roadReferenceProvider|roadMap|server\/battle|guestName|routeHypotheses/;

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => {
  const p = path.posix.join(dir, f.name);
  return f.isDirectory() ? files(p) : /\.tsx?$/.test(f.name) && !SKIP.test(p) ? [p] : [];
});

function scan() {
  const keys = new Set<string>(), raw: string[] = [];
  for (const file of files("src")) {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (n: ts.Node) => {
      const at = () => `${file}:${source.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
      if (ts.isJsxText(n) && HANGUL.test(n.text)) raw.push(`${at()} ${n.text.trim()}`);
      else if (ts.isTemplateExpression(n)) {
        const shape = n.head.text + n.templateSpans.map((s) => `{}${s.literal.text}`).join("");
        if (HANGUL.test(shape) && !COMPOSED.some((c) => c.replace(/\{\w+\}/g, "{}") === shape)) raw.push(`${at()} ${shape}`);
      } else if (ts.isStringLiteralLike(n) && HANGUL.test(n.text) && !ts.isLiteralTypeNode(n.parent)) keys.add(n.text);
      ts.forEachChild(n, visit);
    };
    visit(source);
  }
  return { keys, raw };
}

const params = (s: string) => [...new Set([...s.matchAll(/\{(\w+)[|}]/g)].map((m) => m[1]))].sort();

describe("번역 누락", () => {
  const { keys, raw } = scan();
  for (const word of [...Object.values(DOODLE_KO), ...COMPOSED]) keys.add(word);

  it("화면 문구는 t() 또는 tr()을 거친다", () => expect(raw).toEqual([]));

  for (const [name, messages] of Object.entries({ en, ja })) {
    it(`${name}: 모든 문구가 있고 남는 열쇠가 없다`, () => {
      expect([...keys].filter((k) => !(k in messages))).toEqual([]);
      expect(Object.keys(messages).filter((k) => !keys.has(k))).toEqual([]);
    });
    it(`${name}: 끼워 넣는 값이 원문과 같고 한국어가 남지 않는다`, () => {
      const wrong = Object.entries(messages).filter(([k, v]) => k !== "회" && params(k).join() !== params(v).join());
      expect(wrong).toEqual([]);
      expect(Object.values(messages).filter((v) => HANGUL.test(v))).toEqual([]);
    });
  }
});

describe("언어 고르기", () => {
  it("직접 고른 언어가 브라우저 언어보다 앞선다", () => {
    expect(pickLocale("ja", "ko-KR,ko;q=0.9")).toBe("ja");
    expect(pickLocale("xx", "ko-KR,ko;q=0.9")).toBe("ko");
  });
  it("선호 순서대로 찾고, 지원하지 않는 언어는 영어, 정보가 없으면 한국어다", () => {
    expect(pickLocale(undefined, "en;q=0.5, ja-JP;q=0.9")).toBe("ja");
    expect(pickLocale(undefined, "fr-FR,fr;q=0.9,ko;q=0.3")).toBe("ko");
    expect(pickLocale(undefined, "fr-FR,fr;q=0.9")).toBe("en");
    expect(pickLocale(undefined, null)).toBe("ko");
    expect(pickLocale(undefined, "*")).toBe("ko");
  });
});

describe("문구 만들기", () => {
  it("영어 단수·복수를 가른다", () => {
    expect(translate("en", en, "찾은 코스 {count}개", { count: 1 })).toBe("1 course found");
    expect(translate("en", en, "찾은 코스 {count}개", { count: 3 })).toBe("3 courses found");
  });
  it("완성된 문장으로 온 값도 옮긴다", () => {
    expect(translate("en", en, "하트 맞춰 보기")).toBe("Fitting Heart");
    expect(translate("ja", ja, "요청이 많아요. 12초 뒤에 다시 시도해 주세요.")).toContain("12秒後");
  });
  it("모르는 문구는 그대로, 비어 있는 값은 지운다", () => {
    expect(translate("en", en, "광안리 아침 산책")).toBe("광안리 아침 산책");
    expect(translate("ko", {}, "가{x}나", { x: false })).toBe("가나");
  });
});
