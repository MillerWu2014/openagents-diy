import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  getLanguage,
  LANGUAGES,
  saveLanguage,
  translate,
  type Language,
} from "./language";
type I18n = {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (text: string, values?: Record<string, unknown>) => string;
};
const Context = createContext<I18n | null>(null);
export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setCurrent] = useState<Language>(getLanguage);
  const setLanguage = useCallback((value: Language) => {
    if (!LANGUAGES.includes(value)) return;
    saveLanguage(value);
    setCurrent(value);
  }, []);
  useEffect(() => {
    document.documentElement.lang = language;
    if ("__TAURI_INTERNALS__" in window)
      void import("@tauri-apps/api/core")
        .then(({ invoke }) => invoke("set_language", { language }))
        .catch(() => {
          /* web copy remains usable if the native shell is older */
        });
  }, [language]);
  const value = useMemo<I18n>(
    () => ({
      language,
      setLanguage,
      t: (text, values) => translate(text, language, values),
    }),
    [language, setLanguage],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useI18n() {
  const context = useContext(Context);
  if (!context) throw new Error("I18nProvider is required");
  return context;
}
