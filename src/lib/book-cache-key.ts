import { createHash } from "node:crypto";

// Books are shared by all authenticated readers. Preserve duplicate parameter
// order, while treating reordered parameter names as the same query.
export function bookListCacheKey(query = ""): string {
  const params = new URLSearchParams(query);
  params.sort();
  return `books:list:${createHash("sha256").update(params.toString()).digest("hex")}`;
}
