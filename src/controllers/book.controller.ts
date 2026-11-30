
import type { Request, Response } from "express";
import * as bookService from "../services/book.service.js";
import {
  createBookSchema,
  updateBookSchema
} from "../schemas/book.schema.js";

type BookRequest = Request<{ id: string }>;

export async function getBooks(
  req: Request,
  res: Response
): Promise<void> {
  const books = await bookService.getBooks(req.originalUrl.split("?")[1] ?? "");
  res.status(200).json({ data: books });
}

export async function getBookById(
  req: BookRequest,
  res: Response
): Promise<void> {
  const book = await bookService.getBookById(req.params.id);
  res.status(200).json({ data: book });
}

export async function createBook(
  req: Request,
  res: Response
): Promise<void> {
  const data = createBookSchema.parse(req.body);
  const book = await bookService.createBook(data);
  res.status(201).json({ data: book });
}

export async function updateBook(
  req: BookRequest,
  res: Response
): Promise<void> {
  const data = updateBookSchema.parse(req.body);
  const book = await bookService.updateBook(req.params.id, data);
  res.status(200).json({ data: book });
}

export async function deleteBook(
  req: BookRequest,
  res: Response
): Promise<void> {
  await bookService.deleteBook(req.params.id);
  res.status(204).send();
}

