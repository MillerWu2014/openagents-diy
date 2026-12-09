/** Keep local artifacts inside the app; never navigate the chat WebView. */
export function documentLink(
  href: string,
  endpoint: string,
): { fileId?: string; path: string } | null {
  if (!href || href.startsWith("#")) return null;
  const url = new URL(href, endpoint);
  if (url.origin === new URL(endpoint).origin) {
    const match = url.pathname.match(/^\/v1\/files\/([^/]+)\/?$/);
    if (match)
      return {
        fileId: decodeURIComponent(match[1]),
        path: decodeURIComponent(match[1]),
      };
  }
  if (/^https?:/i.test(href) || href.startsWith("//")) return null;
  if (
    /^[a-z][a-z\d+.-]*:/i.test(href) &&
    !href.startsWith("file:") &&
    !href.startsWith("sandbox:")
  )
    return null;
  return {
    path: decodeURIComponent(
      /^(file|sandbox):/.test(href) ? url.pathname : href.split(/[?#]/)[0],
    ),
  };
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
