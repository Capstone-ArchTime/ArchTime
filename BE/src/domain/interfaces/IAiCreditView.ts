/** What a page may say about the AI credit a workspace runs on: that of its organization, or of the person who owns it. */
export interface WorkspaceCredit {
  /** False: this server refuses nothing for want of credit. */
  enforced: boolean;
  exhausted: boolean;
  owner: "personal" | "organization";
  resetsAt: Date;
  /** Only for someone who may see that plan: the owner of the personal space, or a member of the organization. */
  organizationId?: string;
  remainingPercent?: number;
}

export interface IAiCreditView {
  /** Null when the workspace does not exist or nothing can be read. */
  forProject(projectId: string, viewerId: string): Promise<WorkspaceCredit | null>;
}
