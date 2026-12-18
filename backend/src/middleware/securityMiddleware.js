import crypto from "node:crypto";
import cors from "cors";
import { envConfig } from "../config/env.js";

/**
 * Configurable CORS middleware.
 */
export function createCorsMiddleware() {
  return cors({
    origin(origin, callback) {
      if (!origin || envConfig.corsOrigins === "*") {
        return callback(null, true);
      }
      if (envConfig.corsOrigins.includes(origin)) {
        return callback(null, true);
      }
      // Allow localhost/127.0.0.1 dev ports automatically in non-production
      if (
        envConfig.nodeEnv !== "production" &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
      ) {
        return callback(null, true);
      }
      return callback(new Error(`Origin '${origin}' not permitted by CORS policy.`));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id"],
  });
}

/**
 * Lightweight security headers without external dependencies.
 */
export function securityHeaders(_req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-XSS-Protection", "0");
  res.setHeader("Permissions-Policy", "geolocation=(self), camera=(), microphone=()");
  next();
}

/**
 * Attaches a unique requestId and logs request completion with status & latency.
 */
export function requestLogger(req, res, next) {
  const requestId = req.headers["x-request-id"] || crypto.randomUUID();
  req.requestId = String(requestId);
  res.setHeader("X-Request-Id", req.requestId);

  const startedAt = Date.now();
  res.on("finish", () => {
    const durationMs = Date.now() - startedAt;
    if (envConfig.nodeEnv !== "test") {
      const actor = req.authRole ? `[${req.authRole}]` : "[anon]";
      console.log(
        `[${new Date().toISOString()}] ${req.method} ${req.originalUrl} ${res.statusCode} ${durationMs}ms ${actor} reqId=${req.requestId.slice(0, 8)}`
      );
    }
  });
  next();
}

/**
 * Recursively strips null bytes and control characters (preserving newlines/tabs)
 * from request body strings to prevent injection and malformed UTF-8 storage.
 */
function sanitizeValue(val, depth = 0) {
  if (depth > 8) return val;
  if (typeof val === "string") {
    // Strip NUL and C0 control chars except \t (0x09), \n (0x0A), \r (0x0D)
    // eslint-disable-next-line no-control-regex
    return val.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
  }
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeValue(item, depth + 1));
  }
  if (val && typeof val === "object") {
    const clean = {};
    for (const [k, v] of Object.entries(val)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      clean[k] = sanitizeValue(v, depth + 1);
    }
    return clean;
  }
  return val;
}

export function sanitizeInputs(req, _res, next) {
  if (req.body && typeof req.body === "object") {
    req.body = sanitizeValue(req.body);
  }
  next();
}

/**
 * In-memory sliding-window rate limiter factory.
 */
export function createRateLimiter({
  windowMs = envConfig.rateLimitWindowMs,
  maxRequests = envConfig.rateLimitMaxRequests,
  keyPrefix = "global",
} = {}) {
  const buckets = new Map();

  // Periodic cleanup to avoid unbounded memory growth
  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) buckets.delete(key);
      else buckets.set(key, fresh);
    }
  }, Math.max(windowMs, 30_000));
  if (typeof cleanupTimer.unref === "function") cleanupTimer.unref();

  return function rateLimiter(req, res, next) {
    const clientIp =
      req.headers["x-forwarded-for"]?.toString().split(",")[0].trim() ||
      req.ip ||
      req.socket?.remoteAddress ||
      "unknown";
    const key = `${keyPrefix}:${clientIp}`;
    const now = Date.now();
    const cutoff = now - windowMs;

    const existing = buckets.get(key) || [];
    const recent = existing.filter((t) => t > cutoff);

    if (recent.length >= maxRequests) {
      res.setHeader("Retry-After", Math.ceil(windowMs / 1000));
      return res.status(429).json({
        success: false,
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many requests. Please retry after a short pause.",
        requestId: req.requestId,
      });
    }

    recent.push(now);
    buckets.set(key, recent);
    res.setHeader("X-RateLimit-Limit", maxRequests);
    res.setHeader("X-RateLimit-Remaining", Math.max(0, maxRequests - recent.length));
    return next();
  };
}
