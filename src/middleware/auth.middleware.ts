
import type {
  Request,
  Response,
  NextFunction
} from "express";

import { verifyAccessToken } from "../lib/jwt.js";
import { HttpError } from "../errors/http-error.js";

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        role: "USER" | "ADMIN";
      };
    }
  }
}

export function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const authorization = req.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    next(new HttpError(401, "Authentication required"));
    return;
  }

  const token = authorization.slice(7);

  try {
    const payload = verifyAccessToken(token);

    if (
      typeof payload === "string" ||
      payload.type !== "access" ||
      typeof payload.sub !== "string" ||
      (payload.role !== "USER" &&
       payload.role !== "ADMIN")
    ) {
      throw new Error("Invalid token");
    }

    req.user = {
      id: payload.sub,
      role: payload.role
    };
  } catch {
    next(new HttpError(401, "Invalid or expired token"));
    return;
  }

  next();
}

export function requireAdmin(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    next(new HttpError(401, "Authentication required"));
    return;
  }

  if (req.user.role !== "ADMIN") {
    next(new HttpError(403, "Access denied"));
    return;
  }

  next();
}
