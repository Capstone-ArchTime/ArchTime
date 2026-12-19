// D-36 (18/12/2026) ERDs redrawn from the Mongoose schemas of Develop @ 5e53ee3 (BE/src/infrastructure/database/models
// and agent_tokens in MongoAgentTokenRepository.ts): conceptual, logical, physical a–e (R4 §2, R7 §2).
const { Page, save, png } = require('./dio');
const { table, entity, rel, columns } = require('./erd_lib');
const DIR = 'E:/FPT edu/Capstone/ArchTime/Diagram/04_ERD/';
const NAME = 'D-36_ERD_2026-12-18';
const NOTE = 'shape=note;size=14;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacing=8;fillColor=#FFFFFF;strokeColor=#000000;fontFamily=Helvetica;fontSize=11;';
const NEWS = 'rounded=1;arcSize=10;fillColor=none;dashed=1;dashPattern=6 3;strokeColor=#7F7F7F;';

// ───────────────────────── physical rows (key, field, type, note) ─────────────────────────
const R = {
  users: [['PK', '_id', 'ObjectId'], ['UK', 'email', 'string'], ['UK', 'username', 'string'], ['UK', 'githubId', 'string', 'sparse'], ['', 'name', 'string'],
    ['', 'role', 'enum', 'developer-analyst | system-administrator'], ['', 'status', 'enum', 'active | suspended | invited'], ['', 'isVerified', 'boolean'],
    ['', 'tokenVersion', 'number', 'revokes sessions'], ['', 'language', 'enum', 'en | vi'], ['', 'passwordHash', 'string', 'not selected'],
    ['', 'activationTokenHash', 'string', 'invited account, 7 days']],
  otps: [['PK', '_id', 'ObjectId'], ['', 'email', 'string', 'indexed'], ['', 'codeHash', 'string'], ['', 'attempts', 'number'], ['', 'expiresAt', 'date', 'TTL']],
  ratelimits: [['PK', '_id', 'ObjectId'], ['UK', 'key', 'string'], ['', 'count', 'number'], ['', 'resetAt', 'date', 'TTL']],
  notifications: [['PK', '_id', 'ObjectId'], ['FK', 'userId', 'ObjectId'], ['', 'kind', 'string'], ['', 'params', 'object'], ['', 'link', 'string'], ['', 'readAt', 'date'], ['', 'createdAt', 'date', 'TTL 90 days']],
  auditlogs: [['PK', '_id', 'ObjectId'], ['FK', 'userId', 'ObjectId'], ['', 'action', 'string', 'indexed'], ['', 'targetType', 'string'], ['', 'targetId', 'string'], ['', 'details', 'object']],
  organizations: [['PK', '_id', 'ObjectId'], ['FK', 'createdBy', 'ObjectId'], ['', 'name', 'string'], ['', 'description', 'string'], ['', 'suspension', 'object', 'at, by, reason']],
  organizationmembers: [['PK', '_id', 'ObjectId'], ['FK', 'organizationId', 'ObjectId', 'UK with userId'], ['FK', 'userId', 'ObjectId'], ['', 'role', 'enum', 'owner | admin | member'],
    ['', 'status', 'enum', 'invited | active | suspended'], ['FK', 'addedBy', 'ObjectId']],
  organizationcredentials: [['PK', '_id', 'ObjectId'], ['FK', 'organizationId', 'ObjectId', 'UK with name'], ['', 'name', 'string'], ['', 'provider', 'enum', 'github …'],
    ['', 'secret', 'object', 'AES-256-GCM'], ['FK', 'createdBy', 'ObjectId'], ['', 'lastUsedAt', 'date']],
  orgunits: [['PK', '_id', 'ObjectId'], ['FK', 'organizationId', 'ObjectId'], ['FK', 'parentId', 'ObjectId', 'orgunits; null = root'], ['', 'type', 'enum', 'department | team'],
    ['', 'name', 'string'], ['UK', 'nameKey', 'string', 'with organizationId, parentId'], ['FK', 'createdBy', 'ObjectId'], ['', 'deletedAt', 'date', 'soft delete']],
  orgunit_memberships: [['PK', '_id', 'ObjectId'], ['FK', 'organizationId', 'ObjectId'], ['FK', 'orgUnitId', 'ObjectId', 'UK with userId'], ['FK', 'userId', 'ObjectId'],
    ['', 'isPrimary', 'boolean', 'primary department'], ['', 'roleInUnit', 'enum', 'member | lead'], ['', 'removedAt', 'date']],
  organizationaipolicies: [['PK', '_id', 'ObjectId'], ['FK', 'organizationId', 'ObjectId', 'unique'], ['FK', 'allowed[]', 'ObjectId[]', 'llmmodels'], ['FK', 'defaultModelId', 'ObjectId'], ['FK', 'updatedBy', 'ObjectId']],
  projects: [['PK', '_id', 'ObjectId'], ['', 'name', 'string'], ['', 'repoUrl', 'string'], ['', 'visibility', 'enum', 'public | private'],
    ['', 'status', 'enum', 'PENDING | ANALYZING | PARTIAL | COMPLETED | FAILED'], ['FK', 'userId', 'ObjectId', 'owner'], ['FK', 'createdBy', 'ObjectId'],
    ['FK', 'organizationId', 'ObjectId', 'absent for a personal project'], ['FK', 'credentialId', 'ObjectId'], ['', 'history', 'object', 'commits per month'],
    ['', 'timeline', 'object', 'branch, head, readAt'], ['', 'viewerAccess', 'object']],
  projectmembers: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId', 'UK with email'], ['FK', 'userId', 'ObjectId'], ['', 'role', 'enum', 'project-maintainer | developer-analyst'],
    ['', 'status', 'enum', 'active | invited'], ['', 'ownershipGrant', 'boolean'], ['FK', 'invitedBy', 'ObjectId']],
  projectinvitations: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['', 'email', 'string'], ['UK', 'token', 'string'], ['', 'status', 'enum', 'pending | accepted | declined | expired'], ['', 'expiresAt', 'date', '7 days']],
  miningjobs: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['FK', 'requestedBy', 'ObjectId'], ['', 'kind', 'enum', 'scan | mine | abstract | conformance | watch'],
    ['', 'status', 'enum', 'queued | running | completed | failed | cancelled'], ['FK', 'modelId', 'ObjectId'], ['', 'mode', 'enum', 'range | remaining | milestones'],
    ['', 'processed / total', 'number'], ['', 'batchIndex / batchCount', 'number']],
  commitchanges: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId', 'UK with hash'], ['', 'hash', 'string'], ['', 'parents', 'string[]'], ['', 'date', 'date'], ['', 'files', 'string[]', 'changed files']],
  snapshots: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['', 'hash / fullHash', 'string', 'index with projectId'], ['', 'date', 'date'], ['', 'author', 'string'],
    ['', 'baseHash', 'string', 'first-parent base'], ['', 'baselineStatus', 'enum', 'compared | none | incompatible'], ['', 'extractor', 'enum', 'v1 | current'],
    ['', 'graphHash', 'string'], ['', 'depAdded / depRemoved', 'number'], ['', 'nodes[] / edges[]', 'array', 'files / imports'], ['', 'timelineIndex', 'number']],
  evidences: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['', 'commit', 'string', 'snapshot hash'], ['', 'type', 'string'], ['', 'scope', 'enum', 'commit | merge | range'],
    ['', 'depsAdded / depsRemoved', 'number'], ['', 'sourceFiles', 'string[]'], ['', 'diffBefore / diffAfter', 'string']],
  architecturemappings: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['FK', 'snapshotId', 'ObjectId', 'UK with projectId'], ['', 'generator', 'enum', 'cluster-only | cluster+llm | manual'],
    ['', 'graphHash', 'string'], ['', 'components', 'array', 'id, name, role, layer, memberIds']],
  architecturereferences: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId', 'unique'], ['', 'components', 'array', 'name, path prefixes']],
  architectureaireadings: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['FK', 'snapshotId', 'ObjectId', 'UK with projectId'], ['', 'model', 'object', 'model used'],
    ['', 'systems', 'array', 'styles + checked confidence'], ['', 'usage / latencyMs', 'object'], ['FK', 'createdBy', 'ObjectId']],
  architecture_container_analyses: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['FK', 'snapshotId', 'ObjectId', 'UK with analysisVersion'], ['', 'analysisVersion', 'string'],
    ['', 'status', 'enum', 'ready | degraded | empty'], ['', 'view', 'object', 'C4 containers'], ['', 'evidence / routes / calls', 'array'], ['', 'computedAt', 'date']],
  architecture_versions: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['FK', 'snapshotId', 'ObjectId', 'UK with projectId'], ['', 'milestone', 'boolean'],
    ['FK', 'markedBy', 'ObjectId'], ['FK', 'confirmedBy', 'ObjectId'], ['', 'confirmedAt', 'date'], ['', 'note', 'string']],
  change_reviews: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['FK', 'beforeSnapshotId', 'ObjectId'], ['FK', 'afterSnapshotId', 'ObjectId'],
    ['UK', 'changeKey', 'string', 'with project, before, after'], ['', 'status', 'enum', 'confirmed | rejected'], ['', 'note', 'string'], ['FK', 'reviewedBy', 'ObjectId']],
  workspaces: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId', 'unique'], ['', 'revision', 'number', 'optimistic lock'], ['', 'diagram', 'object', 'components (pathPrefixes, x, y), dependencies'],
    ['', 'diagram.baselineCommit', 'string', 'confirmed baseline'], ['', 'rules[]', 'array', 'forbidden | required'], ['', 'decisions[]', 'array', 'ADRs, Recorded | Reconstructed'], ['FK', 'updatedBy', 'ObjectId']],
  approvalrequests: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['', 'type', 'enum'], ['', 'status', 'enum', 'pending | approved | rejected'], ['FK', 'requestedBy', 'ObjectId'], ['FK', 'reviewedBy', 'ObjectId'], ['', 'data', 'object']],
  projectreports: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['', 'type', 'enum'], ['', 'status', 'enum'], ['FK', 'generatedBy', 'ObjectId'], ['', 'summary / data', 'object']],
  onboardingpaths: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['', 'title', 'string'], ['', 'status', 'enum', 'draft | published'], ['', 'steps[]', 'array', 'component | commit | adr | question'], ['', 'revision', 'number'], ['FK', 'createdBy', 'ObjectId']],
  onboardingassignments: [['PK', '_id', 'ObjectId'], ['FK', 'pathId', 'ObjectId', 'UK with userId'], ['FK', 'userId', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['', 'progress', 'object'], ['FK', 'assignedBy', 'ObjectId']],
  chatconversations: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['FK', 'userId', 'ObjectId'], ['', 'title', 'string'], ['', 'messages[]', 'array', 'role, content, evidence, model, usage'], ['', 'messageCount', 'number']],
  llmmodels: [['PK', '_id', 'ObjectId'], ['UK', 'key', 'string'], ['', 'provider', 'enum', 'anthropic | gemini | openai-compatible'], ['', 'model', 'string'], ['', 'apiKey', 'object', 'encrypted, not selected'],
    ['', 'dataAccess', 'enum', 'metadata | source'], ['', 'pricing / options', 'object'], ['', 'enabled / visibleToUsers / isDefault', 'boolean'], ['', 'health', 'object']],
  llmruns: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['FK', 'organizationId', 'ObjectId'], ['FK', 'snapshotId', 'ObjectId'], ['FK', 'userId', 'ObjectId'], ['FK', 'jobId', 'ObjectId'],
    ['FK', 'modelId', 'ObjectId'], ['', 'mode', 'enum', 'refine | name-only | chat | identify'], ['', 'status', 'enum', 'accepted | fallback | failed | cancelled'], ['', 'usage / cost', 'object']],
  systemsettings: [['PK', '_id', 'ObjectId'], ['FK', 'defaultModelId', 'ObjectId'], ['', 'apiKeys[]', 'array', 'prefix + hash'], ['', 'limits', 'number', 'jobs, repo size, timeout'], ['', 'maintenanceMode', 'boolean'], ['', 'scoring', 'object']],
  project_sprints: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId', 'UK with sprintId'], ['', 'sprintId', 'string'], ['', 'name', 'string'], ['', 'state', 'enum', 'active | future | closed'], ['', 'startDate / endDate', 'date']],
  project_tasks: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId', 'UK with key'], ['', 'key', 'string'], ['', 'summary', 'string'], ['', 'statusCategory', 'enum', 'todo | in-progress | done'],
    ['FK', 'sprintId', 'string', 'project_sprints'], ['', 'storyPoints', 'number'], ['', 'removed', 'boolean']],
  task_commits: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['FK', 'taskKey', 'string', 'project_tasks.key'], ['', 'hash', 'string', 'snapshot hash; UK with task'], ['', 'source', 'enum', 'subject | trailer'], ['', 'linkedAt', 'date']],
  project_jira_connections: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId', 'unique'], ['', 'site / email / jql', 'string'], ['', 'tokenSecret', 'object', 'AES-256-GCM'], ['', 'lastSyncAt', 'date']],
  conformance_findings: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['FK', 'snapshotId', 'ObjectId'], ['UK', 'key', 'string', 'with projectId, snapshotId'], ['', 'type', 'enum', 'forbidden | missing | undeclared | convention'],
    ['', 'ruleId', 'string', 'workspaces.rules'], ['', 'source / target', 'string', 'components'], ['', 'decision', 'object', 'fix | accept | dismiss, by, note'], ['', 'outdated', 'boolean']],
  conformance_checks: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['FK', 'snapshotId', 'ObjectId', 'UK with projectId'], ['', 'fingerprint', 'string'], ['', 'counts', 'object'], ['', 'checkedAt', 'date']],
  conformance_seen: [['PK', '_id', 'ObjectId'], ['FK', 'userId', 'ObjectId', 'UK with projectId'], ['FK', 'projectId', 'ObjectId'], ['', 'seenAt', 'date']],
  agent_tokens: [['PK', '_id', 'ObjectId'], ['FK', 'projectId', 'ObjectId'], ['', 'name', 'string'], ['UK', 'tokenHash', 'string', 'SHA-256'], ['', 'prefix', 'string'], ['', 'secret', 'object', 'AES-256-GCM copy'],
    ['FK', 'createdBy', 'ObjectId'], ['', 'expiresAt / revokedAt / lastUsedAt', 'date']],
  billingorders: [['PK', '_id', 'ObjectId'], ['UK', 'orderId', 'string'], ['', 'spaceKey', 'string', 'spaceaccounts'], ['FK', 'buyerId', 'ObjectId'], ['', 'kind', 'enum', 'plan | add-seats | topup'],
    ['', 'plan / period / seats / credits', ''], ['', 'amountVnd', 'number'], ['', 'gateway', 'enum', 'momo | vnpay | payos | simulator'], ['', 'status', 'enum', 'pending | paid | failed | expired'], ['', 'catalogVersion', 'number']],
  spaceaccounts: [['PK', '_id', 'ObjectId'], ['UK', 'spaceKey', 'string', 'user or organization'], ['', 'plan', 'enum', 'free | pro | team'], ['', 'seats', 'number'], ['', 'validUntil', 'date'],
    ['', 'topupCredits', 'number'], ['', 'monthUsedCredits', 'number'], ['', 'appliedOrders', 'string[]', 'applied once'], ['', 'segments', 'array', 'seat periods']],
  billingsettings: [['PK', '_id', 'ObjectId'], ['', 'version', 'number', 'price catalogue'], ['', 'prices / packs', 'object'], ['', 'creditUnitUsd', 'number'], ['', 'seatProration', 'enum', 'latest-period | per-segment']],
  seatlocks: [['PK', '_id', 'ObjectId'], ['UK', 'key', 'string', 'space being changed'], ['', 'owner', 'string'], ['', 'lockedUntil', 'date']],
};
const NEW = new Set(['orgunits', 'orgunit_memberships', 'organizationaipolicies', 'commitchanges', 'architectureaireadings', 'architecture_container_analyses', 'architecture_versions', 'change_reviews']);
const PKONLY = [['PK', '_id', 'ObjectId']];
const t = (name, extra = {}) => ({ name, rows: R[name], ...extra });
const ref = (name, fig) => ({ name, rows: PKONLY, ref: fig, w: 220 });

function physical(title, spec, note) {
  const p = new Page(title);
  const out = columns(p, spec);
  for (const [n, tb] of Object.entries(out.T)) if (NEW.has(n)) p.vertex({ value: '', style: NEWS, x: tb.x - 6, y: tb.y - 6, w: tb.w + 12, h: tb.h + 12 });
  p.vertex({ value: note, style: NOTE, x: 0, y: out.height + 40, w: out.width, h: 44 });
  return p;
}
const LEGEND = '<b>Notation</b> (crow\'s foot): || exactly one, o| zero or one, o{ zero or many, |{ one or many. PK primary key, FK reference (ObjectId), UK unique. Each table is one MongoDB collection; a dashed table belongs to another figure. Dashed frame: collection added 14–18/12/2026.';

// ───────────────────────── physical a–e ─────────────────────────
const pa = physical('Physical a Accounts and organizations', {
  cols: {
    L: [t('otps'), t('ratelimits'), t('notifications'), t('auditlogs')],
    C: [{ space: 120 }, t('users'), { space: 40 }, t('organizations'), ref('llmmodels', 'Figure c')],
    R: [t('organizationmembers'), t('organizationcredentials'), t('organizationaipolicies'), t('orgunits'), t('orgunit_memberships')],
  },
  rels: [
    ['notifications', 'users', ['0..*', '1'], 'userId'], ['auditlogs', 'users', ['0..*', '0..1'], 'userId'],
    ['orgunit_memberships', 'users', ['0..*', '1'], 'userId', { row: 3 }],
    ['users', 'organizations', ['1', '0..*'], 'createdBy'],
    ['organizationmembers', 'users', ['0..*', '1'], 'userId', { row: 2 }], ['organizationmembers', 'organizations', ['0..*', '1'], 'organizationId', { row: 1 }],
    ['organizationcredentials', 'organizations', ['0..*', '1'], 'organizationId'], ['orgunits', 'organizations', ['0..*', '1'], 'organizationId'],
    ['organizationaipolicies', 'organizations', ['0..1', '1'], 'organizationId'], ['organizationaipolicies', 'llmmodels', ['0..*', '0..*'], 'allowed[]', { row: 2 }],
    ['orgunit_memberships', 'orgunits', ['0..*', '1'], 'orgUnitId', { row: 2 }],
  ],
}, LEGEND);

const pb = physical('Physical b Repository history and architecture', {
  cols: {
    L: [ref('organizations', 'Figure a'), t('projectmembers'), t('projectinvitations'), t('miningjobs'), t('commitchanges'), t('architecturereferences')],
    C: [ref('users', 'Figure a'), t('projects'), { space: 60 }, t('snapshots'), t('evidences')],
    R: [t('architecturemappings'), t('architectureaireadings'), t('architecture_container_analyses'), t('architecture_versions'), t('change_reviews')],
  },
  rels: [
    ['users', 'projects', ['1', '0..*'], 'userId (owner)'],
    ['organizations', 'projects', ['0..1', '0..*'], 'organizationId'], ['projectmembers', 'projects', ['0..*', '1'], 'projectId'], ['projectinvitations', 'projects', ['0..*', '1'], 'projectId'],
    ['miningjobs', 'projects', ['0..*', '1'], 'projectId'], ['commitchanges', 'projects', ['0..*', '1'], 'projectId'], ['architecturereferences', 'projects', ['0..1', '1'], 'projectId'],
    ['projects', 'snapshots', ['1', '0..*'], 'projectId'], ['snapshots', 'evidences', ['1', '0..*'], 'commit = hash'],
    ['architecturemappings', 'snapshots', ['0..1', '1'], 'snapshotId', { row: 2 }], ['architectureaireadings', 'snapshots', ['0..1', '1'], 'snapshotId', { row: 2 }],
    ['architecture_container_analyses', 'snapshots', ['0..*', '1'], 'snapshotId', { row: 2 }], ['architecture_versions', 'snapshots', ['0..1', '1'], 'snapshotId', { row: 2 }],
    ['change_reviews', 'snapshots', ['0..*', '1'], 'before', { row: 2 }], ['change_reviews', 'snapshots', ['0..*', '1'], 'after', { row: 3 }],
  ],
}, LEGEND);

const pc = physical('Physical c Governance, learning and AI', {
  cols: {
    L: [t('workspaces'), t('approvalrequests'), t('projectreports'), t('onboardingpaths'), t('onboardingassignments')],
    C: [{ space: 160 }, ref('projects', 'Figure b'), { space: 260 }, ref('users', 'Figure a'), { space: 200 }, t('llmmodels'), t('systemsettings')],
    R: [t('chatconversations'), { space: 120 }, t('llmruns')],
  },
  rels: [
    ['workspaces', 'projects', ['0..1', '1'], 'projectId'], ['approvalrequests', 'projects', ['0..*', '1'], 'projectId'], ['projectreports', 'projects', ['0..*', '1'], 'projectId'],
    ['onboardingpaths', 'projects', ['0..*', '1'], 'projectId'], ['onboardingpaths', 'onboardingassignments', ['1', '0..*'], 'pathId'],
    ['onboardingassignments', 'users', ['0..*', '1'], 'userId', { row: 2 }],
    ['chatconversations', 'projects', ['0..*', '1'], 'projectId'], ['chatconversations', 'users', ['0..*', '1'], 'userId', { row: 2 }],
    ['llmruns', 'projects', ['0..*', '1'], 'projectId'], ['llmruns', 'users', ['0..*', '1'], 'userId', { row: 4 }], ['llmruns', 'llmmodels', ['0..*', '0..1'], 'modelId', { row: 6 }],
    ['llmmodels', 'systemsettings', ['0..1', '0..*'], 'defaultModelId'],
  ],
}, LEGEND);

const pd = physical('Physical d Project tracking, conformance and agent access', {
  cols: {
    L: [t('project_jira_connections'), t('project_sprints'), t('project_tasks'), t('task_commits')],
    C: [ref('users', 'Figure a'), { space: 80 }, ref('projects', 'Figure b'), { space: 260 }, ref('snapshots', 'Figure b')],
    R: [t('agent_tokens'), t('conformance_seen'), t('conformance_checks'), t('conformance_findings')],
  },
  rels: [
    ['project_jira_connections', 'projects', ['0..1', '1'], 'projectId'], ['project_sprints', 'projects', ['0..*', '1'], 'projectId'],
    ['project_sprints', 'project_tasks', ['0..1', '0..*'], 'sprintId'], ['project_tasks', 'task_commits', ['1', '0..*'], 'taskKey'],
    ['task_commits', 'snapshots', ['0..*', '0..1'], 'hash', { row: 3 }],
    ['agent_tokens', 'projects', ['0..*', '1'], 'projectId'], ['conformance_seen', 'users', ['0..*', '1'], 'userId'], ['conformance_seen', 'projects', ['0..*', '1'], 'projectId', { row: 2 }],
    ['conformance_checks', 'snapshots', ['0..1', '1'], 'snapshotId', { row: 2 }], ['conformance_findings', 'snapshots', ['0..*', '1'], 'snapshotId', { row: 2 }],
  ],
}, LEGEND);

const pe = physical('Physical e Plans, AI credit and payments', {
  cols: {
    L: [t('billingsettings'), t('billingorders')],
    C: [ref('users', 'Figure a'), ref('organizations', 'Figure a'), { space: 30 }, t('spaceaccounts')],
    R: [{ space: 280 }, t('seatlocks')],
  },
  rels: [
    ['billingsettings', 'billingorders', ['1', '0..*'], 'catalogVersion'], ['billingorders', 'users', ['0..*', '1'], 'buyerId', { row: 3 }],
    ['billingorders', 'spaceaccounts', ['0..*', '1'], 'spaceKey', { row: 2 }], ['users', 'organizations', ['1', '0..*'], 'createdBy'],
    ['organizations', 'spaceaccounts', ['1', '0..1'], 'spaceKey'], ['seatlocks', 'spaceaccounts', ['0..1', '1'], 'key = spaceKey', { row: 1 }],
  ],
}, LEGEND);

module.exports = { R, NEW, pages: [pa, pb, pc, pd, pe] };
if (require.main === module) {
  const { conceptual, logical, logicalParts } = require('./d36_erd_cl');
  const pages = [conceptual(), logical(R, NEW), pa, pb, pc, pd, pe, ...logicalParts()];
  save(DIR + NAME + '.drawio', pages);
  const files = ['Conceptual', 'Logical', 'Physical_a_Accounts_and_Organizations', 'Physical_b_Repository_History_and_Architecture',
    'Physical_c_Governance_Learning_and_AI', 'Physical_d_Project_Tracking_Conformance_and_Agent_Access', 'Physical_e_Plans_AI_Credit_and_Payments',
    'Logical_a_Accounts_Organizations_Plans_and_AI', 'Logical_b_Projects_Collaboration_Learning_and_Tracking', 'Logical_c_Repository_History_and_Architecture'];
  const only = process.env.ONLY ? process.env.ONLY.split(',').map(Number) : files.map((_, i) => i + 1);
  for (const i of only) { png(DIR + NAME + '.drawio', `${DIR}${NAME}_${files[i - 1]}.png`, i, i === 2 ? 1.5 : 2); console.log('png', files[i - 1]); }
}
