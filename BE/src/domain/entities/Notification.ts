// In-app notifications: what the bell in the header lists. The server stores what happened (its kind and the values
// that describe it); the app words it in the reader's language, so a notification reads right after a language change.

/** What a notification is about; each kind lists the params it carries. */
export type NotificationKind =
  | "conformance.findings" | "organization.invitation" | "workspace.invitation"
  | "onboarding.assigned" | "onboarding.steps-outdated" | "onboarding.finished";

/** conformance.findings: the conformance check found problems nobody was told about yet in a workspace. */
export interface ConformanceFindingsParams {
  projectId: string;
  projectName: string;
  /** New findings of this check (a problem in several commits counts once per commit). */
  count: number;
}

/** organization.invitation: someone invited the reader to an organization (UC-28); they accept or decline on its page. */
export interface OrganizationInvitationParams {
  organizationId: string;
  organizationName: string;
  /** Name of the owner who sent the invitation. */
  invitedByName: string;
  /** Role offered: "owner" or "member". */
  role: string;
}

/** workspace.invitation: a project manager invited the reader to a workspace; the link answers it, as the e-mail's does. */
export interface WorkspaceInvitationParams {
  projectId: string;
  projectName: string;
  invitedByName: string;
  /** A ProjectMemberRole. */
  role: string;
}

/** What the three onboarding kinds share: the learning path and its workspace. */
interface OnboardingPathParams {
  projectId: string;
  projectName: string;
  pathId: string;
  pathTitle: string;
}

/** onboarding.assigned: a mentor gave the reader a learning path; it leads to the path's first step not done. */
export interface OnboardingAssignedParams extends OnboardingPathParams {
  assignedByName: string;
  steps: number;
}

/** onboarding.steps-outdated: steps of a path the reader wrote no longer match the code, the map or the decisions. */
export interface OnboardingStepsOutdatedParams extends OnboardingPathParams {
  /** Steps that need attention now, and how many of them are new since the last notice. */
  count: number;
  newly: number;
}

/** onboarding.finished: someone the reader gave a path to has done every step of it. */
export interface OnboardingFinishedParams extends OnboardingPathParams {
  learnerName: string;
}

export interface INotification {
  id: string;
  userId: string;
  kind: NotificationKind;
  params: ConformanceFindingsParams | OrganizationInvitationParams | WorkspaceInvitationParams | OnboardingAssignedParams | OnboardingStepsOutdatedParams | OnboardingFinishedParams;
  /** Where the notification leads in the app (a path, never an outside address). */
  link: string;
  createdAt: Date;
  readAt: Date | null;
}

export type NewNotification = Omit<INotification, "id" | "createdAt" | "readAt">;
