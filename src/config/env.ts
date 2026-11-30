import "dotenv/config";
import { z } from "zod";

const portSchema = z.string().regex(/^\d+$/).transform(Number).pipe(
  z.number().int().min(1).max(65535),
);

const result = portSchema.safeParse(process.env.PORT ?? "3000");
if (!result.success) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

export const PORT = result.data;

const cacheSchema = z.object({
  CACHE_TTL_SECONDS: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().positive()).default(60),
  CACHE_MAX_KEYS: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().positive()).default(500),
});
const cacheResult = cacheSchema.safeParse(process.env);
if (!cacheResult.success) {
  throw new Error("CACHE_TTL_SECONDS and CACHE_MAX_KEYS must be positive integers");
}
export const cacheConfig = cacheResult.data;
