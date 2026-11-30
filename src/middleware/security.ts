import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { Express, CookieOptions } from "express";
import { HttpError } from "../errors/http-error.js";
import "dotenv/config";

const origins = (process.env.CORS_ORIGINS ?? "http://localhost:5173").split(",").map(x => new URL(x.trim()).origin);
const secure = process.env.NODE_ENV === "production" || process.env.COOKIE_SECURE === "true";
export const cookieOptions: CookieOptions = { httpOnly: true, secure, sameSite: "strict", path: "/api/auth" };
export const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 5, standardHeaders: "draft-8", legacyHeaders: false, message: { error: { message: "Too many login attempts" } } });
export function configureSecurity(app: Express) {
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ credentials: true, origin(origin, callback) {
    callback(origin && !origins.includes(origin) ? new HttpError(403, "Origin not allowed") : null, true);
  } }));
  app.use(cookieParser());
  app.use("/api", rateLimit({ windowMs: 60_000, limit: 100, standardHeaders: "draft-8", legacyHeaders: false, message: { error: { message: "Too many requests" } } }));
  app.get("/api/auth/csrf", (_req, res) => {
    const token = randomBytes(32).toString("hex");
    res.cookie("csrfToken", token, cookieOptions).set("Cache-Control", "no-store").json({ data: { csrfToken: token } });
  });
  app.use((req, _res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method) || !req.cookies.refreshToken) return next();
    const expected = req.cookies.csrfToken;
    const actual = req.get("X-CSRF-Token");
    if (typeof expected !== "string" || !actual || expected.length !== actual.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(actual))) return next(new HttpError(403, "Invalid CSRF token"));
    next();
  });
}
