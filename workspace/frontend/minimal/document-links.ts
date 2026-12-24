function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Whether a Markdown href targets a local/project file rather than a web page or anchor. */
export function isDocumentLinkHref(href?: string): boolean {
  if (!href || href.startsWith("#") || href.startsWith("mention:")) return false;
  if (/\/v1\/files\//.test(href)) return true;
  if (/^https?:/i.test(href) || href.startsWith("//")) return false;
  if (
    /^[a-z][a-z\d+.-]*:/i.test(href) &&
    !href.startsWith("file:") &&
    !href.startsWith("sandbox:")
  )
    return false;
  return true;
}

/** Keep local artifacts inside the app; never navigate the chat WebView. */
export function documentLink(
  href: string,
  endpoint: string,
): { fileId?: string; path: string } | null {
  if (!href || href.startsWith("#")) return null;
  let url: URL;
  try {
    url = new URL(href, endpoint);
  } catch {
    return null;
  }
  if (url.origin === new URL(endpoint).origin) {
    const match = url.pathname.match(/^\/v1\/files\/([^/]+)\/?$/);
    if (match)
      return {
        fileId: safeDecode(match[1]),
        path: safeDecode(match[1]),
      };
  }
  if (/^https?:/i.test(href) || href.startsWith("//")) return null;
  if (
    /^[a-z][a-z\d+.-]*:/i.test(href) &&
    !href.startsWith("file:") &&
    !href.startsWith("sandbox:")
  )
    return null;
  let path = safeDecode(
    /^(file|sandbox):/.test(href) ? url.pathname : href.split(/[?#]/)[0],
  );
  if (/^\/[A-Za-z]:\//.test(path)) path = path.slice(1);
  return { path };
}

/** Resolve a link path relative to the project root, or null if outside root. */
export function projectRelativePath(
  root: string | undefined,
  targetPath: string,
): string | null {
  if (!root || !targetPath) return null;
  const normRoot = root.replace(/\\/g, "/").replace(/\/+$/, "");
  const normTarget = targetPath.replace(/\\/g, "/").replace(/\/+$/, "");
  if (!normRoot) return null;
  if (normTarget === normRoot) return "";
  if (normTarget.startsWith(`${normRoot}/`)) {
    return normTarget.slice(normRoot.length + 1);
  }
  if (/^(\/|[A-Za-z]:\/)/.test(normTarget)) return null;
  const rel = normTarget.replace(/^\.\//, "");
  if (!rel || rel === "." || rel.split("/").includes("..")) return null;
  return rel;
}

export function matchingFile<T extends { id: string; filename: string }>(
  files: T[],
  path: string,
): T | undefined {
  const normalized = path.replace(/^\.\//, "");
  const exact = files.find(
    (file) => file.filename === normalized || file.id === normalized,
  );
  if (exact) return exact;
  const name = normalized.split("/").pop();
  const matches = files.filter((file) => {
    const stored = file.filename.split("/").pop();
    return stored === name || stored?.replace(/^\d{8}_\d{6}_/, "") === name;
  });
  return matches.length === 1 ? matches[0] : undefined;
}
