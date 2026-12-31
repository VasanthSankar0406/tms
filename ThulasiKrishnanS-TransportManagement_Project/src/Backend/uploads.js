// File uploads (finding F11). One helper for every upload route:
//   - kept in memory only, never written to disk;
//   - one file, in the expected field only, and a size limit;
//   - the file's first bytes must match an allowed type. The type the browser claims is not
//     trusted: a web page renamed to photo.jpg is refused.
// Refusals answer 400 with code UPLOAD_REFUSED.
'use strict';
const multer = require('multer');

const SIGNATURES = {
    'image/jpeg': (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
    'image/png': (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    'image/webp': (b) => b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
    'application/pdf': (b) => b.length > 5 && b.subarray(0, 5).toString('latin1') === '%PDF-'
};

/** The real type of a file's content, among `allowed`, or null. */
function detectType(buffer, allowed = Object.keys(SIGNATURES)) {
    if (!Buffer.isBuffer(buffer)) return null;
    return allowed.find((type) => SIGNATURES[type](buffer)) || null;
}

const refuse = (res, message) => res.status(400).json({ success: false, message, code: 'UPLOAD_REFUSED' });

/**
 * Middleware accepting at most one file in `field`.
 * label: how the file is named in messages ("Photo", "Letter"); types: allowed real types.
 */
function singleUpload(field, { label, types, maxBytes, maxFields = 50 }) {
    const limitMb = Math.round(maxBytes / (1024 * 1024));
    const parser = multer({
        storage: multer.memoryStorage(),
        limits: { fileSize: maxBytes, files: 1, fields: maxFields, fieldSize: 1024 * 1024 }
    }).single(field);
    const names = types.map((t) => t.split('/')[1].toUpperCase()).join(', ');
    return (req, res, next) => {
        parser(req, res, (error) => {
            if (error) {
                if (error.code === 'LIMIT_FILE_SIZE') return refuse(res, `${label} must be ${limitMb} MB or smaller.`);
                if (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE') {
                    return refuse(res, `Send one ${label.toLowerCase()} only, in the "${field}" field.`);
                }
                return refuse(res, 'The upload could not be read. Please try again.');
            }
            if (req.file) {
                const real = detectType(req.file.buffer, types);
                if (!real) return refuse(res, `${label} must be a real ${names} file.`);
                req.file.mimetype = real; // the checked type, not the one the browser claimed
            }
            return next();
        });
    };
}

const PHOTO = { label: 'Photo', types: ['image/jpeg', 'image/png'], maxBytes: 5 * 1024 * 1024 };
const photoUpload = (field = 'photo') => singleUpload(field, PHOTO);

module.exports = { singleUpload, photoUpload, detectType };
