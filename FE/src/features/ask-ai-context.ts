import { createContext, useContext } from 'react';
import type { AskFocus } from './ask-ai';

/** What a page inside a workspace can do with its Ask-AI dock. */
export interface AskAiApi {
  /** Opens the dock on an element (null: the workspace as a whole), with a question ready to send when given. */
  ask(focus: AskFocus | null, question?: string): void;
  toggle(): void;
  open: boolean;
}

export const AskAiContext = createContext<AskAiApi | null>(null);

/** The workspace's dock; null outside a workspace (samples, the C4 demo), where nothing offers to ask. */
export const useAskAi = () => useContext(AskAiContext);
