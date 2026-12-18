import type { EvidenceStatus, RelationshipEvidence } from "./types.js";

export const SCREEN_VERSION = "react-static-v1";
export interface ScreenSite { file: string; line: number; name: string }
export interface ScreenCall {
  id: string; status: EvidenceStatus; method: string; endpoint: string;
  choices?: { label: string; entry: string; container: string }[];
  candidates?: string[]; target?: { container: string; entry: string };
  agreement?: string; steps: ScreenSite[];
}
export interface ScreenAction extends ScreenSite {
  id: string; event: string; kind: "action" | "effect" | "navigation";
  labelSource: "text" | "key" | "symbol"; calls: ScreenCall[]; incomplete: boolean;
}
export interface Screen extends ScreenSite {
  id: string; path: string; declaration: ScreenSite; wrappers: string[];
  component?: { id: string; name: string }; actions: ScreenAction[];
  confidence: "resolved" | "unresolved"; incomplete: boolean;
}
export interface ScreenView {
  version: string; fullHash: string; snapshotId: string; containerId: string;
  screens: Screen[]; limitations: string[];
}
export interface BrowserEvidence {
  routes?: [string, import("./types.js").StoredRoute[]][];
  items: { server?: string; evidence: RelationshipEvidence }[];
  truncated: boolean;
}
