import { useState } from 'react';
import type { ReactNode } from 'react';
import { Alert, App, Button, Select } from 'antd';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/PageHeader';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMissingWorkspace, useProjectParam, useSettledProject } from '@/features/useProjectParam';
import { navPathOf, switchTarget } from '@/features/project-switcher';
import type { ProjectPage } from '@/features/project-routes';
import type { ProjectSummary } from '@/features/project-data';
import { ManagedWorkspaces } from './managed';
import { pickWorkspace } from './managed-access';
import { useMessages } from '@/i18n/define';
import { MAINT } from './messages';

/** `description` is one short line under the title; `details` holds the longer explanation, folded behind "Details". */
export function WorkspacePage(props: {
  title: string;
  description: string;
  details?: ReactNode;
  /** `readable` opens the page for every member; the page then shows managers' actions only when `manages` is true. */
  scope?: 'managed' | 'readable';
  children: (project: string, onDirtyChange: (dirty: boolean) => void, manages: boolean) => ReactNode;
}) {
  return <ManagedWorkspaces title={props.title} scope={props.scope}>{(projects, managed) => <WorkspaceView {...props} projects={projects} managed={managed} />}</ManagedWorkspaces>;
}

function WorkspaceView({
  title,
  description,
  details,
  children,
  projects,
  managed,
  scope = 'managed',
}: {
  title: string;
  description: string;
  details?: ReactNode;
  scope?: 'managed' | 'readable';
  children: (project: string, onDirtyChange: (dirty: boolean) => void, manages: boolean) => ReactNode;
  projects: ProjectSummary[];
  managed: ReadonlySet<string>;
}) {
  // N10: the workspace comes from /p/:projectId/manage/... (or an old link). Choosing another opens that workspace's
  // page, which starts afresh; unsaved work here is confirmed first.
  const requested = useProjectParam();
  const project = pickWorkspace(projects, requested, managed);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  useSettledProject(navPathOf(pathname) as ProjectPage, project, true);
  const missing = useMissingWorkspace();
  const [dirty, setDirty] = useState(false);
  const { modal } = App.useApp();
  const m = useMessages(MAINT);
  const notMaintained = !!missing || (!!requested && !projects.some(p => p.id === requested));

  function changeProject(next: string) {
    const proceed = () => {
      setDirty(false);
      navigate(switchTarget(pathname, next));
    };
    if (!dirty) {
      proceed();
      return;
    }
    modal.confirm({
      title: m('switchTitle'),
      content: m('switchBody'),
      okText: m('discardSwitch'),
      cancelText: m('keepEditing'),
      okButtonProps: { danger: true },
      onOk: proceed,
    });
  }

  const options = projects.map((p) => ({ value: p.id, label: p.name }));

  return (
    <DashboardLayout>
      <div className="max-w-[1400px] mx-auto space-y-6">
        <PageHeader title={title} summary={description} details={details} actions={
          <div className="w-full lg:w-64">
            <label htmlFor="maintainer-project" className="block text-xs text-[var(--at-muted)] mb-2">
              {m('workspace')}
            </label>
            <Select
              id="maintainer-project"
              className="w-full"
              value={project}
              onChange={changeProject}
              options={options}
            />
          </div>
        } />
        {notMaintained && (project !== requested || !!missing) && (
          <Alert type="warning" showIcon title={m(scope === 'readable' ? 'notReadable' : 'notMaintained')} />
        )}
        <div key={project}>{children(project, setDirty, managed.has(project))}</div>
      </div>
    </DashboardLayout>
  );
}

export function StorageError({ visible, message, onRetry }: { visible: boolean; message?: string | null; onRetry?: () => void }) {
  const m = useMessages(MAINT);
  if (!visible) return null;
  return (
    <Alert
      type="error"
      showIcon
      title={m('storageError')}
      description={message ?? undefined}
      action={onRetry && <Button size="small" onClick={onRetry}>{m('retry')}</Button>}
      className="mb-5"
    />
  );
}

/** Shown after a save was rejected because the workspace changed since it was loaded. Loading the latest version discards the draft. */
export function ConflictAlert({ error, dirty, onReload }: { error: string | null; dirty?: boolean; onReload: () => void }) {
  const { modal } = App.useApp();
  const m = useMessages(MAINT);
  if (!error) return null;
  const reload = () => dirty
    ? modal.confirm({
      title: m('loadLatestTitle'),
      content: m('loadLatestBody'),
      okText: m('discardLoad'),
      okButtonProps: { danger: true },
      onOk: onReload,
    })
    : onReload();
  return (
    <Alert
      type="error"
      showIcon
      title={m('conflictTitle')}
      description={
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-1">
          <span>{m('conflictKept', { error })}</span>
          <Button size="small" danger onClick={reload}>{m('loadLatest')}</Button>
        </div>
      }
    />
  );
}
