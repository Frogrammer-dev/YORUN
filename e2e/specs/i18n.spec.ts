// 영어·일본어 화면에 한국어가 남지 않는지, 고른 언어가 유지되는지 확인한다
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures";
import { translate } from "../../src/lib/i18n/core";
import { en } from "../../src/lib/i18n/messages/en";
import { ja } from "../../src/lib/i18n/messages/ja";

const PAGES = ["/", "/routes", "/running", "/community", "/room", "/run", "/contents", "/login", "/settings", "/share/none", "/nowhere"];

/** 화면 글자와 보조 기기용 이름에 남은 한국어 (언어 목록의 '한국어'는 제외) */
const leftovers = () => {
  const hangul = /[가-힣]/, found: string[] = [];
  const skip = (e: Element | null) => !!e?.closest("script, style, option[lang], .leaflet-container canvas");
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (hangul.test(n.textContent ?? "") && !skip(n.parentElement)) found.push(n.textContent!.trim());
  }
  for (const e of document.querySelectorAll("[aria-label], [title], [placeholder]")) {
    for (const a of ["aria-label", "title", "placeholder"]) if (hangul.test(e.getAttribute(a) ?? "")) found.push(`${a}=${e.getAttribute(a)}`);
  }
  if (hangul.test(document.title)) found.push(`title: ${document.title}`);
  return found;
};

async function clean(page: Page, where: string) {
  expect(await page.evaluate(leftovers), where).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${where} 가로 넘침`).toBeLessThanOrEqual(0);
}

for (const [locale, lang] of [["en-US", "en"], ["ja-JP", "ja"]] as const) {
  test.describe(lang, () => {
    test.use({ locale });
    test("브라우저 언어를 따르고 한국어가 남지 않는다 @mobile", async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => { if (/hydrat|did not match/i.test(m.text())) errors.push(m.text()); });
      for (const path of PAGES) {
        await page.goto(path);
        await expect(page.locator("html")).toHaveAttribute("lang", lang);
        await page.waitForTimeout(700);
        await clean(page, path);
      }
      expect(errors).toEqual([]);
    });

    const t = (key: string) => translate(lang, lang === "en" ? en : ja, key);

    test("코스 찾기부터 달리기 완료까지 한국어가 남지 않는다 @mobile", async ({ page }) => {
      await page.route("**/api/recognition", async (route) => {
        const { lines } = route.request().postDataJSON() as { lines: unknown[] };
        await route.fulfill({ json: { results: lines.map((_, i) => ({ name: "tiger", label: "호랑이", prob: 0.95, accepted: i === 0, model: "clip" })) } });
      });
      await page.goto("/routes");
      await page.locator(".leaflet-container").waitFor();
      await page.getByRole("button", { name: t("조건 더 보기") }).click();
      await clean(page, "조건");
      await page.getByRole("button", { name: t("지금 보이는 지도에서 코스 찾기") }).click();
      await page.locator(".cand").first().waitFor({ timeout: 90_000 });
      await page.locator(".cand").first().click();
      await page.waitForTimeout(1500);
      await clean(page, "코스 결과");
      await page.screenshot({ path: test.info().outputPath("result.png") });
      await page.getByRole("button", { name: t("(체험) 완주하기") }).first().click();
      await expect(page.getByRole("heading", { name: t("체험 완주!") })).toBeVisible();
      await clean(page, "체험 완주");
      await page.getByRole("button", { name: t("다른 코스 보기") }).click();
      await page.getByRole("button", { name: t("이 코스로 달리기") }).first().click();
      await page.waitForURL("**/run");
      await page.waitForTimeout(1000);
      await clean(page, "달리기 준비");
      await page.getByRole("button", { name: t("시작"), exact: true }).click();
      for (let i = 1; i <= 6; i++) {
        await page.context().setGeolocation({ latitude: 35.1545 + i * 0.00013, longitude: 129.114, accuracy: 8 });
        await page.waitForTimeout(2300);
      }
      await clean(page, "달리는 중");
      await page.screenshot({ path: test.info().outputPath("run.png") });
      await page.getByRole("button", { name: t("종료"), exact: true }).click();
      await clean(page, "종료 확인");
      await page.getByRole("button", { name: t("한 번 더 눌러 종료") }).click();
      await expect(page.getByRole("heading", { name: t("달리기 완료") })).toBeVisible();
      await clean(page, "달리기 완료");
    });

    test("작품과 공유 카드에 한국어가 남지 않는다 @mobile", async ({ page }) => {
      await page.goto("/contents");
      await page.waitForLoadState("networkidle");
      await page.locator('input[type="file"]').setInputFiles(join("samples", "01-heart-single-segment.gpx"));
      await clean(page, "가져오기");
      await page.getByRole("button", { name: t("작품 만들기") }).click();
      await expect(page.locator(".scene-item")).toHaveCount(1);
      await clean(page, "작품방");
      await page.locator(".scene-item").first().focus();
      await page.keyboard.press("Enter");
      await page.waitForTimeout(500);
      await clean(page, "작품 상세");
      await page.getByRole("button", { name: t("공유 카드 만들기") }).last().click();
      await expect(page.getByRole("dialog", { name: t("공유 카드") }).locator("canvas")).toBeVisible();
      await clean(page, "공유 카드");
      await page.screenshot({ path: test.info().outputPath("card.png") });
    });

    test("커뮤니티에 한국어가 남지 않는다 @mobile", async ({ page }) => {
      test.skip(!process.env.YORUN_TEST_LOCAL_FEED, "Supabase 미설정 개발 서버에서만 실행");
      const click = (key: string) => page.getByRole("button", { name: t(key), exact: true }).first().click();
      const id = lang + String(Date.now()).slice(-7);
      await page.addInitScript(() => localStorage.setItem("runcanvas.runLog", JSON.stringify([
        { id: 123, finishedAt: Date.now(), meters: 5000, activeMs: 1500000, onCourse: true, shapeName: "하트", shape: [[[0, 0], [1000, 0], [500, 900]]] },
      ])));
      await page.goto("/community?run=123");
      await clean(page, "기록 올리기");
      await click("피드에 올리기");
      await expect(page.getByText(t("피드에 기록을 올렸어요."))).toBeVisible();
      await clean(page, "피드");
      await page.screenshot({ path: test.info().outputPath("feed.png") });
      await click("내 프로필");
      await click("프로필 편집");
      await clean(page, "프로필 편집");
      await page.getByLabel(t("별명")).fill(id);
      await page.getByLabel(t("활동 지역")).selectOption("부산");
      await click("프로필 저장");
      await expect(page.getByText(t("프로필을 저장했어요."))).toBeVisible();
      await clean(page, "프로필");
      await click("닫기");
      await click("지역 크루");
      await click("크루 만들기");
      await clean(page, "크루 만들기");
      await page.getByLabel(t("크루 이름")).fill("crew " + id);
      await page.getByLabel(t("지역"), { exact: true }).selectOption("부산");
      await click("크루 개설");
      await expect(page.getByRole("heading", { name: "crew " + id })).toBeVisible();
      await clean(page, "크루");
      await page.getByRole("article").filter({ hasText: id }).getByText(t("크루 모임")).click();
      await click("모집하기");
      await clean(page, "모집하기");
      await page.getByLabel(t("모임 이름")).fill("run " + id);
      await page.locator('input[type="datetime-local"]').fill(new Date(Date.now() + 172800000).toISOString().slice(0, 16));
      await page.getByLabel(t("만나는 곳")).fill("beach");
      await click("모집 등록");
      await expect(page.getByText("beach")).toBeVisible();
      await clean(page, "모임");
      await page.screenshot({ path: test.info().outputPath("meetup.png") });
    });
  });
}

test("고른 언어가 바로 바뀌고 다음 방문에도 유지된다 @mobile", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "오늘도 그려볼까요?" })).toBeVisible();
  await page.getByLabel("언어").selectOption("ja");
  await expect(page.getByRole("heading", { name: "今日も描きますか？" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  await page.goto("/community");
  await expect(page.getByRole("heading", { name: "ランニングコミュニティ" })).toBeVisible();
  await page.goto("/login");
  await page.getByLabel("言語").selectOption("en");
  await expect(page.getByRole("heading", { name: "Continue with a YORUN account" })).toBeVisible();
});
