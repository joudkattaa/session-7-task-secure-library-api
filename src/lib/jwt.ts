
import "dotenv/config";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";

type Role = "USER" | "ADMIN";

const accessSecret = process.env.JWT_ACCESS_SECRET;
const refreshSecret = process.env.JWT_REFRESH_SECRET;

if (!accessSecret || !refreshSecret ||
    accessSecret.length < 32 ||
    refreshSecret.length < 32 ||
    accessSecret === refreshSecret) {
  throw new Error("Invalid JWT secret configuration");
}

export function generateAccessToken(
  userId: string,
  role: Role
): string {
  return jwt.sign(
    { sub: userId, role, type: "access" },
    accessSecret!,
    { algorithm: "HS256", expiresIn: "15m" }
  );
}

export function generateRefreshToken(
  userId: string
): string {
  return jwt.sign(
    { sub: userId, type: "refresh", jti: randomUUID() },
    refreshSecret!,
    { algorithm: "HS256", expiresIn: "7d" }
  );
}

export function verifyAccessToken(token: string) {
  return jwt.verify(token, accessSecret!, {
    algorithms: ["HS256"]
  });
}

export function verifyRefreshToken(token: string) {
  return jwt.verify(token, refreshSecret!, {
    algorithms: ["HS256"]
  });
}
