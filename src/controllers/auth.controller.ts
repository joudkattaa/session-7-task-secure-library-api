import { cookieOptions } from "../middleware/security.js";

import type { Request, Response } from "express";
import * as authService from "../services/auth.service.js";

import {
  registerSchema,
  loginSchema,
  refreshSchema
} from "../schemas/auth.schema.js";

export async function register(
  req: Request,
  res: Response
): Promise<void> {
  const data = registerSchema.parse(req.body);
  const user = await authService.register(data);

  res.status(201).json({ data: user });
}

export async function login(
  req: Request,
  res: Response
): Promise<void> {
  const data = loginSchema.parse(req.body);
  const result = await authService.login(data);

  res.cookie("refreshToken", result.refreshToken, { ...cookieOptions, maxAge: 7 * 24 * 60 * 60 * 1000 });
  res.set("Cache-Control", "no-store").status(200).json({ data: result });
}

export async function refresh(
  req: Request,
  res: Response
): Promise<void> {
  const data = refreshSchema.parse(req.cookies?.refreshToken ? { refreshToken: req.cookies.refreshToken } : req.body);
  const result = await authService.refresh(data.refreshToken);

  res.cookie("refreshToken", result.refreshToken, { ...cookieOptions, maxAge: 7 * 24 * 60 * 60 * 1000 });
  res.set("Cache-Control", "no-store").status(200).json({ data: result });
}

export async function logout(
  req: Request,
  res: Response
): Promise<void> {
  const data = refreshSchema.parse(req.cookies?.refreshToken ? { refreshToken: req.cookies.refreshToken } : req.body);

  await authService.logout(data.refreshToken);

  res.clearCookie("refreshToken", cookieOptions).clearCookie("csrfToken", cookieOptions).status(204).send();
}

