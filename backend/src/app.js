import express from "express";
import { checkSupabaseHealth } from "./config/supabase.js";
import { envConfig, validateEnvironment } from "./config/env.js";
import {
  createCorsMiddleware,
  createRateLimiter,
  requestLogger,
  sanitizeInputs,
  securityHeaders,
} from "./middleware/securityMiddleware.js";
import { errorHandler, notFoundHandler } from "./middleware/errorMiddleware.js";

import authRoutes from "./routes/authRoutes.js";
import officerRoutes from "./routes/officerRoutes.js";
import stationRoutes from "./routes/stationRoutes.js";
import telemetryRoutes from "./routes/telemetryRoutes.js";
import historicalRoutes from "./routes/historicalRoutes.js";
import dataQualityRoutes from "./routes/dataQualityRoutes.js";
import analyticsRoutes from "./routes/analyticsRoutes.js";
import forecastingRoutes from "./routes/forecastingRoutes.js";
import alertRoutes from "./routes/alertRoutes.js";
import actionRoutes from "./routes/actionRoutes.js";
import fieldReportRoutes from "./routes/fieldReportRoutes.js";
import gisRoutes from "./routes/gisRoutes.js";
import exportRoutes from "./routes/exportRoutes.js";
import policyRoutes from "./routes/policyRoutes.js";
import auditRoutes from "./routes/auditRoutes.js";
import evaluationRoutes from "./routes/evaluationRoutes.js";

const app = express();
const startedAt = new Date().toISOString();

// Core security, CORS, logging, and sanitization middleware
app.use(securityHeaders);
app.use(createCorsMiddleware());
app.use(requestLogger);
app.use(express.json({ limit: "12mb" }));
app.use(sanitizeInputs);

// Global rate limiter
app.use(
  "/api",
  createRateLimiter({
    windowMs: envConfig.rateLimitWindowMs,
    maxRequests: envConfig.rateLimitMaxRequests,
    keyPrefix: "api",
  })
);

// Health & System Reliability check
app.get("/api/health", async (_req, res) => {
  const [supabase, envStatus] = await Promise.all([
    checkSupabaseHealth(),
    Promise.resolve(validateEnvironment()),
  ]);

  res.json({
    success: true,
    service: "JALRAKSHAK Groundwater Decision OS API",
    message: "JALRAKSHAK API is running!",
    startedAt,
    uptimeSeconds: Math.round(process.uptime()),
    environment: envConfig.nodeEnv,
    configValid: envStatus.valid,
    supabase,
  });
});

// Unified Governance & Groundwater API Modules
app.use("/api/auth", authRoutes);
app.use("/api/officers", officerRoutes);
app.use("/api/stations", stationRoutes);
app.use("/api/telemetry", telemetryRoutes);
app.use("/api/historical", historicalRoutes);
app.use("/api/data-quality", dataQualityRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/forecasting", forecastingRoutes);
app.use("/api/alerts", alertRoutes);
app.use("/api/actions", actionRoutes);
app.use("/api/field-reports", fieldReportRoutes);
app.use("/api/gis", gisRoutes);
app.use("/api/exports", exportRoutes);
app.use("/api/policy", policyRoutes);
app.use("/api/audit-logs", auditRoutes);
app.use("/api/evaluation", evaluationRoutes);

// Centralized 404 & Error Handling
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
