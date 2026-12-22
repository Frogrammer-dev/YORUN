// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { CustomShapeInput } from "@/components/route/CustomShapeInput";

Element.prototype.scrollIntoView = () => {}; // jsdom에는 없다
afterEach(() => vi.unstubAllGlobals());

async function generate(fetcher: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(fetcher));
  const onChange = vi.fn();
  render(<CustomShapeInput value={null} onChange={onChange} />);
  await userEvent.click(screen.getByRole("tab", { name: "글자·설명" }));
  await userEvent.type(screen.getByLabelText("어떤 모습으로 달릴까요?"), "앉아 있는 고양이");
  await userEvent.click(screen.getByRole("button", { name: "윤곽 만들기" }));
  const text = (await screen.findByRole("alert")).textContent;
  expect(onChange.mock.calls.every(([group]) => group === null)).toBe(true);
  return text;
}

it("shows the cause code and request number when generation fails", async () => {
  expect(await generate(async () => Response.json({ code: "review_quota", message: "이미지 생성에 실패했어요. 잠시 후 다시 시도해 주세요.", requestId: "2b34fb73-b6c4-4c72" }, { status: 503 })))
    .toBe("이미지 생성에 실패했어요. 잠시 후 다시 시도해 주세요. (오류 코드: review_quota · 요청 번호: 2b34fb73)");
});
it("still gives a code when the server answer is unreadable or missing", async () => {
  expect(await generate(async () => new Response("<html>", { status: 504 }))).toContain("오류 코드: http_504");
});
it("names a connection failure", async () => {
  expect(await generate(async () => { throw new TypeError("Failed to fetch"); })).toContain("오류 코드: network");
});
it("keeps guidance about the user's own input free of codes", async () => {
  expect(await generate(async () => Response.json({ code: "outline_only", message: "코스로 만들고 싶은 그림이나 글자만 설명해 주세요.", requestId: "x" }, { status: 422 })))
    .toBe("코스로 만들고 싶은 그림이나 글자만 설명해 주세요.");
});
