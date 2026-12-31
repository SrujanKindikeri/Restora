import { NextFunction, Request, Response } from "express";
import { logger } from "../config/logger.js";
import { AppError } from "../shared/errors.js";

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      detail: err.message,
      code: err.code,
    });
    return;
  }

  logger.error(
    {
      method: req.method,
      path: req.path,
      errName: err instanceof Error ? err.name : "UnknownError",
    },
    "Unhandled server error"
  );

  res.status(500).json({
    detail: "An unexpected internal error occurred.",
    code: "INTERNAL_ERROR",
  });
}
