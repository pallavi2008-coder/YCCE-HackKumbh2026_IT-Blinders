import "dotenv/config";

const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
  "http://localhost:3000",
];

function parseOrigins(raw) {
  if (!raw || !String(raw).trim()) return DEFAULT_ALLOWED_ORIGINS;
  if (String(raw).trim() === "*") return "*";
  return String(raw)
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
}

export const envConfig = {
  nodeEnv: process.env.NODE_ENV || "development",
  port: Number(process.env.PORT) || 5000,
  supabaseUrl: process.env.SUPABASE_URL || "",
  supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY || "",
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || "",
  mongodbUri: process.env.MONGODB_URI || "",
  corsOrigins: parseOrigins(process.env.CORS_ORIGINS),
  rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 60_000,
  rateLimitMaxRequests: Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 300,
  writeRateLimitMax: Number(process.env.WRITE_RATE_LIMIT_MAX) || 60,
};

export function validateEnvironment() {
  const warnings = [];
  const errors = [];

  if (!envConfig.supabaseUrl) {
    warnings.push("SUPABASE_URL is not set — database and auth endpoints will be unavailable.");
  }
  if (!envConfig.supabasePublishableKey && !envConfig.supabaseServiceRoleKey) {
    warnings.push("Neither SUPABASE_PUBLISHABLE_KEY nor SUPABASE_SERVICE_ROLE_KEY is set.");
  }
  if (!envConfig.supabaseServiceRoleKey) {
    warnings.push(
      "SUPABASE_SERVICE_ROLE_KEY is not set — authenticated backend governance routes require it."
    );
  }
  if (!Number.isInteger(envConfig.port) || envConfig.port <= 0 || envConfig.port > 65535) {
    errors.push(`Invalid PORT value: ${process.env.PORT}`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    configured: {
      supabaseUrl: Boolean(envConfig.supabaseUrl),
      supabasePublishableKey: Boolean(envConfig.supabasePublishableKey),
      supabaseServiceRoleKey: Boolean(envConfig.supabaseServiceRoleKey),
      mongodbUri: Boolean(envConfig.mongodbUri),
    },
  };
}
