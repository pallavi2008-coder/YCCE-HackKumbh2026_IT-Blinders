import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Router } from "express";
import { supabase } from "../config/supabase.js";
import {
  DATA_PROVENANCE_TYPES,
  MEASUREMENT_CONVENTIONS,
  PERMISSIONS,
} from "../config/rbac.js";
import { requireAuth, requirePermission } from "../middleware/authMiddleware.js";
import { fetchMeteorologicalContext } from "../services/meteorologicalService.js";

const router = Router();
const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROCESSED_TIMESERIES_PATH = path.resolve(
  CURRENT_DIR,
  "../../../analytics/data-analytics/data/processed/historical-daily-timeseries.json"
);

/** GET /api/historical — Historical groundwater observations with explicit source & convention */
router.get("/", requireAuth, requirePermission(PERMISSIONS.HISTORICAL_READ), async (req, res) => {
  try {
    const { station, limit = 180 } = req.query || {};
    const safeLimit = Math.min(1000, Math.max(1, Number(limit) || 180));

    // Check normalized historical_observations table first if migrated and populated
    if (supabase) {
      let query = supabase
        .from("historical_observations")
        .select("*")
        .order("observed_at", { ascending: false })
        .limit(safeLimit);

      if (station) query = query.eq("station_id", String(station).trim());
      const { data, error } = await query;

      if (!error && Array.isArray(data) && data.length > 0) {
        return res.json({
          success: true,
          provenance: {
            dataSourceType: DATA_PROVENANCE_TYPES.HISTORICAL_DATASET,
            source: "supabase:public.historical_observations",
            measurementConvention: MEASUREMENT_CONVENTIONS.SIGNED_RAW_TELEMETRY_M,
            measurementUnit: "m",
          },
          count: data.length,
          observations: data,
        });
      }
    }

    // Fallback to traceable processed historical dataset
    if (!fs.existsSync(PROCESSED_TIMESERIES_PATH)) {
      return res.json({
        success: true,
        provenance: {
          dataSourceType: DATA_PROVENANCE_TYPES.UNAVAILABLE,
          source: "none",
          measurementConvention: MEASUREMENT_CONVENTIONS.UNCONFIRMED,
        },
        count: 0,
        observations: [],
      });
    }

    const json = JSON.parse(fs.readFileSync(PROCESSED_TIMESERIES_PATH, "utf8"));
    let stations = json.stations || [];
    if (station) {
      const q = String(station).trim().toLowerCase();
      stations = stations.filter((s) => String(s.station || "").toLowerCase().includes(q));
    }

    const summaryList = stations.slice(0, 100).map((st) => ({
      station: st.station,
      tehsil: st.sourceMetadata?.tehsil || "-",
      agency: st.sourceMetadata?.agency || "Maharashtra GW",
      latitude: st.sourceMetadata?.latitude ?? null,
      longitude: st.sourceMetadata?.longitude ?? null,
      totalDays: (st.dailySeries || []).length,
      earliestDate: st.dailySeries?.[0]?.date || null,
      latestDate: st.dailySeries?.at(-1)?.date || null,
      series: (st.dailySeries || []).slice(-safeLimit),
    }));

    return res.json({
      success: true,
      provenance: {
        dataSourceType: DATA_PROVENANCE_TYPES.HISTORICAL_DATASET,
        source: "analytics/data-analytics/data/processed/historical-daily-timeseries.json",
        measurementConvention: MEASUREMENT_CONVENTIONS.SIGNED_RAW_TELEMETRY_M,
        measurementUnit: "m",
        note: "Original signed Nagpur DWLR telemetry preserved without sign inversion.",
      },
      count: summaryList.length,
      stations: summaryList,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

/** GET /api/historical/meteorological — Live Open-Meteo rainfall/temp/ET0 context for Nagpur */
router.get(
  "/meteorological",
  requireAuth,
  requirePermission(PERMISSIONS.HISTORICAL_READ),
  async (req, res) => {
    try {
      const { lat, lng, pastDays = 30, forecastDays = 7 } = req.query || {};
      const weather = await fetchMeteorologicalContext({
        latitude: lat ? Number(lat) : undefined,
        longitude: lng ? Number(lng) : undefined,
        pastDays: Number(pastDays) || 30,
        forecastDays: Number(forecastDays) || 7,
      });

      if (!weather.available) {
        return res.status(503).json({
          success: false,
          code: "METEOROLOGICAL_SOURCE_UNAVAILABLE",
          ...weather,
        });
      }

      return res.json({
        success: true,
        ...weather,
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

export default router;
