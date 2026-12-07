import {
  IMPORT_LIMITS,
  IMPORT_TEMPLATE_CSV,
  confirmImportSchema,
  type ApiSuccess,
  type ImportJobDto,
  type ImportPreviewDto,
} from '@nexus/shared';
import { Router } from 'express';
import multer from 'multer';
import { AppError, badRequest } from '../../lib/errors';
import { parse } from '../../lib/validate';
import { authOf, requirePermission, workspaceOf } from '../../middleware/auth';
import { importLimiter } from '../../middleware/rateLimit';
import { confirmImport, getImportJob, listImportJobs, previewImport } from './imports.service';

const ACCEPTED_MIME = new Set([
  'text/csv',
  'application/vnd.ms-excel',
  'text/plain',
  'application/csv',
  'application/octet-stream',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: IMPORT_LIMITS.maxFileBytes, files: 1, fields: 5 },
  fileFilter: (_req, file, cb) => {
    const okExtension = /\.csv$/i.test(file.originalname);
    if (!okExtension || !ACCEPTED_MIME.has(file.mimetype)) {
      cb(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Only .csv files can be imported.'));
      return;
    }
    cb(null, true);
  },
});

export const importsRouter = Router();

importsRouter.get('/template.csv', requirePermission('importData'), (_req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="nexus-orders-import-template.csv"');
  res.send(IMPORT_TEMPLATE_CSV);
});

importsRouter.get('/', requirePermission('importData'), async (req, res) => {
  const workspace = workspaceOf(req);
  res.json({ data: await listImportJobs(workspace.id) } satisfies ApiSuccess<ImportJobDto[]>);
});

importsRouter.post(
  '/preview',
  importLimiter,
  requirePermission('importData'),
  upload.single('file'),
  async (req, res) => {
    const workspace = workspaceOf(req);
    if (!req.file) throw badRequest('Attach a CSV file in the "file" field.');
    const preview = await previewImport(workspace, authOf(req).user.id, req.file);
    res.status(201).json({ data: preview } satisfies ApiSuccess<ImportPreviewDto>);
  },
);

importsRouter.post('/confirm', importLimiter, requirePermission('importData'), async (req, res) => {
  const workspace = workspaceOf(req);
  const { importId } = parse(confirmImportSchema, req.body);
  const job = await confirmImport(workspace, authOf(req).user.id, importId);
  res.json({ data: job } satisfies ApiSuccess<ImportJobDto>);
});

importsRouter.get('/:id', requirePermission('importData'), async (req, res) => {
  const workspace = workspaceOf(req);
  const id = String(req.params.id);
  if (!/^[\w-]{1,40}$/.test(id)) throw new AppError(404, 'NOT_FOUND', 'Import not found.');
  res.json({ data: await getImportJob(workspace.id, id) });
});
