// 화면 문구 번역. 한국어 원문이 곧 열쇠다: 원문을 고치면 messages/en.ts·ja.ts의 열쇠도 함께 고친다.
// 빠진 번역은 tests/i18n.test.ts가 찾아낸다.

export const LOCALES = ["ko", "en", "ja"] as const;
export type Locale = (typeof LOCALES)[number];
export type Messages = Readonly<Record<string, string>>;
export type Params = Readonly<Record<string, string | number | boolean | null | undefined>>;
export type Translate = (key: string, params?: Params) => string;

export const LOCALE_COOKIE = "yorun-lang";
export const LOCALE_NAMES: Record<Locale, string> = { ko: "한국어", en: "English", ja: "日本語" };
export const LOCALE_TAGS: Record<Locale, string> = { ko: "ko-KR", en: "en-US", ja: "ja-JP" };

export const isLocale = (value: unknown): value is Locale => LOCALES.includes(value as Locale);

/** 직접 고른 언어 → 브라우저 언어 순. 언어 정보가 없으면(검색 로봇 등) 한국어, 지원하지 않는 언어면 영어 */
export function pickLocale(saved: string | undefined, acceptLanguage: string | null): Locale {
  if (isLocale(saved)) return saved;
  const wanted = (acceptLanguage ?? "")
    .split(",")
    .map((part) => {
      const [tag, ...rest] = part.trim().toLowerCase().split(";");
      const q = rest.map((r) => r.trim()).find((r) => r.startsWith("q="));
      return { language: tag.split("-")[0], q: q ? Number(q.slice(2)) || 0 : 1 };
    })
    .filter((w) => w.language && w.language !== "*" && w.q > 0)
    .sort((a, b) => b.q - a.q)
    .map((w) => w.language);
  return wanted.length ? wanted.find(isLocale) ?? "en" : "ko";
}

/** {이름}은 값으로, {이름|단수|복수}는 값이 1인지에 따라 바꾼다. 비어 있는 값(false·null)은 지운다 */
function format(template: string, params?: Params): string {
  if (!params) return template;
  return template.replace(/\{(\w+)(?:\|([^{}|]*)\|([^{}|]*))?\}/g, (whole, name: string, one?: string, many?: string) => {
    if (!(name in params)) return whole;
    const value = params[name];
    if (one !== undefined) return Number(value) === 1 ? one : many!;
    return value === false || value === null || value === undefined ? "" : String(value);
  });
}

/** 서버·탐색 작업자가 완성된 한국어 문장으로 보내는, 값이 섞인 문구 */
export const COMPOSED = [
  "{name}에 더 가까운 길",
  "주변 동네 {name}",
  "{name} 맞춰 보기",
  "{name} 다듬기",
  "요청이 많아요. {seconds}초 뒤에 다시 시도해 주세요.",
];
const patterns = COMPOSED.map((key) => {
  const [before, name, after] = key.split(/\{(\w+)\}/);
  return { key, before, name, after };
});

export function translate(locale: Locale, messages: Messages, key: string, params?: Params): string {
  if (locale === "ko") return format(key, params);
  if (Object.hasOwn(messages, key)) return format(messages[key], params);
  if (!params) {
    for (const p of patterns) {
      if (key.length > p.before.length + p.after.length && key.startsWith(p.before) && key.endsWith(p.after)) {
        const value = key.slice(p.before.length, key.length - p.after.length);
        return format(messages[p.key] ?? p.key, { [p.name]: translate(locale, messages, value) });
      }
    }
  }
  return format(key, params);
}
