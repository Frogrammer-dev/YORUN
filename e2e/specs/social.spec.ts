import { expect, test, type Page } from "@playwright/test";

const click = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

test("@mobile 러너 프로필과 팔로우, 지역 크루에서 함께 달리기", async ({ page, browser, baseURL }) => {
  test.skip(!process.env.YORUN_TEST_LOCAL_FEED, "Supabase 미설정 개발 서버에서만 실행");
  const suffix = String(Date.now()).slice(-8);
  const name = "아침러너" + suffix;
  const crew = "광안리" + suffix;
  const other = await browser.newPage({ baseURL, viewport: { width: 360, height: 780 } });
  try {
    await page.goto("/community");
    await expect(page.getByText(/개발용 피드/)).toBeVisible();
    await click(page, "내 프로필");
    await click(page, "프로필 편집");
    await page.getByLabel("별명").fill(name);
    await page.getByLabel("활동 지역").selectOption("부산");
    await page.getByLabel("자기소개").fill("아침에 달려요");
    await click(page, "프로필 저장");
    await expect(page.getByText("아침에 달려요")).toBeVisible();
    await click(page, "닫기");
    await click(page, "지역 크루");
    await click(page, "크루 만들기");
    await page.getByLabel("크루 이름").fill(crew);
    await page.getByLabel("지역", { exact: true }).selectOption("부산");
    await click(page, "크루 개설");
    await page.getByRole("article").filter({ hasText: crew }).getByText("크루 모임").click();
    await click(page, "모집하기");
    await page.getByLabel("모임 이름").fill("바다 보며 달리기");
    await page.getByLabel(/출발 일시/).fill(new Date(Date.now()+172800000).toISOString().slice(0,16));
    await page.getByLabel("만나는 곳").fill("해변 광장");
    await page.getByLabel("주최자 포함 정원").fill("2");
    await click(page, "모집 등록");
    await expect(page.getByText("해변 광장")).toBeVisible();

    await other.goto("/community");
    await click(other, "지역 크루");
    await other.getByLabel("지역 필터").selectOption("부산");
    const card = other.getByRole("article").filter({hasText:crew});
    await card.getByText("크루장 · " + name).click();
    await click(other,"팔로우");
    await expect(other.getByText("팔로우 취소")).toBeVisible();
    await click(other,"닫기");
    await card.getByText("가입하기").click();
    await card.getByText("크루 모임").click();
    await click(other,"참여하기");
    await click(other,"참가자 2/2명 ›");
    await expect(other.getByRole("dialog").getByText(name)).toBeVisible();
    await click(other,"닫기");
    await click(other,"함께 달리기");
    await click(other,"내 일정");
    await expect(other.getByText("해변 광장")).toBeVisible();
    expect(await other.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await click(other,"참여 취소");
    await expect(other.getByText("해변 광장")).toHaveCount(0);
    await click(other,"내 프로필");
    await click(other,"내가 팔로우한 러너");
    await other.getByRole("dialog").getByText(name).click();
    await click(other,"팔로우 취소");
    await expect(other.getByRole("button",{ name: "팔로우", exact: true })).toBeVisible();
    await click(other,"닫기");
    page.on("dialog", d => d.accept());
    await click(page,"모임 취소");
    await expect(page.getByText("해변 광장")).toHaveCount(0);
    await click(page,"지역 크루");
    await page.getByRole("article").filter({hasText:crew}).getByText("크루 해산").click();
    await expect(page.getByRole("heading",{name:crew})).toHaveCount(0);
  } finally {
    await other.close();
  }
});

test("@mobile 공개 모임 정원 마감과 참여 취소 후 재모집", async ({ page, browser, baseURL }) => {
  test.skip(!process.env.YORUN_TEST_LOCAL_FEED, "Supabase 미설정 개발 서버에서만 실행");
  const title = "공원 한 바퀴 " + Date.now();
  const guest = await browser.newPage({ baseURL });
  const next = await browser.newPage({ baseURL });
  const item = (p: Page) => p.getByRole("article").filter({hasText: title});
  try {
    await page.goto("/community");
    await expect(page.getByText(/개발용 피드/)).toBeVisible();
    await click(page, "함께 달리기");
    await click(page, "모집하기");
    await page.getByLabel("모임 이름").fill(title);
    await page.getByLabel("지역", { exact: true }).selectOption("서울");
    await page.getByLabel(/출발 일시/).fill(new Date(Date.now()+172800000).toISOString().slice(0,16));
    await page.getByLabel("만나는 곳").fill("공원 정문");
    await page.getByLabel("거리 (km)").fill("3.5");
    await page.getByLabel("주최자 포함 정원").fill("2");
    await click(page, "모집 등록");
    await expect(item(page)).toContainText("3.5 km");
    await guest.goto("/community");
    await click(guest,"함께 달리기");
    await item(guest).getByText("참여하기").click();
    await expect(item(guest)).toContainText("참가자 2/2명");
    await next.goto("/community");
    await click(next,"함께 달리기");
    await expect(item(next).getByText("모집 마감")).toBeDisabled();
    await item(guest).getByText("참여 취소").click();
    await expect(item(guest).getByText("참여하기")).toBeEnabled();
    await click(next,"새로고침");
    await expect(item(next).getByText("참여하기")).toBeEnabled();
  } finally {
    if (await item(page).getByText("모임 취소").isVisible()) {
      page.once("dialog", d => d.accept());
      await item(page).getByText("모임 취소").click();
      await expect(item(page)).toHaveCount(0);
    }
    await Promise.all([guest.close(),next.close()]);
  }
});
