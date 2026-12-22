// 공유 카드: 작품 한 점을 SNS 비율의 이미지로 저장한다
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";

async function openCard(page: Page) {
  await page.goto("/contents");
  await page.waitForLoadState("networkidle");
  await page.locator('input[type="file"]').setInputFiles(join("samples", "01-heart-single-segment.gpx"));
  await page.getByRole("button", { name: "작품 만들기" }).click();
  await expect(page.locator(".scene-item")).toHaveCount(1);
  await page.getByRole("button", { name: "공유 카드 만들기" }).first().click();
  return page.getByRole("dialog", { name: "공유 카드" });
}

/** 저장한 이미지를 풀어 크기와 투명한 정도를 본다 */
const inspect = (page: Page, base64: string) =>
  page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const c = document.createElement("canvas");
    c.width = image.width;
    c.height = image.height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const px = ctx.getImageData(0, 0, c.width, c.height).data;
    let drawn = 0;
    for (let i = 3; i < px.length; i += 4) if (px[i] > 0) drawn++;
    return { width: c.width, height: c.height, corner: px[3], drawn };
  }, base64);

test("공유 카드: 스토리 크기로 저장하고, 투명 배경은 그림과 글자만 남긴다", async ({ page }, info) => {
  const dialog = await openCard(page);
  // 가져온 파일에는 운동 시간이 없으므로 지어내지 않는다
  await expect(dialog.getByRole("button", { name: "시간·페이스" })).toHaveCount(0);
  const save = async (name: string) => {
    const [dl] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "이미지 저장" }).click()]);
    const path = info.outputPath(name);
    await dl.saveAs(path);
    return inspect(page, readFileSync(path).toString("base64"));
  };
  expect(await save("story.png")).toMatchObject({ width: 1080, height: 1920, corner: 255 });
  await dialog.getByRole("button", { name: /정사각/ }).click();
  await dialog.getByRole("button", { name: "투명" }).click();
  const clear = await save("clear.png");
  expect(clear).toMatchObject({ width: 1080, height: 1080, corner: 0 });
  expect(clear.drawn).toBeGreaterThan(5000);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("공유 카드: 내 사진을 배경으로 쓰고, 사진이 아닌 파일은 알려 준다", async ({ page }) => {
  const dialog = await openCard(page);
  const input = dialog.locator('input[type="file"]');
  await input.setInputFiles({ name: "bad.png", mimeType: "image/png", buffer: Buffer.from("not an image") });
  await expect(dialog.getByRole("status")).toContainText("이 사진은 열 수 없어요");
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#c33"/></svg>';
  await input.setInputFiles({ name: "photo.svg", mimeType: "image/svg+xml", buffer: Buffer.from(svg) });
  await expect(dialog.getByRole("button", { name: "사진 바꾸기" })).toHaveAttribute("aria-pressed", "true");
  const [r, g] = await dialog.locator("canvas").evaluate((c: HTMLCanvasElement) => [...c.getContext("2d")!.getImageData(5, 5, 1, 1).data]);
  expect(r).toBeGreaterThan(g * 2);
});

test("공유 카드: 요런으로 달린 작품에는 시간과 페이스를 넣을 수 있다", async ({ page }) => {
  const dialog = await openCard(page);
  await dialog.getByRole("button", { name: "닫기" }).click();
  // 임시 보관함에 저장된 작품 번호를 달리기 기록에 잇는다 (달리기 종료 화면이 하는 일)
  await expect.poll(() => page.evaluate(() => new Promise<string | null>((resolve) => {
    const open = indexedDB.open("runcanvas");
    open.onsuccess = () => {
      const get = open.result.transaction("drafts").objectStore("drafts").get("guest");
      get.onsuccess = () => {
        const id = get.result?.artworks?.[0]?.id ?? null;
        if (id) localStorage.setItem("runcanvas.runLog", JSON.stringify([{ id: 1, finishedAt: 2, meters: 3000, activeMs: 1_080_000, onCourse: true, artworkId: id }]));
        resolve(id);
      };
    };
  }))).toBeTruthy();
  await page.getByRole("button", { name: "공유 카드 만들기" }).first().click();
  await expect(dialog.getByRole("button", { name: "시간·페이스" })).toHaveAttribute("aria-pressed", "true");
});

test("@mobile 360px 공유 카드: 미리보기와 저장 버튼이 화면 안에 있고 가로로 넘치지 않는다", async ({ page }) => {
  const dialog = await openCard(page);
  await expect(dialog.getByRole("button", { name: "이미지 저장" })).toBeInViewport({ ratio: 1 });
  await expect(dialog.locator("canvas")).toBeInViewport({ ratio: 1 });
  expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
});
