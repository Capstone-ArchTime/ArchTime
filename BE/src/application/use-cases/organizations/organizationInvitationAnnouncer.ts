import type { NewNotification } from "../../../domain/entities/Notification.js";
import type { IEmailService } from "../../../domain/interfaces/IEmailService.js";
import type { OrganizationInvitationNotice } from "./OrganizationUseCases.js";

/** Where the invited person accepts or declines: the Organizations page lists their pending invitations. */
export const ORGANIZATION_INVITATIONS_PATH = "/organizations";
/** Where someone invited without an account chooses a password (CF-05); the e-mail links here instead. */
export const ACCOUNT_ACTIVATION_PATH = "/activate";

/**
 * UC-28: tells the invited person about a new organization invitation, in two ways that do not depend on each other:
 * a notification in the bell (leading to the Organizations page) and an e-mail with a link to the same page. Either one
 * failing (no mail server, for example) does not stop the other; failures are logged.
 */
export function organizationInvitationAnnouncer(deps: {
  notify: (notifications: NewNotification[]) => Promise<unknown>;
  email?: Pick<IEmailService, "sendOrganizationInvitation">;
  /** The web client's address, for the link in the e-mail. */
  appUrl: string;
}) {
  return async (notice: OrganizationInvitationNotice): Promise<void> => {
    const results = await Promise.allSettled([
      deps.notify([{
        userId: notice.inviteeUserId,
        kind: "organization.invitation",
        link: ORGANIZATION_INVITATIONS_PATH,
        params: { organizationId: notice.organizationId, organizationName: notice.organizationName, invitedByName: notice.invitedByName, role: notice.role, ...(notice.workspaceNames?.length ? { workspaceNames: notice.workspaceNames.join(", ") } : {}) },
      }]),
      deps.email?.sendOrganizationInvitation
        ? deps.email.sendOrganizationInvitation(notice.inviteeEmail, {
          organizationName: notice.organizationName,
          invitedByName: notice.invitedByName,
          role: notice.role,
          url: notice.activationToken
            ? `${deps.appUrl.replace(/\/+$/, "")}${ACCOUNT_ACTIVATION_PATH}?email=${encodeURIComponent(notice.inviteeEmail)}&token=${notice.activationToken}`
            : `${deps.appUrl.replace(/\/+$/, "")}${ORGANIZATION_INVITATIONS_PATH}`,
          expiresInDays: notice.expiresInDays,
          ...(notice.workspaceNames?.length ? { workspaceNames: notice.workspaceNames } : {}),
        }, notice.inviteeLanguage)
        : Promise.resolve(),
    ]);
    const [bell, mail] = results;
    if (bell.status === "rejected") console.warn(`[organizations] invitation notification for ${notice.inviteeUserId} not stored:`, bell.reason instanceof Error ? bell.reason.message : bell.reason);
    if (mail.status === "rejected") console.warn(`[organizations] invitation e-mail to ${notice.inviteeEmail} not sent:`, mail.reason instanceof Error ? mail.reason.message : mail.reason);
  };
}
