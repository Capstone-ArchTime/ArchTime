// D-36 conceptual and logical ERDs (Develop @ 5e53ee3, 18/12/2026).
const { Page } = require('./dio');
const { table, entity, rel, HEAD_H } = require('./erd_lib');
const NOTE = 'shape=note;size=14;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacing=8;fillColor=#FFFFFF;strokeColor=#000000;fontFamily=Helvetica;fontSize=11;';
const NEWS = 'rounded=1;arcSize=10;fillColor=none;dashed=1;dashPattern=6 3;strokeColor=#7F7F7F;';

// ───────────────────────── conceptual ─────────────────────────
function conceptual() {
  const p = new Page('Conceptual');
  const E = {};
  // 18/12/2026: larger type (entities 14 px, labels 12 px, note 13 px) so the diagram reads on a slide and in print.
  const e = (k, name, x, y, w = 140) => (E[k] = entity(p, name, x, y, w, 40, true));
  e('plan', 'PLAN CATALOG', 100, 0); e('order', 'ORDER', 300, 0); e('space', 'SPACE ACCOUNT', 500, 0, 180);
  e('unit', 'ORGANIZATION UNIT', 720, 0); e('cred', 'REPOSITORY CREDENTIAL', 900, 0); e('policy', 'ORGANIZATION AI POLICY', 1080, 0); e('model', 'AI MODEL', 1280, 0);
  e('user', 'USER', 0, 130, 560); e('org', 'ORGANIZATION', 640, 130, 640);
  e('conv', 'CONVERSATION', 20, 225); e('report', 'EVOLUTION REPORT', 260, 225); e('ref', 'REFERENCE ARCHITECTURE', 660, 225); e('token', 'AGENT TOKEN', 900, 225);
  e('project', 'PROJECT', 0, 330, 1280);
  const r3 = [['inv', 'INVITATION'], ['commit', 'COMMIT CHANGE'], ['kw', 'KNOWLEDGE WORKSPACE'], ['path', 'ONBOARDING PATH'], ['appr', 'APPROVAL REQUEST'], ['sprint', 'SPRINT'], ['task', 'TASK'], ['run', 'AI RUN']];
  r3.forEach(([k, n], i) => e(k, n, i * 190, 440));
  e('job', 'MINING JOB', 95, 545); e('rule', 'ARCHITECTURE RULE', 285, 545); e('dec', 'DESIGN DECISION', 475, 545); e('step', 'ONBOARDING STEP', 665, 545);
  e('snap', 'SNAPSHOT', 0, 660, 1280);
  const r6 = [['ev', 'EVIDENCE'], ['map', 'ARCHITECTURE MAP'], ['read', 'AI ARCHITECTURE READING'], ['c4', 'C4 ANALYSIS'], ['ver', 'ARCHITECTURE VERSION'], ['cr', 'CHANGE REVIEW'], ['find', 'CONFORMANCE FINDING']];
  r6.forEach(([k, n], i) => e(k, n, i * 190, 770));
  e('comp', 'COMPONENT', 190, 880);

  const R = (a, b, c, l, o = {}) => rel(p, E[a], E[b], c, l, { fontSize: 12, ...o });
  const lbl = (t, cx, cy) => p.at('text;html=1;align=center;verticalAlign=middle;fontFamily=Helvetica;fontSize=12;', t, cx, cy, 80, 14);
  // top band
  R('plan', 'order', ['1', '0..*'], '', { y: 20 }); lbl('prices', 270, 6);
  R('order', 'space', ['0..*', '1'], '', { y: 20 }); lbl('credits', 470, 6);
  R('user', 'order', ['1', '0..*'], 'places', { x: 370 });
  R('user', 'space', ['1', '0..1'], 'has', { x: 530 });
  R('org', 'space', ['1', '0..1'], 'has', { x: 660 });
  R('org', 'unit', ['1', '0..*'], 'is divided into', { x: 790 });
  R('org', 'cred', ['1', '0..*'], 'stores', { x: 970 });
  R('org', 'policy', ['1', '0..1'], 'sets', { x: 1150 });
  R('policy', 'model', ['0..*', '0..*'], '', { y: 20 }); lbl('allows', 1250, 6);
  R('unit', 'user', ['0..*', '0..*'], 'has members', { exit: [40 / 140, 0], entry: [30 / 560, 0], points: [[760, -45], [30, -45]] });
  R('user', 'org', ['0..*', '0..*'], '', { y: 150 }); lbl('is member of', 600, 120);
  // user / organization ↔ project
  R('user', 'project', ['1', '0..*'], 'owns', { x: 220 });
  R('user', 'project', ['0..*', '0..*'], 'works on', { x: 430 });
  R('org', 'project', ['0..1', '0..*'], 'holds', { x: 860 });
  R('user', 'conv', ['1', '0..*'], 'starts', { x: 90 });
  R('project', 'conv', ['1', '0..*'], 'is discussed in', { x: 110 });
  R('project', 'report', ['1', '0..*'], 'is summarised in', { x: 330 });
  R('project', 'ref', ['1', '0..1'], 'is compared with', { x: 730 });
  R('project', 'token', ['1', '0..*'], 'issues', { x: 970 });
  // project children
  const verbs = { inv: 'sends', commit: 'records', kw: 'keeps', path: 'teaches with', appr: 'receives', sprint: 'plans', task: 'tracks' };
  r3.forEach(([k], i) => { if (verbs[k]) R('project', k, ['1', '0..*'], verbs[k], { x: i * 190 + 70 }); });
  R('project', 'run', ['1', '0..*'], 'is charged by', { exit: [1, 0.5], entry: [20 / 140, 0], points: [[1350, 350]] });
  R('model', 'run', ['1', '0..*'], 'serves', { x: 1400 });
  R('project', 'job', ['1', '0..*'], 'runs', { x: 165 });
  R('kw', 'rule', ['1', '0..*'], 'defines', { x: 400 });
  R('kw', 'dec', ['1', '0..*'], 'records', { x: 500 });
  R('path', 'step', ['1', '1..*'], 'is made of', { x: 690 });
  R('sprint', 'task', ['0..1', '0..*'], '', { y: 460 }); lbl('contains', 1115, 430);
  R('task', 'snap', ['0..*', '0..*'], 'is linked to', { x: 1210 });
  R('job', 'snap', ['0..1', '0..*'], 'produces', { x: 200 });
  R('project', 'snap', ['1', '0..*'], 'has history of', { exit: [0, 0.5], entry: [0, 0.5], points: [[-50, 350], [-50, 680]] });
  // snapshot children
  R('snap', 'ev', ['1', '0..*'], 'is explained by', { x: 70 });
  R('snap', 'map', ['1', '0..1'], 'is grouped by', { x: 260 });
  R('snap', 'read', ['1', '0..1'], 'is read by', { x: 450 });
  R('snap', 'c4', ['1', '0..*'], 'is analysed in', { x: 640 });
  R('snap', 'ver', ['1', '0..1'], 'is marked as', { x: 830 });
  R('snap', 'cr', ['1', '0..*'], 'before', { x: 995 });
  R('snap', 'cr', ['1', '0..*'], 'after', { x: 1065 });
  R('snap', 'find', ['1', '0..*'], 'is checked in', { x: 1210 });
  R('map', 'comp', ['1', '1..*'], 'consists of', { x: 260 });

  p.vertex({ value: '', style: NEWS, x: 707, y: -11, w: 166, h: 62 });
  p.vertex({ value: '', style: NEWS, x: 1067, y: -11, w: 166, h: 62 });
  for (const k of ['commit', 'read', 'c4', 'ver', 'cr']) p.vertex({ value: '', style: NEWS, x: E[k].x - 8, y: E[k].y - 8, w: 166, h: 62 });
  p.vertex({
    value: '<b>Conceptual ERD</b> (crow\'s-foot notation): business entities and their relationships, without attributes. A bar (USER, ORGANIZATION, PROJECT, SNAPSHOT) is one entity drawn wide so that its relationships meet it from above and below. '
      + 'Dashed frame: entity added 14–18/12/2026 (organization units, organization AI policy, commit changes, AI architecture reading, C4 analysis, architecture versions, change reviews).',
    style: NOTE.replace('fontSize=11;', 'fontSize=13;'), x: -50, y: 960, w: 1520, h: 62,
  });
  return p;
}

// ───────────────────────── logical ─────────────────────────
// Entities of the logical model (normalised: array fields become their own entity). [key, attribute, type, note]
const L = {
  CHAT_MESSAGE: [['PK', 'messageId', 'ID'], ['FK', 'conversationId', 'ID'], ['', 'role', 'enum', 'user | assistant'], ['', 'content', 'text'], ['', 'evidence', 'text', 'cited files / commits'], ['FK', 'modelId', 'ID', 'AI_MODEL']],
  VERIFICATION_CODE: [['PK', 'codeId', 'ID'], ['', 'email', 'string', 'account being verified'], ['', 'codeHash', 'string'], ['', 'attempts', 'int'], ['', 'expiresAt', 'datetime']],
  NOTIFICATION: [['PK', 'notificationId', 'ID'], ['FK', 'userId', 'ID'], ['', 'kind', 'string'], ['', 'link', 'string'], ['', 'readAt', 'datetime', 'nullable'], ['', 'createdAt', 'datetime', 'kept 90 days']],
  USER: [['PK', 'userId', 'ID'], ['UK', 'email', 'string'], ['UK', 'username', 'string'], ['', 'name', 'string'], ['', 'passwordHash', 'string', 'nullable (GitHub-only)'], ['UK', 'githubId', 'string', 'nullable'],
    ['', 'systemRole', 'enum', 'user | system-administrator'], ['', 'status', 'enum', 'active | suspended | invited'], ['', 'isVerified', 'bool'], ['', 'activationTokenHash', 'string', 'nullable, invited account'], ['', 'tokenVersion', 'int'], ['', 'language', 'enum', 'en | vi']],
  AUDIT_LOG: [['PK', 'logId', 'ID'], ['FK', 'actorId', 'ID', 'USER'], ['', 'action', 'string'], ['', 'targetType', 'string'], ['', 'targetId', 'string'], ['', 'createdAt', 'datetime']],
  SYSTEM_SETTING: [['PK', 'settingId', 'ID', 'one row'], ['FK', 'defaultModelId', 'ID', 'AI_MODEL'], ['', 'maxConcurrentJobs', 'int'], ['', 'maxRepoSizeMb', 'int'], ['', 'maintenanceMode', 'bool']],
  AI_MODEL: [['PK', 'modelId', 'ID'], ['UK', 'key', 'string'], ['', 'provider', 'enum', 'anthropic | gemini | openai-compatible'], ['', 'model', 'string'], ['', 'apiKeyEncrypted', 'string'],
    ['', 'dataAccess', 'enum', 'metadata | source'], ['', 'enabled', 'bool'], ['', 'isDefault', 'bool']],
  PRICE_CATALOG: [['PK', 'catalogVersion', 'int'], ['', 'planPrices', 'json', 'pro, team per period'], ['', 'creditPacks', 'json'], ['', 'creditUnitUsd', 'decimal'], ['', 'seatProration', 'enum']],

  CHAT_CONVERSATION: [['PK', 'conversationId', 'ID'], ['FK', 'projectId', 'ID'], ['FK', 'userId', 'ID'], ['', 'title', 'string']],
  ONBOARDING_ASSIGNMENT: [['PK', 'assignmentId', 'ID'], ['FK', 'pathId', 'ID'], ['FK', 'userId', 'ID', 'unique with pathId'], ['FK', 'assignedBy', 'ID', 'USER'], ['', 'progress', 'json', 'steps completed'], ['', 'assignedAt', 'datetime']],
  APPROVAL_REQUEST: [['PK', 'requestId', 'ID'], ['FK', 'projectId', 'ID'], ['FK', 'requestedBy', 'ID', 'USER'], ['FK', 'reviewedBy', 'ID', 'USER, nullable'], ['', 'type', 'enum'], ['', 'status', 'enum', 'pending | approved | rejected']],
  PROJECT_MEMBER: [['PK', 'projectId', 'ID', 'FK PROJECT'], ['PK', 'userId', 'ID', 'FK USER'], ['', 'role', 'enum', 'maintainer | member'], ['', 'status', 'enum', 'invited | active'], ['', 'ownershipGrant', 'bool']],
  AGENT_TOKEN: [['PK', 'tokenId', 'ID'], ['FK', 'projectId', 'ID'], ['FK', 'createdBy', 'ID', 'USER'], ['', 'name', 'string'], ['UK', 'tokenHash', 'string'], ['', 'expiresAt', 'datetime'], ['', 'revokedAt', 'datetime', 'nullable']],
  CONFORMANCE_SEEN: [['PK', 'userId', 'ID', 'FK USER'], ['PK', 'projectId', 'ID', 'FK PROJECT'], ['', 'seenAt', 'datetime']],
  MINING_JOB: [['PK', 'jobId', 'ID'], ['FK', 'projectId', 'ID'], ['FK', 'requestedBy', 'ID', 'USER'], ['FK', 'modelId', 'ID', 'nullable'], ['', 'kind', 'enum', 'scan | mine | abstract | conformance'],
    ['', 'mode', 'enum', 'range | remaining | milestones'], ['', 'status', 'enum', 'queued | running | completed | failed'], ['', 'processed', 'int'], ['', 'total', 'int']],
  LLM_RUN: [['PK', 'runId', 'ID'], ['FK', 'modelId', 'ID'], ['FK', 'userId', 'ID'], ['FK', 'projectId', 'ID', 'nullable'], ['FK', 'organizationId', 'ID', 'nullable'], ['FK', 'snapshotId', 'ID', 'SNAPSHOT, nullable'],
    ['', 'mode', 'enum', 'refine | name-only | chat | identify'], ['', 'inputTokens', 'int'], ['', 'outputTokens', 'int'], ['', 'cost', 'decimal']],
  ORG_AI_POLICY_MODEL: [['PK', 'organizationId', 'ID', 'FK ORG_AI_POLICY'], ['PK', 'modelId', 'ID', 'FK AI_MODEL']],
  ORG_AI_POLICY: [['PK', 'organizationId', 'ID', 'FK ORGANIZATION'], ['FK', 'defaultModelId', 'ID', 'one of the allowed'], ['FK', 'updatedBy', 'ID', 'USER (owner)']],
  ORGANIZATION_MEMBER: [['PK', 'organizationId', 'ID', 'FK ORGANIZATION'], ['PK', 'userId', 'ID', 'FK USER'], ['', 'role', 'enum', 'owner | admin | member'], ['', 'status', 'enum', 'invited | active | suspended'], ['', 'joinedAt', 'datetime']],
  ORG_UNIT_MEMBERSHIP: [['PK', 'orgUnitId', 'ID', 'FK ORG_UNIT'], ['PK', 'userId', 'ID', 'FK USER'], ['', 'isPrimary', 'bool', 'primary department'], ['', 'roleInUnit', 'enum', 'member | lead'], ['', 'removedAt', 'datetime', 'nullable']],
  SPACE_ACCOUNT: [['PK', 'spaceKey', 'string', 'personal or organization space'], ['FK', 'userId', 'ID', 'nullable'], ['FK', 'organizationId', 'ID', 'nullable'], ['', 'plan', 'enum', 'free | pro | team'],
    ['', 'seats', 'int'], ['', 'validUntil', 'datetime'], ['', 'topupCredits', 'int'], ['', 'monthUsedCredits', 'int']],
  BILLING_ORDER: [['PK', 'orderId', 'string'], ['FK', 'buyerId', 'ID', 'USER'], ['FK', 'spaceKey', 'string'], ['FK', 'catalogVersion', 'int'], ['', 'kind', 'enum', 'plan | add-seats | topup'],
    ['', 'amountVnd', 'int'], ['', 'gateway', 'enum', 'momo | vnpay | payos'], ['', 'status', 'enum', 'pending | paid | failed | expired']],

  ONBOARDING_PATH: [['PK', 'pathId', 'ID'], ['FK', 'projectId', 'ID'], ['', 'title', 'string'], ['', 'status', 'enum', 'draft | published'], ['', 'revision', 'int']],
  PROJECT: [['PK', 'projectId', 'ID'], ['FK', 'ownerId', 'ID', 'USER'], ['FK', 'organizationId', 'ID', 'nullable: personal project'], ['FK', 'credentialId', 'ID', 'nullable'], ['', 'name', 'string'],
    ['', 'repoUrl', 'string'], ['', 'visibility', 'enum', 'public | private'], ['', 'status', 'enum', 'PENDING | ANALYZING | PARTIAL | COMPLETED | FAILED'], ['', 'timelineBranch', 'string'], ['', 'timelineHead', 'string']],
  ORGANIZATION: [['PK', 'organizationId', 'ID'], ['FK', 'createdBy', 'ID', 'USER'], ['', 'name', 'string'], ['', 'description', 'text'], ['', 'suspendedAt', 'datetime', 'nullable']],
  ORG_UNIT: [['PK', 'orgUnitId', 'ID'], ['FK', 'organizationId', 'ID'], ['FK', 'parentId', 'ID', 'ORG_UNIT, nullable'], ['', 'type', 'enum', 'department | team'], ['UK', 'name', 'string', 'unique under parent'], ['', 'deletedAt', 'datetime', 'nullable']],

  ONBOARDING_STEP: [['PK', 'stepId', 'ID'], ['FK', 'pathId', 'ID'], ['', 'position', 'int'], ['', 'kind', 'enum', 'component | commit | ADR | question'], ['', 'reference', 'string']],
  PROJECT_REPORT: [['PK', 'reportId', 'ID'], ['FK', 'projectId', 'ID'], ['FK', 'generatedBy', 'ID', 'USER'], ['', 'type', 'enum'], ['', 'createdAt', 'datetime']],
  PROJECT_INVITATION: [['PK', 'invitationId', 'ID'], ['FK', 'projectId', 'ID'], ['', 'email', 'string'], ['UK', 'token', 'string'], ['', 'status', 'enum', 'pending | accepted | expired'], ['', 'expiresAt', 'datetime']],
  JIRA_CONNECTION: [['PK', 'projectId', 'ID', 'FK PROJECT'], ['', 'site', 'string'], ['', 'jql', 'string'], ['', 'tokenEncrypted', 'string'], ['', 'lastSyncAt', 'datetime']],
  SPRINT: [['PK', 'sprintId', 'ID'], ['FK', 'projectId', 'ID'], ['', 'name', 'string'], ['', 'state', 'enum', 'active | future | closed'], ['', 'startDate', 'date'], ['', 'endDate', 'date']],
  TASK: [['PK', 'taskId', 'ID'], ['FK', 'projectId', 'ID'], ['FK', 'sprintId', 'ID', 'nullable'], ['UK', 'key', 'string', 'unique per project'], ['', 'summary', 'string'], ['', 'statusCategory', 'enum', 'todo | in-progress | done'], ['', 'storyPoints', 'int']],
  COMMIT_CHANGE: [['PK', 'projectId', 'ID', 'FK PROJECT'], ['PK', 'hash', 'string'], ['', 'parents', 'string[]'], ['', 'date', 'datetime'], ['', 'files', 'string[]', 'changed files']],
  SNAPSHOT: [['PK', 'snapshotId', 'ID'], ['FK', 'projectId', 'ID'], ['', 'commitHash', 'string', 'indexed per project'], ['', 'baseCommitHash', 'string', 'first parent'], ['', 'baselineStatus', 'enum', 'compared | none | incompatible'],
    ['', 'extractor', 'enum', 'v1 | current'], ['', 'graphHash', 'string'], ['', 'author', 'string'], ['', 'committedAt', 'datetime'], ['', 'depsAdded', 'int'], ['', 'depsRemoved', 'int']],
  REFERENCE_COMPONENT: [['PK', 'refComponentId', 'ID'], ['FK', 'projectId', 'ID'], ['', 'name', 'string'], ['', 'pathPrefixes', 'string']],
  WORKSPACE: [['PK', 'workspaceId', 'ID'], ['FK', 'projectId', 'ID', 'unique'], ['', 'revision', 'int', 'optimistic concurrency'], ['', 'baselineCommit', 'string', 'confirmed baseline']],
  ORGANIZATION_CREDENTIAL: [['PK', 'credentialId', 'ID'], ['FK', 'organizationId', 'ID'], ['UK', 'name', 'string', 'unique per organization'], ['', 'provider', 'enum', 'github | gitlab | bitbucket | other'], ['', 'secretEncrypted', 'string'], ['', 'lastUsedAt', 'datetime']],

  TASK_COMMIT_LINK: [['PK', 'taskId', 'ID', 'FK TASK'], ['PK', 'snapshotId', 'ID', 'FK SNAPSHOT'], ['', 'source', 'enum', 'subject | trailer']],
  SOURCE_FILE: [['PK', 'fileId', 'ID'], ['FK', 'snapshotId', 'ID'], ['FK', 'componentId', 'ID', 'nullable'], ['', 'path', 'string']],
  EVIDENCE: [['PK', 'evidenceId', 'ID'], ['FK', 'snapshotId', 'ID'], ['', 'scope', 'enum', 'commit | merge | range'], ['', 'changeType', 'enum'], ['', 'summary', 'text'], ['', 'patch', 'text']],
  ARCHITECTURE_MAPPING: [['PK', 'mappingId', 'ID'], ['FK', 'snapshotId', 'ID', 'unique'], ['', 'generator', 'enum', 'cluster-only | cluster+llm | manual'], ['', 'graphHash', 'string']],
  AI_ARCHITECTURE_READING: [['PK', 'readingId', 'ID'], ['FK', 'snapshotId', 'ID', 'unique'], ['FK', 'createdBy', 'ID', 'USER'], ['', 'model', 'string'], ['', 'styles', 'json', 'style + checked confidence']],
  C4_ANALYSIS: [['PK', 'analysisId', 'ID'], ['FK', 'snapshotId', 'ID'], ['UK', 'analysisVersion', 'string', 'unique per snapshot'], ['', 'status', 'enum', 'ready | degraded | empty'], ['', 'containers', 'json'], ['', 'computedAt', 'datetime']],
  ARCHITECTURE_VERSION: [['PK', 'versionId', 'ID'], ['FK', 'snapshotId', 'ID', 'unique'], ['', 'milestone', 'bool'], ['FK', 'markedBy', 'ID', 'USER'], ['FK', 'confirmedBy', 'ID', 'USER, nullable'], ['', 'note', 'text']],
  CHANGE_REVIEW: [['PK', 'reviewId', 'ID'], ['FK', 'beforeSnapshotId', 'ID'], ['FK', 'afterSnapshotId', 'ID'], ['UK', 'changeKey', 'string', 'unique per pair'], ['', 'status', 'enum', 'confirmed | rejected'], ['FK', 'reviewedBy', 'ID', 'USER']],
  CONFORMANCE_CHECK: [['PK', 'checkId', 'ID'], ['FK', 'snapshotId', 'ID', 'unique'], ['', 'fingerprint', 'string'], ['', 'checkedAt', 'datetime']],
  CONFORMANCE_FINDING: [['PK', 'findingId', 'ID'], ['FK', 'snapshotId', 'ID'], ['FK', 'ruleId', 'ID', 'nullable: undeclared dependency'], ['', 'type', 'enum', 'forbidden | missing | undeclared'],
    ['', 'source', 'string', 'component'], ['', 'target', 'string', 'component'], ['', 'decision', 'enum', 'fix | accept | dismiss'], ['', 'outdated', 'bool']],
  ARCHITECTURE_RULE: [['PK', 'ruleId', 'ID'], ['FK', 'workspaceId', 'ID'], ['FK', 'sourceComponentId', 'ID', 'DIAGRAM_COMPONENT'], ['FK', 'targetComponentId', 'ID', 'DIAGRAM_COMPONENT'], ['', 'constraint', 'enum', 'forbidden | required'], ['', 'enabled', 'bool']],
  DIAGRAM_COMPONENT: [['PK', 'diagramComponentId', 'ID'], ['FK', 'workspaceId', 'ID'], ['', 'name', 'string'], ['', 'pathPrefixes', 'string'], ['', 'x, y', 'int', 'position on the map']],
  DESIGN_DECISION: [['PK', 'decisionId', 'ID'], ['FK', 'workspaceId', 'ID'], ['', 'title', 'string'], ['', 'status', 'enum', 'Proposed | Accepted | Deprecated'], ['', 'provenance', 'enum', 'Recorded | Reconstructed']],

  FILE_DEPENDENCY: [['PK', 'dependencyId', 'ID'], ['FK', 'sourceFileId', 'ID', 'SOURCE_FILE'], ['FK', 'targetFileId', 'ID', 'SOURCE_FILE']],
  COMPONENT: [['PK', 'componentId', 'ID'], ['FK', 'mappingId', 'ID'], ['', 'name', 'string'], ['', 'role', 'string'], ['', 'layer', 'string']],
  DIAGRAM_DEPENDENCY: [['PK', 'diagramDependencyId', 'ID'], ['FK', 'sourceId', 'ID', 'DIAGRAM_COMPONENT'], ['FK', 'targetId', 'ID', 'DIAGRAM_COMPONENT'], ['', 'protocol', 'string']],
};
const LNEW = new Set(['ORG_UNIT', 'ORG_UNIT_MEMBERSHIP', 'ORG_AI_POLICY', 'ORG_AI_POLICY_MODEL', 'COMMIT_CHANGE', 'AI_ARCHITECTURE_READING', 'C4_ANALYSIS', 'ARCHITECTURE_VERSION', 'CHANGE_REVIEW']);

const BANDS = [
  ['CHAT_MESSAGE', 'VERIFICATION_CODE', 'NOTIFICATION', 'USER', 'AUDIT_LOG', 'SYSTEM_SETTING', 'AI_MODEL', 'PRICE_CATALOG'],
  ['CHAT_CONVERSATION', 'ONBOARDING_ASSIGNMENT', 'APPROVAL_REQUEST', 'PROJECT_MEMBER', { corridor: 'owns' }, 'AGENT_TOKEN', 'CONFORMANCE_SEEN', 'MINING_JOB', 'LLM_RUN',
    'ORG_AI_POLICY_MODEL', 'ORG_AI_POLICY', 'ORGANIZATION_MEMBER', 'ORG_UNIT_MEMBERSHIP', 'SPACE_ACCOUNT', 'BILLING_ORDER'],
  ['ONBOARDING_PATH', 'PROJECT', 'ORGANIZATION', 'ORG_UNIT'],
  ['ONBOARDING_STEP', 'PROJECT_REPORT', 'PROJECT_INVITATION', 'JIRA_CONNECTION', 'SPRINT', 'TASK', 'COMMIT_CHANGE', 'SNAPSHOT', 'REFERENCE_COMPONENT', 'WORKSPACE', 'ORGANIZATION_CREDENTIAL'],
  ['TASK_COMMIT_LINK', 'SOURCE_FILE', 'EVIDENCE', 'ARCHITECTURE_MAPPING', 'AI_ARCHITECTURE_READING', 'C4_ANALYSIS', 'ARCHITECTURE_VERSION', 'CHANGE_REVIEW', 'CONFORMANCE_CHECK', 'CONFORMANCE_FINDING',
    'ARCHITECTURE_RULE', 'DIAGRAM_COMPONENT', 'DESIGN_DECISION'],
  ['FILE_DEPENDENCY', 'COMPONENT', 'DIAGRAM_DEPENDENCY'],
];
const WIDE = { USER: 340, PROJECT: 420, SNAPSHOT: 380, ORGANIZATION: 300, WORKSPACE: 300 };

// [child (holds the FK), parent, [atChild, atParent], label, opt]
const LRELS = [
  ['CHAT_MESSAGE', 'CHAT_CONVERSATION', ['0..*', '1'], 'contains'],
  ['NOTIFICATION', 'USER', ['0..*', '1'], 'receives'],
  ['AUDIT_LOG', 'USER', ['0..*', '0..1'], 'performs'],
  ['SYSTEM_SETTING', 'AI_MODEL', ['0..*', '0..1'], 'default'],
  ['CHAT_CONVERSATION', 'USER', ['0..*', '1'], 'starts'],
  ['ONBOARDING_ASSIGNMENT', 'USER', ['0..*', '1'], 'is given'],
  ['APPROVAL_REQUEST', 'USER', ['0..*', '1'], 'requests'],
  ['PROJECT_MEMBER', 'USER', ['0..*', '1'], 'is'],
  ['AGENT_TOKEN', 'USER', ['0..*', '1'], 'creates'],
  ['CONFORMANCE_SEEN', 'USER', ['0..*', '1'], ''],
  ['MINING_JOB', 'USER', ['0..*', '1'], 'requests'],
  ['MINING_JOB', 'AI_MODEL', ['0..*', '0..1'], ''],
  ['LLM_RUN', 'USER', ['0..*', '1'], 'triggers'],
  ['LLM_RUN', 'AI_MODEL', ['0..*', '1'], 'serves'],
  ['ORG_AI_POLICY_MODEL', 'AI_MODEL', ['0..*', '1'], 'allows'],
  ['ORG_AI_POLICY_MODEL', 'ORG_AI_POLICY', ['1..*', '1'], 'lists'],
  ['ORGANIZATION_MEMBER', 'USER', ['0..*', '1'], 'is'],
  ['ORG_UNIT_MEMBERSHIP', 'USER', ['0..*', '1'], 'belongs to'],
  ['SPACE_ACCOUNT', 'USER', ['0..1', '1'], 'personal space'],
  ['BILLING_ORDER', 'USER', ['0..*', '1'], 'pays'],
  ['BILLING_ORDER', 'PRICE_CATALOG', ['0..*', '1'], 'is priced by'],
  ['BILLING_ORDER', 'SPACE_ACCOUNT', ['0..*', '1'], 'credits'],
  ['PROJECT', 'USER', ['0..*', '1'], 'owns', { via: ['owns'] }],
  ['CHAT_CONVERSATION', 'PROJECT', ['0..*', '1'], 'is discussed in'],
  ['ONBOARDING_ASSIGNMENT', 'ONBOARDING_PATH', ['0..*', '1'], 'is assigned'],
  ['APPROVAL_REQUEST', 'PROJECT', ['0..*', '1'], 'receives'],
  ['PROJECT_MEMBER', 'PROJECT', ['0..*', '1'], 'has'],
  ['AGENT_TOKEN', 'PROJECT', ['0..*', '1'], 'grants'],
  ['CONFORMANCE_SEEN', 'PROJECT', ['0..*', '1'], 'is seen'],
  ['MINING_JOB', 'PROJECT', ['0..*', '1'], 'runs'],
  ['LLM_RUN', 'PROJECT', ['0..*', '0..1'], 'is charged as'],
  ['LLM_RUN', 'ORGANIZATION', ['0..*', '0..1'], ''],
  ['ORG_AI_POLICY', 'ORGANIZATION', ['0..1', '1'], 'sets'],
  ['ORGANIZATION_MEMBER', 'ORGANIZATION', ['0..*', '1'], 'has'],
  ['ORG_UNIT_MEMBERSHIP', 'ORG_UNIT', ['0..*', '1'], 'has'],
  ['SPACE_ACCOUNT', 'ORGANIZATION', ['0..1', '1'], 'organization space'],
  ['ONBOARDING_PATH', 'PROJECT', ['0..*', '1'], 'teaches with'],
  ['PROJECT', 'ORGANIZATION', ['0..*', '0..1'], 'holds'],
  ['ORG_UNIT', 'ORGANIZATION', ['0..*', '1'], 'is divided into'],
  ['ONBOARDING_STEP', 'ONBOARDING_PATH', ['1..*', '1'], 'is made of'],
  ['PROJECT_REPORT', 'PROJECT', ['0..*', '1'], 'publishes'],
  ['PROJECT_INVITATION', 'PROJECT', ['0..*', '1'], 'sends'],
  ['JIRA_CONNECTION', 'PROJECT', ['0..1', '1'], 'syncs'],
  ['SPRINT', 'PROJECT', ['0..*', '1'], 'plans'],
  ['TASK', 'PROJECT', ['0..*', '1'], 'tracks'],
  ['TASK', 'SPRINT', ['0..*', '0..1'], 'contains'],
  ['COMMIT_CHANGE', 'PROJECT', ['0..*', '1'], 'records'],
  ['SNAPSHOT', 'PROJECT', ['0..*', '1'], 'has history of'],
  ['REFERENCE_COMPONENT', 'PROJECT', ['0..*', '1'], 'defines'],
  ['WORKSPACE', 'PROJECT', ['0..1', '1'], 'keeps'],
  ['ORGANIZATION_CREDENTIAL', 'ORGANIZATION', ['0..*', '1'], 'stores'],
  ['PROJECT', 'ORGANIZATION_CREDENTIAL', ['0..*', '0..1'], 'authenticates'],
  ['TASK_COMMIT_LINK', 'TASK', ['0..*', '1'], 'is linked by'],
  ['TASK_COMMIT_LINK', 'SNAPSHOT', ['0..*', '1'], 'links'],
  ['SOURCE_FILE', 'SNAPSHOT', ['0..*', '1'], 'contains'],
  ['EVIDENCE', 'SNAPSHOT', ['0..*', '1'], 'is explained by'],
  ['ARCHITECTURE_MAPPING', 'SNAPSHOT', ['0..1', '1'], 'is grouped by'],
  ['AI_ARCHITECTURE_READING', 'SNAPSHOT', ['0..1', '1'], 'is read by'],
  ['C4_ANALYSIS', 'SNAPSHOT', ['0..*', '1'], 'is analysed in'],
  ['ARCHITECTURE_VERSION', 'SNAPSHOT', ['0..1', '1'], 'is marked as'],
  ['CHANGE_REVIEW', 'SNAPSHOT', ['0..*', '1'], 'before'],
  ['CHANGE_REVIEW', 'SNAPSHOT', ['0..*', '1'], 'after'],
  ['CONFORMANCE_CHECK', 'SNAPSHOT', ['0..1', '1'], 'is checked in'],
  ['CONFORMANCE_FINDING', 'SNAPSHOT', ['0..*', '1'], 'holds'],
  ['CONFORMANCE_FINDING', 'ARCHITECTURE_RULE', ['0..*', '0..1'], 'is violated in'],
  ['ARCHITECTURE_RULE', 'WORKSPACE', ['0..*', '1'], 'records'],
  ['DIAGRAM_COMPONENT', 'WORKSPACE', ['0..*', '1'], 'contains'],
  ['DESIGN_DECISION', 'WORKSPACE', ['0..*', '1'], 'records'],
  ['FILE_DEPENDENCY', 'SOURCE_FILE', ['0..*', '1'], 'imports'],
  ['SOURCE_FILE', 'COMPONENT', ['0..*', '0..1'], 'groups'],
  ['COMPONENT', 'ARCHITECTURE_MAPPING', ['1..*', '1'], 'consists of'],
  ['DIAGRAM_DEPENDENCY', 'DIAGRAM_COMPONENT', ['0..*', '1'], 'source'],
  ['DIAGRAM_DEPENDENCY', 'DIAGRAM_COMPONENT', ['0..*', '1'], 'target'],
];

function widthOf(name, rows) {
  if (WIDE[name]) return WIDE[name];
  let f = 0, t = 0, n = 0;
  for (const [, a = '', b = '', c = ''] of rows) { f = Math.max(f, a.length); t = Math.max(t, b.length); n = Math.max(n, c.length); }
  return Math.min(380, Math.max(190, Math.round(40 + 6.2 * f + 6 * t + 5.6 * n)));
}

function logical() {
  const p = new Page('Logical');
  const HGAP = 70, LANE = 10, GAP0 = 56;
  const band = {}, info = {};
  BANDS.forEach((list, b) => list.forEach((it) => { const n = typeof it === 'string' ? it : 'corridor:' + it.corridor; band[n] = b; }));
  // widths and heights (height from erd_lib's formula)
  const sz = {};
  for (const [n, rows] of Object.entries(L)) sz[n] = { w: widthOf(n, rows), h: HEAD_H + rows.length * 15 + 6 };
  // x placement: band 1 packed, the others by the barycentre of their neighbours in the band already placed
  const X = {};
  const neighbours = (n) => LRELS.filter((r) => r[0] === n || r[1] === n).map((r) => (r[0] === n ? r[1] : r[0]));
  // Each table wants to sit under the mean of its neighbours in band `ref`; overlaps are removed with the least
  // total shift (blocks of touching tables sit at the mean of what their members want; tables without a wish follow).
  const place = (b, ref) => {
    const blocks = [];
    for (const it of BANDS[b]) {
      const n = typeof it === 'string' ? it : 'corridor:' + it.corridor;
      const w = typeof it === 'string' ? sz[n].w : 60;
      let want, wt = 0;
      if (ref !== undefined && typeof it === 'string') {
        const ns = neighbours(n).filter((m) => band[m] === ref && X[m] !== undefined);
        if (ns.length) { want = ns.reduce((s, m) => s + X[m] + sz[m].w / 2, 0) / ns.length - w / 2; wt = 1; }
      }
      const last = blocks[blocks.length - 1];
      if (!wt && last) { last.items.push({ n, off: last.w + HGAP }); last.w += HGAP + w; }
      else blocks.push({ items: [{ n, off: 0 }], w, sum: wt ? want : 0, wt, x: wt ? want : 0 });
      // merge while the last two blocks overlap
      while (blocks.length > 1) {
        const B2 = blocks[blocks.length - 1], B1 = blocks[blocks.length - 2];
        if (B1.x + B1.w + HGAP <= B2.x) break;
        const shift = B1.w + HGAP;
        for (const i of B2.items) B1.items.push({ n: i.n, off: i.off + shift });
        B1.sum += B2.sum - B2.wt * shift; B1.wt += B2.wt; B1.w += HGAP + B2.w;
        B1.x = B1.wt ? B1.sum / B1.wt : B1.x;
        blocks.pop();
      }
    }
    for (const B of blocks) for (const i of B.items) X[i.n] = B.x + i.off;
  };
  place(1); place(0, 1); place(2, 1); place(3, 2); place(4, 3); place(5, 4);
  const minX = Math.min(...Object.values(X));
  for (const k of Object.keys(X)) X[k] -= minX;

  // edges: same band (adjacent: horizontal), different bands (one gap per band crossed, lanes per gap)
  const ends = []; // attachment requests: { table, side: 'top'|'bottom', other: x }
  const edges = LRELS.map(([c, q, card, label, o = {}]) => {
    const bc = band[c], bq = band[q];
    if (bc === bq) return { c, q, card, label, same: true };
    const [up, dn] = bc < bq ? [c, q] : [q, c];
    const corr = (o.via || []).map((v) => X['corridor:' + v] + 30);
    const e = { c, q, card, label, up, dn, corr, gaps: [] };
    const upOther = corr.length ? corr[0] : X[dn] + sz[dn].w / 2;
    const dnOther = corr.length ? corr[corr.length - 1] : X[up] + sz[up].w / 2;
    e.aUp = { table: up, side: 'bottom', other: upOther }; e.aDn = { table: dn, side: 'top', other: dnOther };
    ends.push(e.aUp, e.aDn);
    return e;
  });
  // spread attachments along each side by the x of the other end
  const bySide = {};
  for (const a of ends) (bySide[a.table + a.side] = bySide[a.table + a.side] || []).push(a);
  for (const list of Object.values(bySide)) {
    list.sort((a, b) => a.other - b.other);
    const t = list[0].table, w = sz[t].w;
    list.forEach((a, i) => { a.x = X[t] + w * (list.length === 1 ? 0.5 : 0.1 + 0.8 * i / (list.length - 1)); });
  }
  // gap segments
  const gapSegs = BANDS.map(() => []);
  for (const e of edges) {
    if (e.same) continue;
    const b0 = band[e.up], b1 = band[e.dn];
    const xs = [e.aUp.x, ...e.corr, e.aDn.x];
    for (let g = b0, k = 0; g < b1; g++, k++) { const s = { xu: xs[Math.min(k, xs.length - 1)], xl: xs[Math.min(k + 1, xs.length - 1)], e }; if (b1 - b0 === 1) { s.xu = e.aUp.x; s.xl = e.aDn.x; } gapSegs[g].push(s); e.gaps.push(s); }
  }
  const lanes = gapSegs.map((segs) => {
    const right = segs.filter((s) => s.xl >= s.xu).sort((a, b) => b.xu - a.xu);
    const left = segs.filter((s) => s.xl < s.xu).sort((a, b) => a.xu - b.xu);
    const placed = [];
    for (const s of [...right, ...left]) {
      const lo = Math.min(s.xu, s.xl) - 14, hi = Math.max(s.xu, s.xl) + 14;
      let lane = 0;
      for (const t of placed) if (!(hi < Math.min(t.xu, t.xl) - 14 || lo > Math.max(t.xu, t.xl) + 14)) lane = Math.max(lane, t.lane + 1);
      s.lane = lane; placed.push(s);
    }
    return placed.length ? Math.max(...placed.map((s) => s.lane)) + 1 : 0;
  });
  // band y
  const Y = [], bandH = BANDS.map((list) => Math.max(...list.filter((it) => typeof it === 'string').map((n) => sz[n].h)));
  let y = 0;
  for (let b = 0; b < BANDS.length; b++) { Y[b] = y; y += bandH[b] + GAP0 + LANE * lanes[b]; }
  // draw tables
  const T = {};
  for (const [n, rows] of Object.entries(L)) {
    T[n] = table(p, n, rows, X[n], Y[band[n]], sz[n].w, {});
    if (LNEW.has(n)) p.vertex({ value: '', style: NEWS, x: X[n] - 6, y: Y[band[n]] - 6, w: sz[n].w + 12, h: sz[n].h + 12 });
  }
  // draw edges
  for (const e of edges) {
    const A = T[e.c], B = T[e.q];
    if (e.same) {
      const left = A.x < B.x ? A : B, rightT = A.x < B.x ? B : A;
      const yy = A.y + HEAD_H + 22;
      rel(p, A, B, e.card, e.label, { exit: [A === left ? 1 : 0, (yy - A.y) / A.h], entry: [B === rightT ? 0 : 1, (yy - B.y) / B.h] });
      continue;
    }
    const pts = [];
    for (const s of e.gaps) {
      const g = band[e.up] + e.gaps.indexOf(s);
      const ly = Y[g] + bandH[g] + GAP0 / 2 + LANE * s.lane;
      pts.push([s.xu, ly], [s.xl, ly]);
    }
    const upT = T[e.up], dnT = T[e.dn];
    const exitUp = [(e.aUp.x - upT.x) / upT.w, 1], entDn = [(e.aDn.x - dnT.x) / dnT.w, 0];
    const fromUp = e.c === e.up;
    const pts2 = fromUp ? pts : pts.slice().reverse();
    rel(p, A, B, e.card, e.label, fromUp ? { exit: exitUp, entry: entDn, points: pts2 } : { exit: entDn, entry: exitUp, points: pts2 });
  }
  const width = Math.max(...Object.keys(L).map((n) => X[n] + sz[n].w));
  p.vertex({
    value: '<b>Logical ERD</b> (crow\'s-foot notation, normalised): many-to-many relationships and array fields are resolved into their own entities (ORGANIZATION_MEMBER, PROJECT_MEMBER, ORG_UNIT_MEMBERSHIP, ORG_AI_POLICY_MODEL, TASK_COMMIT_LINK, SOURCE_FILE, FILE_DEPENDENCY, COMPONENT, DIAGRAM_COMPONENT). '
      + 'PK primary key (two PK rows = composite key), FK foreign key, UK unique. Foreign keys to USER below the second band (createdBy, reviewedBy, markedBy …) are shown in the rows, not as lines. Types are logical; the MongoDB collections are in the physical ERD. '
      + 'Dashed frame: entity added 14–18/12/2026.',
    style: NOTE, x: 0, y: y + 10, w: width, h: 50,
  });
  return p;
}

// ───────────── logical ERD in three parts (19/12/2026) ─────────────
// The one-page logical ERD (logical() above) is about 5400 units wide: on a 16 cm text width its 10-unit type prints at
// 1–2 pt. The same entities, keys and relationships are split here into three subject areas, laid out with erd_lib's
// columns() like the physical pages (hubs in the centre column, their children beside them, relationships through the
// gutters, a dashed table is the entity of another part). Every relationship of LRELS is drawn on one of the parts,
// except the foreign keys to USER listed in LPART_ROWS_ONLY, which are kept in the rows (USER is in part a).
const LREF = (name, part, key) => ({ name, rows: [['PK', key, 'ID']], ref: 'part ' + part, w: Math.max(230, Math.round(8.2 * (name.length + 12))) });
const LT = (name) => ({ name, rows: L[name] });
const LPART_ROWS_ONLY = [
  ['CHAT_CONVERSATION', 'USER'], ['APPROVAL_REQUEST', 'USER'], ['AGENT_TOKEN', 'USER'], ['CONFORMANCE_SEEN', 'USER'],
  ['MINING_JOB', 'USER'], ['MINING_JOB', 'AI_MODEL'],
];
const LPARTS = [
  {
    title: 'Logical a Accounts, organizations, plans and AI',
    cols: {
      L: [LT('NOTIFICATION'), LT('AUDIT_LOG'), LT('VERIFICATION_CODE'), LT('PRICE_CATALOG'), LT('BILLING_ORDER'), LT('SPACE_ACCOUNT'), LT('LLM_RUN')],
      C: [{ space: 40 }, LT('USER'), { space: 60 }, LT('ORGANIZATION'), { space: 60 }, LT('AI_MODEL'), LT('SYSTEM_SETTING'), { space: 40 }, LREF('PROJECT', 'b', 'projectId')],
      R: [LT('ORGANIZATION_MEMBER'), LT('ORGANIZATION_CREDENTIAL'), LT('ORG_UNIT'), LT('ORG_UNIT_MEMBERSHIP'), LT('ORG_AI_POLICY'), LT('ORG_AI_POLICY_MODEL')],
    },
    rels: [
      ['NOTIFICATION', 'USER', ['0..*', '1'], 'receives'], ['AUDIT_LOG', 'USER', ['0..*', '0..1'], 'performs'],
      ['BILLING_ORDER', 'PRICE_CATALOG', ['0..*', '1'], 'is priced by', { fx: 0.5 }], ['BILLING_ORDER', 'SPACE_ACCOUNT', ['0..*', '1'], 'credits', { fx: 0.5 }],
      ['BILLING_ORDER', 'USER', ['0..*', '1'], 'pays', { row: 3 }],
      ['SPACE_ACCOUNT', 'USER', ['0..1', '1'], 'personal space', { row: 1 }], ['SPACE_ACCOUNT', 'ORGANIZATION', ['0..1', '1'], 'organization space', { row: 2 }],
      ['LLM_RUN', 'USER', ['0..*', '1'], 'triggers', { row: 2 }], ['LLM_RUN', 'AI_MODEL', ['0..*', '1'], 'serves', { row: 1 }],
      ['LLM_RUN', 'ORGANIZATION', ['0..*', '0..1'], '', { row: 4 }], ['LLM_RUN', 'PROJECT', ['0..*', '0..1'], 'is charged as', { row: 3 }],
      ['USER', 'ORGANIZATION', ['1', '0..*'], 'creates', { fx: 0.5 }],
      ['SYSTEM_SETTING', 'AI_MODEL', ['0..*', '0..1'], 'default', { fx: 0.5 }],
      ['ORGANIZATION_MEMBER', 'USER', ['0..*', '1'], 'is', { row: 2 }], ['ORGANIZATION_MEMBER', 'ORGANIZATION', ['0..*', '1'], 'has', { row: 1 }],
      ['ORGANIZATION_CREDENTIAL', 'ORGANIZATION', ['0..*', '1'], 'stores', { row: 1 }],
      ['ORG_UNIT', 'ORGANIZATION', ['0..*', '1'], 'is divided into', { row: 1 }],
      ['ORG_UNIT_MEMBERSHIP', 'ORG_UNIT', ['0..*', '1'], 'has', { fx: 0.5 }], ['ORG_UNIT_MEMBERSHIP', 'USER', ['0..*', '1'], 'belongs to', { row: 1 }],
      ['ORG_AI_POLICY', 'ORGANIZATION', ['0..1', '1'], 'sets', { row: 0 }],
      ['ORG_AI_POLICY_MODEL', 'ORG_AI_POLICY', ['1..*', '1'], 'lists', { fx: 0.5 }], ['ORG_AI_POLICY_MODEL', 'AI_MODEL', ['0..*', '1'], 'allows', { row: 1 }],
    ],
  },
  {
    title: 'Logical b Projects, collaboration, learning and tracking',
    cols: {
      L: [LT('PROJECT_MEMBER'), LT('PROJECT_INVITATION'), LT('AGENT_TOKEN'), LT('CONFORMANCE_SEEN'), LT('MINING_JOB'), LT('PROJECT_REPORT'), LT('APPROVAL_REQUEST'), LT('JIRA_CONNECTION')],
      C: [{ space: 30 }, LREF('USER', 'a', 'userId'), { space: 50 }, LT('PROJECT'), { space: 50 }, LREF('ORGANIZATION', 'a', 'organizationId')],
      R: [LT('CHAT_MESSAGE'), LT('CHAT_CONVERSATION'), LT('ONBOARDING_ASSIGNMENT'), LT('ONBOARDING_PATH'), LT('ONBOARDING_STEP'), LT('SPRINT'), LT('TASK'), LT('TASK_COMMIT_LINK'), LREF('SNAPSHOT', 'c', 'snapshotId'), LREF('ORGANIZATION_CREDENTIAL', 'a', 'credentialId')],
    },
    rels: [
      ['PROJECT', 'USER', ['0..*', '1'], 'owns', { fx: 0.5 }], ['PROJECT', 'ORGANIZATION', ['0..*', '0..1'], 'holds', { fx: 0.5 }],
      ['PROJECT', 'ORGANIZATION_CREDENTIAL', ['0..*', '0..1'], 'authenticates', { row: 0 }],
      ['PROJECT_MEMBER', 'USER', ['0..*', '1'], 'is', { row: 1 }], ['PROJECT_MEMBER', 'PROJECT', ['0..*', '1'], 'has', { row: 0 }],
      ['PROJECT_INVITATION', 'PROJECT', ['0..*', '1'], 'sends', { row: 1 }], ['AGENT_TOKEN', 'PROJECT', ['0..*', '1'], 'grants', { row: 1 }],
      ['CONFORMANCE_SEEN', 'PROJECT', ['0..*', '1'], 'is seen', { row: 1 }], ['MINING_JOB', 'PROJECT', ['0..*', '1'], 'runs', { row: 1 }],
      ['PROJECT_REPORT', 'PROJECT', ['0..*', '1'], 'publishes', { row: 1 }], ['APPROVAL_REQUEST', 'PROJECT', ['0..*', '1'], 'receives', { row: 1 }],
      ['JIRA_CONNECTION', 'PROJECT', ['0..1', '1'], 'syncs', { row: 1 }],
      ['CHAT_MESSAGE', 'CHAT_CONVERSATION', ['0..*', '1'], 'contains', { fx: 0.5 }], ['CHAT_CONVERSATION', 'PROJECT', ['0..*', '1'], 'is discussed in', { row: 1 }],
      ['ONBOARDING_ASSIGNMENT', 'ONBOARDING_PATH', ['0..*', '1'], 'is assigned', { fx: 0.5 }], ['ONBOARDING_ASSIGNMENT', 'USER', ['0..*', '1'], 'is given', { row: 2 }],
      ['ONBOARDING_STEP', 'ONBOARDING_PATH', ['1..*', '1'], 'is made of', { fx: 0.5 }], ['ONBOARDING_PATH', 'PROJECT', ['0..*', '1'], 'teaches with', { row: 1 }],
      ['TASK', 'SPRINT', ['0..*', '0..1'], 'contains', { fx: 0.5 }], ['SPRINT', 'PROJECT', ['0..*', '1'], 'plans', { row: 1 }], ['TASK', 'PROJECT', ['0..*', '1'], 'tracks', { row: 1 }],
      ['TASK_COMMIT_LINK', 'TASK', ['0..*', '1'], 'is linked by', { fx: 0.5 }], ['TASK_COMMIT_LINK', 'SNAPSHOT', ['0..*', '1'], 'links', { fx: 0.5 }],
    ],
  },
  {
    title: 'Logical c Repository history and architecture',
    cols: {
      L: [LT('EVIDENCE'), LT('AI_ARCHITECTURE_READING'), LT('C4_ANALYSIS'), LT('ARCHITECTURE_VERSION'), LT('CHANGE_REVIEW'), LT('CONFORMANCE_CHECK'), LT('COMMIT_CHANGE'), LT('REFERENCE_COMPONENT')],
      C: [{ space: 60 }, LT('SNAPSHOT'), { space: 60 }, LREF('PROJECT', 'b', 'projectId'), { space: 60 }, LT('WORKSPACE')],
      R: [LT('FILE_DEPENDENCY'), LT('SOURCE_FILE'), LT('COMPONENT'), LT('ARCHITECTURE_MAPPING'), LT('CONFORMANCE_FINDING'), LT('ARCHITECTURE_RULE'), LT('DESIGN_DECISION'), LT('DIAGRAM_COMPONENT'), LT('DIAGRAM_DEPENDENCY')],
    },
    rels: [
      ['SNAPSHOT', 'PROJECT', ['0..*', '1'], 'has history of', { fx: 0.5 }], ['WORKSPACE', 'PROJECT', ['0..1', '1'], 'keeps', { fx: 0.5 }],
      ['EVIDENCE', 'SNAPSHOT', ['0..*', '1'], 'is explained by', { row: 1 }], ['AI_ARCHITECTURE_READING', 'SNAPSHOT', ['0..1', '1'], 'is read by', { row: 1 }],
      ['C4_ANALYSIS', 'SNAPSHOT', ['0..*', '1'], 'is analysed in', { row: 1 }], ['ARCHITECTURE_VERSION', 'SNAPSHOT', ['0..1', '1'], 'is marked as', { row: 1 }],
      ['CHANGE_REVIEW', 'SNAPSHOT', ['0..*', '1'], 'before', { row: 2 }], ['CHANGE_REVIEW', 'SNAPSHOT', ['0..*', '1'], 'after', { row: 3 }],
      ['CONFORMANCE_CHECK', 'SNAPSHOT', ['0..1', '1'], 'is checked in', { row: 1 }],
      ['COMMIT_CHANGE', 'PROJECT', ['0..*', '1'], 'records', { row: 0 }], ['REFERENCE_COMPONENT', 'PROJECT', ['0..*', '1'], 'defines', { row: 1 }],
      ['FILE_DEPENDENCY', 'SOURCE_FILE', ['0..*', '1'], 'imports', { fx: 0.5 }], ['SOURCE_FILE', 'SNAPSHOT', ['0..*', '1'], 'contains', { row: 1 }],
      ['SOURCE_FILE', 'COMPONENT', ['0..*', '0..1'], 'groups', { fx: 0.5 }], ['COMPONENT', 'ARCHITECTURE_MAPPING', ['1..*', '1'], 'consists of', { fx: 0.5 }],
      ['ARCHITECTURE_MAPPING', 'SNAPSHOT', ['0..1', '1'], 'is grouped by', { row: 1 }],
      ['CONFORMANCE_FINDING', 'SNAPSHOT', ['0..*', '1'], 'holds', { row: 1 }], ['CONFORMANCE_FINDING', 'ARCHITECTURE_RULE', ['0..*', '0..1'], 'is violated in', { fx: 0.5 }],
      ['ARCHITECTURE_RULE', 'WORKSPACE', ['0..*', '1'], 'records', { row: 1 }], ['DESIGN_DECISION', 'WORKSPACE', ['0..*', '1'], 'records', { row: 1 }],
      ['DIAGRAM_COMPONENT', 'WORKSPACE', ['0..*', '1'], 'contains', { row: 1 }],
      ['DIAGRAM_DEPENDENCY', 'DIAGRAM_COMPONENT', ['0..*', '1'], 'source', { fx: 0.3 }], ['DIAGRAM_DEPENDENCY', 'DIAGRAM_COMPONENT', ['0..*', '1'], 'target', { fx: 0.7 }],
    ],
  },
];

function logicalParts() {
  const { columns } = require('./erd_lib');
  const key = (c, q) => c + '>' + q;
  // every relationship of the one-page ERD is drawn once, or listed as kept in the rows
  const want = new Map();
  for (const [c, q] of LRELS) want.set(key(c, q), (want.get(key(c, q)) || 0) + 1);
  const have = new Map();
  for (const part of LPARTS) for (const [c, q] of part.rels) have.set(key(c, q), (have.get(key(c, q)) || 0) + 1);
  for (const [c, q] of LPART_ROWS_ONLY) have.set(key(c, q), (have.get(key(c, q)) || 0) + 1);
  for (const [k, n] of want) if ((have.get(k) || 0) < n) throw new Error('logical part: relationship not drawn: ' + k);
  // every entity in exactly one part (refs aside)
  const seen = {};
  for (const part of LPARTS) for (const list of Object.values(part.cols)) for (const it of list) if (it.name && !it.ref) {
    if (seen[it.name]) throw new Error('logical part: entity twice: ' + it.name);
    seen[it.name] = part.title;
  }
  for (const n of Object.keys(L)) if (!seen[n]) throw new Error('logical part: entity missing: ' + n);

  return LPARTS.map((part, i) => {
    const p = new Page(part.title);
    const out = columns(p, { cols: part.cols, rels: part.rels, colGap: 230, gap: 40, lane0: 40 });
    for (const [n, tb] of Object.entries(out.T)) if (LNEW.has(n)) p.vertex({ value: '', style: NEWS, x: tb.x - 6, y: tb.y - 6, w: tb.w + 12, h: tb.h + 12 });
    const rowsOnly = i === 1 ? ' Foreign keys to USER other than ownership, membership and assignment (createdBy, requestedBy, userId of chats, findings seen and mining jobs) and MINING_JOB.modelId are kept in the rows.' : '';
    p.vertex({
      value: `<b>Logical ERD, part ${'abc'[i]}</b> (crow's-foot notation, normalised): || exactly one, o| zero or one, o{ zero or many, |{ one or many. PK primary key (two PK rows = composite key), FK foreign key, UK unique; types are logical. `
        + `A dashed table is an entity of another part, named with its key only.${rowsOnly} Dashed frame: entity added 14–18/12/2026.`,
      style: NOTE, x: 0, y: out.height + 30, w: out.width, h: 58,
    });
    return p;
  });
}

module.exports = { conceptual, logical, logicalParts };
