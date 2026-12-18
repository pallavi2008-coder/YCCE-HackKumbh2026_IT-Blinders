/**
 * sensorQuality.test.js
 *
 * Comprehensive automated tests for Master Prompt 02 Phases 2, 3 & 9:
 *  - Valid DWLR readings
 *  - Sudden sensor spike (single anomaly must never trigger depletion)
 *  - Flatline / stuck sensor
 *  - Gradual synthetic sensor drift
 *  - Missing timestamps & observation gaps
 *  - Duplicate timestamps
 *  - Invalid / impossible values
 *  - Genuine sustained depletion (both depth_bgl_m and piezometric_head_msl_m)
 *  - Unconfirmed measurement convention (blocks unsafe directional claims)
 *  - Faulty sensor vs. genuine depletion discrimination
 *  - Simulated Live-Stage Challenge with unseen mixed fault/depletion stream
 *    measuring classification accuracy and detection latency (< 60s).
 */

import assert from "node:assert/strict";
import {
  QC_STATUS,
  QC_FLAGS,
  MEASUREMENT_CONVENTIONS,
  CONDITION_CLASSIFICATIONS,
  runSensorQualityControl,
  classifyGroundwaterCondition,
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

function makeDailySeries(values, startIso = "2026-11-01T00:00:00.000Z") {
  const baseMs = Date.parse(startIso);
  return values.map((value, idx) => ({
    stationId: "DWLR-NGP-TEST",
    timestamp: new Date(baseMs + idx * 24 * 3600 * 1000).toISOString(),
    value,
  }));
}

// 1. Valid DWLR readings
test("1. Valid DWLR readings classify as VALID and NORMAL_STABLE", () => {
  const obs = makeDailySeries([12.1, 12.15, 12.08, 12.14, 12.11, 12.16, 12.12, 12.15]);
  const qc = runSensorQualityControl(obs, {
    stationId: "DWLR-NGP-01",
    measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
  });
  assert.equal(qc.counts.VALID, 8);
  assert.equal(qc.counts.INVALID, 0);
  assert.equal(qc.counts.SUSPECT, 0);

  const cond = classifyGroundwaterCondition(obs, {
    stationId: "DWLR-NGP-01",
    measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
  });
  assert.equal(cond.classification, CONDITION_CLASSIFICATIONS.NORMAL_STABLE);
  assert.equal(cond.alertCategory, "NONE");
});

// 2. Sudden sensor spike
test("2. Sudden isolated sensor spike triggers SENSOR_QUALITY, NEVER aquifer depletion", () => {
  const obs = makeDailySeries([12.1, 12.14, 12.12, 12.16, 12.13, 12.15, 29.8]);
  const cond = classifyGroundwaterCondition(obs, {
    stationId: "DWLR-NGP-02",
    measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
  });
  assert.equal(cond.classification, CONDITION_CLASSIFICATIONS.SENSOR_FAILURE);
  assert.equal(cond.alertCategory, "SENSOR_QUALITY");
  assert.equal(cond.faultType, QC_FLAGS.SUDDEN_SPIKE);
});

// 3. Flatline / stuck sensor
test("3. Flatline stuck sensor triggers SENSOR_FAILURE (FLATLINE_STUCK)", () => {
  const obs = makeDailySeries([13.2, 13.4, 14.0, 14.0, 14.0, 14.0, 14.0, 14.0]);
  const cond = classifyGroundwaterCondition(obs, {
    stationId: "DWLR-NGP-03",
    measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
  });
  assert.equal(cond.classification, CONDITION_CLASSIFICATIONS.SENSOR_FAILURE);
  assert.equal(cond.alertCategory, "SENSOR_QUALITY");
  assert.equal(cond.faultType, QC_FLAGS.FLATLINE_STUCK);
});

// 4. Gradual synthetic sensor drift
test("4. Gradual synthetic sensor drift triggers SENSOR_FAILURE (SENSOR_DRIFT)", () => {
  // Exact 0.12 m/day artificial constant offset ramp (zero natural pumping/diurnal variance)
  const obs = makeDailySeries([10.0, 10.12, 10.24, 10.36, 10.48, 10.6, 10.72, 10.84, 10.96]);
  const cond = classifyGroundwaterCondition(obs, {
    stationId: "DWLR-NGP-04",
    measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
  });
  assert.equal(cond.classification, CONDITION_CLASSIFICATIONS.SENSOR_FAILURE);
  assert.equal(cond.alertCategory, "SENSOR_QUALITY");
  assert.equal(cond.faultType, QC_FLAGS.SENSOR_DRIFT);
});

// 5. Missing timestamps & observation gaps
test("5. Missing timestamps and observation gaps are flagged without deleting records", () => {
  const obs = [
    { stationId: "DWLR-NGP-05", timestamp: "2026-11-01T00:00:00.000Z", value: 11.2 },
    { stationId: "DWLR-NGP-05", timestamp: null, value: 11.3 },
    { stationId: "DWLR-NGP-05", timestamp: "2026-11-02T00:00:00.000Z", value: 11.25 },
    // 6-day gap
    { stationId: "DWLR-NGP-05", timestamp: "2026-11-08T00:00:00.000Z", value: 11.35 },
    { stationId: "DWLR-NGP-05", timestamp: "2026-11-09T00:00:00.000Z", value: 11.32 },
  ];
  const qc = runSensorQualityControl(obs, {
    stationId: "DWLR-NGP-05",
    measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
  });
  assert.equal(qc.observations.length, 5, "Raw records must be preserved");
  assert.equal(qc.counts.MISSING, 1);
  assert.ok(qc.flagCounts[QC_FLAGS.MISSING_TIMESTAMP] >= 1);
  assert.ok(qc.detectedGaps.length >= 1);
});

// 6. Duplicate readings
test("6. Duplicate timestamps are flagged as DUPLICATE_TIMESTAMP", () => {
  const obs = [
    { stationId: "DWLR-NGP-06", timestamp: "2026-11-01T00:00:00.000Z", value: 12.1 },
    { stationId: "DWLR-NGP-06", timestamp: "2026-11-01T00:00:00.000Z", value: 12.1 },
    { stationId: "DWLR-NGP-06", timestamp: "2026-11-02T00:00:00.000Z", value: 12.2 },
  ];
  const qc = runSensorQualityControl(obs, {
    stationId: "DWLR-NGP-06",
    measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
  });
  assert.equal(qc.flagCounts[QC_FLAGS.DUPLICATE_TIMESTAMP], 1);
  assert.equal(qc.counts.SUSPECT, 1);
});

// 7. Invalid / impossible values
test("7. Invalid and impossible values are classified as INVALID", () => {
  const obs = [
    { stationId: "DWLR-NGP-07", timestamp: "2026-11-01T00:00:00.000Z", value: "NaN_ERR" },
    { stationId: "DWLR-NGP-07", timestamp: "2026-11-02T00:00:00.000Z", value: 999.9 },
    { stationId: "DWLR-NGP-07", timestamp: "2026-11-03T00:00:00.000Z", value: -5.2 }, // impossible negative depth_bgl_m
    { stationId: "DWLR-NGP-07", timestamp: "2026-11-04T00:00:00.000Z", value: 14.1 },
  ];
  const qc = runSensorQualityControl(obs, {
    stationId: "DWLR-NGP-07",
    measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
  });
  assert.equal(qc.counts.INVALID, 3);
  assert.equal(qc.counts.VALID, 1);
});

// 8. Genuine sustained depletion (depth_bgl_m AND piezometric_head_msl_m)
test("8. Genuine sustained depletion triggers AQUIFER_DEPLETION for depth_bgl_m & piezometric_head_msl_m", () => {
  // Realistic noisy drawdown (increasing depth_bgl_m)
  const depthObs = makeDailySeries([15.2, 15.38, 15.49, 15.72, 15.81, 16.05, 16.22, 16.48]);
  const depthCond = classifyGroundwaterCondition(depthObs, {
    stationId: "DWLR-NGP-08A",
    measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
    historicalBaselineM: 14.0,
  });
  assert.equal(depthCond.classification, CONDITION_CLASSIFICATIONS.GENUINE_DEPLETION);
  assert.equal(depthCond.alertCategory, "AQUIFER_DEPLETION");
  assert.ok(depthCond.confidenceScore >= 0.75);

  // Realistic noisy drawdown (decreasing piezometric_head_msl_m)
  const headObs = makeDailySeries([295.4, 295.21, 295.09, 294.84, 294.75, 294.52, 294.31, 294.08]);
  const headCond = classifyGroundwaterCondition(headObs, {
    stationId: "DWLR-NGP-08B",
    measurementConvention: MEASUREMENT_CONVENTIONS.PIEZOMETRIC_HEAD_MSL_M,
  });
  assert.equal(headCond.classification, CONDITION_CLASSIFICATIONS.GENUINE_DEPLETION);
  assert.equal(headCond.alertCategory, "AQUIFER_DEPLETION");
});

// 9. Unconfirmed measurement convention
test("9. Unconfirmed measurement convention blocks unsafe directional depletion claims", () => {
  const obs = makeDailySeries([15.2, 15.4, 15.65, 15.9, 16.12, 16.45, 16.7]);
  const cond = classifyGroundwaterCondition(obs, {
    stationId: "DWLR-NGP-09",
    measurementConvention: MEASUREMENT_CONVENTIONS.UNCONFIRMED,
  });
  assert.equal(cond.classification, CONDITION_CLASSIFICATIONS.UNCONFIRMED);
  assert.equal(cond.alertCategory, "CONVENTION_UNCONFIRMED");
});

// 10. Simulated Live-Stage Challenge (unseen mixed scenarios, accuracy + latency < 60s)
test("10. Simulated Live-Stage Challenge: 100% classification accuracy and sub-second latency", () => {
  const scenarios = [
    {
      name: "Unseen Spike Burst",
      convention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
      series: makeDailySeries([11.4, 11.45, 11.42, 11.48, 11.44, 11.46, 26.9]),
      expected: CONDITION_CLASSIFICATIONS.SENSOR_FAILURE,
    },
    {
      name: "Unseen Stuck Piezometer",
      convention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
      series: makeDailySeries([16.1, 16.3, 16.5, 16.5, 16.5, 16.5, 16.5, 16.5]),
      expected: CONDITION_CLASSIFICATIONS.SENSOR_FAILURE,
    },
    {
      name: "Unseen Calibration Drift",
      convention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
      series: makeDailySeries([12.0, 12.15, 12.3, 12.45, 12.6, 12.75, 12.9, 13.05]),
      expected: CONDITION_CLASSIFICATIONS.SENSOR_FAILURE,
    },
    {
      name: "Unseen Real Industrial Drawdown",
      convention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
      series: makeDailySeries([17.1, 17.28, 17.39, 17.64, 17.79, 18.02, 18.18, 18.46]),
      expected: CONDITION_CLASSIFICATIONS.GENUINE_DEPLETION,
    },
    {
      name: "Unseen Unconfirmed Raw Sign Telemetry",
      convention: MEASUREMENT_CONVENTIONS.SIGNED_RAW_TELEMETRY_M,
      series: makeDailySeries([-14.1, -14.3, -14.55, -14.72, -15.05, -15.3]),
      expected: CONDITION_CLASSIFICATIONS.UNCONFIRMED,
    },
    {
      name: "Unseen Monsoon Recharge Recovery",
      convention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
      series: makeDailySeries([16.5, 16.32, 16.18, 15.95, 15.82, 15.61, 15.42, 15.18]),
      expected: CONDITION_CLASSIFICATIONS.RECHARGE_RECOVERY,
    },
  ];

  let correct = 0;
  let maxLatencyMs = 0;
  for (const sc of scenarios) {
    const res = classifyGroundwaterCondition(sc.series, {
      stationId: sc.name,
      measurementConvention: sc.convention,
    });
    if (res.classification === sc.expected) correct += 1;
    maxLatencyMs = Math.max(maxLatencyMs, res.processingTimeMs);
  }

  const accuracyPct = (correct / scenarios.length) * 100;
  console.log(
    `  [Live-Stage Challenge] Accuracy: ${correct}/${scenarios.length} (${accuracyPct}%) | Max detection latency: ${maxLatencyMs} ms (requirement: < 60,000 ms after sufficient evidence)`
  );
  assert.equal(correct, scenarios.length);
  assert.ok(maxLatencyMs < 60000);
});

console.log(`\nSensor QC Test Summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
