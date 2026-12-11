import type { HydratedDocument, InferRawDocType } from 'mongoose';
import mongoose, { Schema } from 'mongoose';

const vehicleSchema = new Schema(
  {
    type: { type: String, enum: ['motorcycle', 'car', 'van'], default: 'car' },
    plate: { type: String, default: '' },
    model: { type: String, default: '' },
    color: { type: String, default: '' },
  },
  { _id: false },
);

const documentsSchema = new Schema(
  {
    licenseUrl: { type: String, default: '' },
    vehicleRegUrl: { type: String, default: '' },
    // Not `required` at schema level so drivers registered before this field existed can still be saved;
    // the apply/update validators enforce it for new submissions.
    driverIdUrl: { type: String },
    verifiedAt: { type: Date },
    verifiedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: false },
);

const driverSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    status: {
      type: String,
      enum: ['pending_review', 'active', 'suspended', 'rejected'],
      default: 'active',
    },
    vehicle: { type: vehicleSchema, default: () => ({ type: 'car', plate: '', model: '', color: '' }) },
    documents: { type: documentsSchema, default: () => ({ licenseUrl: '', vehicleRegUrl: '' }) },
    serviceCities: { type: [String], default: [], index: true },
    currentLocation: {
      lat: { type: Number },
      lng: { type: Number },
      updatedAt: { type: Date },
    },
    isOnline: { type: Boolean, default: false, index: true },
    earnings: {
      available: { type: Number, default: 0 },
      pendingPayout: { type: Number, default: 0 },
      totalEarned: { type: Number, default: 0 },
    },
  },
  { timestamps: true },
);

driverSchema.index({ isOnline: 1, status: 1, serviceCities: 1 });

export type DriverDocRaw = InferRawDocType<typeof driverSchema>;
export type DriverDocument = HydratedDocument<DriverDocRaw>;

export const DriverModel = mongoose.model('Driver', driverSchema);
