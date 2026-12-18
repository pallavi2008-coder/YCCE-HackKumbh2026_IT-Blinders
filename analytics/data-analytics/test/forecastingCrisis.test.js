/**
 * forecastingCrisis.test.js
 *
 * Master Prompt 03 — Sections 3, 4, 5, 6 & 11
 * Comprehensive tests for Multi-Model Forecasting, Chronological Backtesting (zero leakage),
 * Crisis Decision Support, Early-Warning Deduplication/Escalation, and the 10-Scenario
 * Live-Stage Challenge.
 */

import assert from "node:assert/strict";
import {
  MEASUREMENT_CONVENTIONS,
  CONDITION_CLASSIFICATIONS,
  RISK_LEVELS,
  runMultiModelForecast,
  evaluateMultiModelBacktest,
  evaluateStationCrisisDecision,
  evaluateWarningAction,
} from "../src/index.js";

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}\n  -> ${err.message}`);
  }
}

function makeDaily(values, startIso = "2025-01-01T00:00:00.000Z") {
  const base = Date.parse(startIso);
  return values.map((value, i) => ({
    stationId: "DWLR-TEST",
    timestamp: new Date(base + i * 24 * 3600 * 1000).toISOString(),
    value,
  }));
}

function makeSeasonalSeries(days = 420) {
  const vals = [];
  for (let i = 0; i < days; i += 1) {
    // Realistic Nagpur seasonal curve (deeper in pre-monsoon, shallower post-monsoon) + mild noise
    const seasonal = 13.5 + 3.2 * Math.sin((2 * Math.PI * i) / 365);
    const noise = ((i * 17) % 11 - 5) * 0.03;
    vals.push(Number((seasonal + noise).toFixed(3)));
  }
  return makeDaily(vals, "2025-01-01T00:00:00.000Z");
}

// --- FORECASTING & BACKTESTING TESTS ---

test("F1. Normal 420-day seasonal history supports 7d, 30d, 90d, and 180d (6-month) forecasts with 90% PI", () => {
  const obs = makeSeasonalSeries(420);
  for (const h of [7, 30, 90, 180]) {
    const fc = runMultiModelForecast(obs, {
      stationId: "DWLR-F1",
      stationName: "Seasonal Station",
      horizonDays: h,
      measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
    });
    assert.equal(fc.forecastAvailable, true, `Expected forecastAvailable for ${h}d`);
    assert.equal(fc.predictions.length, h);
    assert.equal(fc.intervalType, "90% Prediction Interval (PI)");
    assert.ok(fc.backtest.evaluated);
    assert.equal(fc.backtest.leakageProtected, true);
    assert.ok(fc.backtest.models.length >= 4);
  }
});

test("F2. Strict chronological backtest prevents data leakage (train endDate < test startDate)", () => {
  const obs = makeSeasonalSeries(200);
  const fc = runMultiModelForecast(obs, {
    stationId: "DWLR-F2",
    horizonDays: 30,
    measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
  });
  assert.ok(fc.backtest.trainWindow.endDate < fc.backtest.testWindow.startDate);
});

test("F3. Insufficient historical observations returns INSUFFICIENT_HISTORY (never fabricates)", () => {
  const obs = makeDaily([12.1, 12.2, 12.15, 12.3, 12.25, 12.4, 12.35, 12.42]);
  const fc = runMultiModelForecast(obs, {
    stationId: "DWLR-F3",
    horizonDays: 30,
    measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
  });
  assert.equal(fc.forecastAvailable, false);
  assert.equal(fc.status, "INSUFFICIENT_HISTORY");
  assert.equal(fc.predictions.length, 0);
});

test("F4. 6-month (180d) forecast requires >= 365 valid days; rejects 120-day series honestly", () => {
  const obs = makeSeasonalSeries(120);
  const fc = runMultiModelForecast(obs, {
    stationId: "DWLR-F4",
    horizonDays: 180,
    measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
  });
  assert.equal(fc.forecastAvailable, false);
  assert.equal(fc.status, "INSUFFICIENT_HISTORY");
});

test("F5. Outliers, missing timestamps & irregular intervals are filtered by QC before training", () => {
  const base = makeSeasonalSeries(80);
  base[20].value = 999.9; // invalid outlier
  base[35].value = 45.0; // sudden spike
  base[50].timestamp = null; // missing timestamp
  const fc = runMultiModelForecast(base, {
    stationId: "DWLR-F5",
    horizonDays: 30,
    measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
  });
  assert.equal(fc.forecastAvailable, true);
  assert.ok(fc.sensorQuality.counts.INVALID >= 1);
  assert.ok(fc.sensorQuality.counts.MISSING >= 1);
  assert.ok(fc.predictedEndObservation.predictedLevelM < 30, "Outlier must not corrupt prediction");
});

test("F6. Unconfirmed measurement convention suppresses directional depletion prediction", () => {
  const obs = makeSeasonalSeries(80);
  const fc = runMultiModelForecast(obs, {
    stationId: "DWLR-F6",
    horizonDays: 30,
    measurementConvention: MEASUREMENT_CONVENTIONS.UNCONFIRMED,
  });
  assert.equal(fc.forecastAvailable, true);
  assert.equal(fc.predictedDirection, "UNCONFIRMED_CONVENTION");
});

test("F7. Flatline/corrupted sensor blocks unreliable forecasting (SENSOR_QUALITY_BLOCKED)", () => {
  const obs = makeDaily(Array.from({ length: 60 }, () => 14.0));
  const fc = runMultiModelForecast(obs, {
    stationId: "DWLR-F7",
    horizonDays: 30,
    measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
  });
  assert.equal(fc.forecastAvailable, false);
  assert.equal(fc.status, "SENSOR_QUALITY_BLOCKED");
});

// --- EARLY-WARNING DEDUPLICATION & ESCALATION TESTS ---

test("W1. Early warning deduplicates identical alerts, escalates higher risk, and resolves on NORMAL", () => {
  const highProfile = {
    stationId: "DWLR-W1",
    riskLevel: RISK_LEVELS.HIGH,
    alertCategory: "AQUIFER_DEPLETION",
  };
  const critProfile = {
    stationId: "DWLR-W1",
    riskLevel: RISK_LEVELS.CRITICAL,
    alertCategory: "AQUIFER_DEPLETION",
  };
  const normalProfile = {
    stationId: "DWLR-W1",
    riskLevel: RISK_LEVELS.NORMAL,
    alertCategory: "NONE",
  };

  // New warning
  assert.equal(evaluateWarningAction(highProfile, []).action, "CREATE_NEW_WARNING");

  // Duplicate suppressed
  const existingModerate = [{ id: "ALT-1", station_id: "DWLR-W1", severity: "critical", status: "Active", category: "AQUIFER_DEPLETION" }];
  assert.equal(evaluateWarningAction(highProfile, existingModerate).action, "DEDUPLICATED_SKIP");

  // Escalation from moderate -> critical
  const existingMod = [{ id: "ALT-2", station_id: "DWLR-W1", severity: "moderate", status: "Active", category: "AQUIFER_DEPLETION" }];
  assert.equal(evaluateWarningAction(critProfile, existingMod).action, "ESCALATE_EXISTING_WARNING");

  // Sensor quality alert kept strictly separate from aquifer depletion alert
  const sensorProfile = {
    stationId: "DWLR-W1",
    riskLevel: RISK_LEVELS.SENSOR_QUALITY_ISSUE,
    alertCategory: "SENSOR_QUALITY",
  };
  assert.equal(evaluateWarningAction(sensorProfile, existingMod).action, "CREATE_NEW_WARNING");

  // Recovery -> resolve/downgrade
  assert.equal(
    evaluateWarningAction({ ...normalProfile, alertCategory: "AQUIFER_DEPLETION" }, existingMod).action,
    "RESOLVE_OR_DOWNGRADE"
  );
});

// --- SECTION 11: 10-SCENARIO LIVE-STAGE CHALLENGE ---

test("LSC. 10-Scenario Live-Stage Challenge: 100% accuracy, zero false depletion crises, < 60s latency", () => {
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

  const scenarios = [
    {
      id: "S1",
      name: "1. Healthy sensor with stable groundwater",
      obs: makeDaily(stable60),
      opts: { measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M, moderateThresholdM: 14, criticalThresholdM: 18 },
      check: (res) => {
        assert.equal(res.condition.classification, CONDITION_CLASSIFICATIONS.NORMAL_STABLE);
        assert.equal(res.riskLevel, RISK_LEVELS.NORMAL);
        assert.equal(res.alertCategory, "NONE");
      },
    },
    {
      id: "S2",
      name: "2. Sudden sensor spike",
      obs: makeDaily(spike60),
      opts: { measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M, moderateThresholdM: 14, criticalThresholdM: 18 },
      check: (res) => {
        assert.equal(res.condition.classification, CONDITION_CLASSIFICATIONS.SENSOR_FAILURE);
        assert.equal(res.riskLevel, RISK_LEVELS.SENSOR_QUALITY_ISSUE);
        assert.equal(res.alertCategory, "SENSOR_QUALITY");
      },
    },
    {
      id: "S3",
      name: "3. Flatline sensor",
      obs: makeDaily(flatline60),
      opts: { measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M, moderateThresholdM: 14, criticalThresholdM: 18 },
      check: (res) => {
        assert.equal(res.condition.classification, CONDITION_CLASSIFICATIONS.SENSOR_FAILURE);
        assert.equal(res.riskLevel, RISK_LEVELS.SENSOR_QUALITY_ISSUE);
        assert.equal(res.alertCategory, "SENSOR_QUALITY");
      },
    },
    {
      id: "S4",
      name: "4. Gradual sensor drift",
      obs: makeDaily(drift60),
      opts: { measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M, moderateThresholdM: 14, criticalThresholdM: 18 },
      check: (res) => {
        assert.equal(res.condition.classification, CONDITION_CLASSIFICATIONS.SENSOR_FAILURE);
        assert.equal(res.riskLevel, RISK_LEVELS.SENSOR_QUALITY_ISSUE);
        assert.equal(res.alertCategory, "SENSOR_QUALITY");
      },
    },
    {
      id: "S5",
      name: "5. Genuine sustained groundwater depletion",
      obs: makeDaily(depletion60),
      opts: { measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M, moderateThresholdM: 14, criticalThresholdM: 18, weatherContext: { available: true, summary: { rainfall30dMm: 2 } } },
      check: (res) => {
        assert.equal(res.condition.classification, CONDITION_CLASSIFICATIONS.GENUINE_DEPLETION);
        assert.ok([RISK_LEVELS.HIGH, RISK_LEVELS.CRITICAL].includes(res.riskLevel));
        assert.equal(res.alertCategory, "AQUIFER_DEPLETION");
        assert.ok(res.intervention);
      },
    },
    {
      id: "S6",
      name: "6. Monsoon-related groundwater recovery",
      obs: makeDaily(recovery60),
      opts: { measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M, moderateThresholdM: 14, criticalThresholdM: 18, weatherContext: { available: true, summary: { rainfall30dMm: 120 } } },
      check: (res) => {
        assert.equal(res.condition.classification, CONDITION_CLASSIFICATIONS.RECHARGE_RECOVERY);
        assert.equal(res.riskLevel, RISK_LEVELS.NORMAL);
      },
    },
    {
      id: "S7",
      name: "7. Missing observations (sparse < 4 valid)",
      obs: [
        { stationId: "S7", timestamp: "2026-11-01T00:00:00Z", value: 13.1 },
        { stationId: "S7", timestamp: null, value: 13.2 },
        { stationId: "S7", timestamp: "2026-11-03T00:00:00Z", value: null },
      ],
      opts: { measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M },
      check: (res) => {
        assert.equal(res.riskLevel, RISK_LEVELS.INSUFFICIENT_DATA);
        assert.equal(res.forecastSummary.forecastAvailable, false);
      },
    },
    {
      id: "S8",
      name: "8. Unconfirmed measurement convention",
      obs: makeDaily(depletion60),
      opts: { measurementConvention: MEASUREMENT_CONVENTIONS.UNCONFIRMED },
      check: (res) => {
        assert.equal(res.riskLevel, RISK_LEVELS.CONVENTION_UNCONFIRMED);
        assert.equal(res.alertCategory, "CONVENTION_UNCONFIRMED");
        assert.equal(res.humanVerificationRequired, true);
      },
    },
    {
      id: "S9",
      name: "9. Rapid decline with low-confidence sensor quality",
      obs: makeDaily(noisyDepletion60),
      opts: { measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M, moderateThresholdM: 14, criticalThresholdM: 18 },
      check: (res) => {
        assert.equal(res.humanVerificationRequired, true);
        assert.notEqual(res.riskLevel, RISK_LEVELS.CRITICAL, "Low-confidence sensor must not emit unverified CRITICAL");
      },
    },
    {
      id: "S10",
      name: "10. Forecasted future groundwater stress",
      obs: makeDaily(depletion60.map((v) => Number((v - 4.0).toFixed(2)))), // below critical now, trending into stress
      opts: { measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M, moderateThresholdM: 14, criticalThresholdM: 18, horizonDays: 30 },
      check: (res) => {
        assert.equal(res.forecastSummary.forecastAvailable, true);
        assert.equal(res.forecastSummary.predictedDirection, "FALLING_GROUNDWATER");
        assert.ok([RISK_LEVELS.MODERATE, RISK_LEVELS.HIGH, RISK_LEVELS.CRITICAL].includes(res.riskLevel));
      },
    },
  ];

  let maxLatencyMs = 0;
  for (const sc of scenarios) {
    const res = evaluateStationCrisisDecision(sc.obs, {
      stationId: sc.id,
      stationName: sc.name,
      ...sc.opts,
    });
    maxLatencyMs = Math.max(maxLatencyMs, res.processingTimeMs);
    sc.check(res);
  }

  console.log(
    `  [Master Prompt 03 Live-Stage Challenge] 10/10 scenarios verified (100% accuracy) | Max compute latency: ${maxLatencyMs} ms (target < 60,000 ms)`
  );
  assert.ok(maxLatencyMs < 60000);
});

console.log(`\nForecasting & Crisis Decision Test Summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
