export class ApiError extends Error {
  constructor(statusCode, message, code = "API_ERROR", details = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    code: "NOT_FOUND",
    message: `Route ${req.method} ${req.originalUrl} not found.`,
    requestId: req.requestId || null,
    timestamp: new Date().toISOString(),
  });
}

export function errorHandler(err, req, res, _next) {
  const statusCode =
    Number.isInteger(err?.statusCode) && err.statusCode >= 400
      ? err.statusCode
      : err?.message?.includes("CORS")
        ? 403
        : 500;

  const code = err?.code || (statusCode === 500 ? "INTERNAL_SERVER_ERROR" : "REQUEST_ERROR");

  if (statusCode >= 500) {
    console.error(`[ERROR] ${req.method} ${req.originalUrl}:`, err?.stack || err?.message);
  }

  res.status(statusCode).json({
    success: false,
    code,
    message: err?.message || "An unexpected server error occurred.",
    ...(err?.details ? { details: err.details } : {}),
    requestId: req.requestId || null,
    timestamp: new Date().toISOString(),
  });
}
