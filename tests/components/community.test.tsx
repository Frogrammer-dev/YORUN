// @vitest-environment jsdom
// 커뮤니티 화면: 불러오기 실패, 로그인 필요, 응원 되돌리기, 모임 마감, 게스트 안내
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Meet, Post } from "@/lib/community";

const state = vi.hoisted(() => ({ query: "", guest: false }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.query) }));
vi.mock("@/lib/client/supabaseBrowser", () => ({
  browserSupabase: () => ({ auth: { onAuthStateChange: (call: (event: string, session: unknown) => void) => {
    call("INITIAL_SESSION", { user: { is_anonymous: state.guest } });
    return { data: { subscription: { unsubscribe() {} } } };
  } } }),
}));
import { Community } from "@/components/Community";

const post: Post = { id: 1, runner: "r1", nickname: "아침러너", mine: false, body: "강변 한 바퀴", meters: 5000, seconds: 1500, drawing: true, created: new Date().toISOString(), cheers: 2, liked: false, comments: 0 };
const meet: Meet = { id: 7, runner: "r1", nickname: "아침러너", region: "부산", title: "바다 달리기", members: 1, capacity: 2, mine: false, joined: false, starts: new Date(Date.now() + 172800000).toISOString(), km: 5, place: "해변 광장", crew: null, club: null };
type Action = { kind: string; [key: string]: unknown };
let answer: (action: Action) => Response | Promise<Response>;
const ok = (data: unknown) => Response.json({ data, preview: false });
const bad = (message: string, status = 400) => Response.json({ message }, { status });
let sent: Action[] = [];

beforeEach(() => {
  Object.assign(state, { query: "", guest: false });
  sent = [];
  localStorage.clear();
  // jsdom에는 대화상자 열기와 닫기가 없다
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const action = JSON.parse(init.body as string) as Action;
    sent.push(action);
    return answer(action);
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

it("피드를 불러오지 못하면 빈 화면 대신 다시 시도를 보여 준다", async () => {
  answer = () => bad("잠시 쉬고 있어요.", 503);
  render(<Community />);
  expect((await screen.findByText("잠시 쉬고 있어요.")).getAttribute("role")).toBe("alert");
  expect(screen.queryByText("첫 번째 러닝을 기다리고 있어요")).toBeNull();
  answer = () => ok([]);
  await userEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(await screen.findByText("첫 번째 러닝을 기다리고 있어요")).toBeTruthy();
  expect(screen.queryByText("목록을 불러오지 못했어요")).toBeNull();
});

it("로그인하지 않았으면 로그인 입구와 게스트 6시간 안내를 보여 준다", async () => {
  answer = () => new Response(null, { status: 401 });
  render(<Community />);
  expect((await screen.findByRole("link", { name: "로그인하기" })).getAttribute("href")).toMatch(/^\/login\?next=/);
  expect(screen.getByText(/참여 6시간 뒤 자동으로 지워져요/)).toBeTruthy();
});

it("응원은 바로 표시하고, 저장에 실패하면 되돌리며 초점은 버튼에 남는다", async () => {
  let finish: (response: Response) => void = () => {};
  answer = a => a.kind === "cheer" ? new Promise(resolve => { finish = resolve; }) : ok([post]);
  render(<Community />);
  await userEvent.click(await screen.findByRole("button", { name: "응원 2" }));
  const pressed = screen.getByRole("button", { name: "응원 3" });
  expect(pressed.getAttribute("aria-pressed")).toBe("true");
  await act(async () => finish(bad("다시 시도해 주세요.")));
  expect(await screen.findByRole("button", { name: "응원 2" })).toBe(document.activeElement);
  expect(screen.getByText("다시 시도해 주세요.").closest("[role=alert]")).toBeTruthy();
});

it("댓글 등록에 실패해도 쓴 내용을 남기고 폼 안에 이유를 보여 준다", async () => {
  answer = a => a.kind === "comment" ? bad("요청이 많아요.", 429) : ok(a.kind === "thread" ? [] : [post]);
  render(<Community />);
  await userEvent.click(await screen.findByRole("button", { name: "댓글 0" }));
  const input = await screen.findByRole("textbox", { name: "댓글" });
  await userEvent.type(input, "수고했어요{Enter}");
  const thread = within(input.closest("section")!);
  expect((await thread.findByRole("alert")).textContent).toContain("요청이 많아요.");
  expect((input as HTMLInputElement).value).toBe("수고했어요");
});

it("모임은 일정, 장소, 남은 자리를 보여 주고, 그사이 마감되면 이유와 함께 목록을 맞춘다", async () => {
  state.query = "tab=meets";
  let members = 1;
  answer = a => {
    if (a.kind === "attend") { members = 2; return bad("모집이 마감됐어요. 다른 모임을 찾아보세요."); }
    return ok(a.kind === "meets" ? [{ ...meet, members }] : []);
  };
  render(<Community />);
  const card = within(await screen.findByRole("article", { name: "바다 달리기" }));
  for (const text of ["해변 광장", "5 km", "2일 뒤", "참가자 1/2명", "1자리 남았어요"]) expect(card.getByText(text)).toBeTruthy();
  await userEvent.click(card.getByRole("button", { name: "참여하기" }));
  const closed = await screen.findByRole("button", { name: "모집 마감" });
  expect((closed as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("정원이 찼어요")).toBeTruthy();
  await waitFor(() => expect(screen.getByText(/모집이 마감됐어요/).closest("[role=alert]")).toBeTruthy());
});

it("게스트에게만 자동 삭제를 알리고, 모임을 만들 때 한 번 더 알린다", async () => {
  Object.assign(state, { query: "tab=meets", guest: true });
  answer = () => ok([]);
  const { unmount } = render(<Community />);
  expect(await screen.findByText(/게스트로 참여 중이에요/)).toBeTruthy();
  await screen.findByText("예정된 러닝 모임이 없어요");
  await userEvent.click(screen.getByRole("button", { name: "모집하기" }));
  expect(screen.getByText(/출발 전이라도 참가 명단과 함께 게스트 참여 6시간 뒤 지워져요/)).toBeTruthy();
  expect(screen.getByText(/로그인한 모든 러너\(게스트 포함\)에게 보여요/)).toBeTruthy();
  unmount();
  state.guest = false;
  render(<Community />);
  await screen.findByText("예정된 러닝 모임이 없어요");
  expect(screen.queryByText(/게스트로 참여 중이에요/)).toBeNull();
});

it("팔로우 결과를 대화상자 안에서 알리고, 닫으면 피드를 새로 고친다", async () => {
  answer = a => ok(a.kind === "profile" ? { runner: "r1", nickname: "아침러너", region: "부산", bio: "", mine: false, followed: false, followers: 0, following: 0, posts: 1, meters: 5000 } : a.kind === "list" ? [post] : true);
  render(<Community />);
  await userEvent.click(await screen.findByRole("button", { name: "아침러너" }));
  const dialog = within(await screen.findByRole("dialog", { name: "러너 프로필" }));
  await userEvent.click(await dialog.findByRole("button", { name: "팔로우" }));
  expect(await dialog.findByRole("button", { name: "팔로우 취소" })).toBeTruthy();
  expect(dialog.getByRole("status").textContent).toContain("팔로우했어요");
  await userEvent.click(dialog.getByRole("button", { name: "닫기" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => expect(sent.filter(a => a.kind === "list")).toHaveLength(2));
});

const mine = { runner: "me", nickname: "옛이름", region: "부산", bio: "", mine: true, followed: false, followers: 0, following: 0, posts: 1, meters: 5000 };
const crew = { id: 3, runner: "me", nickname: "옛이름", region: "부산", title: "광안리 크루", intro: "", members: 1, mine: true, joined: true };

/** 서버의 별명을 기억하고, saveProfile 응답은 finish를 부를 때까지 미룬다. */
function profileServer() {
  let nickname = mine.nickname;
  let finish: (response: Response | Error) => void = () => {};
  answer = a => {
    if (a.kind === "saveProfile") return new Promise((resolve, reject) => {
      finish = response => {
        if (response instanceof Error) return reject(response);
        if (response.ok) nickname = String(a.nickname);
        resolve(response);
      };
    });
    return ok(a.kind === "profile" ? { ...mine, nickname } : a.kind === "list" ? [{ ...post, mine: true, nickname }] : a.kind === "crews" ? [{ ...crew, nickname }] : []);
  };
  return { finish: (response: Response | Error) => act(async () => finish(response)) };
}
const count = (kind: string) => sent.filter(a => a.kind === kind).length;

/** 새 별명 저장을 누른 상태로 둔다. */
async function startSaving() {
  await userEvent.click(screen.getByRole("button", { name: "내 프로필" }));
  await userEvent.click(await screen.findByRole("button", { name: "프로필 편집" }));
  const input = screen.getByRole("textbox", { name: "별명" });
  await userEvent.clear(input);
  await userEvent.type(input, "새이름");
  await userEvent.click(screen.getByRole("button", { name: "프로필 저장" }));
  expect(count("saveProfile")).toBe(1);
}
const escape = () => act(async () => { screen.getByRole("dialog").dispatchEvent(new Event("cancel", { cancelable: true })); });

it("저장 중에 닫으면 저장이 끝난 뒤에 피드를 새 별명으로 맞추고 결과를 알린다", async () => {
  const server = profileServer();
  render(<Community />);
  await screen.findByRole("button", { name: "옛이름 · 나" });
  await startSaving();
  await userEvent.click(screen.getByRole("button", { name: "닫기" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(count("list")).toBe(1);
  await server.finish(ok(true));
  expect(await screen.findByRole("button", { name: "새이름 · 나" })).toBeTruthy();
  expect(count("list")).toBe(2);
  expect(screen.getByText("프로필을 저장했어요.").closest("[role=status]")).toBeTruthy();
});

it("저장 중에 닫은 뒤 거절되면 목록은 그대로 두고 실패를 알린다", async () => {
  const server = profileServer();
  render(<Community />);
  await screen.findByRole("button", { name: "옛이름 · 나" });
  await startSaving();
  await escape();
  expect(screen.queryByRole("dialog")).toBeNull();
  await server.finish(bad("요청이 많아요.", 429));
  expect((await screen.findByText(/프로필 저장에 실패했어요. 요청이 많아요./)).closest("[role=alert]")).toBeTruthy();
  expect(count("list")).toBe(1);
});

it("저장 응답을 받지 못하면 반영됐을 수 있으므로 목록을 다시 확인한다", async () => {
  const server = profileServer();
  render(<Community />);
  await screen.findByRole("button", { name: "옛이름 · 나" });
  await startSaving();
  await escape();
  await server.finish(new TypeError("Failed to fetch"));
  expect((await screen.findByText(/프로필 저장 결과를 확인하지 못했어요/)).closest("[role=alert]")).toBeTruthy();
  await waitFor(() => expect(count("list")).toBe(2));
});

it("대화상자 안에서 저장이 거절되면 닫아도 목록을 다시 불러오지 않는다", async () => {
  const server = profileServer();
  render(<Community />);
  await screen.findByRole("button", { name: "옛이름 · 나" });
  await startSaving();
  await server.finish(bad("요청이 많아요.", 429));
  expect(within(screen.getByRole("dialog")).getByRole("alert").textContent).toContain("요청이 많아요.");
  await userEvent.click(screen.getByRole("button", { name: "닫기" }));
  expect(count("list")).toBe(1);
});

it("저장이 끝날 때 목록을 불러오는 중이어도 갱신을 빠뜨리지 않는다", async () => {
  state.query = "tab=crews";
  const server = profileServer();
  render(<Community />);
  await screen.findByText("크루장 · 옛이름");
  await startSaving();
  await escape();
  const reply = answer;
  let release: (response: Response) => void = () => {};
  answer = a => a.kind === "crews" ? new Promise(resolve => { release = resolve; }) : reply(a);
  await userEvent.click(screen.getByRole("button", { name: "새로고침" }));
  await server.finish(ok(true));
  answer = reply;
  await act(async () => release(ok([crew])));
  expect(await screen.findByText("크루장 · 새이름")).toBeTruthy();
});

it("저장 중에 뒤로 가기로 메뉴가 바뀌어도 돌아온 피드에 새 별명을 보여 준다", async () => {
  const server = profileServer();
  const { rerender } = render(<Community />);
  await screen.findByRole("button", { name: "옛이름 · 나" });
  state.query = "tab=crews";
  rerender(<Community />);
  await screen.findByText("크루장 · 옛이름");
  await startSaving();
  await escape();
  await server.finish(ok(true));
  expect(await screen.findByText("크루장 · 새이름")).toBeTruthy();
  state.query = "";
  rerender(<Community />);
  expect(await screen.findByRole("button", { name: "새이름 · 나" })).toBeTruthy();
});

it("저장 중에 닫고 프로필을 다시 열면 저장이 끝난 뒤의 내용을 보여 준다", async () => {
  const server = profileServer();
  render(<Community />);
  await screen.findByRole("button", { name: "옛이름 · 나" });
  await startSaving();
  await escape();
  await userEvent.click(screen.getByRole("button", { name: "내 프로필" }));
  await server.finish(ok(true));
  expect(await within(screen.getByRole("dialog")).findByText("새이름")).toBeTruthy();
  expect(count("list")).toBe(1);
  await escape();
  expect(await screen.findByRole("button", { name: "새이름 · 나" })).toBeTruthy();
});

it("팔로우 처리 중에 닫아도 팔로잉 피드에 결과를 반영한다", async () => {
  let followed = true;
  let finish = () => {};
  answer = a => {
    if (a.kind === "follow") return new Promise(resolve => { finish = () => { followed = !!a.on; resolve(ok(true)); }; });
    return ok(a.kind === "profile" ? { ...mine, runner: "r1", nickname: "아침러너", mine: false, followed, followers: 1 } : followed ? [post] : []);
  };
  render(<Community />);
  await screen.findByRole("button", { name: "아침러너" });
  await userEvent.click(screen.getByRole("button", { name: "팔로잉" }));
  await userEvent.click(await screen.findByRole("button", { name: "아침러너" }));
  await userEvent.click(await screen.findByRole("button", { name: "팔로우 취소" }));
  await escape();
  expect(screen.getByRole("button", { name: "아침러너" })).toBeTruthy();
  await act(async () => finish());
  expect(await screen.findByText("팔로우한 러너의 새 기록이 없어요")).toBeTruthy();
  expect(screen.getByText("팔로우를 취소했어요.")).toBeTruthy();
});

it("저장은 됐지만 목록을 새로 고치지 못하면 두 결과를 함께 알린다", async () => {
  const server = profileServer();
  render(<Community />);
  await screen.findByRole("button", { name: "옛이름 · 나" });
  await startSaving();
  await escape();
  const reply = answer;
  answer = a => a.kind === "list" ? bad("잠시 쉬고 있어요.", 503) : reply(a);
  await server.finish(ok(true));
  const alert = (await screen.findByText(/목록을 새로 고치지 못했어요/)).closest("[role=alert]")!;
  expect(alert.textContent).toContain("프로필을 저장했어요.");
  expect(screen.getByRole("button", { name: "옛이름 · 나" })).toBeTruthy();
});

it("댓글은 저장됐는데 대화를 다시 불러오지 못하면 저장 실패로 알리지 않고 다시 불러오게 한다", async () => {
  let threads = 0;
  const saved = { id: 9, runner: "me", nickname: "나", mine: true, body: "수고했어요" };
  answer = a => a.kind === "thread" ? ++threads === 2 ? Promise.reject(new TypeError("Failed to fetch")) : ok(threads > 2 ? [saved] : []) : ok(a.kind === "list" ? [post] : true);
  render(<Community />);
  await userEvent.click(await screen.findByRole("button", { name: "댓글 0" }));
  const input = await screen.findByRole("textbox", { name: "댓글" }) as HTMLInputElement;
  await userEvent.type(input, "수고했어요{Enter}");
  const thread = within(input.closest("section")!);
  expect((await thread.findByRole("alert")).textContent).toContain("댓글은 저장됐지만");
  expect(thread.queryByText(/아직 남긴 말이 없어요/)).toBeNull();
  expect(input.value).toBe("");
  expect(screen.getByRole("button", { name: "댓글 1" })).toBeTruthy();
  await userEvent.click(thread.getByRole("button", { name: "댓글 다시 불러오기" }));
  expect(await thread.findByText("수고했어요")).toBeTruthy();
  expect(thread.queryByRole("alert")).toBeNull();
  expect(document.activeElement).toBe(input);
  expect(count("comment")).toBe(1);
});

it("그림은 직접 공개를 고른 글에만 보내고, 다른 기록을 고르면 다시 비공개가 된다", async () => {
  const shape = [[[0, 0], [1000, 500]]];
  const entry = { meters: 5000, activeMs: 1500000, onCourse: true };
  localStorage.setItem("runcanvas.runLog", JSON.stringify([
    { ...entry, id: 1, finishedAt: 1 }, { ...entry, id: 2, finishedAt: 2, shape }, { ...entry, id: 3, finishedAt: 3, shape },
  ]));
  answer = a => ok(a.kind === "list" ? [] : true);
  render(<Community />);
  const posted = () => sent.filter(a => a.kind === "post");
  await userEvent.click(await screen.findByRole("button", { name: "기록 공유" }));
  expect((screen.getByLabelText("공개 안 함") as HTMLInputElement).checked).toBe(true);
  await userEvent.click(screen.getByLabelText("그림 공개"));
  expect(screen.getByRole("img", { name: "공개할 그림 미리보기" })).toBeTruthy();
  await userEvent.selectOptions(screen.getByLabelText("공유할 러닝 기록"), "2");
  expect((screen.getByLabelText("공개 안 함") as HTMLInputElement).checked).toBe(true);
  await userEvent.click(screen.getByRole("button", { name: "피드에 올리기" }));
  await waitFor(() => expect(posted()).toHaveLength(1));
  expect(posted()[0]).not.toHaveProperty("shape");

  await userEvent.click(await screen.findByRole("button", { name: "기록 공유" }));
  await userEvent.click(screen.getByLabelText("그림 공개"));
  await userEvent.click(screen.getByRole("button", { name: "피드에 올리기" }));
  await waitFor(() => expect(posted()).toHaveLength(2));
  expect(posted()[1].shape).toEqual(shape);

  await userEvent.click(await screen.findByRole("button", { name: "기록 공유" }));
  await userEvent.selectOptions(screen.getByLabelText("공유할 러닝 기록"), "1");
  expect(screen.queryByLabelText("그림 공개")).toBeNull();
  expect(screen.getByText(/저장된 그림이 없어/)).toBeTruthy();
});
