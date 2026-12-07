import { zodResolver } from '@hookform/resolvers/zod';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_LIMITS,
  expenseInputSchema,
  type ExpenseData,
  type ExpenseDto,
  type ExpenseInput,
} from '@nexus/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useBlocker, useNavigate, useParams } from 'react-router';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Field, Input, Select } from '../../components/ui/Field';
import { Alert, ErrorState, Skeleton } from '../../components/ui/States';
import { useToast } from '../../components/ui/Toast';
import { api, ApiError, applyFieldErrors } from '../../lib/api';
import { cn } from '../../lib/cn';
import { errorMessage } from '../../lib/errorMessage';
import { dateInZone, formatDateTime } from '../../lib/format';
import { useSession, useWorkspace } from '../auth/session';
import { useExpense } from './useAccounting';

function blankExpense(timezone: string): ExpenseInput {
  return {
    spentOn: dateInZone(timezone),
    category: '' as ExpenseInput['category'],
    description: '',
    vendor: '',
    amount: '',
    notes: '',
  };
}

function fromExpense(e: ExpenseDto): ExpenseInput {
  return {
    spentOn: e.spentOn,
    category: e.category,
    description: e.description,
    vendor: e.vendor ?? '',
    amount: e.amount,
    notes: e.notes ?? '',
    expectedUpdatedAt: e.updatedAt,
  };
}

export function NewExpensePage() {
  const workspace = useWorkspace();
  return <ExpenseForm initial={blankExpense(workspace.timezone)} />;
}

export function EditExpensePage() {
  const { id } = useParams();
  const expense = useExpense(id);
  if (expense.isPending) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading expense">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-80 w-full max-w-2xl" />
      </div>
    );
  }
  if (expense.isError) {
    return (
      <Card>
        <ErrorState error={expense.error} title="Could not load this expense" onRetry={() => void expense.refetch()} />
      </Card>
    );
  }
  return (
    <ExpenseForm
      key={expense.data.updatedAt}
      expense={expense.data}
      initial={fromExpense(expense.data)}
      onReload={() => void expense.refetch()}
    />
  );
}

interface ExpenseFormProps {
  initial: ExpenseInput;
  expense?: ExpenseDto;
  onReload?: () => void;
}

function ExpenseForm({ initial, expense, onReload }: ExpenseFormProps) {
  const workspace = useWorkspace();
  const { can } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const leaving = useRef(false);
  const [stale, setStale] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const editing = Boolean(expense);

  const form = useForm<ExpenseInput, unknown, ExpenseData>({
    resolver: zodResolver(expenseInputSchema),
    defaultValues: initial,
  });
  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
  } = form;

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty && !leaving.current && currentLocation.pathname !== nextLocation.pathname,
  );

  const refresh = () => {
    // Expenses feed both the ledger and Profit & Loss.
    void queryClient.invalidateQueries({ queryKey: ['ws', workspace.id, 'expenses'] });
    void queryClient.invalidateQueries({ queryKey: ['ws', workspace.id, 'profit-loss'] });
  };

  const save = useMutation({
    mutationFn: (values: ExpenseData) =>
      expense
        ? api<ExpenseDto>(`/expenses/${expense.id}`, { method: 'PUT', body: values })
        : api<ExpenseDto>('/expenses', { method: 'POST', body: values }),
    onSuccess: (result) => {
      leaving.current = true;
      refresh();
      toast.success(editing ? 'Expense updated.' : `Expense "${result.description}" recorded.`);
      navigate('/expenses');
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'STALE_UPDATE') {
        setStale(true);
        return;
      }
      setFormError(applyFieldErrors(err, form.setError) ? 'Some fields need attention.' : errorMessage(err));
    },
  });

  const remove = useMutation({
    mutationFn: () => api<void>(`/expenses/${expense!.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      leaving.current = true;
      setConfirmDelete(false);
      toast.success('Expense deleted.');
      navigate('/expenses');
      void queryClient.invalidateQueries({
        queryKey: ['ws', workspace.id, 'expenses'],
        predicate: (q) => !(q.queryKey[3] === 'one' && q.queryKey[4] === expense!.id),
      });
      void queryClient.invalidateQueries({ queryKey: ['ws', workspace.id, 'profit-loss'] });
      queryClient.removeQueries({ queryKey: ['ws', workspace.id, 'expenses', 'one', expense!.id], exact: true });
    },
    onError: (err) => {
      setConfirmDelete(false);
      toast.error(errorMessage(err));
    },
  });

  if (!can('recordExpenses')) {
    return (
      <Alert tone="info">Your role cannot record expenses. Ask an owner or administrator to change your access.</Alert>
    );
  }

  return (
    <div className="max-w-2xl space-y-5">
      <div>
        <Link
          to="/expenses"
          className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink"
        >
          <ArrowLeft className="size-3.5" aria-hidden /> Back to expenses
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-ink">
              {editing ? 'Edit expense' : 'Add an expense'}
            </h1>
            <p className="mt-1 text-sm text-ink-muted">
              {expense
                ? `Recorded by ${expense.createdBy?.name ?? 'someone no longer in the workspace'} · last updated ${formatDateTime(expense.updatedAt, workspace.timezone)}`
                : 'Money spent by the business. It is subtracted from revenue in Profit & Loss.'}
            </p>
          </div>
          {expense && can('deleteExpenses') ? (
            <Button
              variant="secondary"
              icon={<Trash2 className="size-4" aria-hidden />}
              onClick={() => setConfirmDelete(true)}
            >
              Delete
            </Button>
          ) : null}
        </div>
      </div>

      {stale ? (
        <Alert tone="warning">
          Someone else saved this expense after you opened it, so your changes were not saved.{' '}
          <button type="button" className="font-medium underline" onClick={onReload}>
            Load the latest version
          </button>{' '}
          and make your changes again.
        </Alert>
      ) : null}
      {formError && !stale ? <Alert>{formError}</Alert> : null}

      <form
        noValidate
        onSubmit={handleSubmit(
          (values) => {
            setFormError(null);
            save.mutate(values);
          },
          () => setFormError('Some fields need attention.'),
        )}
        className="space-y-5"
      >
        <Card>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Date" error={errors.spentOn?.message}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  type="date"
                  min={EXPENSE_LIMITS.minDate}
                  max={dateInZone(workspace.timezone)}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  {...register('spentOn')}
                />
              )}
            </Field>
            <Field label="Amount" error={errors.amount?.message} hint={`In ${workspace.currency}`}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  inputMode="decimal"
                  placeholder="0.00"
                  aria-describedby={describedBy}
                  invalid={invalid}
                  className="tabular"
                  {...register('amount')}
                />
              )}
            </Field>
            <Field label="Category" error={errors.category?.message}>
              {({ id, describedBy, invalid }) => (
                <Select id={id} aria-describedby={describedBy} invalid={invalid} {...register('category')}>
                  <option value="" disabled>
                    Choose a category
                  </option>
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {EXPENSE_CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Vendor (optional)" error={errors.vendor?.message} hint="Who you paid">
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  maxLength={EXPENSE_LIMITS.maxVendor}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  {...register('vendor')}
                />
              )}
            </Field>
            <Field label="Description" error={errors.description?.message} className="sm:col-span-2">
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  maxLength={EXPENSE_LIMITS.maxDescription}
                  placeholder="e.g. March warehouse rent"
                  aria-describedby={describedBy}
                  invalid={invalid}
                  {...register('description')}
                />
              )}
            </Field>
            <Field label="Notes (optional)" error={errors.notes?.message} className="sm:col-span-2">
              {({ id, describedBy, invalid }) => (
                <textarea
                  id={id}
                  rows={3}
                  maxLength={EXPENSE_LIMITS.maxNotes}
                  aria-describedby={describedBy}
                  aria-invalid={invalid || undefined}
                  className={cn(
                    'block w-full rounded-lg border bg-surface px-3 py-2 text-sm text-ink shadow-sm focus:ring-2 focus:ring-accent/25 focus:outline-none',
                    invalid ? 'border-danger' : 'border-line focus:border-accent',
                  )}
                  {...register('notes')}
                />
              )}
            </Field>
          </div>
        </Card>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => navigate('/expenses')}>
            Cancel
          </Button>
          <Button type="submit" loading={save.isPending}>
            {editing ? 'Save changes' : 'Save expense'}
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this expense?"
        description="It is removed from the ledger and from Profit & Loss. This cannot be undone."
        confirmLabel="Delete expense"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirmDelete(false)}
      />
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Discard unsaved changes?"
        description="You have changes on this expense that have not been saved."
        confirmLabel="Discard changes"
        tone="danger"
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      />
    </div>
  );
}
