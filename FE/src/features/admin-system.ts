import { apiRequest } from '../api/client.ts';

// The state of the server for the system administrator's dashboard: services, version, resources, jobs that need
// attention and quotas. What the server does not measure stays undefined and the page says so: it is never shown as 0.

export type ServiceState = 'healthy' | 'degraded' | 'down' | 'unknown';
/** `configured: false`: the service was never set up here, which is a choice and not a failure. */
export interface ServiceStatus { name: string; status: ServiceState; latencyMs?: number; configured?: boolean; errorCode?: string; /** Saved keys and tokens nobody can read any more, by kind. */ unreadable?: { kind: string; count: number }[] }
export interface Usage { used: number; total: number }
export interface JobIssue { kind: string; count: number; projectId?: string; projectName?: string; errorCode?: string; retryable?: boolean }
export interface QuotaUse { kind: string; used: number; limit: number | null; resetsAt?: string }
export interface SystemMetrics {
  version?: string; commit?: string; builtAt?: string; uptimeSeconds?: number; nodeVersion?: string;
  memory?: Usage; disk?: Usage; processMemoryBytes?: number;
  jobs?: { queued: number; running: number; failed: number }; jobIssues: JobIssue[]; quota: QuotaUse[];
}

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? v as Raw : {});
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const date = (v: unknown): string | undefined => { const s = str(v); return s && Number.isFinite(Date.parse(s)) ? s : undefined; };
/** Without the empty entries, so that "not measured" is one thing only: the key is absent. */
const known = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

const stateOf = (v: unknown): ServiceState => (v === 'healthy' || v === 'degraded' ? v : v === 'unhealthy' || v === 'down' ? 'down' : 'unknown');

/** The server sends an object by service name; a list is read too. Hosts, names and raw errors are never taken over. */
export function parseServices(raw: unknown): ServiceStatus[] {
  const services = obj(raw).services;
  const rows: [string | undefined, Raw][] = Array.isArray(services) ? list(services).map(s => [str(s.name), s]) : Object.entries(obj(services)).map(([name, s]) => [name, obj(s)]);
  return rows.flatMap(([name, s]) => {
    if (!name) return [];
    const details = obj(s.details), configured = s.configured ?? details.configured, unchecked = num(details.unchecked), models = num(details.enabledModels);
    // AI models that were never tried are not known to work, whatever the server's summary says.
    const untried = !!unchecked && models !== undefined && unchecked >= models;
    // An agent token that cannot be shown again still works.
    const unreadable = list(details.kinds).flatMap(k => { const kind = str(k.kind), count = num(k.unreadable); return kind && kind !== 'agentTokens' && count ? [{ kind, count }] : []; });
    return [known<ServiceStatus>({ unreadable: unreadable.length ? unreadable : undefined, name, status: untried && s.status === 'healthy' ? 'unknown' : stateOf(s.status), latencyMs: num(s.latencyMs ?? s.latency), configured: typeof configured === 'boolean' ? configured : undefined, errorCode: str(s.errorCode) })];
  });
}

function usage(raw: unknown): Usage | undefined {
  const r = obj(raw), total = num(r.totalBytes), free = num(r.freeBytes), used = num(r.usedBytes) ?? (total !== undefined && free !== undefined ? total - free : undefined);
  return total && used !== undefined ? { used: Math.min(total, Math.max(0, used)), total } : undefined;
}

export function parseMetrics(raw: unknown): SystemMetrics {
  const d = obj(raw), system = obj(d.system), build = obj(d.build), process = obj(d.process), memory = obj(system.memory);
  const jobs = obj(obj(d.stats).jobs), queued = num(jobs.queued), running = num(jobs.running), failed = num(jobs.failed);
  return known<SystemMetrics>({
    version: str(build.version), commit: str(build.commit), builtAt: date(build.builtAt), uptimeSeconds: num(process.uptimeSeconds) ?? num(system.uptimeSeconds), nodeVersion: str(system.nodeVersion),
    memory: usage(memory), disk: usage(d.disk), processMemoryBytes: num(process.rssBytes) ?? num(memory.processRssBytes),
    jobs: queued !== undefined && running !== undefined && failed !== undefined ? { queued, running, failed } : undefined,
    jobIssues: list(d.jobIssues).flatMap(i => { const kind = str(i.kind), count = num(i.count); return kind && count ? [known<JobIssue>({ kind, count, projectId: str(i.projectId), projectName: str(i.projectName), errorCode: str(i.errorCode), retryable: typeof i.retryable === 'boolean' ? i.retryable : undefined })] : []; }),
    quota: list(d.quota).flatMap(q => { const kind = str(q.kind), used = num(q.used); return kind && used !== undefined ? [known<QuotaUse>({ kind, used, limit: num(q.limit) ?? null, resetsAt: date(q.resetsAt) })] : []; }),
  });
}

export const getServices = async (signal?: AbortSignal) => parseServices((await apiRequest<{ data?: unknown }>('/admin/services/status', { signal })).data);
export const getSystemMetrics = async (signal?: AbortSignal) => parseMetrics((await apiRequest<{ data?: unknown }>('/admin/metrics', { signal })).data);

export type Attention = 'database' | 'secrets' | 'noDefault' | 'git' | 'email' | 'ai' | 'memory' | 'disk' | 'stalled' | 'failed' | 'quota' | 'oldKeys';
/** A large disk that is nine tenths full may still have plenty of room for repositories. */
const LOW_DISK_BYTES = 10 * 1024 ** 3;
/** Models are registered, but none is the one that answers. */
const NO_DEFAULT = 'no_default_model';
/** What an administrator should do something about, most urgent first. A service that was never set up is no alarm. */
export function attention(services: ServiceStatus[], metrics: SystemMetrics | null): Attention[] {
  const bad = (name: string) => services.some(s => s.name === name && (s.status === 'down' || s.status === 'degraded') && s.configured !== false);
  const coded = (name: string, code: string) => services.some(s => s.name === name && s.errorCode === code);
  const over = (u: Usage | undefined, limit: number) => !!u && u.used / u.total >= limit;
  const disk = metrics?.disk, lowDisk = over(disk, 0.9) && !!disk && disk.total - disk.used < LOW_DISK_BYTES;
  const issue = (kind: string) => !!metrics?.jobIssues.some(i => i.kind === kind);
  const found: [Attention, boolean][] = [
    ['database', bad('database')], ['disk', lowDisk], ['memory', over(metrics?.memory, 0.9)], ['stalled', issue('stalled')], ['git', bad('git')],
    ['email', bad('email')], ['secrets', coded('secrets', 'secrets_unreadable')], ['ai', bad('aiProviders') && !coded('aiProviders', 'price_unset') && !coded('aiProviders', NO_DEFAULT)], ['noDefault', coded('aiProviders', NO_DEFAULT)], ['failed', issue('failed')], ['quota', !!metrics?.quota.some(q => q.limit !== null && q.limit > 0 && q.used / q.limit >= 0.9)],
    ['oldKeys', coded('secrets', 'secrets_old_key')],
  ];
  return found.flatMap(([a, yes]) => (yes ? [a] : []));
}
