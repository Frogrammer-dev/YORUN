"use client";
// 화면 컴포넌트용 번역. 루트 레이아웃이 요청 언어와 문구를 넣어 준다.
import { createContext, useContext, useMemo } from "react";
import { setClientLocale } from "./client";
import { translate, type Locale, type Messages, type Translate } from "./core";

const I18nContext = createContext<{ locale: Locale; t: Translate }>({ locale: "ko", t: (key, params) => translate("ko", {}, key, params) });

export function I18nProvider({ locale, messages, children }: { locale: Locale; messages: Messages; children: React.ReactNode }) {
  const value = useMemo(() => {
    // 자식이 그려지기 전에 순수 함수용 언어(tr)도 함께 맞춘다
    setClientLocale(locale, messages);
    const t: Translate = (key, params) => translate(locale, messages, key, params);
    return { locale, t };
  }, [locale, messages]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useT = () => useContext(I18nContext).t;
export const useLocale = () => useContext(I18nContext).locale;
