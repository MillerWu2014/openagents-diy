import { english } from "./translations";
export const LANGUAGES = ["en", "zh-CN"] as const;
export type Language = (typeof LANGUAGES)[number];
export const LANGUAGE_STORAGE_KEY = "oa:minimal:language";
export function resolveLanguage(
  saved: unknown,
  systemLanguages: readonly string[] = ["en"],
): Language {
  if (saved === "en" || saved === "zh-CN") return saved;
  const system =
    systemLanguages.find((value) => /^(zh|en)(-|$)/i.test(value)) || "en";
  return /^zh(-|$)/i.test(system) ? "zh-CN" : "en";
}
export function getLanguage(): Language {
  let saved: unknown;
  try {
    saved = JSON.parse(localStorage.getItem(LANGUAGE_STORAGE_KEY) || "null");
  } catch {
    /* optional preference */
  }
  return resolveLanguage(
    saved,
    typeof navigator === "undefined"
      ? ["en"]
      : navigator.languages?.length
        ? navigator.languages
        : [navigator.language],
  );
}
export function saveLanguage(language: Language) {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, JSON.stringify(language));
  } catch {
    /* current view still updates */
  }
}
type Values = Record<string, unknown>;
function format(text: string, values: Values) {
  return text.replace(/\{(\d+)\}/g, (token, key: string) =>
    values[key] === undefined ? token : String(values[key]),
  );
}
function pattern(text: string) {
  const keys: string[] = [];
  const source = text
    .split(/(\{\d+\})/)
    .map((part) => {
      if (/^\{\d+\}$/.test(part)) {
        keys.push(part.slice(1, -1));
        return "([\\s\\S]*?)";
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("");
  return { regex: new RegExp(`^${source}$`), keys };
}
const reverse = new Map(
  Object.entries(english).map(([source, target]) => [target, source]),
);
const templates = Object.entries(english)
  .filter(
    ([source]) => /[\u3400-\u9fff]/.test(source) && /\{\d+\}/.test(source),
  )
  .map(([source, target]) => ({
    source,
    target,
    zh: pattern(source),
    en: pattern(target),
  }));
export function translate(
  text: string,
  language: Language = getLanguage(),
  values: Values = {},
): string {
  if (Object.prototype.hasOwnProperty.call(english, text))
    return format(language === "en" ? english[text] : text, values);
  const original = reverse.get(text);
  if (original) return format(language === "zh-CN" ? original : text, values);
  // Localize application-generated native status/errors even after their parameters were rendered.
  for (const template of templates) {
    const candidate = language === "en" ? template.zh : template.en;
    const match = candidate.regex.exec(text);
    if (match)
      return format(
        language === "en" ? template.target : template.source,
        Object.fromEntries(
          candidate.keys.map((key, index) => [key, match[index + 1]]),
        ),
      );
  }
  return text;
}
