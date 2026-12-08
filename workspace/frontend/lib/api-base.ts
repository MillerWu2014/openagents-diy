const LOCAL_API = 'http://127.0.0.1:18765';
export function getApiBaseUrl(configured = process.env.NEXT_PUBLIC_API_URL): string {
  return (configured || LOCAL_API).replace(/\/+$/, '');
}
export function getProjectPreviewUrl(path: string, apiBase = getApiBaseUrl()): string {
  return (apiBase === '/wsapi' ? LOCAL_API : apiBase) + path;
}
