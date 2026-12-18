/**
 * analytics.test.js
 *
 * Unit and real-CSV integration tests for JALRAKSHAK Data Analytics & Prediction.
 * Uses Node.js built-in assert/strict (no external test runner required).
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import {
  EXPECTED_CSV_COLUMNS,
  MEASUREMENT_COLUMN_NAME,
  analyzeLoadedDataset,
  buildOverviewDashboardPayload,
  buildStationDashboardPayload,
  computeLinearRegression,
  createAnalyticsHandlers,
  forecastStation,
  loadGroundwaterFromString,
  parseAcquisitionTimestamp,
  runNagpurAnalyticsPipeline,
  runStage1Validation,
  saveStage1ProcessedOutputs,
  validateDataset,
  validateStationData,
} from "../src/index.js";

const REAL_CSV_PATH =
  "C:\\Users\\tejas\\Downloads\\5b0a8a48-83cf-4ffd-8cf2-5e299e51dc60.csv";

let passed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (error) {
    console.error(`FAIL: ${name}`);
    console.error(error);
    process.exitCode = 1;
  }
}

await test("parseAcquisitionTimestamp validates DD-MM-YYYY HH:MM strictly", () => {
  const valid = parseAcquisitionTimestamp("02-06-2023 12:00");
  assert.ok(valid);
  assert.equal(valid.dateKey, "2023-06-02");
  assert.equal(valid.isSixHourlySlot, true);

  const offSlot = parseAcquisitionTimestamp("28-10-2024 13:45");
  assert.ok(offSlot);
  assert.equal(offSlot.isSixHourlySlot, false);

  assert.equal(parseAcquisitionTimestamp("31-02-2023 12:00"), null);
  assert.equal(parseAcquisitionTimestamp("bad-timestamp"), null);
});

await test("computeLinearRegression computes exact slope and R-squared", () => {
  const reg = computeLinearRegression([
    { x: 0, y: -10 },
    { x: 1, y: -12 },
    { x: 2, y: -14 },
  ]);
  assert.equal(Math.round(reg.slope * 1000) / 1000, -2);
  assert.equal(Math.round(reg.intercept * 1000) / 1000, -10);
  assert.equal(Math.round(reg.rSquared * 1000) / 1000, 1);
});

await test("dataValidation preserves raw values while flagging NaN, zero, +1/-1, and spikes", async () => {
  const header = EXPECTED_CSV_COLUMNS.join(",");
  const rows = [
    "1,1,TestSt,Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,01-01-2024 00:00,-10.5",
    "2,2,TestSt,Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,01-01-2024 06:00,NaN",
    "3,3,TestSt,Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,01-01-2024 12:00,0",
    "4,4,TestSt,Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,01-01-2024 18:00,1",
    "5,5,TestSt,Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,02-01-2024 00:00,250.5",
    "6,6,TestSt,Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,02-01-2024 06:00,-10.7",
  ];
  const loaded = await loadGroundwaterFromString([header, ...rows].join("\n"));
  const validated = validateStationData(loaded.stations[0]);

  assert.equal(validated.dataQuality.totalRows, 6);
  assert.equal(validated.dataQuality.validCount, 2);
  assert.equal(validated.dataQuality.invalidCount, 1);
  assert.equal(validated.dataQuality.suspectCount, 3);
  assert.equal(validated.dataQuality.flagCounts.NON_NUMERIC_VALUE, 1);
  assert.equal(validated.dataQuality.flagCounts.EXACT_ZERO, 1);
  assert.equal(validated.dataQuality.flagCounts.SENTINEL_ONE, 1);
  assert.equal(validated.dataQuality.flagCounts.OUT_OF_PLAUSIBLE_RANGE, 1);

  // Confirm raw value was never negated or deleted
  const spikeRow = validated.validatedReadings.find((r) => r._id === "5");
  assert.equal(spikeRow.rawTelemetryMeter, 250.5);
  assert.equal(spikeRow.usableForAnalytics, false);

  // Sparse station should fail forecasting quality gate instead of fabricating data
  const result = analyzeLoadedDataset(loaded);
  const forecast = forecastStation(result.stationBundles[0].analytics);
  assert.equal(forecast.forecastAvailable, false);
  assert.equal(forecast.forecast30Day.length, 0);
});

await test("dataValidation flags duplicate IDs, bad coordinates, and preserves original column", async () => {
  const header = EXPECTED_CSV_COLUMNS.join(",");
  const rows = [
    "101,1,StA,Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,01-01-2024 00:00,-9.5",
    "101,2,StA,Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,999,79.0,300,01-01-2024 06:00,-9.6",
  ];
  const loaded = await loadGroundwaterFromString([header, ...rows].join("\n"));
  assert.equal(loaded.stations[0].readings[0][MEASUREMENT_COLUMN_NAME], -9.5);

  const validated = validateDataset(loaded);
  assert.equal(validated.summary.flagTotals.DUPLICATE_RECORD_ID, 1);
  assert.equal(validated.summary.flagTotals.INVALID_COORDINATES, 1);
  assert.equal(validated.summary.coordinateIssueStations, 1);
});

await test("Real Nagpur CSV integration: 299,164 rows, 91 stations, quality & dashboard outputs", async () => {
  if (!fs.existsSync(REAL_CSV_PATH)) {
    console.log("SKIPPED real CSV test (file not accessible in current sandbox).");
    return;
  }

  const pipeline = await runNagpurAnalyticsPipeline({ csvPath: REAL_CSV_PATH });

  assert.equal(pipeline.districtAnalytics.summary.totalRows, 299164);
  assert.equal(pipeline.districtAnalytics.stationCount, 91);
  assert.equal(pipeline.districtRisk.mbglThresholdsApplied, false);

  // Check Hingana (Ba) 5 NaN rows preserved and flagged
  const hingana = pipeline.bundleByStation.get("hingana (ba)");
  assert.ok(hingana);
  assert.equal(hingana.analytics.dataQuality.flagCounts.NON_NUMERIC_VALUE, 5);

  // Check Dudhala_2 preserves 273.796 in rawNumericStats while flagging OUT_OF_PLAUSIBLE_RANGE
  const dudhala = pipeline.bundleByStation.get("dudhala_2");
  assert.ok(dudhala);
  assert.equal(dudhala.analytics.rawNumericStats.maxMeter, 273.796);
  assert.ok(dudhala.analytics.dataQuality.flagCounts.OUT_OF_PLAUSIBLE_RANGE >= 2);
  assert.ok(dudhala.analytics.usableStats.maxMeter <= 0);

  // Check Chacher has valid 7-day and 30-day forecasts
  const chacher = pipeline.bundleByStation.get("chacher");
  assert.ok(chacher);
  assert.equal(chacher.forecast.forecastAvailable, true);
  assert.equal(chacher.forecast.forecast7Day.length, 7);
  assert.equal(chacher.forecast.forecast30Day.length, 30);

  // Check Recharts-ready payloads
  const overview = buildOverviewDashboardPayload(pipeline);
  assert.equal(overview.kpis.totalStations, 91);
  assert.equal(overview.kpis.totalRawReadings, 299164);
  assert.ok(overview.charts.districtMonthlyTrend.length >= 30);
  assert.equal(overview.charts.mapMarkers.length, 91);

  const stationPayload = buildStationDashboardPayload(chacher, {
    historyDays: 60,
    horizon: 30,
  });
  assert.equal(stationPayload.charts.dailyAndForecast.length, 90);
});

await test("createAnalyticsHandlers serves mock Express requests cleanly", async () => {
  if (!fs.existsSync(REAL_CSV_PATH)) {
    return;
  }

  const handlers = createAnalyticsHandlers({ csvPath: REAL_CSV_PATH });
  const createMockRes = () => {
    const res = { statusCode: 200, body: null };
    res.status = (code) => {
      res.statusCode = code;
      return res;
    };
    res.json = (payload) => {
      res.body = payload;
      return res;
    };
    return res;
  };

  const overviewRes = createMockRes();
  await handlers.getOverview({ query: { topN: "10" } }, overviewRes);
  assert.equal(overviewRes.statusCode, 200);
  assert.equal(overviewRes.body.success, true);
  assert.equal(overviewRes.body.data.charts.topRiskStations.length, 10);

  const stationRes = createMockRes();
  await handlers.getStationDetail(
    { params: { stationName: "Chacher" }, query: { horizon: "7" } },
    stationRes
  );
  assert.equal(stationRes.statusCode, 200);
  assert.equal(stationRes.body.success, true);
  assert.equal(stationRes.body.data.stationMeta.station, "Chacher");

  const missingRes = createMockRes();
  await handlers.getStationDetail(
    { params: { stationName: "NO_SUCH_STATION" }, query: {} },
    missingRes
  );
  assert.equal(missingRes.statusCode, 404);
  assert.equal(missingRes.body.success, false);
});

if (!process.exitCode) {
  console.log(`\nAll ${passed} tests passed!`);
}
