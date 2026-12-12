import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import express, { Router } from 'express';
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

/**
 * Signed upload to Cloudinary REST API using native Node crypto + fetch (zero extra dependencies).
 * Returns the permanent HTTPS `secure_url`.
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
    fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
    if (env.NODE_ENV === 'production') {
      rootLogger.warn(
        { uploadRoot: UPLOAD_ROOT },
        '[uploads] CLOUDINARY_* env vars not set — falling back to ephemeral local disk storage',
      );
    }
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

      const ext = path.extname(req.file.originalname) || '.jpg';
      const filename = `${crypto.randomBytes(16).toString('hex')}${ext}`;
      await fs.promises.writeFile(path.join(UPLOAD_ROOT, filename), req.file.buffer);
      const hostBase = env.PUBLIC_API_URL ?? `${req.protocol}://${req.get('host') ?? 'localhost'}`;
      const url = `${hostBase.replace(/\/$/, '')}${env.API_PREFIX}/uploads/public/${filename}`;
      sendOk(res, { url, storage: 'local' });
    }),
  );

  router.use('/public', express.static(UPLOAD_ROOT));
  return router;
}
