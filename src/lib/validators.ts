import { z } from "zod";

const clean = (max: number) =>
  z.string().trim().min(1).max(max).transform((s) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ""));

export const skillsSchema = z.array(z.string().trim().min(1).max(40)).max(20).default([]);

export const orderCreateSchema = z.object({
  title: clean(140).refine((s) => s.length >= 5, "min 5"),
  description: clean(5000).refine((s) => s.length >= 20, "min 20"),
  categoryId: z.string().min(1).max(40),
  budget: z.number().int().min(0).max(100_000_000).nullable().optional(),
  currency: z.enum(["KGS", "USD", "RUB", "KZT"]).default("KGS"),
  deadline: z.coerce.date().nullable().optional(),
  skills: skillsSchema,
});
export const orderUpdateSchema = orderCreateSchema.partial();

export const orderQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.string().max(40).optional(),
  minBudget: z.coerce.number().int().min(0).optional(),
  maxBudget: z.coerce.number().int().min(0).optional(),
  status: z.enum(["OPEN", "IN_REVIEW", "IN_PROGRESS", "COMPLETED", "CANCELLED"]).optional(),
  sort: z.enum(["new", "budget_desc", "budget_asc"]).default("new"),
  cursor: z.string().max(40).optional(),
});

export const offerCreateSchema = z.object({
  price: z.number().int().min(1).max(100_000_000),
  days: z.number().int().min(1).max(365),
  message: clean(3000).refine((s) => s.length >= 10, "min 10"),
});

export const reviewCreateSchema = z.object({
  projectId: z.string().min(1).max(40),
  rating: z.number().int().min(1).max(5),
  text: clean(2000).refine((s) => s.length >= 5, "min 5"),
});
export const reviewReplySchema = z.object({ reply: clean(2000) });

export const profileUpdateSchema = z.object({
  bio: z.string().trim().max(2000).optional(),
  specialization: z.string().trim().max(120).optional(),
  skills: skillsSchema.optional(),
  language: z.enum(["ru", "ky", "en"]).optional(),
  interests: z.array(z.string().max(40)).max(30).optional(),
});

export const portfolioSchema = z.object({
  title: clean(120),
  description: z.string().trim().max(1000).optional(),
  url: z.string().url().max(500).refine((u) => /^https?:\/\//.test(u)).optional(),
});

export const messageSchema = z.object({ text: clean(4000).optional(), fileId: z.string().max(40).optional() })
  .refine((m) => m.text || m.fileId, "empty");

export const complaintSchema = z.object({
  targetType: z.enum(["ORDER", "REVIEW", "USER", "MESSAGE"]),
  targetId: z.string().min(1).max(40),
  reason: clean(1000),
});

export const notificationSettingsSchema = z.object({
  newOrders: z.boolean(), newOffers: z.boolean(), offerAccepted: z.boolean(), newMessages: z.boolean(),
  orderCompleted: z.boolean(), newReviews: z.boolean(), ratingChanged: z.boolean(),
}).partial();
