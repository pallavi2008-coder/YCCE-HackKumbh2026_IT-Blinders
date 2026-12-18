import { Router } from "express";
import {
  DATA_PROVENANCE_TYPES,
  MEASUREMENT_CONVENTIONS,
  PERMISSIONS,
} from "../config/rbac.js";
import { requireAuth, requirePermission } from "../middleware/authMiddleware.js";
import {
  evaluateStationCrisisDecision,
  evaluateWarningAction,
} from "../../../analytics/data-analytics/src/index.js";

const router = Router();

// Strictly in-memory demo run log — NEVER writes to production Supabase tables
let evaluationRuns = [];

function makeDaily(values, startIso = "2026-09-01T00:00:00.000Z", stationId = "SIM-EVAL") {
  const base = Date.parse(startIso);
  return values.map((value, i) => ({
    stationId,
    timestamp: new Date(base + i * 24 * 3600 * 1000).toISOString(),
    value,
  }));
}

function buildEvaluationScenarios() {
  const stable60 = Array.from({ length: 60 }, (_, i) => Number((11.2 + ((i % 5) - 2) * 0.04).toFixed(2)));
  const depletion60 = Array.from({ length: 60 }, (_, i) =>
    Number((14.0 + i * 0.11 + ((i % 4) - 1.5) * 0.06).toFixed(2))
  );
  const recovery60 = Array.from({ length: 60 }, (_, i) =>
    Number((17.0 - i * 0.09 + ((i % 4) - 1.5) * 0.05).toFixed(2))
  );
  const spike60 = [...stable60.slice(0, 59), 29.4];
  const flatline60 = [...stable60.slice(0, 52), 13.5, 13.5, 13.5, 13.5, 13.5, 13.5, 13.5, 13.5];
  const drift60 = [...stable60.slice(0, 50), 12.0, 12.14, 12.28, 12.42, 12.56, 12.7, 12.84, 12.98, 13.12, 13.26];
  const noisyDepletion60 = depletion60.map((v, idx) => (idx % 3 === 0 && idx < 48 ? 999.9 : v));

  return [
    {
      id: "SC-01",
      title: "Normal Stable Groundwater Observation",
      description: "60 days of healthy DWLR readings within safe operational range.",
      convention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
      moderateThresholdM: 14,
      criticalThresholdM: 18,
      observations: makeDaily(stable60, "2026-09-01T00:00:00.000Z", "SIM-NGP-01"),
    },
    {
      id: "SC-02",
      title: "Sudden Sensor Spike (Single Anomaly)",
      description: "Isolated +18 m spike on latest observation; must trigger SENSOR_QUALITY, not aquifer depletion.",
      convention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
      moderateThresholdM: 14,
      criticalThresholdM: 18,
      observations: makeDaily(spike60, "2026-09-01T00:00:00.000Z", "SIM-NGP-02"),
    },
    {
      id: "SC-03",
      title: "Flatline / Stuck Sensor",
      description: "8 consecutive identical readings (13.50 m) indicating stuck piezometer.",
      convention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
      moderateThresholdM: 14,
      criticalThresholdM: 18,
      observations: makeDaily(flatline60, "2026-09-01T00:00:00.000Z", "SIM-NGP-03"),
    },
    {
      id: "SC-04",
      title: "Gradual Synthetic Sensor Drift",
      description: "Exact +0.14 m/day artificial electronic drift ramp with near-zero natural noise.",
      convention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
      moderateThresholdM: 14,
      criticalThresholdM: 18,
      observations: makeDaily(drift60, "2026-09-01T00:00:00.000Z", "SIM-NGP-04"),
    },
    {
      id: "SC-05",
      title: "Genuine Sustained Groundwater Depletion",
      description: "Sustained noisy drawdown breaching critical threshold under dry rainfall context.",
      convention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
      moderateThresholdM: 14,
      criticalThresholdM: 18,
      weatherContext: { available: true, summary: { rainfall30dMm: 2 } },
      observations: makeDaily(depletion60, "2026-09-01T00:00:00.000Z", "SIM-NGP-05"),
    },
    {
      id: "SC-06",
      title: "Monsoon-Related Groundwater Recovery",
      description: "Sustained water-table recovery supported by 120 mm rainfall context.",
      convention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
      moderateThresholdM: 14,
      criticalThresholdM: 18,
      weatherContext: { available: true, summary: { rainfall30dMm: 120 } },
      observations: makeDaily(recovery60, "2026-09-01T00:00:00.000Z", "SIM-NGP-06"),
    },
    {
      id: "SC-07",
      title: "Missing Observations (Sparse Stream)",
      description: "Missing timestamps and null values (< 4 valid observations).",
      convention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
      moderateThresholdM: 14,
      criticalThresholdM: 18,
      observations: [
        { stationId: "SIM-NGP-07", timestamp: "2026-11-01T00:00:00.000Z", value: 13.1 },
        { stationId: "SIM-NGP-07", timestamp: null, value: 13.2 },
        { stationId: "SIM-NGP-07", timestamp: "2026-11-03T00:00:00.000Z", value: null },
      ],
    },
    {
      id: "SC-08",
      title: "Unconfirmed Measurement Convention",
      description: "Directional depletion blocked until vertical datum is verified.",
      convention: MEASUREMENT_CONVENTIONS.UNCONFIRMED,
      moderateThresholdM: 14,
      criticalThresholdM: 18,
      observations: makeDaily(depletion60, "2026-09-01T00:00:00.000Z", "SIM-NGP-08"),
    },
    {
      id: "SC-09",
      title: "Rapid Decline with Low-Confidence Sensor Quality",
      description: "Corrupted intermittent readings downgrade CRITICAL to HIGH pending human verification.",
      convention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
      moderateThresholdM: 14,
      criticalThresholdM: 18,
      observations: makeDaily(noisyDepletion60, "2026-09-01T00:00:00.000Z", "SIM-NGP-09"),
    },
    {
      id: "SC-10",
      title: "Forecasted Future Groundwater Stress",
      description: "Currently below critical threshold but 30-day multi-model forecast projects falling groundwater.",
      convention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
      moderateThresholdM: 14,
      criticalThresholdM: 18,
      observations: makeDaily(
        depletion60.map((v) => Number((v - 4.0).toFixed(2))),
        "2026-09-01T00:00:00.000Z",
        "SIM-NGP-10"
      ),
    },
  ];
}

const SCENARIO_LIST = buildEvaluationScenarios();

/** GET /api/evaluation/scenarios — List all 10 SIMULATED_DEMO evaluation scenarios */
router.get(
  "/scenarios",
  requireAuth,
  requirePermission(PERMISSIONS.ANALYTICS_READ),
  (_req, res) => {
    res.json({
      success: true,
      dataSourceType: DATA_PROVENANCE_TYPES.SIMULATED_DEMO,
      productionWritesEnabled: false,
      scenarios: SCENARIO_LIST.map((s) => ({
        id: s.id,
        title: s.title,
        description: s.description,
        convention: s.convention,
        observationCount: s.observations.length,
      })),
      recentRunsCount: evaluationRuns.length,
    });
  }
);

/** POST /api/evaluation/run — Execute 1 or all 10 unseen scenarios strictly in memory */
router.post(
  "/run",
  requireAuth,
  requirePermission(PERMISSIONS.ANALYTICS_READ),
  (req, res) => {
    const { scenarioId = "ALL", horizonDays = 30 } = req.body || {};
    const startedAt = Date.now();

    const targets =
      scenarioId === "ALL"
        ? SCENARIO_LIST
        : SCENARIO_LIST.filter((s) => s.id === scenarioId);

    if (targets.length === 0) {
      return res.status(404).json({
        success: false,
        message: `Evaluation scenario '${scenarioId}' not found.`,
      });
    }

    const results = targets.map((sc) => {
      const decisionProfile = evaluateStationCrisisDecision(sc.observations, {
        stationId: sc.id,
        stationName: sc.title,
        tehsil: "Nagpur (Simulated Demo)",
        measurementConvention: sc.convention,
        dataSourceType: DATA_PROVENANCE_TYPES.SIMULATED_DEMO,
        moderateThresholdM: sc.moderateThresholdM,
        criticalThresholdM: sc.criticalThresholdM,
        weatherContext: sc.weatherContext || null,
        horizonDays: Number(horizonDays) || 30,
      });
      const warningAction = evaluateWarningAction(decisionProfile, []);

      return {
        scenarioId: sc.id,
        title: sc.title,
        description: sc.description,
        dataSourceType: DATA_PROVENANCE_TYPES.SIMULATED_DEMO,
        sampleRawTail: sc.observations.slice(-6),
        decisionProfile,
        warningAction,
      };
    });

    const totalProcessingMs = Date.now() - startedAt;
    const runRecord = {
      runId: `EVAL-${Date.now().toString().slice(-6)}`,
      executedAt: new Date().toISOString(),
      executedBy: req.authUser.email,
      dataSourceType: DATA_PROVENANCE_TYPES.SIMULATED_DEMO,
      productionDatabaseModified: false,
      scenariosExecuted: results.length,
      totalProcessingMs,
      results,
    };

    evaluationRuns.unshift(runRecord);
    if (evaluationRuns.length > 10) evaluationRuns.length = 10;

    return res.json({ success: true, ...runRecord });
  }
);

/** POST /api/evaluation/reset — Clears only the in-memory evaluation demo log (never touches production DB) */
router.post(
  "/reset",
  requireAuth,
  requirePermission(PERMISSIONS.ANALYTICS_READ),
  (_req, res) => {
    evaluationRuns = [];
    return res.json({
      success: true,
      message: "In-memory Live Evaluation demo state cleared. Production database records were untouched.",
      productionDatabaseModified: false,
    });
  }
);

export default router;
