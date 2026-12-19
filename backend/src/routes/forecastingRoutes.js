import { Router } from "express";
import { PERMISSIONS, isJurisdictionScopedRole } from "../config/rbac.js";
import { requireAuth, requirePermission } from "../middleware/authMiddleware.js";
import {
  generateStationForecasts,
  proposePreventiveActionForForecast,
  refreshForecastsWithLiveTelemetry,
  stationMatchesJurisdiction,
} from "../services/forecastingDatabaseService.js";
import { recordAuditLog } from "../services/auditService.js";
import {
  getDistrictForecastPerformance,
  getStationMultiModelForecast,
} from "../services/crisisDecisionDatabaseService.js";
import {
  getPythonMlStatus,
  runStationPythonMlForecast,
} from "../services/pythonMlForecastService.js";

const router = Router();

/** GET /api/forecasting/ml-status — Python ML Forecasting Engine runtime status */
router.get(
  "/ml-status",
  requireAuth,
  requirePermission(PERMISSIONS.FORECASTING_READ),
  async (_req, res) => {
    try {
      const status = await getPythonMlStatus();
      return res.json({ success: true, ...status });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** GET /api/forecasting/ml/:stationId?horizon=7|30|180 — Genuine Python ML (RF, XGBoost, LSTM, Hybrid) + Anomaly Detection */
router.get(
  "/ml/:stationId",
  requireAuth,
  requirePermission(PERMISSIONS.FORECASTING_READ),
  async (req, res) => {
    try {
      const horizonDays = Number(req.query?.horizon) || 30;
      const forceRefresh = req.query?.refresh === "true";
      const result = await runStationPythonMlForecast(req.params.stationId, {
        horizonDays,
        forceRefresh,
      });
      if (!result) {
        return res.status(404).json({ success: false, message: "Station not found." });
      }
      if (
        isJurisdictionScopedRole(req.authRole) &&
        !stationMatchesJurisdiction(result.station, req.officerJurisdictions)
      ) {
        return res.status(403).json({
          success: false,
          code: "JURISDICTION_DENIED",
          message: "Access denied: This station is outside your assigned jurisdiction.",
        });
      }
      return res.json({ success: true, ...result });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** GET /api/forecasting/model-performance — Chronological multi-model backtest leaderboard */
router.get(
  "/model-performance",
  requireAuth,
  requirePermission(PERMISSIONS.FORECASTING_READ),
  async (req, res) => {
    try {
      const limit = Math.min(60, Math.max(5, Number(req.query?.limit) || 25));
      const horizonDays = Number(req.query?.horizon) || 30;
      const result = await getDistrictForecastPerformance({ limit, horizonDays });
      return res.json({ success: true, ...result });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** GET /api/forecasting/station/:stationId/compare?horizon=30 — Multi-model 7/30/90/180d forecast & backtest */
router.get(
  "/station/:stationId/compare",
  requireAuth,
  requirePermission(PERMISSIONS.FORECASTING_READ),
  async (req, res) => {
    try {
      const horizonDays = Number(req.query?.horizon) || 30;
      const result = await getStationMultiModelForecast(req.params.stationId, { horizonDays });
      if (!result) {
        return res.status(404).json({ success: false, message: "Station not found." });
      }
      if (
        isJurisdictionScopedRole(req.authRole) &&
        !stationMatchesJurisdiction(result.station, req.officerJurisdictions)
      ) {
        return res.status(403).json({
          success: false,
          code: "JURISDICTION_DENIED",
          message: "Access denied: This station is outside your assigned jurisdiction.",
        });
      }
      return res.json({ success: true, ...result });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** GET /api/forecasting?horizon=15 — Role-scoped groundwater forecasts */
router.get(
  "/",
  requireAuth,
  requirePermission(PERMISSIONS.FORECASTING_READ),
  async (req, res) => {
    try {
      const horizonDays = Number(req.query?.horizon) || 15;
      const result = await generateStationForecasts({ horizonDays, persist: false });

      const scopedForecasts = isJurisdictionScopedRole(req.authRole)
        ? result.forecasts.filter((f) =>
            stationMatchesJurisdiction(f, req.officerJurisdictions)
          )
        : result.forecasts;

      return res.json({
        success: true,
        role: req.authRole,
        generatedAt: result.generatedAt,
        horizonDays: result.horizonDays,
        totalStations: scopedForecasts.length,
        forecastableCount: scopedForecasts.filter((f) => f.forecastAvailable).length,
        earlyWarningsCount: scopedForecasts.filter((f) => f.crisisWarning).length,
        forecasts: scopedForecasts,
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** GET /api/forecasting/:stationId?horizon=15 — Single station forecast with jurisdiction check */
router.get(
  "/:stationId",
  requireAuth,
  requirePermission(PERMISSIONS.FORECASTING_READ),
  async (req, res) => {
    try {
      const horizonDays = Number(req.query?.horizon) || 15;
      const result = await generateStationForecasts({ horizonDays, persist: false });
      const item = result.forecasts.find((f) => f.stationId === req.params.stationId);

      if (!item) {
        return res.status(404).json({ success: false, message: "Station not found." });
      }

      if (
        isJurisdictionScopedRole(req.authRole) &&
        !stationMatchesJurisdiction(item, req.officerJurisdictions)
      ) {
        return res.status(403).json({
          success: false,
          code: "JURISDICTION_DENIED",
          message: "Access denied: This station is outside your assigned jurisdiction.",
        });
      }

      return res.json({ success: true, forecast: item });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** POST /api/forecasting/refresh — Super Admin or Water Manager syncs India-WRIS & persists forecasts */
router.post(
  "/refresh",
  requireAuth,
  requirePermission(PERMISSIONS.FORECASTING_REFRESH),
  async (req, res) => {
    try {
      const horizonDays = Number(req.body?.horizon || req.query?.horizon) || 15;
      const result = await refreshForecastsWithLiveTelemetry({ horizonDays });

      await recordAuditLog({
        req,
        action: "FORECASTS_REFRESHED",
        resourceType: "station_forecasts",
        metadata: { horizonDays, totalStations: result.totalStations },
      });

      return res.json({ success: true, ...result });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** POST /api/forecasting/propose-action — Creates Pending Review preventive action */
router.post(
  "/propose-action",
  requireAuth,
  requirePermission(PERMISSIONS.FORECASTING_PROPOSE),
  async (req, res) => {
    try {
      const { stationId, horizonDays = 15 } = req.body || {};
      if (!stationId) {
        return res.status(400).json({ success: false, message: "stationId is required." });
      }
      const result = await proposePreventiveActionForForecast({
        stationId,
        horizonDays: Number(horizonDays),
        actorUser: req.authUser,
        actorProfile: req.officerProfile,
      });

      await recordAuditLog({
        req,
        action: "FORECAST_PREVENTIVE_ACTION_PROPOSED",
        resourceType: "decision",
        resourceId: result.decision?.id || stationId,
        statusCode: result.alreadyExists ? 200 : 201,
        metadata: { stationId, horizonDays: Number(horizonDays), alreadyExists: result.alreadyExists },
      });

      return res.status(result.alreadyExists ? 200 : 201).json({
        success: true,
        ...result,
      });
    } catch (err) {
      return res.status(400).json({ success: false, message: err.message });
    }
  }
);

export default router;
