import { native, nativeAvailable } from "./api";
export async function writeClipboard(text: string): Promise<void> {
  if (nativeAvailable()) await native("copy_text", { text });
  else await navigator.clipboard.writeText(text);
}
