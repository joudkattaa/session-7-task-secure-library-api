import NodeCache from "node-cache";
import { cacheConfig } from "../config/env.js";

// Infrastructure only: no routes or services read or populate this cache yet.
export const bookListCache = new NodeCache({
  stdTTL: cacheConfig.CACHE_TTL_SECONDS,
  checkperiod: Math.max(1, Math.floor(cacheConfig.CACHE_TTL_SECONDS / 2)),
  maxKeys: cacheConfig.CACHE_MAX_KEYS,
  useClones: true,
});
