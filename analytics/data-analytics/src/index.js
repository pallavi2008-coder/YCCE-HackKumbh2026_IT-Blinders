/**
 * index.js
 *
 * Main public entry point for JALRAKSHAK Data Analytics & Prediction.
 * Importable directly by Member 2's Express.js backend and testable via CLI.
 */

import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

import {
  EXPECTED_CSV_COLUMNS,
  MEASUREMENT_COLUMN_NAME,
  loadGroundwaterDataset,
  loadGroundwaterFromString,
  parseCsvLine,
  resolveCsvPath,
} from "./dataLoader.js";
import {
  DEFAULT_PROCESSED_DIR,
  DEFAULT_VALIDATION_CONFIG,
  aggregateToDailySeries,
  buildDataQualityReport,
  parseAcquisitionTimestamp,
  prepareStationHistoricalTimeSeries,
  saveStage1ProcessedOutputs,
  validateDataset,
  validateStationData,
} from "./dataValidation.js";
import {
  DEFAULT_PREPROCESSING_CONFIG,
  computeIqrStats,
  preprocessLoadedDataset,
  preprocessStation,
  runDataPreprocessing,
  savePreprocessedOutputs,
  standardizeStationId,
} from "./dataPreprocessing.js";
import {
  DEFAULT_ANALYTICS_CONFIG,
  analyzeAllStations,
  analyzeStationGroundwater,
  calculateAverage,
  calculateHistoricalStatistics,
  calculateLatestReading,
  calculateMaximum,
  calculateMinimum,
  clearAnalyticsCache,
  computeLinearRegression,
  getAllStations,
  getStationReadings,
  roundTo,
  saveHistoricalAnalyticsReport,
} from "./groundwaterAnalytics.js";
import {
  DEFAULT_FORECAST_CONFIG,
  forecastStation,
} from "./forecasting.js";
import {
  DEFAULT_RISK_CONFIG,
  assessDistrictRisk,
  assessStationRisk,
} from "./riskAssessment.js";
import {
  DEFAULT_ALERT_CONFIG,
  generateDistrictAlerts,
  generateStationAlerts,
} from "./alertEngine.js";
import {
  buildOverviewDashboardPayload,
  buildStationDashboardPayload,
  saveStage2DashboardOutputs,
} from "./dashboardData.js";

export async function runStage1Validation(options = {}) {
  const loaded = await loadGroundwaterDataset({
    csvPath: options.csvPath,
    station: options.station,
    maxRows: options.maxRows,
  });
  const validated = validateDataset(loaded, options.validationConfig);
  const saveFiles = options.saveFiles !== false;
  const saved = saveFiles
    ? saveStage1ProcessedOutputs(validated, options.outputDir)
    : { qualityReport: buildDataQualityReport(validated), files: null };

  return {
    loadedSummary: {
      sourceFile: loaded.sourceFile,
      sourceFileSizeBytes: loaded.sourceFileSizeBytes,
      totalRows: loaded.totalRows,
      malformedRows: loaded.malformedRows,
      stationCount: loaded.stationCount,
    },
    validated,
    qualityReport: saved.qualityReport,
    savedFiles: saved.files,
  };
}

/**
 * Runs the complete end-to-end Nagpur CSV analytics pipeline:
 *   load -> validate -> analyze -> forecast -> risk -> alerts
 *
 * @param {object} [options]
 * @param {string} [options.csvPath]
 * @param {object} [options.validationConfig]
 * @param {object} [options.analyticsConfig]
 * @param {object} [options.forecastConfig]
 * @param {object} [options.riskConfig]
 * @param {object} [options.alertConfig]
 * @returns {Promise<object>}
 */
export async function runNagpurAnalyticsPipeline(options = {}) {
  const loaded = await loadGroundwaterDataset({
    csvPath: options.csvPath,
    station: options.station,
    maxRows: options.maxRows,
  });

  return analyzeLoadedDataset(loaded, options);
}

/**
 * Runs the analytics pipeline on an already-loaded dataset object
 * (shared by both CSV file loading and in-memory test strings).
 *
 * @param {object} loadedDataset
 * @param {object} [options]
 * @returns {object}
 */
export function analyzeLoadedDataset(loadedDataset, options = {}) {
  const validated = validateDataset(loadedDataset, options.validationConfig);
  const districtAnalytics = analyzeAllStations(
    validated,
    options.analyticsConfig
  );
  const districtRisk = assessDistrictRisk(
    districtAnalytics.stations,
    options.riskConfig
  );

  const riskByStation = new Map(
    districtRisk.stations.map((r) => [r.station, r])
  );

  const stationBundles = districtAnalytics.stations.map((analytics) => {
    const forecast = forecastStation(analytics, options.forecastConfig);
    const risk = riskByStation.get(analytics.station);
    const alerts = generateStationAlerts(
      { analytics, risk, forecast },
      options.alertConfig
    );
    return { analytics, risk, forecast, alerts };
  });

  const districtAlerts = generateDistrictAlerts(
    stationBundles,
    options.alertConfig
  );

  return {
    sourceFile: loadedDataset.sourceFile,
    districtAnalytics,
    districtRisk,
    districtAlerts,
    stationBundles,
    bundleByStation: new Map(
      stationBundles.map((b) => [b.analytics.station.toLowerCase(), b])
    ),
  };
}

/**
 * Creates Express.js route handlers for Member 2's backend with built-in in-memory caching
 * so the 299k-row CSV is parsed once and served in milliseconds.
 *
 * @param {object} [options]
 * @returns {object} Express request handlers
 */
export function createAnalyticsHandlers(options = {}) {
  let cachedPromise = null;

  const getPipelineResult = async () => {
    if (!cachedPromise) {
      cachedPromise = runNagpurAnalyticsPipeline(options).catch((err) => {
        cachedPromise = null;
        throw err;
      });
    }
    return cachedPromise;
  };

  return {
    refreshCache: () => {
      cachedPromise = null;
    },

    /** GET /api/analytics/overview */
    getOverview: async (req, res) => {
      try {
        const result = await getPipelineResult();
        const topN = Number(req.query?.topN) || 15;
        const payload = buildOverviewDashboardPayload(result, { topN });
        res.json({ success: true, data: payload });
      } catch (error) {
        res.status(500).json({
          success: false,
          message: "Failed to build analytics overview.",
          error: error.message,
        });
      }
    },

    /** GET /api/analytics/stations */
    getStations: async (req, res) => {
      try {
        const result = await getPipelineResult();
        const { riskLevel, search } = req.query || {};

        let list = result.districtRisk.stations;
        if (riskLevel) {
          const target = String(riskLevel).trim().toLowerCase();
          list = list.filter((s) => s.riskLevel.toLowerCase() === target);
        }
        if (search) {
          const q = String(search).trim().toLowerCase();
          list = list.filter(
            (s) =>
              s.station.toLowerCase().includes(q) ||
              s.tehsil.toLowerCase().includes(q)
          );
        }

        res.json({
          success: true,
          count: list.length,
          data: list,
        });
      } catch (error) {
        res.status(500).json({
          success: false,
          message: "Failed to list station risk summaries.",
          error: error.message,
        });
      }
    },

    /** GET /api/analytics/stations/:stationName */
    getStationDetail: async (req, res) => {
      try {
        const result = await getPipelineResult();
        const key = decodeURIComponent(req.params.stationName || "")
          .trim()
          .toLowerCase();
        const bundle = result.bundleByStation.get(key);

        if (!bundle) {
          return res.status(404).json({
            success: false,
            message: `Station '${req.params.stationName}' not found.`,
          });
        }

        const historyDays = Number(req.query?.historyDays) || 90;
        const horizon = Number(req.query?.horizon) === 7 ? 7 : 30;
        const data = buildStationDashboardPayload(bundle, {
          historyDays,
          horizon,
        });

        return res.json({ success: true, data });
      } catch (error) {
        return res.status(500).json({
          success: false,
          message: "Failed to compute station analytics.",
          error: error.message,
        });
      }
    },

    /** GET /api/analytics/alerts */
    getAlerts: async (req, res) => {
      try {
        const result = await getPipelineResult();
        const { severity } = req.query || {};
        let alerts = result.districtAlerts.alerts;

        if (severity) {
          const target = String(severity).trim().toLowerCase();
          alerts = alerts.filter((a) => a.severity.toLowerCase() === target);
        }

        res.json({
          success: true,
          summary: result.districtAlerts.countsBySeverity,
          count: alerts.length,
          data: alerts,
        });
      } catch (error) {
        res.status(500).json({
          success: false,
          message: "Failed to fetch groundwater alerts.",
          error: error.message,
        });
      }
    },

    /** GET /api/analytics/data-quality */
    getDataQuality: async (req, res) => {
      try {
        const result = await getPipelineResult();
        res.json({
          success: true,
          sourceFile: result.sourceFile,
          summary: result.districtAnalytics.summary,
          stations: result.stationBundles.map((b) => ({
            station: b.analytics.station,
            ...b.analytics.dataQuality,
          })),
        });
      } catch (error) {
        res.status(500).json({
          success: false,
          message: "Failed to fetch data quality report.",
          error: error.message,
        });
      }
    },
  };
}

export {
  EXPECTED_CSV_COLUMNS,
  MEASUREMENT_COLUMN_NAME,
  DEFAULT_PROCESSED_DIR,
  DEFAULT_VALIDATION_CONFIG,
  DEFAULT_PREPROCESSING_CONFIG,
  DEFAULT_ANALYTICS_CONFIG,
  DEFAULT_FORECAST_CONFIG,
  DEFAULT_RISK_CONFIG,
  DEFAULT_ALERT_CONFIG,
  parseCsvLine,
  resolveCsvPath,
  loadGroundwaterDataset,
  loadGroundwaterFromString,
  parseAcquisitionTimestamp,
  validateStationData,
  validateDataset,
  aggregateToDailySeries,
  prepareStationHistoricalTimeSeries,
  buildDataQualityReport,
  saveStage1ProcessedOutputs,
  computeIqrStats,
  standardizeStationId,
  preprocessStation,
  preprocessLoadedDataset,
  savePreprocessedOutputs,
  runDataPreprocessing,
  computeLinearRegression,
  roundTo,
  clearAnalyticsCache,
  getAllStations,
  getStationReadings,
  calculateAverage,
  calculateMinimum,
  calculateMaximum,
  calculateLatestReading,
  calculateHistoricalStatistics,
  analyzeStationGroundwater,
  analyzeAllStations,
  saveHistoricalAnalyticsReport,
  forecastStation,
  assessStationRisk,
  assessDistrictRisk,
  generateStationAlerts,
  generateDistrictAlerts,
  buildOverviewDashboardPayload,
  buildStationDashboardPayload,
  saveStage2DashboardOutputs,
};

// CLI Demo Runner: `node src/index.js --demo`
const isMain =
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isMain && process.argv.includes("--stage1")) {
  runStage1Validation()
    .then((stage1) => {
      const { qualityReport, savedFiles } = stage1;
      console.log("=== JALRAKSHAK STAGE 1: LOAD, VALIDATION & DATA QUALITY REPORT ===");
      console.log(`Source CSV: ${qualityReport.sourceFile}`);
      console.log(
        `Stations: ${qualityReport.stationCount} | Total Rows: ${qualityReport.summary.totalRows} | Valid: ${qualityReport.summary.validCount} | Suspect: ${qualityReport.summary.suspectCount} | Invalid: ${qualityReport.summary.invalidCount}`
      );
      console.log(
        `Date Range: ${qualityReport.overallDateRange.earliestDate} to ${qualityReport.overallDateRange.latestDate}`
      );
      console.log(
        `Coordinates Consistent Stations: ${qualityReport.summary.coordinateValidStations}/${qualityReport.stationCount}`
      );
      console.log("Flag Totals:", qualityReport.summary.flagTotals);
      console.log("Saved Processed Outputs:", savedFiles);
    })
    .catch((err) => {
      console.error("Stage 1 failed:", err.message);
      process.exitCode = 1;
    });
} else if (isMain && process.argv.includes("--preprocess")) {
  runDataPreprocessing()
    .then((prep) => {
      console.log("=== JALRAKSHAK DATA PREPROCESSING ===");
      console.log(`Source CSV: ${prep.sourceFile}`);
      console.log(`Stations: ${prep.stationCount}`);
      console.log("Totals:", prep.totals);
      console.log("Saved Preprocessed Outputs:", prep.savedFiles);
    })
    .catch((err) => {
      console.error("Preprocessing failed:", err.message);
      process.exitCode = 1;
    });
} else if (isMain && process.argv.includes("--analytics")) {
  const saved = saveHistoricalAnalyticsReport();
  const report = saved.report;
  console.log("=== JALRAKSHAK HISTORICAL GROUNDWATER ANALYSIS ===");
  console.log(`Source: ${report.sourceFile}`);
  console.log(
    `Total Stations: ${report.totalStations} | Sufficient (>=365 days): ${report.sufficientDataStationsCount} | Insufficient (<365 days): ${report.insufficientDataStationsCount}`
  );
  console.log(
    "Insufficient Historical Data Stations:",
    report.insufficientDataStations
  );
  console.log("Saved Historical Reports:", saved.files);
} else if (isMain && process.argv.includes("--stage2")) {
  runNagpurAnalyticsPipeline()
    .then((result) => {
      const saved = saveStage2DashboardOutputs(result);
      const overview = buildOverviewDashboardPayload(result, { topN: 5 });
      console.log("=== JALRAKSHAK STAGE 2: ANALYTICS, FORECASTING, RISK & ALERTS ===");
      console.log(`Source CSV: ${result.sourceFile}`);
      console.log(
        `Stations: ${overview.kpis.activeStations}/${overview.kpis.totalStations} | Avg Risk: ${overview.kpis.averageRiskScore}/100 | Alerts: ${overview.kpis.totalAlerts}`
      );
      console.log("Risk Distribution:", overview.charts.riskDistribution);
      console.log("Saved Stage 2 Outputs:", saved.files);
    })
    .catch((err) => {
      console.error("Stage 2 failed:", err.message);
      process.exitCode = 1;
    });
} else if (isMain && process.argv.includes("--demo")) {
  runNagpurAnalyticsPipeline()
    .then((result) => {
      const overview = buildOverviewDashboardPayload(result, { topN: 5 });
      console.log("=== JALRAKSHAK REAL NAGPUR CSV ANALYTICS DEMO ===");
      console.log(`Source CSV: ${result.sourceFile}`);
      console.log(
        `Stations: ${overview.kpis.activeStations}/${overview.kpis.totalStations} | Raw Rows: ${overview.kpis.totalRawReadings} | Valid: ${overview.kpis.validReadings} | Suspect: ${overview.kpis.suspectReadings} | Invalid: ${overview.kpis.invalidReadings}`
      );
      console.log(
        `Avg Risk: ${overview.kpis.averageRiskScore}/100 | Total Alerts: ${overview.kpis.totalAlerts}`
      );
      console.log("Risk Distribution:", overview.charts.riskDistribution);
      console.log("Top 5 Risk Stations:");
      for (const st of overview.charts.topRiskStations) {
        console.log(
          ` - [${st.riskLevel.padEnd(8)}] ${st.station}: Risk ${st.riskScore}/100 | Latest ${st.latestMeter} m | Rate ${st.annualizedRateMeterPerYear} m/yr`
        );
      }
      if (overview.charts.topRiskStations[0]) {
        const topName = overview.charts.topRiskStations[0].station;
        const detail = buildStationDashboardPayload(
          result.bundleByStation.get(topName.toLowerCase()),
          { historyDays: 30, horizon: 7 }
        );
        console.log(
          `Sample 7-day Forecast (${topName}):`,
          detail.forecast.summary7DayEnd
        );
      }
    })
    .catch((err) => {
      console.error("Demo failed:", err.message);
      process.exitCode = 1;
    });
}
