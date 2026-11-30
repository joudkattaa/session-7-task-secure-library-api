import NodeCache from "node-cache";
import { cacheConfig } from "../config/env.js";

// Shared library lists only; authentication runs before the controller.
export const bookListCache = new NodeCache({
  stdTTL: cacheConfig.CACHE_TTL_SECONDS,
  checkperiod: Math.max(1, Math.floor(cacheConfig.CACHE_TTL_SECONDS / 2)),
  maxKeys: cacheConfig.CACHE_MAX_KEYS,
  useClones: true,
});

