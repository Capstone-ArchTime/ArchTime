import { OrganizationMemberStatus, OrganizationRole } from "../src/domain/entities/Organization.ts";

/**
 * An organization that `userId` already owns, stored directly: the starting point of most organization tests. In the
 * product a System Administrator opens it and the owner accepts (BR-ACC-14, tests/admin-opens-organizations.test.mjs).
 */
export async function ownedOrganization(organizations, { userId, name }) {
  const org = await organizations.create({ name, createdBy: userId });
  await organizations.addMember({ organizationId: org.id, userId, role: OrganizationRole.OWNER, status: OrganizationMemberStatus.ACTIVE });
  return org;
}
