import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

function getCreds() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME || env.CLOUDINARY_CLOUD_NAME || '';
  const apiKey = process.env.CLOUDINARY_API_KEY || env.CLOUDINARY_API_KEY || '';
  const apiSecret = process.env.CLOUDINARY_API_SECRET || env.CLOUDINARY_API_SECRET || '';
  return { cloudName, apiKey, apiSecret };
}

export function isCloudinaryConfigured() {
  const { cloudName, apiKey, apiSecret } = getCreds();
  return Boolean(cloudName && apiKey && apiSecret);
}

/** Cloudinary signed upload signature: SHA-1 of sorted `key=value` pairs + apiSecret. */
export function signCloudinaryParams(params, apiSecret) {
  const toSign = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return crypto.createHash('sha1').update(`${toSign}${apiSecret}`).digest('hex');
}

const defaultUploader = {
  async upload({ buffer, mimetype, folder }) {
    const { cloudName, apiKey, apiSecret } = getCreds();
    if (!cloudName || !apiKey || !apiSecret) {
      throw ApiError.coded(
        503,
        'UPLOAD_UNAVAILABLE',
        'Image upload is not configured on the server. You can paste an image URL instead.',
      );
    }
    const timestamp = Math.floor(Date.now() / 1000);
    const params = { folder, timestamp };
    const signature = signCloudinaryParams(params, apiSecret);

    const form = new FormData();
    form.append('file', new Blob([buffer], { type: mimetype }), 'upload');
    form.append('api_key', apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    form.append('signature', signature);

    const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(20_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.secure_url) {
      throw ApiError.coded(502, 'UPLOAD_FAILED', data?.error?.message || 'Image upload failed');
    }
    return { url: data.secure_url, publicId: data.public_id || '' };
  },
};

let uploaderAdapter = defaultUploader;

/** Allows tests to stub Cloudinary HTTP transport without fake success paths in app logic. */
export function setCloudinaryUploader(adapter) {
  uploaderAdapter = adapter || defaultUploader;
}

export function resetCloudinaryUploader() {
  uploaderAdapter = defaultUploader;
}

export async function uploadProductImage({ buffer, mimetype, folder = 'manshu-kirana/products' }) {
  return uploaderAdapter.upload({ buffer, mimetype, folder });
}
