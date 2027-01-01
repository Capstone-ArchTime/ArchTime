import type { LabelCheck } from "../mentor/claimLabels.js";
import type { ChatFocus } from "../mentor/focus.js";

/**
 * One cited commit, so the browser can show what is behind the numbers. `evidence` items are the ones counted in the
 * totals; `snapshot` items are commits that have a snapshot but no recorded change evidence (their numbers are not counted).
 */
export interface ChatCitationItem {
  commit: string;
  kind: "evidence" | "snapshot";
  title: string;
  type: string;
  date: string;
  author?: string;
  summary?: string;
  files: number;
  dependencies: { added: number; removed: number };
  /**
   * What `dependencies` counts (decision Q-29): 'resolved' file dependencies or 'raw' import edges, with the raw counts beside
   * resolved ones. Absent on citations saved before, and on the research path, where they are raw.
   */
  dependencyBasis?: "resolved" | "raw";
  rawDependencies?: { added: number; removed: number };
  sourceFiles: string[];
  moreFiles: number;
}
export interface ChatCitations {
  commits: string[]; files: number; dependencies: { added: number; removed: number }; items: ChatCitationItem[];
  /** 'resolved' only when every counted item has resolved counts; otherwise the totals are raw, never a mix of both. */
  dependencyBasis?: "resolved" | "raw";
  rawDependencies?: { added: number; removed: number };
}

/** An area of a page, as fractions of its size from the top left corner. */
export interface DocumentRect { x: number; y: number; width: number; height: number }

/** A place in a learning document an answer came from. `ref` is its label in the text of the answer ("đoạn 12", "trang 3", "slide 2"). */
export interface DocumentSource {
  fileId: string;
  name: string;
  type: "pdf" | "docx" | "pptx";
  ref: string;
  /** Page of the PDF preview, from 1. Absent when it is not known; the paragraph number of a Word file is never a page. */
  page?: number;
  /** Verbatim from the document, to find and mark in the preview. */
  quote?: string;
  rect?: DocumentRect;
}

/** The learning document an answer was read from, and whether the other documents of the path were searched too. */
export interface AnsweredDocument { fileId: string; name: string; scope: "open" | "path" }

/** One message of a saved Project Chat conversation. Assistant messages keep the citations so the page can show them again. */
export interface IChatMessage {
  role: "user" | "assistant";
  content: string;
  evidence?: ChatCitations | null;
  model?: { name: string; host: string; external: boolean };
  usage?: { inputTokens: number; outputTokens: number };
  /** Assistant messages: FACT claims downgraded and citations removed by the check in domain/mentor/claimLabels.ts. */
  labelCheck?: LabelCheck;
  /** Assistant messages about learning documents: the places the answer came from. */
  documentSources?: DocumentSource[];
  document?: AnsweredDocument;
  /** User messages: what the question was asked about, and the snapshot that was in view, when the page sent them. */
  focus?: ChatFocus;
  snapshotId?: string;
  createdAt: Date;
}

/** A conversation one user had with the assistant about one project; only that user can read it back. */
export interface IChatConversation {
  projectId: string;
  userId: string;
  title: string;
  messages: IChatMessage[];
  messageCount: number;
  createdAt: Date;
  updatedAt: Date;
}
