// 훅을 쓸 수 없는 곳(이벤트·효과·순수 함수)의 번역. 브라우저에서만 언어가 정해진다.
// 서버에서는 요청끼리 섞이지 않도록 항상 한국어 원문을 돌려준다. 첫 화면에 바로 그리는 문구는 useT를 쓴다.
import { LOCALE_TAGS, translate, type Locale, type Messages, type Params } from "./core";

let current: { locale: Locale; messages: Messages } = { locale: "ko", messages: {} };

export function setClientLocale(locale: Locale, messages: Messages) {
  if (typeof window !== "undefined") current = { locale, messages };
}

export const tr = (key: string, params?: Params) => translate(current.locale, current.messages, key, params);
export const clientLocale = () => current.locale;
/** 날짜·숫자 표기용 언어 태그 */
export const localeTag = () => LOCALE_TAGS[current.locale];
