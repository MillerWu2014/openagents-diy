import { FileText, X } from "lucide-react";
import { Markdown } from "./Markdown";
import { FileContextTarget } from "./FileMenu";
import { IconButton } from "./components";
import { useI18n } from "./i18n";
import type { Artifact } from "./artifacts";
import type { Preview } from "./model";
export function ArtifactPanel({
  artifacts,
  preview,
  onOpen,
  onClose,
}: {
  artifacts: Artifact[];
  preview: Preview | null;
  onOpen: (file: Artifact) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <aside className="inspector" aria-label={t("产物")}>
      <header>
        <FileText size={16} />
        <strong>
          {t("产物")} ({artifacts.length})
        </strong>
        <IconButton title={t("关闭预览")} onClick={onClose}>
          <X />
        </IconButton>
      </header>
      {artifacts.length ? (
        <div className="artifact-list" aria-label={t("当前会话文件")}>
          {artifacts.map((file) => (
            <FileContextTarget
              key={file.fileId || file.filename}
              target={{
                fileId: file.fileId,
                href: file.fileId ? undefined : file.filename,
                name: file.filename,
              }}
            >
              <button
                className="artifact-item"
                title={file.filename}
                onClick={() => onOpen(file)}
              >
                <FileText size={16} />
                <span>{file.filename.split("/").pop()}</span>
              </button>
            </FileContextTarget>
          ))}
        </div>
      ) : (
        <p className="muted inspector-empty">
          {t("当前会话暂无产物，生成的文件会自动显示在这里。")}
        </p>
      )}
      {preview ? (
        <>
          <div className="inspector-source">
            <strong>{preview.name}</strong>
            <br />
            {preview.source}
          </div>
          {/\.(md|markdown)$/i.test(preview.name) ? (
            <Markdown content={preview.text || t("此文件为空")} />
          ) : (
            <pre>{preview.text || t("此文件为空")}</pre>
          )}
        </>
      ) : (
        artifacts.length > 0 && (
          <p className="muted inspector-empty">{t("选择文件以查看内容")}</p>
        )
      )}
    </aside>
  );
}
