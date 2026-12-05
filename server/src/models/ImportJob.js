import mongoose from 'mongoose';

const importRowSchema = new mongoose.Schema(
  {
    rowNumber: { type: Number, required: true },
    sku: { type: String, default: '' },
    action: { type: String, enum: ['create', 'update', 'unchanged', 'error', 'skip'], required: true },
    diff: { type: String, default: '' },
    rowErrors: [{ type: String }],
    raw: { type: mongoose.Schema.Types.Mixed, default: {} },
    normalized: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { _id: false },
);

const importJobSchema = new mongoose.Schema(
  {
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    fileName: { type: String, required: true, trim: true, maxlength: 200 },
    fileHash: { type: String, required: true, index: true },
    type: { type: String, enum: ['products', 'stock_price'], required: true },
    mode: { type: String, enum: ['safe_update', 'create_update'], default: 'safe_update' },
    status: { type: String, enum: ['previewed', 'applied', 'expired', 'failed'], default: 'previewed' },
    summary: {
      total: { type: Number, default: 0 },
      create: { type: Number, default: 0 },
      update: { type: Number, default: 0 },
      unchanged: { type: Number, default: 0 },
      errors: { type: Number, default: 0 },
      warnings: { type: Number, default: 0 },
    },
    warnings: [{ type: String }],
    rows: [importRowSchema],
    appliedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: () => new Date(Date.now() + 24 * 60 * 60 * 1000) },
  },
  { timestamps: true },
);

importJobSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const ImportJob = mongoose.model('ImportJob', importJobSchema);
