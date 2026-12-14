import { useEffect, useMemo, useState } from 'react';
import { Alert, App, Button, Empty, Form, Input, Modal, Popconfirm, Select, Skeleton, Tag, Tooltip } from 'antd';
import { Building2, Plus, Star, Users } from 'lucide-react';
import { featurePanel } from '@/components/FeaturePage';
import { can, listMembers } from '@/features/organizations-api';
import type { Organization, OrganizationMember } from '@/features/organizations-api';
import {
  UNIT_DESCRIPTION_MAX, UNIT_NAME_MAX, addUnitMember, createUnit, deleteUnit, flatten, listUnits, parentChoices, removeUnitMembership,
  transferUnitMembership, unitTree, updateUnit, updateUnitMembership,
} from '@/features/org-units';
import type { OrgUnit, UnitMembership, UnitRole, UnitStructure, UnitType } from '@/features/org-units';
import { defineMessages, useMessages } from '@/i18n/define';

const U = defineMessages({
  intro: 'Departments and teams group the people of the organization. They give no access to any workspace: access stays with each workspace.',
  failed: 'Could not load the departments and teams.', retry: 'Try again', none: 'No departments or teams yet.',
  addDepartment: 'Add department', addTeam: 'Add team', department: 'Department', team: 'Team', root: 'Top level (no parent)',
  name: 'Name', parent: 'Inside', description: 'Description', create: 'Create', save: 'Save', edit: 'Edit', remove: 'Delete',
  newUnit: 'New {type}', editUnit: 'Edit {name}', created: '{name} created.', saved: 'Saved.',
  removeTitle: 'Delete {name}?', removeDepartment: 'Its units move up one level and its members leave it. Workspace access does not change.',
  removeTeam: 'Its members leave it. Workspace access does not change.', removed: '{name} deleted.',
  members: '{n} people', members_one: '1 person', addPerson: 'Add person', person: 'Member', role: 'Role in unit', lead: 'Lead', memberRole: 'Member',
  add: 'Add', added: '{name} added to {unit}.', primary: 'Primary department', makePrimary: 'Make primary department',
  move: 'Move to…', moveTitle: 'Move {name} to another unit', moved: '{name} moved to {unit}.', leave: 'Remove from unit', left: '{name} removed from {unit}.',
  nobody: 'Nobody yet.', choose: 'Choose…',
}, {
  intro: 'Phòng ban và nhóm (team) dùng để gom nhân sự của tổ chức. Chúng không cấp quyền vào không gian làm việc nào: quyền vẫn do từng không gian làm việc quyết định.',
  failed: 'Không tải được phòng ban và nhóm.', retry: 'Thử lại', none: 'Chưa có phòng ban hay nhóm nào.',
  addDepartment: 'Thêm phòng ban', addTeam: 'Thêm nhóm', department: 'Phòng ban', team: 'Nhóm', root: 'Cấp cao nhất (không có đơn vị cha)',
  name: 'Tên', parent: 'Thuộc', description: 'Mô tả', create: 'Tạo', save: 'Lưu', edit: 'Sửa', remove: 'Xoá',
  newUnit: '{type} mới', editUnit: 'Sửa {name}', created: 'Đã tạo {name}.', saved: 'Đã lưu.',
  removeTitle: 'Xoá {name}?', removeDepartment: 'Các đơn vị con được chuyển lên một cấp và thành viên rời khỏi phòng ban. Quyền vào không gian làm việc không đổi.',
  removeTeam: 'Thành viên rời khỏi nhóm. Quyền vào không gian làm việc không đổi.', removed: 'Đã xoá {name}.',
  members: '{n} người', addPerson: 'Thêm người', person: 'Thành viên', role: 'Vai trò trong đơn vị', lead: 'Trưởng', memberRole: 'Thành viên',
  add: 'Thêm', added: 'Đã thêm {name} vào {unit}.', primary: 'Phòng ban chính', makePrimary: 'Đặt làm phòng ban chính',
  move: 'Chuyển sang…', moveTitle: 'Chuyển {name} sang đơn vị khác', moved: 'Đã chuyển {name} sang {unit}.', leave: 'Gỡ khỏi đơn vị', left: 'Đã gỡ {name} khỏi {unit}.',
  nobody: 'Chưa có ai.', choose: 'Chọn…',
});

type UnitDialog = { mode: 'create'; type: UnitType } | { mode: 'edit'; unit: OrgUnit } | null;
type PersonDialog = { mode: 'add'; unit: OrgUnit } | { mode: 'move'; membership: UnitMembership } | null;

/** A4: the organization's departments and teams. Everyone sees them; owners and admins change them (org:units). */
export default function UnitsTab({ organization }: { organization: Organization }) {
  const { message } = App.useApp();
  const m = useMessages(U);
  const mayEdit = can(organization, 'org:units');
  const [structure, setStructure] = useState<UnitStructure | null>(null);
  const [people, setPeople] = useState<OrganizationMember[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [unitDialog, setUnitDialog] = useState<UnitDialog>(null);
  const [personDialog, setPersonDialog] = useState<PersonDialog>(null);
  const [busy, setBusy] = useState(false);
  const [unitForm] = Form.useForm<{ name: string; parentId: string | null; description: string }>();
  const [personForm] = Form.useForm<{ userId?: string; roleInUnit: UnitRole; toUnitId?: string }>();

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([listUnits(organization.id, controller.signal), mayEdit ? listMembers(organization.id, controller.signal) : Promise.resolve([])])
      .then(([units, members]) => { setStructure(units); setPeople(members.filter(p => p.status === 'active')); setError(null); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : m('failed')); });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the message function changes with the language; reloading then is not needed
  }, [organization.id, mayEdit, attempt]);

  const rows = useMemo(() => (structure ? flatten(unitTree(structure)) : []), [structure]);
  const unitName = (id: string) => structure?.units.find(u => u.id === id)?.name ?? '';

  async function act(work: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await work();
      message.success(done);
      setUnitDialog(null);
      setPersonDialog(null);
      setAttempt(n => n + 1);
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('failed'));
    } finally {
      setBusy(false);
    }
  }

  function openUnit(dialog: Exclude<UnitDialog, null>) {
    unitForm.resetFields();
    unitForm.setFieldsValue(dialog.mode === 'edit'
      ? { name: dialog.unit.name, parentId: dialog.unit.parentId, description: dialog.unit.description }
      : { name: '', parentId: null, description: '' });
    setUnitDialog(dialog);
  }
  function openPerson(dialog: Exclude<PersonDialog, null>) {
    personForm.resetFields();
    personForm.setFieldsValue({ roleInUnit: 'member' });
    setPersonDialog(dialog);
  }

  if (error) return <Alert type="error" showIcon title={error} action={<Button size="small" onClick={() => { setError(null); setAttempt(n => n + 1); }}>{m('retry')}</Button>} />;
  if (!structure) return <Skeleton active />;

  const parents = parentChoices(structure.units, unitDialog?.mode === 'edit' ? unitDialog.unit.id : null);
  const inUnit = personDialog?.mode === 'add' ? new Set(structure.memberships.filter(x => x.orgUnitId === personDialog.unit.id).map(x => x.userId)) : new Set<string>();
  const moveTargets = personDialog?.mode === 'move'
    ? structure.units.filter(u => u.id !== personDialog.membership.orgUnitId && !structure.memberships.some(x => x.orgUnitId === u.id && x.userId === personDialog.membership.userId))
    : [];

  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <p className="max-w-2xl text-sm text-[var(--at-muted)]">{m('intro')}</p>
      {mayEdit && <div className="flex gap-2">
        <Button icon={<Building2 size={14} />} onClick={() => openUnit({ mode: 'create', type: 'department' })}>{m('addDepartment')}</Button>
        <Button icon={<Users size={14} />} onClick={() => openUnit({ mode: 'create', type: 'team' })}>{m('addTeam')}</Button>
      </div>}
    </div>
    {!rows.length ? <Empty description={m('none')} /> : <ul className="space-y-2">
      {rows.map(unit => <li key={unit.id} className={featurePanel} style={{ marginLeft: Math.min(unit.depth, 6) * 24 }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold break-words">{unit.type === 'department' ? <Building2 size={14} className="mr-1.5 inline" aria-hidden /> : <Users size={14} className="mr-1.5 inline" aria-hidden />}
              {unit.name} <Tag>{m(unit.type)}</Tag> <span className="text-xs text-[var(--at-muted)]">{m('members', { n: unit.members.length })}</span></p>
            {unit.description && <p className="mt-1 text-xs text-[var(--at-muted)] break-words">{unit.description}</p>}
          </div>
          {mayEdit && <div className="flex gap-1">
            <Button size="small" icon={<Plus size={12} />} onClick={() => openPerson({ mode: 'add', unit })}>{m('addPerson')}</Button>
            <Button size="small" onClick={() => openUnit({ mode: 'edit', unit })}>{m('edit')}</Button>
            <Popconfirm title={m('removeTitle', { name: unit.name })} description={m(unit.type === 'department' ? 'removeDepartment' : 'removeTeam')} okButtonProps={{ danger: true }}
              onConfirm={() => act(() => deleteUnit(organization.id, unit.id), m('removed', { name: unit.name }))}>
              <Button size="small" danger>{m('remove')}</Button>
            </Popconfirm>
          </div>}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {!unit.members.length && <span className="text-xs text-[var(--at-muted)]">{m('nobody')}</span>}
          {unit.members.map(p => <span key={p.id} className="inline-flex items-center gap-1 rounded border border-[var(--at-line)] px-2 py-0.5 text-xs">
            {p.isPrimary && <Tooltip title={m('primary')}><Star size={11} className="text-[var(--at-warn)]" aria-label={m('primary')} /></Tooltip>}
            {p.name}{p.roleInUnit === 'lead' && <Tag className="!m-0 !ml-1" color="blue">{m('lead')}</Tag>}
            {mayEdit && <Select size="small" variant="borderless" value={null} placeholder="⋯" popupMatchSelectWidth={false} aria-label={p.name} className="!w-8"
              options={[
                ...(unit.type === 'department' && !p.isPrimary ? [{ value: 'primary', label: m('makePrimary') }] : []),
                { value: 'role', label: p.roleInUnit === 'lead' ? m('memberRole') : m('lead') },
                { value: 'move', label: m('move') },
                { value: 'leave', label: m('leave') },
              ]}
              onChange={(action: string) => {
                if (action === 'primary') void act(() => updateUnitMembership(organization.id, p.id, { isPrimary: true }), m('saved'));
                else if (action === 'role') void act(() => updateUnitMembership(organization.id, p.id, { roleInUnit: p.roleInUnit === 'lead' ? 'member' : 'lead' }), m('saved'));
                else if (action === 'move') openPerson({ mode: 'move', membership: p });
                else if (action === 'leave') void act(() => removeUnitMembership(organization.id, p.id), m('left', { name: p.name, unit: unit.name }));
              }} />}
          </span>)}
        </div>
      </li>)}
    </ul>}

    <Modal open={!!unitDialog} confirmLoading={busy} onCancel={() => setUnitDialog(null)} onOk={() => unitForm.submit()}
      okText={unitDialog?.mode === 'edit' ? m('save') : m('create')}
      title={unitDialog?.mode === 'edit' ? m('editUnit', { name: unitDialog.unit.name }) : unitDialog ? m('newUnit', { type: m(unitDialog.type) }) : ''}>
      <Form form={unitForm} layout="vertical" onFinish={values => {
        if (!unitDialog) return;
        const input = { name: values.name.trim(), parentId: values.parentId ?? null, description: values.description?.trim() ?? '' };
        void act(() => (unitDialog.mode === 'edit' ? updateUnit(organization.id, unitDialog.unit.id, input) : createUnit(organization.id, { ...input, type: unitDialog.type })),
          unitDialog.mode === 'edit' ? m('saved') : m('created', { name: input.name }));
      }}>
        <Form.Item name="name" label={m('name')} rules={[{ required: true, whitespace: true, max: UNIT_NAME_MAX }]}><Input maxLength={UNIT_NAME_MAX} /></Form.Item>
        <Form.Item name="parentId" label={m('parent')}>
          <Select options={[{ value: null, label: m('root') }, ...parents.map(u => ({ value: u.id, label: u.name }))]} />
        </Form.Item>
        <Form.Item name="description" label={m('description')}><Input.TextArea rows={2} maxLength={UNIT_DESCRIPTION_MAX} /></Form.Item>
      </Form>
    </Modal>

    <Modal open={!!personDialog} confirmLoading={busy} onCancel={() => setPersonDialog(null)} onOk={() => personForm.submit()}
      okText={personDialog?.mode === 'move' ? m('move') : m('add')}
      title={personDialog?.mode === 'move' ? m('moveTitle', { name: personDialog.membership.name }) : personDialog ? `${m('addPerson')} · ${personDialog.unit.name}` : ''}>
      <Form form={personForm} layout="vertical" onFinish={values => {
        if (personDialog?.mode === 'add' && values.userId) {
          const name = people.find(p => p.userId === values.userId)?.name ?? '';
          void act(() => addUnitMember(organization.id, personDialog.unit.id, { userId: values.userId!, roleInUnit: values.roleInUnit }), m('added', { name, unit: personDialog.unit.name }));
        } else if (personDialog?.mode === 'move' && values.toUnitId) {
          void act(() => transferUnitMembership(organization.id, personDialog.membership.id, values.toUnitId!), m('moved', { name: personDialog.membership.name, unit: unitName(values.toUnitId) }));
        }
      }}>
        {personDialog?.mode === 'add' && <>
          <Form.Item name="userId" label={m('person')} rules={[{ required: true }]}>
            <Select showSearch optionFilterProp="label" placeholder={m('choose')}
              options={people.filter(p => !inUnit.has(p.userId)).map(p => ({ value: p.userId, label: `${p.name} · ${p.email}` }))} />
          </Form.Item>
          <Form.Item name="roleInUnit" label={m('role')}>
            <Select options={[{ value: 'member', label: m('memberRole') }, { value: 'lead', label: m('lead') }]} />
          </Form.Item>
        </>}
        {personDialog?.mode === 'move' && <Form.Item name="toUnitId" label={m('move')} rules={[{ required: true }]}>
          <Select placeholder={m('choose')} options={moveTargets.map(u => ({ value: u.id, label: `${u.name} (${m(u.type)})` }))} />
        </Form.Item>}
      </Form>
    </Modal>
  </div>;
}
