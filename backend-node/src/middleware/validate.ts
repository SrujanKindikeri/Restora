import { NextFunction, Request, Response } from "express";
import { ZodSchema } from "zod";
import { AppError } from "../shared/errors.js";

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      const field = first?.path.length ? `${first.path.join(".")}: ` : "";
      next(new AppError(`${field}${first?.message || "Invalid request payload."}`, 400, "VALIDATION_ERROR"));
      return;
    }
    req.body = parsed.data;
    next();
  };
}
