import { Router } from "express";
import { supabase } from "../config/supabase.js";
import {
  DATA_PROVENANCE_TYPES,
  MEASUREMENT_CONVENTIONS,
  PERMISSIONS,
  isJurisdictionScopedRole,
} from "../config/rbac.js";
import { requireAuth, requirePermission } from "../middleware/authMiddleware.js";
import { stationMatchesJurisdiction } from "../services/forecastingDatabaseService.js";

const router = Router();

function computeFreshness(isoTimestamp) {
  if (!isoTimestamp) return { freshness: "UNKNOWN", ageHours: null };
  const ms = Date.parse(isoTimestamp);
  if (Number.isNaN(ms)) return { freshness: "UNKNOWN", ageHours: null };
  const ageHours = Math.max(0, Math.round((Date.now() - ms) / (3600 * 1000)));
  if (ageHours <= 48) return { freshness: "FRESH", ageHours };
  if (ageHours <= 168) return { freshness: "DELAYED", ageHours };
  return { freshness: "STALE", ageHours };
}

/** GET /api/gis/stations — Enriched GeoJSON FeatureCollection with freshness, provenance & spatial summary */
router.get("/stations", requireAuth, requirePermission(PERMISSIONS.GIS_READ), async (req, res) => {
  try {
    const { risk, tehsil, freshness: freshnessFilter } = req.query || {};
    let query = supabase.from("stations").select("*").order("id");
    if (risk && ["safe", "moderate", "critical"].includes(String(risk).toLowerCase())) {
      query = query.eq("risk", String(risk).toLowerCase());
    }
    if (tehsil && tehsil !== "all") {
      query = query.ilike("tehsil", String(tehsil).trim());
    }

    const { data, error } = await query;
    if (error) return res.status(500).json({ success: false, message: error.message });

    let stations = data || [];
    if (isJurisdictionScopedRole(req.authRole)) {
      stations = stations.filter((s) => stationMatchesJurisdiction(s, req.officerJurisdictions));
    }

    const missingCoordinatesStations = [];
    const features = [];
    const freshnessCounts = { FRESH: 0, DELAYED: 0, STALE: 0, UNKNOWN: 0 };
    const sensorQualityIssues = [];

    for (const s of stations) {
      const { freshness, ageHours } = computeFreshness(s.last_measurement);
      freshnessCounts[freshness] = (freshnessCounts[freshness] || 0) + 1;
      if (s.sensor_status !== "online" || Number(s.reliability_pct ?? 100) < 85) {
        sensorQualityIssues.push(s.id);
      }

      if (freshnessFilter && freshnessFilter !== "all" && freshness !== String(freshnessFilter).toUpperCase()) {
        continue;
      }

      const lat = Number(s.lat);
      const lng = Number(s.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
        missingCoordinatesStations.push({ id: s.id, name: s.name, tehsil: s.tehsil });
        continue;
      }

      features.push({
        type: "Feature",
        id: s.id,
        geometry: {
          type: "Point",
          coordinates: [lng, lat],
        },
        properties: {
          id: s.id,
          name: s.name,
          tehsil: s.tehsil,
          location: s.location,
          zone: s.zone,
          risk: s.risk,
          trend: s.trend,
          currentLevelM: Number(s.current_level_m),
          moderateThresholdM: Number(s.moderate_threshold_m),
          criticalThresholdM: Number(s.critical_threshold_m),
          sensorStatus: s.sensor_status,
          reliabilityPct: Number(s.reliability_pct ?? 100),
          lastMeasurement: s.last_measurement,
          freshness,
          ageHours,
          dataSourceType: s.data_source_type || DATA_PROVENANCE_TYPES.LIVE_EXTERNAL,
          measurementConvention:
            s.measurement_convention || MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
        },
      });
    }

    return res.json({
      success: true,
      generatedAt: new Date().toISOString(),
      type: "FeatureCollection",
      count: features.length,
      spatialSummary: {
        totalPermittedStations: stations.length,
        mappedStations: features.length,
        missingCoordinatesCount: missingCoordinatesStations.length,
        freshnessCounts,
        sensorQualityIssueCount: sensorQualityIssues.length,
      },
      missingCoordinatesStations,
      features,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
