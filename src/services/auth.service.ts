
import argon2 from "argon2";
import { createHash } from "node:crypto";
import { prisma } from "../lib/prisma.js";
import { HttpError } from "../errors/http-error.js";
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken
} from "../lib/jwt.js";

import type {
  RegisterInput,
  LoginInput
} from "../schemas/auth.schema.js";

function hashToken(token: string): string {
  return createHash("sha256")
    .update(token)
    .digest("hex");
}

export async function register(data: RegisterInput) {
  const existingUser = await prisma.user.findUnique({
    where: { email: data.email }
  });

  if (existingUser) {
    throw new HttpError(409, "Email already exists");
  }

  const passwordHash = await argon2.hash(
    data.password,
    { type: argon2.argon2id }
  );

  try {
    return await prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        passwordHash,
        role: "USER"
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true
      }
    });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      throw new HttpError(409, "Email already exists");
    }

    throw error;
  }
}

export async function login(data: LoginInput) {
  const user = await prisma.user.findUnique({
    where: { email: data.email }
  });

  if (!user) {
    throw new HttpError(401, "Invalid credentials");
  }

  const validPassword = await argon2.verify(
    user.passwordHash,
    data.password
  );

  if (!validPassword) {
    throw new HttpError(401, "Invalid credentials");
  }

  const accessToken = generateAccessToken(
    user.id,
    user.role
  );

  const refreshToken = generateRefreshToken(user.id);

  await prisma.refreshToken.create({
    data: {
      tokenHash: hashToken(refreshToken),
      userId: user.id,
      expiresAt: new Date(
        Date.now() + 7 * 24 * 60 * 60 * 1000
      )
    }
  });

  return {
    accessToken,
    refreshToken,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role
    }
  };
}

