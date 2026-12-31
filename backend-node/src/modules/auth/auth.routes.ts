import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/auth.js";
import { loginRateLimiter } from "../../middleware/rateLimiter.js";
import { validateBody } from "../../middleware/validate.js";
import { acceptInvitation, verifyInvitationToken } from "../organizations/provisioning.service.js";
import { loginUser } from "./auth.service.js";
import {
  forgotPasswordHandler,
  listSessionsHandler,
  loginHandler,
  logoutHandler,
  meHandler,
  refreshHandler,
  registerHandler,
  resetPasswordHandler,
  revokeAllSessionsHandler,
} from "./auth.controller.js";
import {
  forgotPasswordSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
} from "./auth.schema.js";

export const authRouter = Router();

authRouter.post("/register/", loginRateLimiter, validateBody(registerSchema), registerHandler);
authRouter.post("/login/", loginRateLimiter, validateBody(loginSchema), loginHandler);
authRouter.post("/refresh/", validateBody(refreshSchema), refreshHandler);
authRouter.post("/logout/", requireAuth, logoutHandler);
authRouter.get("/me/", requireAuth, meHandler);
authRouter.post("/forgot-password/", loginRateLimiter, validateBody(forgotPasswordSchema), forgotPasswordHandler);
authRouter.post("/reset-password/", loginRateLimiter, validateBody(resetPasswordSchema), resetPasswordHandler);
authRouter.get("/sessions/", requireAuth, listSessionsHandler);
authRouter.post("/sessions/revoke-all/", requireAuth, revokeAllSessionsHandler);

authRouter.get("/invitations/verify/", async (req, res, next) => {
  try {
    const token = typeof req.query.token === "string" ? req.query.token.trim() : "";
    const result = await verifyInvitationToken(token);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post(
  "/invitations/accept/",
  loginRateLimiter,
  validateBody(
    z.object({
      token: z.string().min(10),
      password: z.string().min(10, "Password must be at least 10 characters."),
      full_name: z.string().min(2).optional(),
    })
  ),
  async (req, res, next) => {
    try {
      const accepted = await acceptInvitation(
        req.body.token,
        req.body.password,
        req.body.full_name
      );
      const session = await loginUser({
        email: accepted.email,
        password: req.body.password,
        remember_me: false,
        ip: req.ip || null,
        userAgent: req.headers["user-agent"] || "",
      });
      res.cookie("refresh_token", session.refresh, {
        httpOnly: true,
        sameSite: "lax",
        path: "/api/v1/auth/",
        expires: session.expiresAt,
      });
      res.status(200).json({
        access: session.access,
        refresh: session.refresh,
        session_id: session.session_id,
        user: session.user,
      });
    } catch (err) {
      next(err);
    }
  }
);
