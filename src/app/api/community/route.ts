import { FEED_SHAPE } from "@/lib/art/feedShape";
import { regions } from "@/lib/community";
import { cookies } from "next/headers";
import { createHash } from "node:crypto";
import { z } from "zod";
import { supabasePublicEnv } from "@/lib/server/env";
import { HttpError, assertWriteRequest, clientKey, handle, limit, mapDbError, ok, readJson, requireUser } from "@/lib/server/http";

const id = z.number().int().positive();
const region = z.enum(regions);
const area = region.or(z.literal(""));
const offset = z.number().int().min(0).max(100000).optional();
const browse = { region: area, joined: z.boolean(), offset };
const runner = z.uuid();
const on = z.boolean();
const coord = z.number().int().min(0).max(FEED_SHAPE.max);
const shape = z.array(z.array(z.tuple([coord, coord])).min(2)).min(1).max(FEED_SHAPE.lines)
  .refine(lines => lines.reduce((n, l) => n + l.length, 0) <= FEED_SHAPE.points);
const action = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("list"), filter: z.enum(["all", "mine", "drawing", "following"]), before: id.optional() }),
  z.strictObject({ kind: z.literal("profile"), runner: runner.optional() }),
  z.strictObject({ kind: z.literal("saveProfile"), nickname: z.string().trim().min(1).max(20), bio: z.string().trim().max(100), region: area }),
  z.strictObject({ kind: z.literal("follow"), runner, on }),
  z.strictObject({ kind: z.literal("people"), group: z.enum(["following","followers","crew","meet"]), id: id.optional(), offset }),
  z.strictObject({ kind: z.literal("crews"), ...browse }),
  z.strictObject({ kind: z.literal("createCrew"), region, title: z.string().trim().min(1).max(30), intro: z.string().trim().max(150) }),
  z.strictObject({ kind: z.literal("membership"), id, on }),
  z.strictObject({ kind: z.literal("disband"), id }),
  z.strictObject({ kind: z.literal("meets"), ...browse, crew: id.optional() }),
  z.strictObject({ kind: z.literal("createMeet"), region, crew: id.optional(), title: z.string().trim().min(1).max(40),
    place: z.string().trim().min(1).max(60), starts: z.iso.datetime(), km: z.number().min(0.1).max(200).multipleOf(0.1), capacity: id.min(2).max(50) }),
  z.strictObject({ kind: z.literal("attend"), id, on }),
  z.strictObject({ kind: z.literal("cancelMeet"), id }),
  z.strictObject({ kind: z.literal("thread"), id, before: id.optional() }),
  z.strictObject({ kind: z.literal("post"), meters: id.max(1000000), seconds: id.max(604800), drawing: z.boolean(), body: z.string().trim().max(300), shape: shape.optional() }),
  z.strictObject({ kind: z.literal("hideShape"), id }),
  z.strictObject({ kind: z.literal("cheer"), id, on: z.boolean() }),
  z.strictObject({ kind: z.literal("comment"), id, body: z.string().trim().min(1).max(150) }),
  z.strictObject({ kind: z.literal("remove"), id }),
  z.strictObject({ kind: z.literal("eraseComment"), id }),
]);

export async function POST(req: Request) {
  return handle("community", async () => {
    assertWriteRequest(req);
    limit("community:" + clientKey(req), 180);
    const a = await readJson(req, action, 8192);
    if (process.env.NODE_ENV === "development" && !supabasePublicEnv()) {
      const jar = await cookies();
      let token = jar.get("yorun-preview")?.value;
      if (!token) {
        token = crypto.randomUUID();
        jar.set("yorun-preview", token, { httpOnly: true, sameSite: "strict", path: "/" });
      }
      const uid = createHash("sha256").update(token).digest("hex").slice(0,32);
      const { localFeed } = await import("./local");
      return ok({ data: await localFeed(uid, a), preview: true });
    }
    if (!supabasePublicEnv()) throw new HttpError(503, "unavailable", "커뮤니티 저장소가 아직 연결되지 않았어요.");
    const { user, supabase } = await requireUser();
    if (!["list","thread","profile","people","crews","meets"].includes(a.kind)) limit("feed-write:" + user.id, 30);
    const { data, error } = await supabase.rpc("running_feed", { a });
    if (error) throw mapDbError(error);
    return ok({ data, preview: false });
  });
}
