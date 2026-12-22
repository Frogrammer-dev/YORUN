import { expect, test } from "@playwright/test";

test("@mobile 개발 피드에서 두 러너가 기록 공유, 응원, 댓글, 삭제", async ({ page, browser, baseURL }) => {
  test.skip(!process.env.YORUN_TEST_LOCAL_FEED, "Supabase 미설정 개발 서버에서만 실행");
  const message = "강변 한 바퀴 " + Date.now();
  await page.addInitScript(() => localStorage.setItem("runcanvas.runLog", JSON.stringify([
    { id: 123, finishedAt: Date.now(), meters: 5000, activeMs: 1500000, onCourse: true, shape: [[[0, 0], [1000, 500], [0, 1000]]] },
  ])));
  await page.goto("/community?run=123");
  await expect(page.getByText(/개발용 피드/)).toBeVisible();
  await expect(page.getByRole("form", { name: "기록 공유" }).getByText("25:00")).toBeVisible();
  await expect(page.getByLabel("공개 안 함")).toBeChecked();
  await page.getByLabel("그림 공개").check();
  await expect(page.getByRole("img", { name: "공개할 그림 미리보기" })).toBeVisible();
  await page.getByLabel("러닝 한마디").fill(message);
  const sent = page.waitForRequest(r => r.url().endsWith("/api/community") && r.postDataJSON().kind === "post");
  await page.getByRole("button", { name: "피드에 올리기" }).click();
  expect((await sent).postDataJSON()).toEqual({ kind: "post", meters: 5000, seconds: 1500, drawing: true, body: message, shape: [[[0, 0], [1000, 500], [0, 1000]]] });
  const mine = page.getByRole("article").filter({ hasText: message });
  await expect(mine).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "피드에 기록을 올렸어요." })).toBeVisible();
  const other = await browser.newPage({ baseURL, viewport: { width: 360, height: 780 } });
  try {
    await other.goto("/community");
    const card = other.getByRole("article").filter({ hasText: message });
    await expect(card).toBeVisible();
    await expect(card.getByText("글 삭제")).toHaveCount(0);
    await expect(card.getByRole("img", { name: /달린 그림/ })).toBeVisible();
    await expect(card.getByText("그림 숨기기")).toHaveCount(0);
    await card.getByText("응원 0").click();
    await expect(card.getByRole("button", { name: "응원 1" })).toHaveAttribute("aria-pressed", "true");
    await card.getByText("댓글 0").click();
    await card.getByLabel("댓글").fill("수고했어요!");
    await card.getByText("등록").click();
    await expect(card.getByText("수고했어요!")).toBeVisible();
    await page.getByText("내 글", { exact: true }).click();
    await mine.getByText("댓글 1").click();
    await expect(mine.getByText("수고했어요!")).toBeVisible();
    await expect(mine.getByText("댓글 삭제")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    page.once("dialog", d => d.accept());
    await mine.getByText("그림 숨기기").click();
    await expect(mine.getByRole("img", { name: /달린 그림/ })).toHaveCount(0);
    page.once("dialog", d => d.accept());
    await mine.getByText("글 삭제").click();
    await expect(mine).toHaveCount(0);
    await other.getByRole("button", { name: "새로고침" }).click();
    await expect(card).toHaveCount(0);
  } finally {
    await other.close();
  }
});
