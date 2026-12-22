import "server-only";
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { LOCALE_COOKIE, pickLocale, translate, type Locale, type Messages, type Translate } from "./core";
import { en } from "./messages/en";
import { ja } from "./messages/ja";

const MESSAGES: Record<Locale, Messages> = { ko: {}, en, ja };

export const getI18n = cache(async (): Promise<{ locale: Locale; messages: Messages; t: Translate }> => {
  const locale = pickLocale((await cookies()).get(LOCALE_COOKIE)?.value, (await headers()).get("accept-language"));
  const messages = MESSAGES[locale];
  return { locale, messages, t: (key, params) => translate(locale, messages, key, params) };
});

export const getT = async () => (await getI18n()).t;

/** 제목을 요청 언어로 옮긴 페이지 정보 */
export async function pageMetadata(title: string, rest: Metadata = {}): Promise<Metadata> {
  const t = await getT();
  return { ...rest, title: t(title), ...(typeof rest.description === "string" && { description: t(rest.description) }) };
}
