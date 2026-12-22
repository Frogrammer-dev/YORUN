// 개발 서버에서만 같은 SQL을 실행한다. 서버를 종료하면 테스트 게시물도 사라진다.
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { mapDbError } from "@/lib/server/http";

async function init() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select current_setting('request.jwt.claim.sub')::uuid $$;
  `);
  await db.exec(await readFile(process.cwd() + "/supabase/migrations/0012_community.sql", "utf8"));
  await db.exec(await readFile(process.cwd() + "/supabase/migrations/0013_running_social.sql", "utf8"));
  await db.exec(await readFile(process.cwd() + "/supabase/migrations/0014_feed_shape.sql", "utf8"));
  return db;
}

const state = globalThis as typeof globalThis & { yorunSocialFeed?: Promise<PGlite> };
export async function localFeed(uid: string, action: unknown) {
  const db = await (state.yorunSocialFeed ??= init());
  return db.transaction(async tx => {
    await tx.query("insert into auth.users values ($1) on conflict do nothing", [uid]);
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
    await tx.exec("set local role authenticated");
    const { rows } = await tx.query<{ data: unknown }>("select public.running_feed($1::jsonb) as data", [JSON.stringify(action)]);
    return rows[0].data;
  }).catch(error => { throw mapDbError(error); });
}
