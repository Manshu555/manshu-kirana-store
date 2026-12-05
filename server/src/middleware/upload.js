import multer from 'multer';
import { ApiError } from '../utils/ApiError.js';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

/** Checks actual file signature bytes so renamed non-images cannot slip past MIME headers. */
export function hasValidImageMagic(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return false;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  // GIF87a / GIF89a
  if (buf.subarray(0, 4).toString('ascii') === 'GIF8') return true;
  // WebP: RIFF....WEBP
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return true;
  // AVIF / ISOBMFF: ....ftypavif
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp' && buf.subarray(8, 12).toString('ascii') === 'avif') return true;
  return false;
}

const imageMulter = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
  fileFilter(_req, file, cb) {
    if (!ALLOWED_MIMES.has(file.mimetype)) {
      return cb(ApiError.coded(400, 'INVALID_IMAGE_FILE', 'Only JPEG, PNG, WebP, GIF, or AVIF images are allowed'));
    }
    return cb(null, true);
  },
});

export function singleImageUpload(field = 'image') {
  const mw = imageMulter.single(field);
  return (req, res, next) => {
    mw(req, res, (err) => {
      if (!err) {
        if (!req.file) {
          return next(ApiError.coded(400, 'IMAGE_REQUIRED', 'Please choose an image file to upload'));
        }
        if (!hasValidImageMagic(req.file.buffer)) {
          return next(ApiError.coded(400, 'INVALID_IMAGE_FILE', 'File content is not a supported image'));
        }
        return next();
      }
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return next(ApiError.coded(413, 'IMAGE_TOO_LARGE', 'Image must be 5 MB or smaller'));
      }
      return next(err);
    });
  };
}
