import { FileText } from "lucide-react";
import { useFileMenu } from "./FileMenu";
import { isDocumentLinkHref } from "./document-links";
import { useI18n } from "./i18n";
import {
  createContext,
  memo,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { promoteLatexDelimiters } from "./latex-delimiters";
import { mentionSpans, type MentionAgent } from "./mentions";
import "katex/dist/katex.min.css";
export const MarkdownLinkContext = createContext<
  ((href: string) => void) | null
>(null);

type MdNode = {
  type?: string;
  value?: string;
  url?: string;
  children?: MdNode[];
};
function mentionPlugin(agents: MentionAgent[]) {
  return function attacher() {
    return function transformer(tree: MdNode) {
      paint(tree);
    };
    function paint(node: MdNode) {
      if (!node.children) return;
      const next: MdNode[] = [];
      for (const child of node.children) {
        if (child.type === "text" && typeof child.value === "string") {
          for (const part of mentionSpans(child.value, agents)) {
            if (part.agentName)
              next.push({
                type: "link",
                url: `mention:${part.agentName}`,
                children: [{ type: "text", value: part.text }],
              });
            else next.push({ type: "text", value: part.text });
          }
        } else {
          if (child.type !== "code" && child.type !== "inlineCode")
            paint(child);
          next.push(child);
        }
      }
      node.children = next;
    }
  };
}
function Code({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  const { t } = useI18n();
  const text = String(children ?? "").replace(/\n$/, "");
  const lang = className?.replace("language-", "");
  const [html, setHtml] = useState("");
  useEffect(() => {
    let cancelled = false;
    setHtml("");
    if (lang)
      void import("./highlight")
        .then(async ({ highlight }) => {
          const value = await highlight(text, lang);
          if (!cancelled) setHtml(value);
        })
        .catch(() => {
          if (!cancelled) setHtml("");
        });
    return () => {
      cancelled = true;
    };
  }, [text, lang]);
  if (!lang) return <code>{children}</code>;
  return (
    <span className="code-block">
      <span className="code-heading">
        {lang}
        <button onClick={() => void navigator.clipboard.writeText(text)}>
          {" " + t("复制") + " "}
        </button>
      </span>
      {html ? (
        <span dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <pre>
          <code>{text}</code>
        </pre>
      )}
    </span>
  );
}
export const Markdown = memo(function Markdown({
  content,
  agents = [],
}: {
  content: string;
  agents?: MentionAgent[];
}) {
  const openLink = useContext(MarkdownLinkContext);
  const fileMenu = useFileMenu();
  const agentKey = agents
    .map((a) => `${a.agentName}\0${a.displayName || ""}`)
    .join("\n");
  const remarkPlugins = useMemo(
    () => [remarkGfm, remarkMath, mentionPlugin(agents)],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [agentKey],
  );
  const processed = useMemo(() => promoteLatexDelimiters(content), [content]);
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={[[rehypeKatex, { throwOnError: false }]]}
        urlTransform={(url, key) =>
          url.startsWith("mention:") ||
          (key === "href" && /^(file|sandbox):/.test(url))
            ? url
            : defaultUrlTransform(url)
        }
        components={{
          code: Code,
          pre: ({ children }) => <div className="code-wrap">{children}</div>,
          a: ({ href, children }) => {
            if (href?.startsWith("mention:")) {
              return <span className="agent-mention">{children}</span>;
            }
            const fileLink = isDocumentLinkHref(href);
            return (
              <a
                className={fileLink ? "file-link" : undefined}
                onContextMenu={(event) => {
                  if (fileLink && href) fileMenu?.(event, { href });
                }}
                href={href}
                target={fileLink ? undefined : "_blank"}
                rel={fileLink ? undefined : "noopener noreferrer"}
                onClick={(event) => {
                  if (openLink && href && fileLink) {
                    event.preventDefault();
                    openLink(href);
                  }
                }}
              >
                {fileLink && <FileText size={12} aria-hidden="true" />}
                {children}
              </a>
            );
          },
        }}
      >
        {processed}
      </ReactMarkdown>
    </div>
  );
});
