import {
  IMPORT_COLUMNS,
  IMPORT_LIMITS,
  type ImportJobDto,
  type ImportPreviewDto,
  type ImportStatus,
} from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, FileSpreadsheet, FileUp, UploadCloud, XCircle } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { Link } from 'react-router';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardHeader } from '../../components/ui/Card';
import { Alert, EmptyState, ErrorState, Skeleton } from '../../components/ui/States';
import { errorMessage } from '../../lib/errorMessage';
import { useToast } from '../../components/ui/Toast';
import { api, ApiError, downloadFile, uploadWithProgress } from '../../lib/api';
import { cn } from '../../lib/cn';
import { formatDateTime, formatMoney, formatNumber, formatTime } from '../../lib/format';
import { useWorkspace } from '../auth/session';
import { checkFile, MAX_IMPORT_MB as MAX_MB } from './checkFile';

type Step =
  | { name: 'select' }
  | { name: 'uploading'; file: File; progress: number }
  | { name: 'preview'; preview: ImportPreviewDto }
  | { name: 'done'; job: ImportJobDto };

const STATUS_TONE: Record<ImportStatus, 'success' | 'info' | 'danger' | 'neutral'> = {
  completed: 'success',
  previewed: 'info',
  failed: 'danger',
  expired: 'neutral',
};
const STATUS_TEXT: Record<ImportStatus, string> = {
  completed: 'Completed',
  previewed: 'Not confirmed',
  failed: 'Failed',
  expired: 'Expired',
};

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'success' | 'danger' }) {
  return (
    <div className="rounded-lg border border-line bg-canvas/50 px-4 py-3">
      <p className="text-xs text-ink-muted">{label}</p>
      <p
        className={cn(
          'mt-0.5 text-xl font-semibold tabular',
          tone === 'success' ? 'text-success' : tone === 'danger' ? 'text-danger' : 'text-ink',
        )}
      >
        {formatNumber(value)}
      </p>
    </div>
  );
}

function Stepper({ step }: { step: Step['name'] }) {
  const steps = [
    { key: 'select', label: 'Upload' },
    { key: 'preview', label: 'Review' },
    { key: 'done', label: 'Import' },
  ];
  const index = step === 'uploading' ? 0 : steps.findIndex((s) => s.key === step);
  return (
    <ol className="flex items-center gap-2 text-xs" aria-label="Import progress">
      {steps.map((s, i) => (
        <li key={s.key} className="flex items-center gap-2" aria-current={i === index ? 'step' : undefined}>
          <span
            className={cn(
              'flex size-6 items-center justify-center rounded-full font-semibold',
              i < index ? 'bg-success text-white' : i === index ? 'bg-ink text-white' : 'bg-line text-ink-muted',
            )}
          >
            {i < index ? <CheckCircle2 className="size-3.5" aria-hidden /> : i + 1}
          </span>
          <span className={i === index ? 'font-medium text-ink' : 'text-ink-muted'}>{s.label}</span>
          {i < steps.length - 1 ? <span className="mx-1 h-px w-6 bg-line" aria-hidden /> : null}
        </li>
      ))}
    </ol>
  );
}

export function ImportPage() {
  const workspace = useWorkspace();
  const queryClient = useQueryClient();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>({ name: 'select' });
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const history = useQuery({
    queryKey: ['ws', workspace.id, 'imports'],
    queryFn: () => api<ImportJobDto[]>('/imports'),
  });

  async function upload(file: File) {
    const problem = checkFile(file);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setStep({ name: 'uploading', file, progress: 0 });
    const form = new FormData();
    form.append('file', file);
    try {
      const preview = await uploadWithProgress<ImportPreviewDto>('/imports/preview', form, (progress) =>
        setStep({ name: 'uploading', file, progress }),
      );
      setStep({ name: 'preview', preview });
      void queryClient.invalidateQueries({ queryKey: ['ws', workspace.id, 'imports'] });
    } catch (err) {
      setError(errorMessage(err));
      setStep({ name: 'select' });
    } finally {
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  const confirm = useMutation({
    mutationFn: (importId: string) => api<ImportJobDto>('/imports/confirm', { method: 'POST', body: { importId } }),
    onSuccess: (job) => {
      setStep({ name: 'done', job });
      toast.success(`Imported ${formatNumber(job.ordersCreated)} orders.`);
      // New orders change every aggregate in this workspace.
      void queryClient.invalidateQueries({ queryKey: ['ws', workspace.id] });
    },
    onError: (err) => {
      setError(errorMessage(err));
      if (err instanceof ApiError && (err.code === 'IMPORT_EXPIRED' || err.status === 409)) setStep({ name: 'select' });
    },
  });

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) void upload(file);
  }

  async function downloadTemplate() {
    try {
      await downloadFile('/imports/template.csv', undefined, 'nexus-orders-import-template.csv');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Import orders</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Upload a CSV of order lines. Nothing is saved until you review the preview and confirm.
          </p>
        </div>
        <Button variant="secondary" onClick={downloadTemplate} icon={<Download className="size-4" aria-hidden />}>
          Download template
        </Button>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <Stepper step={step.name} />
          {step.name === 'preview' || step.name === 'done' ? (
            <Button variant="ghost" size="sm" onClick={() => setStep({ name: 'select' })}>
              Import another file
            </Button>
          ) : null}
        </div>

        <div className="space-y-4 p-5">
          {error ? <Alert>{error}</Alert> : null}

          {step.name === 'select' ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cn(
                'flex flex-col items-center justify-center rounded-card border-2 border-dashed px-6 py-12 text-center transition-colors',
                dragging ? 'border-accent bg-accent-soft' : 'border-line-strong bg-canvas/40',
              )}
            >
              <UploadCloud className="size-8 text-ink-subtle" aria-hidden />
              <p className="mt-3 text-sm font-medium text-ink">Drag a CSV file here, or</p>
              <Button
                className="mt-3"
                onClick={() => inputRef.current?.click()}
                icon={<FileUp className="size-4" aria-hidden />}
              >
                Choose file
              </Button>
              <input
                ref={inputRef}
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                aria-label="CSV file to import"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void upload(file);
                }}
              />
              <p className="mt-3 text-xs text-ink-subtle">
                .csv up to {MAX_MB} MB and {formatNumber(IMPORT_LIMITS.maxRows)} rows · UTF-8 · one row per order line
              </p>
            </div>
          ) : null}

          {step.name === 'uploading' ? (
            <div className="rounded-card border border-line px-6 py-10 text-center" role="status">
              <FileSpreadsheet className="mx-auto size-8 text-ink-subtle" aria-hidden />
              <p className="mt-3 text-sm font-medium text-ink">{step.file.name}</p>
              <p className="mt-1 text-xs text-ink-subtle">
                {step.progress < 1 ? `Uploading… ${Math.round(step.progress * 100)}%` : 'Validating rows…'}
              </p>
              <div
                className="mx-auto mt-4 h-1.5 w-64 max-w-full overflow-hidden rounded-full bg-line"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(step.progress * 100)}
                aria-label="Upload progress"
              >
                <div
                  className={cn(
                    'h-full rounded-full bg-accent transition-[width]',
                    step.progress >= 1 && 'animate-pulse',
                  )}
                  style={{ width: `${Math.max(4, step.progress * 100)}%` }}
                />
              </div>
            </div>
          ) : null}

          {step.name === 'preview' ? <PreviewPanel preview={step.preview} confirm={confirm} /> : null}

          {step.name === 'done' ? (
            <div
              className="rounded-card border border-success/25 bg-success-soft/50 px-6 py-8 text-center"
              role="status"
            >
              <CheckCircle2 className="mx-auto size-8 text-success" aria-hidden />
              <p className="mt-3 text-base font-semibold text-ink">Import complete</p>
              <p className="mt-1 text-sm text-ink-muted">
                {formatNumber(step.job.ordersCreated)} orders ({formatNumber(step.job.acceptedRows)} rows) were added
                from {step.job.filename}.
                {step.job.rejectedRows > 0
                  ? ` ${formatNumber(step.job.rejectedRows)} rows were rejected and not imported.`
                  : ''}
              </p>
              <div className="mt-4 flex justify-center gap-2">
                <Link
                  to="/"
                  className="inline-flex h-9 items-center rounded-lg bg-accent px-3.5 text-sm font-medium text-white hover:bg-accent-hover"
                >
                  View dashboard
                </Link>
                <Link
                  to="/reports"
                  className="inline-flex h-9 items-center rounded-lg border border-line bg-surface px-3.5 text-sm font-medium text-ink hover:bg-canvas"
                >
                  Open report
                </Link>
              </div>
            </div>
          ) : null}
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader title="Import history" description="The 20 most recent uploads in this workspace" />
          {history.isPending ? (
            <div className="space-y-2 px-5 pb-5" aria-hidden>
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-8 w-full" />
              ))}
            </div>
          ) : history.isError ? (
            <ErrorState error={history.error} onRetry={() => void history.refetch()} />
          ) : history.data.length === 0 ? (
            <EmptyState title="No imports yet" description="Files you upload will appear here with their outcome." />
          ) : (
            <div className="overflow-x-auto px-5 pb-4">
              <table className="w-full min-w-[560px] text-left text-sm">
                <caption className="sr-only">Import history</caption>
                <thead className="text-xs text-ink-muted">
                  <tr>
                    <th className="py-2 pr-4 font-medium">File</th>
                    <th className="py-2 pr-4 font-medium">Uploaded</th>
                    <th className="py-2 pr-4 font-medium">By</th>
                    <th className="py-2 pr-4 text-right font-medium">Orders</th>
                    <th className="py-2 text-right font-medium whitespace-nowrap">Rejected</th>
                    <th className="py-2 pl-4 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {history.data.map((job) => (
                    <tr key={job.id} className="border-t border-line">
                      <td className="max-w-[12rem] truncate py-2.5 pr-4 font-medium text-ink" title={job.filename}>
                        {job.filename}
                      </td>
                      <td className="py-2.5 pr-4 whitespace-nowrap text-ink-muted">
                        {formatDateTime(job.createdAt, workspace.timezone)}
                      </td>
                      <td className="py-2.5 pr-4 whitespace-nowrap text-ink-muted">{job.importedBy.name}</td>
                      <td className="py-2.5 pr-4 text-right text-ink tabular">{formatNumber(job.ordersCreated)}</td>
                      <td className="py-2.5 text-right text-ink tabular">{formatNumber(job.rejectedRows)}</td>
                      <td className="py-2.5 pl-4">
                        <Badge tone={STATUS_TONE[job.status]}>{STATUS_TEXT[job.status]}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader
            title="CSV format"
            description="One row per order line. Lines sharing an order reference form one order."
          />
          <dl className="divide-y divide-line px-5 pb-4 text-xs">
            {IMPORT_COLUMNS.map((c) => (
              <div key={c.name} className="grid grid-cols-[9rem_1fr] gap-2 py-2">
                <dt className="font-mono text-ink">
                  {c.name}
                  {c.required ? (
                    <span className="text-danger" aria-label="required">
                      {' '}
                      *
                    </span>
                  ) : null}
                </dt>
                <dd className="text-ink-muted">{c.description}</dd>
              </div>
            ))}
          </dl>
          <p className="px-5 pb-5 text-xs text-ink-subtle">
            <span className="text-danger">*</span> required. Orders are all-or-nothing: if any line of an order is
            invalid, the whole order is rejected. Re-uploading an already imported file is blocked, and existing order
            references are never overwritten.
          </p>
        </Card>
      </div>
    </div>
  );
}

function PreviewPanel({
  preview,
  confirm,
}: {
  preview: ImportPreviewDto;
  confirm: { mutate: (id: string) => void; isPending: boolean };
}) {
  const workspace = useWorkspace();
  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm font-medium text-ink">{preview.filename}</p>
        <p className="text-xs text-ink-subtle">
          Validated on the server. This preview expires at {formatTime(preview.expiresAt, workspace.timezone)}.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Rows in file" value={preview.totalRows} />
        <Stat label="Rows to import" value={preview.acceptedRows} tone="success" />
        <Stat label="Rows rejected" value={preview.rejectedRows} tone={preview.rejectedRows ? 'danger' : undefined} />
        <Stat label="Orders to create" value={preview.acceptedOrders} />
      </div>

      {preview.errors.length > 0 ? (
        <details className="rounded-lg border border-danger/20 bg-danger-soft/40" open={preview.acceptedRows === 0}>
          <summary className="cursor-pointer px-4 py-2.5 text-sm font-medium text-danger">
            {formatNumber(preview.rejectedRows)} rejected {preview.rejectedRows === 1 ? 'row' : 'rows'} — view details
          </summary>
          <ul className="max-h-56 space-y-1 overflow-auto px-4 pb-3 text-xs">
            {preview.errors.map((e, i) => (
              <li key={i} className="text-ink">
                <span className="font-semibold">Row {e.row}</span>
                {e.column ? <span className="font-mono text-ink-muted"> · {e.column}</span> : null}: {e.message}
              </li>
            ))}
            {preview.errorsTruncated ? (
              <li className="text-ink-muted">Only the first {preview.errors.length} issues are shown.</li>
            ) : null}
          </ul>
        </details>
      ) : (
        <Alert tone="success">Every row passed validation.</Alert>
      )}

      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full min-w-[760px] text-left text-xs">
          <caption className="px-3 py-2 text-left text-xs text-ink-muted">
            First {preview.previewRows.length} of {formatNumber(preview.totalRows)} rows
          </caption>
          <thead className="bg-canvas text-ink-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Row</th>
              <th className="px-3 py-2 font-medium">Result</th>
              <th className="px-3 py-2 font-medium">Reference</th>
              <th className="px-3 py-2 font-medium">Date</th>
              <th className="px-3 py-2 font-medium">Customer</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Product</th>
              <th className="px-3 py-2 text-right font-medium">Qty</th>
              <th className="px-3 py-2 text-right font-medium">Line total</th>
            </tr>
          </thead>
          <tbody>
            {preview.previewRows.map((r) => (
              <tr key={r.row} className={cn('border-t border-line', !r.valid && 'bg-danger-soft/40')}>
                <td className="px-3 py-1.5 text-ink-muted tabular">{r.row}</td>
                <td className="px-3 py-1.5">
                  {r.valid ? (
                    <span className="inline-flex items-center gap-1 text-success">
                      <CheckCircle2 className="size-3.5" aria-hidden /> OK
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-danger">
                      <XCircle className="size-3.5" aria-hidden /> Rejected
                    </span>
                  )}
                </td>
                <td className="px-3 py-1.5 font-medium text-ink">{r.orderReference || '—'}</td>
                <td className="px-3 py-1.5 text-ink-muted">{r.orderDate || '—'}</td>
                <td className="max-w-[10rem] truncate px-3 py-1.5 text-ink">{r.customerName || '—'}</td>
                <td className="px-3 py-1.5 text-ink-muted">{r.status || '—'}</td>
                <td className="max-w-[10rem] truncate px-3 py-1.5 text-ink">{r.productName || '—'}</td>
                <td className="px-3 py-1.5 text-right text-ink tabular">{r.quantity || '—'}</td>
                <td className="px-3 py-1.5 text-right text-ink tabular">
                  {r.lineTotal === null ? '—' : formatMoney(r.lineTotal, workspace.currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
        <p className="text-xs text-ink-subtle sm:mr-auto">
          {preview.acceptedOrders > 0
            ? 'Rejected rows are skipped; accepted orders are written in one transaction.'
            : 'Fix the rejected rows in your file and upload it again.'}
        </p>
        <Button
          onClick={() => confirm.mutate(preview.importId)}
          loading={confirm.isPending}
          disabled={preview.acceptedOrders === 0}
        >
          {confirm.isPending
            ? 'Importing…'
            : `Import ${formatNumber(preview.acceptedOrders)} ${preview.acceptedOrders === 1 ? 'order' : 'orders'}`}
        </Button>
      </div>
    </div>
  );
}
