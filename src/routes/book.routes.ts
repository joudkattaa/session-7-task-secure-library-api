
import { Router } from "express";
import * as bookController from "../controllers/book.controller.js";
import {
  authenticate,
  requireAdmin
} from "../middleware/auth.middleware.js";

export const bookRouter = Router();

bookRouter.use(authenticate);

bookRouter.get("/", bookController.getBooks);

bookRouter.get("/:id", bookController.getBookById);

bookRouter.post("/", requireAdmin, bookController.createBook);

bookRouter.patch("/:id", requireAdmin, bookController.updateBook);

bookRouter.delete("/:id", requireAdmin, bookController.deleteBook);
