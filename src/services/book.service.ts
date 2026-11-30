import { bookListCache, getBookListGeneration, invalidateBookLists } from "../lib/cache.js";
import { bookListCacheKey } from "../lib/book-cache-key.js";

import { prisma } from "../lib/prisma.js";
import type { Book } from "../models/book.js";
import type {
  CreateBookInput,
  UpdateBookInput
} from "../schemas/book.schema.js";
import { HttpError } from "../errors/http-error.js";

export async function getBooks(query = ""): Promise<Book[]> {
  const key = bookListCacheKey(query);
  try {
    const cached = bookListCache.get<Book[]>(key);
    if (cached !== undefined) return cached;
  } catch { /* Cache failures must not prevent database reads. */ }
  const generation = getBookListGeneration();
  const rows = await prisma.book.findMany({
    select: { id: true, title: true, author: true, genre: true, available: true },
  });
  // Explicit projection prevents future relations or private fields entering the cache.
  const books: Book[] = rows.map(({ id, title, author, genre, available }) => ({
    id, title, author, genre, available,
  }));
  try { if (generation === getBookListGeneration()) bookListCache.set(key, books); } catch { /* Full cache: serve database data. */ }
  return books;
}

export async function getBookById(id: string): Promise<Book> {
  const book = await prisma.book.findUnique({
    where: { id }
  });

  if (!book) {
    throw new HttpError(404, "Book not found");
  }

  return book;
}

export async function createBook(
  data: CreateBookInput
): Promise<Book> {
  const book = await prisma.book.create({
    data
  });
  invalidateBookLists();
  return book;
}

export async function updateBook(
  id: string,
  data: UpdateBookInput
): Promise<Book> {
  await getBookById(id);

  const book = await prisma.book.update({
    where: { id },
    data
  });
  invalidateBookLists();
  return book;
}

export async function deleteBook(id: string): Promise<void> {
  await getBookById(id);

  await prisma.book.delete({
    where: { id }
  });
  invalidateBookLists();
}



