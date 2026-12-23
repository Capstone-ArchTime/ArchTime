import { useMemo } from 'react';
import { defineMessages, useMessages } from '@/i18n/define';
import type { Say } from '../lib/drawing';

const KINDS = defineMessages({ files: '{count} files', files_one: '1 file', person: 'Person', 'web-app': 'Web application', api: 'Server application', worker: 'Background worker', app: 'Application', datastore: 'Data store', external: 'External service', outside: '{count} services outside' },
  { files: '{count} tệp', person: 'Người dùng', 'web-app': 'Ứng dụng web', api: 'Ứng dụng máy chủ', worker: 'Tác vụ nền', app: 'Ứng dụng', datastore: 'Kho dữ liệu', external: 'Dịch vụ bên ngoài', outside: '{count} dịch vụ bên ngoài' });

/** The words a card says about its part. */
export function useSay(): Say {
  const m = useMessages(KINDS), { language } = m;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the words change with the language only
  return useMemo(() => ({ files: n => m('files', { count: n }), kind: k => m(k), outside: n => m('outside', { count: n }) }), [language]);
}
