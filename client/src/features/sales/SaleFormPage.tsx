import { zodResolver } from '@hookform/resolvers/zod';
import {
  centsToDecimal,
  CHANNELS,
  CHANNEL_LABELS,
  isRevenueStatus,
  lineTotalCents,
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  parseMoneyToCents,
  saleInputSchema,
  SALE_LIMITS,
  type CustomerOptionDto,
  type OrderDetailDto,
  type ProductOptionDto,
  type SaleData,
  type SaleInput,
} from '@nexus/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import {
  useFieldArray,
  useForm,
  useWatch,
  type Control,
  type FieldErrors,
  type UseFormRegister,
  type UseFormSetValue,
} from 'react-hook-form';
import { Link, useBlocker, useNavigate, useParams } from 'react-router';
import { Button } from '../../components/ui/Button';
import { Card, CardHeader } from '../../components/ui/Card';
import { Combobox } from '../../components/ui/Combobox';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Field, Input, Select } from '../../components/ui/Field';
import { Alert, ErrorState, Skeleton } from '../../components/ui/States';
import { useToast } from '../../components/ui/Toast';
import { api, ApiError, applyFieldErrors } from '../../lib/api';
import { cn } from '../../lib/cn';
import { errorMessage } from '../../lib/errorMessage';
import { dateInZone, formatMoney, timeInZone } from '../../lib/format';
import { useSession, useWorkspace } from '../auth/session';
import { useCatalogSearch, useCategories, useOrder } from './useCatalog';

type Line = SaleInput['lines'][number];

const blankLine = (): Line => ({ productId: '', productName: '', category: '', quantity: 1, unitPrice: '' });

function blankSale(timezone: string): SaleInput {
  return {
    reference: '',
    orderDate: dateInZone(timezone),
    orderTime: '',
    customerId: '',
    customerName: '',
    customerEmail: '',
    status: 'paid',
    channel: 'online_store',
    notes: '',
    lines: [blankLine()],
  };
}

/** Maps a saved sale back into form values. The time is kept so re-saving never moves the sale. */
function saleFromOrder(order: OrderDetailDto, timezone: string): SaleInput {
  return {
    reference: order.reference,
    orderDate: dateInZone(timezone, order.orderDate),
    orderTime: timeInZone(timezone, order.orderDate),
    customerId: order.customer.id,
    customerName: order.customer.name,
    customerEmail: order.customer.email ?? '',
    status: order.status,
    channel: order.channel,
    notes: order.notes ?? '',
    lines: order.items.map((item) => ({
      productId: item.productId,
      productName: item.productName,
      category: item.category,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
    })),
    expectedUpdatedAt: order.updatedAt,
  };
}

/** Exact line total in cents for display, or null while the inputs are incomplete. */
function lineCents(line: Partial<Line> | undefined): number | null {
  if (!line) return null;
  const price = parseMoneyToCents(String(line.unitPrice ?? ''));
  const qty = Number(line.quantity);
  if (price === null || price < 0 || !Number.isInteger(qty) || qty < 1) return null;
  return lineTotalCents(price, qty);
}

/* ---------------------------------- Page ---------------------------------- */

export function NewSalePage() {
  const workspace = useWorkspace();
  return <SaleForm mode="create" initial={blankSale(workspace.timezone)} />;
}

export function EditSalePage() {
  const { id } = useParams();
  const workspace = useWorkspace();
  const order = useOrder(id);
  if (order.isPending) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading sale">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (order.isError) {
    return (
      <Card>
        <ErrorState error={order.error} title="Could not load this sale" onRetry={() => void order.refetch()} />
      </Card>
    );
  }
  return (
    <SaleForm
      key={order.data.updatedAt}
      mode="edit"
      order={order.data}
      initial={saleFromOrder(order.data, workspace.timezone)}
      onReload={() => void order.refetch()}
    />
  );
}

interface SaleFormProps {
  mode: 'create' | 'edit';
  initial: SaleInput;
  order?: OrderDetailDto;
  onReload?: () => void;
}

function SaleForm({ mode, initial, order, onReload }: SaleFormProps) {
  const workspace = useWorkspace();
  const { can } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const saved = useRef(false);
  const [stale, setStale] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<SaleInput, unknown, SaleData>({
    resolver: zodResolver(saleInputSchema),
    defaultValues: initial,
  });
  const {
    register,
    control,
    setValue,
    handleSubmit,
    formState: { errors, isDirty },
  } = form;
  const lines = useFieldArray({ control, name: 'lines' });
  const watchedLines = useWatch({ control, name: 'lines' });
  const status = useWatch({ control, name: 'status' });

  const totalCents = (watchedLines ?? []).reduce((sum, l) => sum + (lineCents(l) ?? 0), 0);
  const today = dateInZone(workspace.timezone);

  // Leaving with unsaved changes asks first.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty && !saved.current && currentLocation.pathname !== nextLocation.pathname,
  );

  const save = useMutation({
    mutationFn: (sale: SaleData) =>
      mode === 'create'
        ? api<OrderDetailDto>('/orders', { method: 'POST', body: sale })
        : api<OrderDetailDto>(`/orders/${order!.id}`, { method: 'PUT', body: sale }),
    onSuccess: (result) => {
      saved.current = true;
      void queryClient.invalidateQueries({ queryKey: ['ws', workspace.id] });
      toast.success(mode === 'create' ? `Sale ${result.reference} recorded.` : `Sale ${result.reference} updated.`);
      navigate(`/sales/${result.id}`);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'STALE_UPDATE') {
        setStale(true);
        return;
      }
      if (applyFieldErrors(err, form.setError)) {
        setFormError('Some fields need attention.');
        return;
      }
      setFormError(errorMessage(err));
    },
  });

  if (!can('recordSales')) {
    return (
      <Alert tone="info">Your role cannot record sales. Ask an owner or administrator to change your access.</Alert>
    );
  }

  const title = mode === 'create' ? 'Record a sale' : `Edit sale ${order?.reference ?? ''}`;

  return (
    <div className="space-y-5">
      <div>
        <Link
          to={mode === 'edit' && order ? `/sales/${order.id}` : '/reports'}
          className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink"
        >
          <ArrowLeft className="size-3.5" aria-hidden /> {mode === 'edit' ? 'Back to sale' : 'Back to orders'}
        </Link>
        <h1 className="mt-2 text-xl font-semibold tracking-tight text-ink">{title}</h1>
        <p className="mt-1 text-sm text-ink-muted">
          {mode === 'create'
            ? 'Enter a sale by hand. It appears on the dashboard and in reports as soon as you save.'
            : 'Changes apply to every report and dashboard figure that includes this sale.'}
        </p>
      </div>

      {stale ? (
        <Alert tone="warning">
          Someone else saved this sale after you opened it, so your changes were not saved.{' '}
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
          <CardHeader title="Sale details" />
          <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Date" error={errors.orderDate?.message}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  type="date"
                  max={today}
                  min={SALE_LIMITS.minDate}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  {...register('orderDate')}
                />
              )}
            </Field>
            <Field
              label="Time (optional)"
              error={errors.orderTime?.message}
              hint={`In ${workspace.timezone}. Leave blank if unknown.`}
            >
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  type="time"
                  aria-describedby={describedBy}
                  invalid={invalid}
                  {...register('orderTime')}
                />
              )}
            </Field>
            <Field
              label="Reference (optional)"
              error={errors.reference?.message}
              hint={mode === 'create' ? 'Your invoice or receipt number. Left blank, one is generated.' : undefined}
            >
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  placeholder={mode === 'create' ? 'e.g. INV-1042' : undefined}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  {...register('reference')}
                />
              )}
            </Field>
            <Field
              label="Status"
              error={errors.status?.message}
              hint={
                status && isRevenueStatus(status) ? 'Counts towards revenue.' : 'Recorded, but not counted as revenue.'
              }
            >
              {({ id, describedBy, invalid }) => (
                <Select id={id} aria-describedby={describedBy} invalid={invalid} {...register('status')}>
                  {ORDER_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {ORDER_STATUS_LABELS[s]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Sales channel" error={errors.channel?.message}>
              {({ id, describedBy, invalid }) => (
                <Select id={id} aria-describedby={describedBy} invalid={invalid} {...register('channel')}>
                  {CHANNELS.map((c) => (
                    <option key={c} value={c}>
                      {CHANNEL_LABELS[c]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        </Card>

        <CustomerSection control={control} setValue={setValue} register={register} errors={errors} />

        <Card>
          <CardHeader
            title="Items"
            description="Pick products you already sell, or type a new product name and its category."
          />
          <div className="space-y-3 px-5 pb-4">
            {errors.lines?.message || errors.lines?.root?.message ? (
              <Alert>{errors.lines.message ?? errors.lines.root?.message}</Alert>
            ) : null}
            {lines.fields.map((field, index) => (
              <LineRow
                key={field.id}
                index={index}
                control={control}
                register={register}
                setValue={setValue}
                errors={errors}
                currency={workspace.currency}
                canRemove={lines.fields.length > 1}
                onRemove={() => lines.remove(index)}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4">
            <Button
              variant="secondary"
              size="sm"
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() => lines.append(blankLine())}
              disabled={lines.fields.length >= SALE_LIMITS.maxLines}
            >
              Add item
            </Button>
            <p className="text-sm text-ink-muted">
              Total{' '}
              <span className="ml-2 text-lg font-semibold text-ink tabular" data-testid="sale-total">
                {formatMoney(centsToDecimal(totalCents), workspace.currency)}
              </span>
            </p>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Notes"
            description="Anything worth remembering, e.g. payment method or delivery details."
          />
          <div className="px-5 pb-5">
            <Field label="Notes (optional)" error={errors.notes?.message}>
              {({ id, describedBy, invalid }) => (
                <textarea
                  id={id}
                  rows={3}
                  maxLength={SALE_LIMITS.maxNotes}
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
          <Button
            variant="secondary"
            onClick={() => navigate(mode === 'edit' && order ? `/sales/${order.id}` : '/reports')}
          >
            Cancel
          </Button>
          <Button type="submit" loading={save.isPending}>
            {mode === 'create' ? 'Save sale' : 'Save changes'}
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Discard unsaved changes?"
        description="You have changes on this sale that have not been saved."
        confirmLabel="Discard changes"
        tone="danger"
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      />
    </div>
  );
}

/* -------------------------------- Customer -------------------------------- */

interface SectionProps {
  control: Control<SaleInput, unknown, SaleData>;
  register: UseFormRegister<SaleInput>;
  setValue: UseFormSetValue<SaleInput>;
  errors: FieldErrors<SaleInput>;
}

function CustomerSection({ control, register, setValue, errors }: SectionProps) {
  const [focused, setFocused] = useState(false);
  const customerId = useWatch({ control, name: 'customerId' });
  const customerName = useWatch({ control, name: 'customerName' }) ?? '';
  const customerEmail = useWatch({ control, name: 'customerEmail' });
  const search = useCatalogSearch('customers', customerName, focused);
  const options = search.data ?? [];
  const dirty = { shouldDirty: true, shouldValidate: false } as const;

  return (
    <Card>
      <CardHeader title="Customer" />
      <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
        <Field
          label="Customer"
          error={errors.customerName?.message ?? errors.customerId?.message}
          hint={
            customerId
              ? `Existing customer${customerEmail ? ` · ${customerEmail}` : ''}`
              : customerName.trim()
                ? 'A new customer will be created.'
                : 'Search your customers or type a new name.'
          }
        >
          {({ id, describedBy, invalid }) => (
            <div onFocus={() => setFocused(true)}>
              <Combobox<CustomerOptionDto>
                id={id}
                value={customerName}
                onInputChange={(text) => {
                  setValue('customerName', text, dirty);
                  if (customerId) {
                    setValue('customerId', '', dirty);
                    setValue('customerEmail', '', dirty);
                  }
                }}
                options={options}
                loading={search.isFetching}
                getKey={(c) => c.id}
                renderOption={(c) => (
                  <>
                    <span className="block truncate">{c.name}</span>
                    {c.email ? <span className="block truncate text-xs text-ink-subtle">{c.email}</span> : null}
                  </>
                )}
                onSelect={(c) => {
                  setValue('customerId', c.id, dirty);
                  setValue('customerName', c.name, dirty);
                  setValue('customerEmail', c.email ?? '', dirty);
                }}
                emptyText={
                  customerName.trim()
                    ? `No match. "${customerName.trim()}" will be added as a new customer.`
                    : undefined
                }
                invalid={invalid}
                describedBy={describedBy}
                placeholder="e.g. Ada Fictional"
                onBlur={() => setFocused(false)}
              />
            </div>
          )}
        </Field>
        {!customerId ? (
          <Field
            label="Customer email (optional)"
            error={errors.customerEmail?.message}
            hint="Used to recognise the same customer next time."
          >
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                type="email"
                autoComplete="off"
                aria-describedby={describedBy}
                invalid={invalid}
                {...register('customerEmail')}
              />
            )}
          </Field>
        ) : null}
      </div>
    </Card>
  );
}

/* ---------------------------------- Lines --------------------------------- */

interface LineRowProps extends SectionProps {
  index: number;
  currency: string;
  canRemove: boolean;
  onRemove: () => void;
}

function LineRow({ index, control, register, setValue, errors, currency, canRemove, onRemove }: LineRowProps) {
  const [focused, setFocused] = useState(false);
  const line = useWatch({ control, name: `lines.${index}` });
  const productName = line?.productName ?? '';
  const isExisting = Boolean(line?.productId);
  const search = useCatalogSearch('products', productName, focused);
  const categories = useCategories();
  const categoryListId = useId();
  const lineErrors = errors.lines?.[index];
  const cents = lineCents(line);
  const dirty = { shouldDirty: true } as const;

  return (
    <fieldset className="rounded-lg border border-line p-3">
      <legend className="sr-only">Item {index + 1}</legend>
      <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_5.5rem_7.5rem_7rem_auto] md:items-start">
        <Field
          label="Product"
          error={lineErrors?.productName?.message ?? lineErrors?.productId?.message}
          hint={isExisting ? 'From your catalogue' : productName.trim() ? 'New product' : undefined}
        >
          {({ id, describedBy, invalid }) => (
            <div onFocus={() => setFocused(true)}>
              <Combobox<ProductOptionDto>
                id={id}
                value={productName}
                onInputChange={(text) => {
                  setValue(`lines.${index}.productName`, text, dirty);
                  if (isExisting) setValue(`lines.${index}.productId`, '', dirty);
                }}
                options={search.data ?? []}
                loading={search.isFetching}
                getKey={(p) => p.id}
                renderOption={(p) => (
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate">{p.name}</span>
                      <span className="block truncate text-xs text-ink-subtle">
                        {p.category.name}
                        {p.sku ? ` · ${p.sku}` : ''}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-ink-muted tabular">
                      {formatMoney(p.unitPrice, currency)}
                    </span>
                  </span>
                )}
                onSelect={(p) => {
                  setValue(`lines.${index}.productId`, p.id, dirty);
                  setValue(`lines.${index}.productName`, p.name, dirty);
                  setValue(`lines.${index}.category`, p.category.name, dirty);
                  setValue(`lines.${index}.unitPrice`, p.unitPrice, { ...dirty, shouldValidate: true });
                }}
                emptyText={
                  productName.trim() ? `No match. "${productName.trim()}" will be added as a new product.` : undefined
                }
                invalid={invalid}
                describedBy={describedBy}
                placeholder="Search or type a product"
                onBlur={() => setFocused(false)}
              />
            </div>
          )}
        </Field>
        <Field label="Category" error={lineErrors?.category?.message}>
          {({ id, describedBy, invalid }) => (
            <>
              <Input
                id={id}
                list={categoryListId}
                readOnly={isExisting}
                aria-describedby={describedBy}
                invalid={invalid}
                className={isExisting ? 'bg-canvas text-ink-muted' : undefined}
                placeholder={isExisting ? undefined : 'e.g. Kitchen'}
                {...register(`lines.${index}.category`)}
              />
              <datalist id={categoryListId}>
                {(categories.data ?? []).map((c) => (
                  <option key={c.id} value={c.name} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        <Field label="Qty" error={lineErrors?.quantity?.message}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              type="number"
              inputMode="numeric"
              min={1}
              max={SALE_LIMITS.maxQuantity}
              step={1}
              aria-describedby={describedBy}
              invalid={invalid}
              {...register(`lines.${index}.quantity`, { valueAsNumber: true })}
            />
          )}
        </Field>
        <Field label="Unit price" error={lineErrors?.unitPrice?.message}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              inputMode="decimal"
              placeholder="0.00"
              aria-describedby={describedBy}
              invalid={invalid}
              className="text-right tabular"
              {...register(`lines.${index}.unitPrice`)}
            />
          )}
        </Field>
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-ink" aria-hidden>
            Line total
          </p>
          <p className="flex h-9 items-center justify-end text-sm font-medium text-ink tabular" aria-live="polite">
            <span className="sr-only">Line total for item {index + 1}: </span>
            {cents === null ? '—' : formatMoney(centsToDecimal(cents), currency)}
          </p>
        </div>
        <div className="flex md:pt-6">
          <Button
            variant="ghost"
            size="sm"
            onClick={onRemove}
            disabled={!canRemove}
            aria-label={`Remove item ${index + 1}`}
            icon={<Trash2 className="size-4" aria-hidden />}
          />
        </div>
      </div>
    </fieldset>
  );
}
