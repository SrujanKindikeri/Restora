import { z } from "zod";

export const registerSchema = z.object({
  email: z.string().email("Valid email address is required."),
  password: z.string().min(10, "Password must be at least 10 characters."),
  full_name: z.string().min(2, "Full name is required.").max(200),
});

export const loginSchema = z.object({
  email: z.string().email("Valid email address is required."),
  password: z.string().min(1, "Password is required."),
  remember_me: z.boolean().optional().default(false),
});

export const refreshSchema = z.object({
  refresh: z.string().optional(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email("Valid email address is required."),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(10, "Reset token is required."),
  new_password: z.string().min(10, "Password must be at least 10 characters."),
  confirm_password: z.string().optional(),
}).refine((d) => !d.confirm_password || d.new_password === d.confirm_password, {
  message: "Passwords do not match.",
  path: ["confirm_password"],
});
