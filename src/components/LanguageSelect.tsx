"use client";
// 언어 고르기. 고른 값은 쿠키에 남겨 다음 방문에도 쓴다.
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Icon } from "./Icon";
import { LOCALE_COOKIE, LOCALE_NAMES, LOCALES } from "@/lib/i18n/core";
import { useLocale, useT } from "@/lib/i18n/I18n";

const remember = (locale: string) => {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
};

export function LanguageSelect() {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <label className="lang-select">
      <Icon name="globe" size={20} />
      <span className="visually-hidden">{t("언어")}</span>
      <select value={locale} aria-busy={busy} onChange={(e) => {
        remember(e.target.value);
        start(() => router.refresh());
      }}>
        {LOCALES.map((l) => <option key={l} value={l} lang={l}>{LOCALE_NAMES[l]}</option>)}
      </select>
    </label>
  );
}
