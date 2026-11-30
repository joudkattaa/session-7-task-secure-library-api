import { TRUST_PROXY_HOPS } from "./config/env.js";
import { configureSecurity } from "./middleware/security.js";
import express from "express";
import { bookRouter } from "./routes/book.routes.js";
import { requestLogger } from "./middleware/request-logger.js";
import { errorHandler } from "./middleware/error-handler.js";
import { HttpError } from "./errors/http-error.js";
import authRouter from "./routes/auth.routes.js";

export const app = express();

app.set("trust proxy", TRUST_PROXY_HOPS);
configureSecurity(app);
app.use(requestLogger);
app.use(express.json());

app.get("/health", (_req, res) => {
  res.status(200).json({ status: "ok" });
});

app.use("/api/books", bookRouter);
app.use("/api/auth", authRouter);

app.use((_req, _res, next) => {
  next(new HttpError(404, "Route not found"));
});
app.use(errorHandler);


