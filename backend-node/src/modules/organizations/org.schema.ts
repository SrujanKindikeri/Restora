import { z } from "zod";

export const createOrganizationSchema = z.object({
  name: z.string().min(2).max(140),
  contact_email: z.string().email(),
  phone: z.string().max(40).optional().default(""),
  country: z.string().max(80).optional().default("India"),
  timezone: z.string().max(64).optional().default("UTC"),
  default_currency: z.string().max(10).optional().default("USD"),
  status: z.enum(["active", "trial", "suspended"]).optional().default("active"),
});

export const updateOrganizationSchema = createOrganizationSchema.partial();

export const createRestaurantSchema = z.object({
  name: z.string().min(2).max(140),
  cuisine_type: z.string().max(80).optional().default("Multi-Cuisine"),
  contact_email: z.string().email().optional().default(""),
});

export const createBranchSchema = z.object({
  restaurant: z.string().min(1),
  name: z.string().min(2).max(140),
  code: z.string().min(2).max(32).optional(),
  city: z.string().max(80).optional().default(""),
  country: z.string().max(80).optional().default("India"),
  timezone: z.string().max(64).optional().default("UTC"),
});

export const addMemberSchema = z.object({
  email: z.string().email(),
  full_name: z.string().min(2).max(200).optional(),
  password: z.string().min(10).optional(),
  is_owner: z.boolean().optional().default(false),
  role_slug: z.string().optional(),
  branch_ids: z.array(z.string()).optional().default([]),
});
