import type { projectApi } from "./api";
export type View = "chat" | "files" | "routines" | "skills";
export type Overlay =
  | null
  | "project"
  | "convert"
  | "agents"
  | "settings"
  | "pair"
  | "routine"
  | "join";
export type FileEntry = {
  name: string;
  path: string;
  directory: boolean;
  size: number;
  modified: number;
};
export type Preview = {
  name: string;
  text: string;
  source: string;
  kind?: "text" | "diff" | "folder";
  tab?: "artifacts" | "files";
  relativePath?: string;
  fileId?: string;
  imageUrl?: string;
  revision?: number;
};
export type Client = ReturnType<typeof projectApi>;
export type Run = (work: () => Promise<void>) => Promise<void>;
