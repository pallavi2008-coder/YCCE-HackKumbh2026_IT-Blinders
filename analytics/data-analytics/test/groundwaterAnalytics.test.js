/**
 * groundwaterAnalytics.test.js
 *
 * Automated tests for station-wise historical groundwater analysis:
 *   1. getAllStations()
 *   2. getStationReadings(stationId)
 *   3. calculateAverage(readings)
 *   4. calculateMinimum(readings)
 *   5. calculateMaximum(readings)
 *   6. calculateLatestReading(readings)
 *   7. calculateHistoricalStatistics(stationId)
 *   8. analyzeAllStations()
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  analyzeAllStations,
  calculateAverage,
  calculateHistoricalStatistics,
  calculateLatestReading,
  calculateMaximum,
  calculateMinimum,
  getAllStations,
  getStationReadings,
  saveHistoricalAnalyticsReport,
} from "../src/index.js";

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

await test("Stat helpers compute exact average, min, max, and latest without fabricating empty values", () => {
  assert.equal(calculateAverage([]), null);
  assert.equal(calculateMinimum([]), null);
  assert.equal(calculateMaximum([]), null);
  assert.equal(calculateLatestReading([]), null);

  const sampleReadings = [
    {
      date: "2024-01-01",
      timestampMs: Date.parse("2024-01-01T00:00:00.000Z"),
      avgMeter: -10.5,
      minMeter: -11.0,
      maxMeter: -10.0,
      readingCount: 4,
    },
    {
      date: "2024-01-03",
      timestampMs: Date.parse("2024-01-03T00:00:00.000Z"),
      avgMeter: -12.5,
      minMeter: -13.2,
      maxMeter: -12.1,
      readingCount: 4,
    },
    {
      date: "2024-01-02",
      timestampMs: Date.parse("2024-01-02T00:00:00.000Z"),
      avgMeter: -11.5,
      minMeter: -12.0,
      maxMeter: -11.2,
      readingCount: 4,
    },
  ];

  assert.equal(calculateAverage(sampleReadings), -11.5);
  assert.equal(calculateMinimum(sampleReadings), -13.2);
  assert.equal(calculateMaximum(sampleReadings), -10);

  const latest = calculateLatestReading(sampleReadings);
  assert.ok(latest);
  assert.equal(latest.date, "2024-01-03");
  assert.equal(latest.valueMeter, -12.5);
  assert.equal(latest.unit, "meter");
  assert.equal(latest.measurementConvention, "UNCONFIRMED_TELEMETRY_METER");
});

await test("getAllStations and getStationReadings load all 91 cleaned Nagpur stations", () => {
  const stations = getAllStations();
  assert.equal(stations.length, 91);

  const chacherById = getStationReadings("NGP-CHACHER");
  const chacherByName = getStationReadings("Chacher");
  assert.ok(chacherById);
  assert.ok(chacherByName);
  assert.equal(chacherById.stationId, "NGP-CHACHER");
  assert.equal(chacherById.originalStationName, "Chacher");
  assert.equal(chacherById.dailyObservationCount, chacherByName.dailyObservationCount);
  assert.equal(chacherById.measurementUnit, "meter");
  assert.equal(chacherById.measurementConvention, "UNCONFIRMED_TELEMETRY_METER");

  assert.equal(getStationReadings("NON_EXISTENT_STATION"), null);
});

await test("calculateHistoricalStatistics computes date-wise, monthly stats, and linear trend", () => {
  const stats = calculateHistoricalStatistics("NGP-AJANGAON-BK");
  assert.ok(stats);
  assert.equal(stats.stationId, "NGP-AJANGAON-BK");
  assert.equal(stats.originalStationName, "Ajangaon Bk");
  assert.equal(stats.dataSufficiency.hasSufficientHistoricalData, true);
  assert.ok(stats.dateWiseStats.length > 500);
  assert.ok(stats.monthlyStats.length >= 24);
  assert.ok(stats.statistics.averageMeter < 0);
  assert.ok(stats.statistics.minimumMeter <= stats.statistics.averageMeter);
  assert.ok(stats.statistics.maximumMeter >= stats.statistics.averageMeter);
  assert.ok(stats.statistics.latestReading.date);

  assert.equal(calculateHistoricalStatistics("UNKNOWN_ID"), null);
});

await test("analyzeAllStations identifies insufficient-history stations and saves JSON reports", () => {
  const report = analyzeAllStations();
  assert.equal(report.totalStations, 91);
  assert.equal(
    report.sufficientDataStationsCount + report.insufficientDataStationsCount,
    91
  );
  // 4 stations in the Nagpur dataset have < 365 observed days (Isapur Kh, Khandala (Kh), Ridhora_1, Kohala)
  assert.equal(report.insufficientDataStationsCount, 4);
  assert.equal(report.measurementUnit, "meter");
  assert.equal(report.measurementConvention, "UNCONFIRMED_TELEMETRY_METER");

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "jalrakshak-hist-"));
  try {
    const saved = saveHistoricalAnalyticsReport({ outputDir: tempDir });
    assert.ok(fs.existsSync(saved.files.historicalSummary));
    assert.ok(fs.existsSync(saved.files.historicalFullAnalysis));
    const parsedSummary = JSON.parse(
      fs.readFileSync(saved.files.historicalSummary, "utf8")
    );
    assert.equal(parsedSummary.totalStations, 91);
    assert.equal(parsedSummary.insufficientDataStationsCount, 4);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

if (!process.exitCode) {
  console.log(`\nAll ${passed} groundwaterAnalytics tests passed!`);
}
