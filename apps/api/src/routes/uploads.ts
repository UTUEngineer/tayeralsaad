import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

import express, { Router } from 'express';
import mongoose from 'mongoose';
import multer from 'multer';

import { env } from '../config/env.js';
import { authenticate } from '../middleware/authenticate.js';
import { rootLogger } from '../middleware/requestLogger.js';
import { sendOk } from '../utils/apiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError, ValidationError } from '../utils/httpError.js';

const UPLOAD_ROOT = path.join(process.cwd(), 'var', 'uploads');

function hasCloudinaryConfig(): boolean {
  return Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);
}

function getGridFsBucket() {
  const db = mongoose.connection.db;
  if (!db || mongoose.connection.readyState !== 1) return null;
  return new mongoose.mongo.GridFSBucket(db, { bucketName: 'uploads' });
}

function resolvePublicBaseUrl(req: express.Request): string {
  if (env.PUBLIC_API_URL) return env.PUBLIC_API_URL.replace(/\/$/, '');
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const proto = forwardedProto || req.protocol || 'https';
  const host = req.get('x-forwarded-host') || req.get('host') || 'localhost';
  return `${proto}://${host}`.replace(/\/$/, '');
}

/**
 * Optional signed upload to Cloudinary REST API if CLOUDINARY_* env vars are configured.
 */
async function uploadToCloudinary(file: Express.Multer.File): Promise<string> {
  const cloudName = env.CLOUDINARY_CLOUD_NAME!;
  const apiKey = env.CLOUDINARY_API_KEY!;
  const apiSecret = env.CLOUDINARY_API_SECRET!;
  const folder = env.CLOUDINARY_FOLDER;
  const timestamp = Math.floor(Date.now() / 1000);

  const signaturePayload = `folder=${folder}&timestamp=${timestamp}${apiSecret}`;
  const signature = crypto.createHash('sha1').update(signaturePayload).digest('hex');

  const formData = new FormData();
  const mime = file.mimetype || 'application/octet-stream';
  const blob = new Blob([new Uint8Array(file.buffer)], { type: mime });
  formData.append('file', blob, file.originalname || 'upload.jpg');
  formData.append('api_key', apiKey);
  formData.append('timestamp', String(timestamp));
  formData.append('folder', folder);
  formData.append('signature', signature);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/auto/upload`, {
    method: 'POST',
    body: formData,
  });

  const data = (await res.json().catch(() => ({}))) as {
    secure_url?: string;
    error?: { message?: string };
  };

  if (!res.ok || !data.secure_url) {
    rootLogger.error(
      { status: res.status, cloudinaryError: data.error?.message },
      '[uploads] Cloudinary upload failed',
    );
    throw new HttpError(502, 'UPLOAD_FAILED', 'فشل رفع الصورة إلى السحابة', 'Cloud image upload failed.');
  }

  return data.secure_url;
}

/**
 * Durable upload into MongoDB Atlas GridFS (`uploads.files` / `uploads.chunks`).
 * Works everywhere with zero extra accounts, zero country restrictions, and survives all deploys.
 */
async function uploadToGridFs(file: Express.Multer.File): Promise<string> {
  const bucket = getGridFsBucket();
  if (!bucket) {
    throw new HttpError(503, 'STORAGE_UNAVAILABLE', 'التخزين غير متاح حالياً', 'Database storage unavailable.');
  }

  const ext = path.extname(file.originalname || '') || '.jpg';
  const filename = `${crypto.randomBytes(12).toString('hex')}${ext}`;

  return new Promise<string>((resolve, reject) => {
    const uploadStream = bucket.openUploadStream(filename, {
      metadata: {
        contentType: file.mimetype || 'application/octet-stream',
        originalName: file.originalname || filename,
      },
    });

    uploadStream.on('error', reject);
    uploadStream.on('finish', () => {
      resolve(uploadStream.id.toString());
    });

    Readable.from(file.buffer).pipe(uploadStream);
  });
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024 },
});

export function buildUploadRoutes(): Router {
  const router = Router();
  const useCloudinary = hasCloudinaryConfig();

  if (useCloudinary) {
    rootLogger.info(
      { cloudName: env.CLOUDINARY_CLOUD_NAME, folder: env.CLOUDINARY_FOLDER },
      '[uploads] using persistent Cloudinary storage',
    );
  } else {
    rootLogger.info('[uploads] using persistent MongoDB GridFS storage');
  }

  router.post(
    '/',
    authenticate,
    upload.single('file'),
    asyncHandler(async (req, res) => {
      if (!req.file?.buffer?.length) {
        throw new ValidationError('استخدم ملفًا صالحًا', 'Invalid file.');
      }

      if (useCloudinary) {
        const url = await uploadToCloudinary(req.file);
        sendOk(res, { url, storage: 'cloudinary' });
        return;
      }

      const bucket = getGridFsBucket();
      if (bucket) {
        const fileId = await uploadToGridFs(req.file);
        const hostBase = resolvePublicBaseUrl(req);
        const url = `${hostBase}${env.API_PREFIX}/uploads/public/${fileId}`;
        sendOk(res, { url, storage: 'gridfs' });
        return;
      }

      // Fallback to local disk only when running without a MongoDB connection
      fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
      const ext = path.extname(req.file.originalname) || '.jpg';
      const filename = `${crypto.randomBytes(16).toString('hex')}${ext}`;
      await fs.promises.writeFile(path.join(UPLOAD_ROOT, filename), req.file.buffer);
      const hostBase = resolvePublicBaseUrl(req);
      const url = `${hostBase}${env.API_PREFIX}/uploads/public/${filename}`;
      sendOk(res, { url, storage: 'local' });
    }),
  );

  // Serve durable GridFS files by ObjectId
  router.get('/public/:id', async (req, res, next) => {
    const rawId = String(req.params.id ?? '').trim();
    if (!mongoose.isValidObjectId(rawId)) return next();

    const bucket = getGridFsBucket();
    if (!bucket) return next();

    try {
      const oid = new mongoose.Types.ObjectId(rawId);
      const fileDoc = await bucket.find({ _id: oid }).next();
      if (!fileDoc) return next();

      const contentType =
        (fileDoc.metadata as { contentType?: string } | undefined)?.contentType ||
        'application/octet-stream';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

      const stream = bucket.openDownloadStream(oid);
      stream.on('error', () => {
        if (!res.headersSent) res.sendStatus(404);
      });
      stream.pipe(res);
    } catch {
      return next();
    }
  });

  router.use('/public', express.static(UPLOAD_ROOT));
  return router;
}
