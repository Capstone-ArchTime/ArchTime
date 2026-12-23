// Which picture stands for what. Pure, so it is tested; the files are found by name in ./img (see Art.tsx), and a picture
// is replaced by dropping another file under the same name. A technology is never guessed from a picture or the other
// way round: the picture says what kind of thing it is, and only what the analysis found is named.
import type { C4Element } from '@/features/c4/types';

export const ART = ['web-app', 'mobile-app', 'backend-api', 'server', 'database', 'cache', 'worker', 'message-queue', 'external-api', 'git-repository', 'ai-service', 'cloud', 'authentication', 'file-storage',
  'module', 'component', 'source-code', 'documentation', 'learning-path', 'timeline', 'email', 'payment',
  // The moments of a journey (lib/journey.ts): what a step does.
  'click', 'page-open', 'request', 'intake', 'gears', 'hub', 'callback', 'later', 'unknown', 'answer'] as const;
export type ArtName = (typeof ART)[number];

/** By what the analysis called it (C4Element.key: "ext:git", "store:redis"). Anything it does not know stays generic. */
const BY_KEY: [RegExp, ArtName][] = [
  [/^store:(redis|memcached|valkey)/, 'cache'], [/^store:(s3|minio|blob|gcs|cloudinary|file)/, 'file-storage'], [/^store:.*(kafka|rabbit|sqs|amqp|queue)/, 'message-queue'],
  [/^ext:.*(kafka|rabbit|sqs|amqp|queue)/, 'message-queue'], [/^ext:(git|github|gitlab|bitbucket)$/, 'git-repository'], [/^ext:.*(oauth|auth|sso|identity)/, 'authentication'],
  [/^ext:(llm|ai|openai|anthropic|gemini)/, 'ai-service'], [/^ext:.*(e?mail|smtp)/, 'email'], [/^ext:.*(payment|stripe|payos|momo|paypal)/, 'payment'], [/^ext:.*(s3|storage|cloudinary)/, 'file-storage'],
];
const BY_KIND: Record<C4Element['kind'], ArtName> = { person: 'web-app', 'web-app': 'web-app', api: 'backend-api', worker: 'worker', app: 'component', datastore: 'database', external: 'external-api' };

export function artOf(e: Pick<C4Element, 'kind' | 'key'>): ArtName {
  const key = (e.key ?? '').toLowerCase();
  return BY_KEY.find(([re]) => re.test(key))?.[1] ?? BY_KIND[e.kind] ?? 'component';
}
