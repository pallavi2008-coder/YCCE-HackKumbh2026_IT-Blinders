/**
 * dataPreprocessing.test.js
 *
 * Automated tests for JALRAKSHAK professional data preprocessing:
 *  1. Loading original CSV
 *  2. Parsing all readings
 *  3. ISO 8601 timestamp standardization
 *  4. Standardized station IDs preserving original station names
 *  5. Missing value handling
 *  6. Duplicate record detection
 *  7. Statistical IQR outlier detection without deleting outliers
 *  8. Original measurement value & unit preservation (no unconfirmed mbgl conversion)
 *  9. Separate cleaned dataset & JSON quality report generation
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  EXPECTED_CSV_COLUMNS,
  MEASUREMENT_COLUMN_NAME,
  computeIqrStats,
  loadGroundwaterFromString,
  preprocessLoadedDataset,
  resolveCsvPath,
  runDataPreprocessing,
  standardizeStationId,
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

await test("standardizeStationId builds unique slug IDs while preserving original names", () => {
  const used = new Set();
  assert.equal(standardizeStationId("Ajangaon Bk", used), "NGP-AJANGAON-BK");
  assert.equal(
    standardizeStationId("Dorli (Bhandwalkar)", used),
    "NGP-DORLI-BHANDWALKAR"
  );
  // Collision handling
  assert.equal(standardizeStationId("Ajangaon Bk", used), "NGP-AJANGAON-BK-2");
});

await test("computeIqrStats calculates Q1, median, Q3, IQR, and Tukey fences", () => {
  const stats = computeIqrStats([-10, -11, -12, -13, -14, -15, -16, -80]);
  assert.equal(stats.available, true);
  assert.ok(stats.iqr > 0);
  assert.ok(-80 < stats.lowerFence);
  assert.ok(-12 >= stats.lowerFence && -12 <= stats.upperFence);

  const tiny = computeIqrStats([-10, -11]);
  assert.equal(tiny.available, false);
});

await test("preprocessLoadedDataset standardizes ISO 8601, detects IQR outliers without deletion, and tracks counts", async () => {
  const header = EXPECTED_CSV_COLUMNS.join(",");
  const rows = [
    "1,1,Test Well (Nagpur),Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,01-01-2024 00:00,-10.0",
    "2,2,Test Well (Nagpur),Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,01-01-2024 06:00,-10.2",
    "3,3,Test Well (Nagpur),Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,01-01-2024 12:00,-10.4",
    "4,4,Test Well (Nagpur),Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,01-01-2024 18:00,-10.6",
    "5,5,Test Well (Nagpur),Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,02-01-2024 00:00,-10.8",
    "6,6,Test Well (Nagpur),Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,02-01-2024 06:00,-11.0",
    // Extreme outlier (must be tagged via IQR, NOT deleted)
    "7,7,Test Well (Nagpur),Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,02-01-2024 12:00,-45.0",
    // Missing NaN
    "8,8,Test Well (Nagpur),Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,02-01-2024 18:00,NaN",
    // Duplicate _id and timestamp
    "1,9,Test Well (Nagpur),Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,01-01-2024 00:00,-10.0",
  ];

  const loaded = await loadGroundwaterFromString([header, ...rows].join("\n"));
  const prep = preprocessLoadedDataset(loaded);
  const st = prep.stations[0];

  assert.equal(st.stationId, "NGP-TEST-WELL-NAGPUR");
  assert.equal(st.originalStationName, "Test Well (Nagpur)");
  assert.equal(st.counts.totalRecords, 9);
  assert.equal(st.counts.validRecords, 6);
  assert.equal(st.counts.missingRecords, 1);
  assert.equal(st.counts.duplicateRecords, 1);
  assert.equal(st.counts.iqrOutlierRecords, 1);
  assert.equal(st.counts.unusualMeasurementRecords, 1);

  // Verify ISO 8601 standardization and outlier preservation
  const outlierRec = st.standardizedRecords.find((r) => r._id === "7");
  assert.ok(outlierRec);
  assert.equal(outlierRec.isoTimestamp, "2024-01-02T12:00:00.000Z");
  assert.equal(outlierRec.rawTelemetryMeter, -45.0);
  assert.equal(outlierRec.isIqrOutlier, true);
  assert.equal(outlierRec.includeInCleanAnalytics, false);
  assert.equal(outlierRec.measurementConvention, "UNCONFIRMED_TELEMETRY_METER");
  assert.equal(outlierRec.measurementColumn, MEASUREMENT_COLUMN_NAME);
});

await test("Real groundwater_data CSV runs full preprocessing and saves cleaned outputs + JSON report", async () => {
  const csvPath = resolveCsvPath();
  assert.ok(fs.existsSync(csvPath), `CSV not found at ${csvPath}`);

  const tempOut = fs.mkdtempSync(path.join(os.tmpdir(), "jalrakshak-prep-"));
  try {
    const result = await runDataPreprocessing({
      csvPath,
      outputDir: tempOut,
    });

    assert.equal(result.stationCount, 91);
    assert.equal(result.totals.totalRecords, 299164);
    assert.equal(result.totals.missingRecords, 5);
    assert.equal(result.totals.duplicateRecords, 0);
    assert.equal(result.totals.invalidTimestampRecords, 0);
    assert.ok(result.totals.iqrOutlierRecords > 0);
    assert.ok(result.totals.unusualMeasurementRecords > 0);
    assert.ok(result.totals.validRecords > 270000);
    assert.equal(
      result.totals.validRecords +
        result.totals.missingRecords +
        result.totals.unusualMeasurementRecords,
      result.totals.totalRecords
    );

    // Check unique standardized IDs across all 91 stations
    const uniqueIds = new Set(result.stations.map((s) => s.stationId));
    assert.equal(uniqueIds.size, 91);

    // Check saved JSON quality report and separate cleaned dataset files
    assert.ok(fs.existsSync(result.savedFiles.qualityReport));
    assert.ok(fs.existsSync(result.savedFiles.cleanedDatasetNdjson));
    assert.ok(fs.existsSync(result.savedFiles.cleanedDailyJson));

    const report = JSON.parse(
      fs.readFileSync(result.savedFiles.qualityReport, "utf8")
    );
    assert.equal(report.totals.totalRecords, 299164);
    assert.equal(report.measurementConvention, "UNCONFIRMED_TELEMETRY_METER");
  } finally {
    fs.rmSync(tempOut, { recursive: true, force: true });
  }
});

if (!process.exitCode) {
  console.log(`\nAll ${passed} dataPreprocessing tests passed!`);
}
