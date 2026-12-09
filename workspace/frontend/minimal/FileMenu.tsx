import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { native } from "./api";
import { useI18n } from "./i18n";
export type FileTarget = {
  href?: string;
  relative?: string;
  fileId?: string;
  name?: string;
};
type ShowMenu = (event: MouseEvent, target: FileTarget) => void;
const Context = createContext<ShowMenu | null>(null);
export const useFileMenu = () => useContext(Context);
export function FileMenuProvider({
  resolve,
  children,
}: {
  resolve: (target: FileTarget) => Promise<string>;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    target: FileTarget;
  } | null>(null);
  const [apps, setApps] = useState<{ name: string; path: string }[] | null>(
    null,
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(
    () => () => {
      ++version.current;
    },
    [],
  );
  const panel = useRef<HTMLDivElement>(null),
    version = useRef(0);
  const close = () => {
    ++version.current;
    setMenu(null);
  };
  useEffect(() => {
    if (!menu) return;
    panel.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const outside = (event: globalThis.MouseEvent) => {
      if (!panel.current?.contains(event.target as Node)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const dismiss = () => close();
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", dismiss);
    };
  }, [menu]);
  const act = async (action: string, application?: string) => {
    if (!menu || busy) return;
    const request = version.current;
    setBusy(true);
    setError("");
    try {
      const path = await resolve(menu.target);
      if (request !== version.current) return;
      if (action === "copy") await native("copy_file_path", { path });
      else if (action === "applications") {
        setApps(await native("file_applications", { path }));
        return;
      } else if (action === "choose") {
        if (/Win/i.test(navigator.platform))
          await native("system_file_action", { path, action: "open_with" });
        else {
          const { open } = await import("@tauri-apps/plugin-dialog");
          const app = await open({
            title: t("选择应用"),
            multiple: false,
            directory: false,
            defaultPath: /Mac/i.test(navigator.platform)
              ? "/Applications"
              : undefined,
            filters: /Mac/i.test(navigator.platform)
              ? [{ name: "Applications", extensions: ["app"] }]
              : undefined,
          });
          if (!app || request !== version.current) return;
          await native("system_file_action", {
            path,
            action: "open_with",
            application: app,
          });
        }
      } else await native("system_file_action", { path, action, application });
      close();
    } catch (e) {
      if (request === version.current)
        setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (request === version.current) setBusy(false);
    }
  };
  return (
    <Context.Provider
      value={(event, target) => {
        event.preventDefault();
        event.stopPropagation();
        ++version.current;
        setBusy(false);
        setError("");
        setApps(null);
        setMenu({
          x: Math.max(8, Math.min(event.clientX, window.innerWidth - 288)),
          y: Math.max(8, Math.min(event.clientY, window.innerHeight - 360)),
          target,
        });
      }}
    >
      {children}
      {menu && (
        <div
          className="file-context-menu"
          role="menu"
          aria-label={t("文件操作")}
          ref={panel}
          style={{ left: menu.x, top: menu.y }}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(event) => {
            if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
            event.preventDefault();
            const buttons = Array.from(
              panel.current!.querySelectorAll<HTMLButtonElement>(
                "button:not(:disabled)",
              ),
            );
            const index = buttons.indexOf(
              document.activeElement as HTMLButtonElement,
            );
            buttons[
              (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) %
                buttons.length
            ]?.focus();
          }}
        >
          {apps === null ? (
            <>
              <button
                role="menuitem"
                disabled={busy}
                onClick={() => void act("copy")}
              >
                {t("复制文件路径")}
              </button>
              <button
                role="menuitem"
                disabled={busy}
                onClick={() => void act("open")}
              >
                {t("打开文件")}
              </button>
              <button
                role="menuitem"
                aria-haspopup="menu"
                disabled={busy}
                onClick={() => void act("applications")}
              >
                {t("打开方式")} <span>›</span>
              </button>
              <button
                role="menuitem"
                disabled={busy}
                onClick={() => void act("reveal")}
              >
                {t(
                  /Mac/i.test(navigator.platform)
                    ? "在 Finder 中显示"
                    : "在文件夹中显示",
                )}
              </button>
            </>
          ) : (
            <>
              <button
                role="menuitem"
                disabled={busy}
                onClick={() => setApps(null)}
              >
                ‹ {t("返回")}
              </button>
              {apps.map((app) => (
                <button
                  role="menuitem"
                  disabled={busy}
                  key={app.path}
                  onClick={() => void act("open_with", app.path)}
                >
                  {app.name}
                </button>
              ))}
              <button
                role="menuitem"
                disabled={busy}
                onClick={() => void act("choose")}
              >
                {t("选择其他应用…")}
              </button>
            </>
          )}
          {busy && <div role="status">{t("正在处理…")}</div>}
          {error && (
            <div className="file-menu-error" role="alert">
              {error}
            </div>
          )}
        </div>
      )}
    </Context.Provider>
  );
}

export function FileContextTarget({
  target,
  children,
}: {
  target: FileTarget;
  children: ReactNode;
}) {
  const menu = useFileMenu();
  return (
    <span
      className="file-context-target"
      onContextMenu={(event) => menu?.(event, target)}
    >
      {children}
    </span>
  );
}
