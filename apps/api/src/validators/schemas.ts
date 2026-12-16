import { z } from 'zod';

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const addressSchema = z.object({
  label: z.string().optional(),
  city: z.string().min(1),
  area: z.string().min(1),
  street: z.string().optional(),
  building: z.string().optional(),
  notes: z.string().optional(),
  location: z.object({
    lat: z.number(),
    lng: z.number(),
  }),
});

export const otpRequestSchema = z.object({
  phone: z.string().min(6),
});

export const otpVerifySchema = z.object({
  phone: z.string(),
  code: z.string().length(4),
  name: z.string().trim().optional(),
  // Optional role for brand-new signups only. Existing accounts keep their role.
  // Admin is intentionally excluded: it can never be self-registered and is
  // provisioned by staff/seed only.
  role: z.enum(['sender', 'driver']).optional(),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

export const adminLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const registerPasswordSchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(8).max(24),
  password: z.string().min(8).max(128),
  role: z.enum(['sender', 'driver']).default('sender'),
});

export const loginPasswordSchema = z.object({
  phone: z.string().trim().min(6).max(24),
  password: z.string().min(1).max(128),
});

export const adminResetPasswordSchema = z.object({
  newPassword: z.string().min(8).max(128),
});

export const patchMeSchema = z.object({
  name: z.string().optional(),
  preferredLanguage: z.enum(['ar', 'en']).optional(),
  avatarUrl: z.string().url().optional(),
});

export const driverApplySchema = z.object({
  vehicle: z.object({
    type: z.enum(['motorcycle', 'car', 'van']),
    plate: z.string(),
    model: z.string(),
    color: z.string(),
  }),
  documents: z.object({
    licenseUrl: z.string().url(),
    vehicleRegUrl: z.string().url(),
    driverIdUrl: z.string().url(),
  }),
});

/** Partial update of the driver's documents (license / vehicle registration / driver ID). */
export const driverDocumentsUpdateSchema = z
  .object({
    licenseUrl: z.string().url().optional(),
    vehicleRegUrl: z.string().url().optional(),
    driverIdUrl: z.string().url().optional(),
  })
  .refine((v) => Object.values(v).some(Boolean), { message: 'at least one document is required' });

export const driverOnlineSchema = z.object({
  isOnline: z.boolean(),
});

export const driverLocationSchema = z.object({
  lat: z.number(),
  lng: z.number(),
});

export const shipmentPackageQuoteSchema = z.object({
  type: z.enum(['envelope', 'small', 'medium', 'large', 'fragile', 'cold']),
  weightTier: z.enum(['light', 'medium', 'heavy']),
  description: z.string().optional(),
  declaredValue: z.number().optional(),
});

const shipmentQuoteFields = z.object({
  pickup: addressSchema,
  dropoff: addressSchema,
  package: shipmentPackageQuoteSchema,
  service: z.enum(['standard', 'express', 'scheduled']),
  scheduledFor: z.coerce.date().optional(),
  /** Manual / fixed price entered by the merchant in IQD (replaces distance pricing). */
  customPrice: z.coerce.number().min(0).max(50_000_000).optional(),
});

export const quoteShipmentBodySchema = shipmentQuoteFields.superRefine((val, ctx) => {
  if (val.service === 'scheduled' && !val.scheduledFor) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['scheduledFor'], message: 'required' });
  }
});

export const createShipmentSchema = shipmentQuoteFields
  .extend({
    receiver: z.object({
      name: z.string().min(1),
      phone: z.string(),
    }),
    paymentMethod: z.enum(['cash_on_delivery', 'zaincash', 'fastpay', 'fib', 'asia_hawala']),
    /** Optional: sender picks a specific driver. Otherwise left open for available drivers. */
    driverId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    /** Optional pre-printed sticker QR/Barcode code (e.g. TSL-XXXX) bound on creation. */
    labelCode: z
      .string()
      .trim()
      .transform((s) => s.toUpperCase())
      .refine((s) => /^[A-Z0-9-]{4,40}$/.test(s), { message: 'Invalid label code' })
      .optional(),
  })
  .superRefine((val, ctx) => {
    if (val.service === 'scheduled' && !val.scheduledFor) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['scheduledFor'], message: 'required' });
    }
  });

export const driverScanPickupSchema = z.object({
  labelCode: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase())
    .refine((s) => /^[A-Z0-9-]{4,40}$/.test(s), { message: 'Invalid label code' }),
});

export const driverQuickCreateSchema = z.object({
  labelCode: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase())
    .refine((s) => /^[A-Z0-9-]{4,40}$/.test(s), { message: 'Invalid label code' })
    .optional(),
  merchantName: z.string().trim().min(1).max(120),
  receiverName: z.string().trim().max(120).optional(),
  receiverPhone: z.string().trim().min(5).max(30),
  city: z.string().trim().min(1).max(60).default('baghdad'),
  area: z.string().trim().min(1).max(160),
  street: z.string().trim().max(160).optional(),
  totalPrice: z.coerce.number().min(0).max(50_000_000),
  notes: z.string().trim().max(500).optional(),
});

export const cancelShipmentSchema = z.object({
  reason: z.string().min(3),
});

export const rateShipmentSchema = z.object({
  stars: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  comment: z.string().optional(),
});

export const shipmentPickupVerifySchema = z.object({
  otp: z.string().trim().max(8).optional(),
  photoUrl: z.string().url().optional(),
});

export const shipmentDeliverSchema = z.object({
  otp: z.string().trim().max(8).optional(),
  photoUrl: z.string().url().optional(),
  signatureUrl: z.string().url().optional(),
  note: z.string().trim().max(500).optional(),
});

export const shipmentDisputeSchema = z.object({
  reason: z.string().min(3),
  photoUrls: z.array(z.string().url()).optional().default([]),
});

export const shipmentsMineQuerySchema = paginationQuerySchema.extend({
  status: z.string().optional(),
});

export const disputeResolveSchema = z.object({
  resolution: z.string().min(3),
  refundAmount: z.number().optional(),
});

export const adminDriverStatusSchema = z.object({
  status: z.enum(['pending_review', 'active', 'suspended', 'rejected']),
  reason: z.string().optional(),
});

export const adminPayoutProcessSchema = z.object({
  reference: z.string(),
});

export const adminShipmentsQuerySchema = paginationQuerySchema.extend({
  status: z.string().optional(),
  city: z.string().optional(),
  trackingCode: z.string().optional(),
});

export const adminDisputesQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['open', 'resolved']).optional(),
});

export const adminDriversQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['pending_review', 'active', 'suspended', 'rejected']).optional(),
});

/** Partial city payload for PATCH /admin/cities/:id (matches City model fields loosely). */
export const adminCityPatchSchema = z
  .object({
    key: z.string().min(1).optional(),
    nameAr: z.string().min(1).optional(),
    nameEn: z.string().min(1).optional(),
    active: z.boolean().optional(),
    pricing: z
      .object({
        baseFare: z.number().optional(),
        perKm: z.number().optional(),
        minimumFare: z.number().optional(),
        packageMultipliers: z.record(z.string(), z.number()).optional(),
        serviceMultipliers: z.record(z.string(), z.number()).optional(),
      })
      .optional(),
    zones: z
      .array(
        z.object({
          name: z.string().min(1),
          polygon: z.array(z.array(z.array(z.number()))),
          surcharge: z.number(),
        }),
      )
      .optional(),
  })
  .strict();

export const mongoIdSchema = z.string().regex(/^[a-f0-9]{24}$/);

export const adminAssignShipmentSchema = z.object({
  driverId: z.string().regex(/^[a-f\d]{24}$/i),
});
