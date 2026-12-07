import { zodResolver } from '@hookform/resolvers/zod';
import {
  CURRENCIES,
  ROLE_LABELS,
  changePasswordSchema,
  updateProfileSchema,
  type ChangePasswordInput,
  type MemberDto,
  type Role,
  type SessionDto,
  type UserDto,
  type WorkspaceSettingsDto,
} from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router';
import { z } from 'zod';
import { RoleBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardHeader } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Field, Input, PasswordInput, Select } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, Skeleton } from '../../components/ui/States';
import { errorMessage } from '../../lib/errorMessage';
import { useToast } from '../../components/ui/Toast';
import { api, applyFieldErrors } from '../../lib/api';
import { cn } from '../../lib/cn';
import { formatDate } from '../../lib/format';
import { useSession, useWorkspace } from '../auth/session';
import { SESSION_KEY } from '../auth/sessionQuery';

const TABS = [
  { key: 'profile', label: 'Profile' },
  { key: 'workspace', label: 'Workspace' },
  { key: 'members', label: 'Members' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

export function SettingsPage() {
  const [search, setSearch] = useSearchParams();
  const tab = (TABS.find((t) => t.key === search.get('tab'))?.key ?? 'profile') as TabKey;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink">Settings</h1>
        <p className="mt-1 text-sm text-ink-muted">Manage your profile, this workspace and who can access it.</p>
      </div>
      <div role="tablist" aria-label="Settings sections" className="flex gap-1 border-b border-line">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            id={`tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls={`panel-${t.key}`}
            type="button"
            onClick={() => setSearch(t.key === 'profile' ? {} : { tab: t.key }, { replace: true })}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors',
              tab === t.key ? 'border-accent text-ink' : 'border-transparent text-ink-muted hover:text-ink',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="max-w-3xl space-y-5">
        {tab === 'profile' ? <ProfileSection /> : tab === 'workspace' ? <WorkspaceSection /> : <MembersSection />}
      </div>
    </div>
  );
}

/* --------------------------------- Profile --------------------------------- */

function ProfileSection() {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const profile = useForm({ resolver: zodResolver(updateProfileSchema), values: { name: session?.user.name ?? '' } });
  const saveProfile = useMutation({
    mutationFn: (values: { name: string }) =>
      api<UserDto>('/settings/profile', { method: 'PATCH', body: values, unscoped: true }),
    onSuccess: (user) => {
      queryClient.setQueryData<SessionDto | null>(SESSION_KEY, (s) => (s ? { ...s, user } : s));
      toast.success('Profile updated.');
    },
    onError: (err) => {
      if (!applyFieldErrors(err, profile.setError)) toast.error(errorMessage(err));
    },
  });

  const password = useForm<ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });
  const changePassword = useMutation({
    mutationFn: (values: ChangePasswordInput) =>
      api<void>('/settings/profile/password', { method: 'POST', body: values, unscoped: true }),
    onSuccess: () => {
      password.reset();
      toast.success('Password changed. Other devices have been signed out.');
    },
    onError: (err) => {
      if (!applyFieldErrors(err, password.setError)) toast.error(errorMessage(err));
    },
  });

  return (
    <>
      <Card>
        <CardHeader title="Profile" description="How you appear to other members." />
        <form
          noValidate
          onSubmit={profile.handleSubmit((v) => saveProfile.mutate(v))}
          className="grid gap-4 px-5 pb-5 sm:grid-cols-2"
        >
          <Field label="Display name" error={profile.formState.errors.name?.message}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                autoComplete="name"
                invalid={invalid}
                aria-describedby={describedBy}
                {...profile.register('name')}
              />
            )}
          </Field>
          <Field label="Email" hint="Email changes are not supported yet.">
            {({ id, describedBy }) => (
              <Input id={id} value={session?.user.email ?? ''} disabled aria-describedby={describedBy} readOnly />
            )}
          </Field>
          <div className="sm:col-span-2">
            <Button type="submit" loading={saveProfile.isPending} disabled={!profile.formState.isDirty}>
              Save profile
            </Button>
          </div>
        </form>
      </Card>

      <Card>
        <CardHeader title="Password" description="Changing your password signs you out on every other device." />
        <form
          noValidate
          onSubmit={password.handleSubmit((v) => changePassword.mutate(v))}
          className="grid gap-4 px-5 pb-5 sm:grid-cols-2"
        >
          <Field label="Current password" error={password.formState.errors.currentPassword?.message}>
            {({ id, describedBy, invalid }) => (
              <PasswordInput
                id={id}
                autoComplete="current-password"
                invalid={invalid}
                aria-describedby={describedBy}
                {...password.register('currentPassword')}
              />
            )}
          </Field>
          <Field
            label="New password"
            error={password.formState.errors.newPassword?.message}
            hint="At least 10 characters, with a letter and a number."
          >
            {({ id, describedBy, invalid }) => (
              <PasswordInput
                id={id}
                autoComplete="new-password"
                invalid={invalid}
                aria-describedby={describedBy}
                {...password.register('newPassword')}
              />
            )}
          </Field>
          <div className="sm:col-span-2">
            <Button type="submit" loading={changePassword.isPending}>
              Change password
            </Button>
          </div>
        </form>
      </Card>
    </>
  );
}

/* -------------------------------- Workspace -------------------------------- */

const FALLBACK_TIMEZONES = [
  'UTC',
  'Africa/Lagos',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Tokyo',
  'Australia/Sydney',
];

function timeZones(current: string): string[] {
  const list = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : FALLBACK_TIMEZONES;
  const all = list.includes('UTC') ? list : ['UTC', ...list];
  return all.includes(current) ? all : [current, ...all];
}

const workspaceFormSchema = z.object({
  name: z.string().trim().min(2, 'Workspace name is too short').max(80, 'Workspace name is too long'),
  currency: z.enum(CURRENCIES),
  timezone: z.string().min(1),
});
type WorkspaceForm = z.infer<typeof workspaceFormSchema>;

function WorkspaceSection() {
  const workspace = useWorkspace();
  const { can, refetch } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const editable = can('editWorkspace');

  const settings = useQuery({
    queryKey: ['ws', workspace.id, 'settings'],
    queryFn: () => api<WorkspaceSettingsDto>('/settings/workspace'),
  });
  const form = useForm<WorkspaceForm>({
    resolver: zodResolver(workspaceFormSchema),
    values: settings.data
      ? { name: settings.data.name, currency: settings.data.currency, timezone: settings.data.timezone }
      : undefined,
  });
  const save = useMutation({
    mutationFn: (values: WorkspaceForm) =>
      api<WorkspaceSettingsDto>('/settings/workspace', { method: 'PATCH', body: values }),
    onSuccess: () => {
      toast.success('Workspace settings saved.');
      // Timezone and currency change how every figure is bucketed and labelled.
      void queryClient.invalidateQueries({ queryKey: ['ws', workspace.id] });
      refetch();
    },
    onError: (err) => {
      if (!applyFieldErrors(err, form.setError)) toast.error(errorMessage(err));
    },
  });

  if (settings.isPending) {
    return (
      <Card className="space-y-4 p-5" aria-hidden>
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </Card>
    );
  }
  if (settings.isError) {
    return (
      <Card>
        <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
      </Card>
    );
  }

  const { errors } = form.formState;
  return (
    <Card>
      <CardHeader
        title="Workspace"
        description={`Created ${formatDate(settings.data.createdAt, workspace.timezone)}`}
      />
      <form
        noValidate
        onSubmit={form.handleSubmit((v) => save.mutate(v))}
        className="grid gap-4 px-5 pb-5 sm:grid-cols-2"
      >
        {!editable ? (
          <Alert tone="info" className="sm:col-span-2">
            Only owners and administrators can change workspace settings.
          </Alert>
        ) : null}
        <Field label="Workspace name" error={errors.name?.message} className="sm:col-span-2">
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              disabled={!editable}
              invalid={invalid}
              aria-describedby={describedBy}
              {...form.register('name')}
            />
          )}
        </Field>
        <Field
          label="Currency"
          error={errors.currency?.message}
          hint="Labels amounts only; existing figures are not converted."
        >
          {({ id, describedBy, invalid }) => (
            <Select
              id={id}
              disabled={!editable}
              invalid={invalid}
              aria-describedby={describedBy}
              {...form.register('currency')}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Timezone" error={errors.timezone?.message} hint="Defines calendar days for every report.">
          {({ id, describedBy, invalid }) => (
            <Select
              id={id}
              disabled={!editable}
              invalid={invalid}
              aria-describedby={describedBy}
              {...form.register('timezone')}
            >
              {timeZones(settings.data.timezone).map((tz) => (
                <option key={tz} value={tz}>
                  {tz.replace(/_/g, ' ')}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {editable ? (
          <div className="sm:col-span-2">
            <Button type="submit" loading={save.isPending} disabled={!form.formState.isDirty}>
              Save changes
            </Button>
          </div>
        ) : null}
      </form>
    </Card>
  );
}

/* --------------------------------- Members --------------------------------- */

function MembersSection() {
  const workspace = useWorkspace();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [removing, setRemoving] = useState<MemberDto | null>(null);
  const key = ['ws', workspace.id, 'members'];

  const members = useQuery({ queryKey: key, queryFn: () => api<MemberDto[]>('/settings/members') });

  const changeRole = useMutation({
    mutationFn: ({ id, role }: { id: string; role: Exclude<Role, 'owner'> }) =>
      api<MemberDto[]>(`/settings/members/${id}`, { method: 'PATCH', body: { role } }),
    onSuccess: (list) => {
      queryClient.setQueryData(key, list);
      toast.success('Role updated.');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api<void>(`/settings/members/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success(`${removing?.name ?? 'Member'} was removed from the workspace.`);
      setRemoving(null);
      void queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  // Mirrors the server rules (the server is the authority).
  const canChangeRole = (m: MemberDto) => workspace.role === 'owner' && m.role !== 'owner' && !m.isCurrentUser;
  const canRemove = (m: MemberDto) =>
    !m.isCurrentUser &&
    m.role !== 'owner' &&
    (workspace.role === 'owner' || (workspace.role === 'admin' && m.role === 'analyst'));

  return (
    <Card>
      <CardHeader
        title="Members"
        description="Owners manage roles. Administrators can remove analysts. Analysts can view, import and export data."
      />
      {members.isPending ? (
        <div className="space-y-2 px-5 pb-5" aria-hidden>
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : members.isError ? (
        <ErrorState error={members.error} onRetry={() => void members.refetch()} />
      ) : members.data.length === 0 ? (
        <EmptyState title="No members" />
      ) : (
        <ul className="divide-y divide-line px-5 pb-3">
          {members.data.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className="flex size-9 items-center justify-center rounded-full bg-canvas text-xs font-semibold text-ink-muted">
                {m.name
                  .split(/\s+/)
                  .map((p) => p[0])
                  .slice(0, 2)
                  .join('')
                  .toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">
                  {m.name} {m.isCurrentUser ? <span className="text-xs font-normal text-ink-subtle">(you)</span> : null}
                </p>
                <p className="truncate text-xs text-ink-subtle">
                  {m.email} · joined {formatDate(m.joinedAt, workspace.timezone)}
                </p>
              </div>
              {canChangeRole(m) ? (
                <>
                  <label htmlFor={`role-${m.id}`} className="sr-only">
                    Role for {m.name}
                  </label>
                  <Select
                    id={`role-${m.id}`}
                    value={m.role}
                    disabled={changeRole.isPending}
                    onChange={(e) => changeRole.mutate({ id: m.id, role: e.target.value as Exclude<Role, 'owner'> })}
                    className="h-8 w-36 text-xs"
                  >
                    <option value="admin">{ROLE_LABELS.admin}</option>
                    <option value="analyst">{ROLE_LABELS.analyst}</option>
                  </Select>
                </>
              ) : (
                <RoleBadge role={m.role} />
              )}
              {canRemove(m) ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setRemoving(m)}
                  className="text-danger hover:text-danger"
                >
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <p className="border-t border-line px-5 py-3 text-xs text-ink-subtle">
        Inviting new members is not available yet; see the project roadmap.
      </p>
      <ConfirmDialog
        open={removing !== null}
        title="Remove member?"
        description={
          <>
            <strong className="text-ink">{removing?.name}</strong> will immediately lose access to {workspace.name}.
            Their account is not deleted.
          </>
        }
        confirmLabel="Remove member"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
        onCancel={() => setRemoving(null)}
      />
    </Card>
  );
}
