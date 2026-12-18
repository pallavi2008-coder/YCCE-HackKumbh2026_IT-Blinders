/**
 * dataValidation.test.js
 *
 * Automated Stage 1 tests covering:
 *  1. Loading groundwater_data.csv / groundwater_data.csv.csv
 *  2. Parsing all 299,164 records
 *  3. Station-wise grouping (91 stations)
 *  4. Timestamp validation (DD-MM-YYYY HH:mm)
 *  5. Missing value detection ("NaN", blank, "-")
 *  6. Duplicate record detection (_id and Station+Timestamp)
 *  7. Unusual measurement / outlier tagging without deletion
 *  8. Preservation of original measurement values & units (no mbgl conversion)
 *  9. Data quality JSON report generation & file output
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  EXPECTED_CSV_COLUMNS,
  MEASUREMENT_COLUMN_NAME,
  buildDataQualityReport,
  loadGroundwaterDataset,
  loadGroundwaterFromString,
  parseAcquisitionTimestamp,
  resolveCsvPath,
  saveStage1ProcessedOutputs,
  validateDataset,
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

await test("Timestamp validator handles valid, off-schedule, and invalid DD-MM-YYYY HH:mm values", () => {
  const valid = parseAcquisitionTimestamp("19-12-2022 00:00");
  assert.ok(valid);
  assert.equal(valid.dateKey, "2022-12-19");
  assert.equal(valid.isSixHourlySlot, true);

  const offSlot = parseAcquisitionTimestamp("28-10-2024 13:45");
  assert.ok(offSlot);
  assert.equal(offSlot.isSixHourlySlot, false);

  assert.equal(parseAcquisitionTimestamp("30-02-2024 06:00"), null);
  assert.equal(parseAcquisitionTimestamp("2024/12/01 00:00"), null);
  assert.equal(parseAcquisitionTimestamp(""), null);
});

await test("Validation flags missing values, duplicate IDs/timestamps, and unusual measurements without deleting or converting", async () => {
  const header = EXPECTED_CSV_COLUMNS.join(",");
  const rows = [
    "1,1,Alpha,Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,01-01-2024 00:00,-12.4",
    "2,2,Alpha,Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,01-01-2024 06:00,NaN",
    "2,3,Alpha,Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,01-01-2024 06:00,0",
    "4,4,Alpha,Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,01-01-2024 12:00,1",
    "5,5,Alpha,Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,01-01-2024 18:00,150.25",
    "6,6,Alpha,Maharashtra GW,27,Maharashtra,484,Nagpur,-,-,-,-,-,-,-,21.1,79.0,300,bad-date,-12.6",
  ];

  const loaded = await loadGroundwaterFromString([header, ...rows].join("\n"));
  assert.equal(loaded.totalRows, 6);
  assert.equal(loaded.stationCount, 1);

  const validated = validateDataset(loaded);
  const st = validated.stations[0];

  // All 6 original rows are preserved (never deleted)
  assert.equal(st.validatedReadings.length, 6);
  assert.equal(st.dataQuality.totalRows, 6);
  assert.equal(st.dataQuality.validCount, 1);
  assert.equal(st.dataQuality.suspectCount, 3);
  assert.equal(st.dataQuality.invalidCount, 2);

  // Check specific flags
  assert.equal(st.dataQuality.flagCounts.NON_NUMERIC_VALUE, 1);
  assert.equal(st.dataQuality.flagCounts.INVALID_TIMESTAMP, 1);
  assert.equal(st.dataQuality.flagCounts.DUPLICATE_RECORD_ID, 1);
  assert.equal(st.dataQuality.flagCounts.DUPLICATE_TIMESTAMP, 1);
  assert.equal(st.dataQuality.flagCounts.EXACT_ZERO, 1);
  assert.equal(st.dataQuality.flagCounts.SENTINEL_ONE, 1);
  assert.equal(st.dataQuality.flagCounts.OUT_OF_PLAUSIBLE_RANGE, 1);

  // Original signed telemetry values and measurement column remain untouched
  const firstValid = st.validatedReadings.find((r) => r._id === "1");
  assert.equal(firstValid[MEASUREMENT_COLUMN_NAME], -12.4);
  assert.equal(firstValid.rawTelemetryMeter, -12.4);
  const spike = st.validatedReadings.find((r) => r._id === "5");
  assert.equal(spike[MEASUREMENT_COLUMN_NAME], 150.25);

  const report = buildDataQualityReport(validated);
  assert.equal(report.measurementConvention, "UNCONFIRMED_TELEMETRY_METER");
  assert.equal(report.summary.totalRows, 6);
});

await test("Real groundwater_data CSV loads all 299,164 rows, groups 91 stations, and writes JSON quality report", async () => {
  const csvPath = resolveCsvPath();
  assert.ok(fs.existsSync(csvPath), `CSV not found at ${csvPath}`);

  const loaded = await loadGroundwaterDataset({ csvPath });
  assert.equal(loaded.totalRows, 299164);
  assert.equal(loaded.malformedRows, 0);
  assert.equal(loaded.stationCount, 91);

  const validated = validateDataset(loaded);
  assert.equal(validated.summary.totalRows, 299164);
  assert.equal(validated.summary.validCount, 293859);
  assert.equal(validated.summary.suspectCount, 5300);
  assert.equal(validated.summary.invalidCount, 5);
  assert.equal(validated.summary.flagTotals.INVALID_TIMESTAMP, 0);
  assert.equal(validated.summary.flagTotals.DUPLICATE_RECORD_ID, 0);
  assert.equal(validated.summary.flagTotals.DUPLICATE_TIMESTAMP, 0);
  assert.equal(validated.summary.coordinateValidStations, 91);

  // Verify original measurements are preserved (not converted to positive mbgl)
  const sampleStation = validated.stations.find((s) => s.station === "Chacher");
  assert.ok(sampleStation);
  const firstValidChacher = sampleStation.validatedReadings.find(
    (r) => r.qualityStatus === "VALID"
  );
  assert.ok(firstValidChacher);
  assert.ok(firstValidChacher.rawTelemetryMeter < 0);
  assert.equal(
    firstValidChacher[MEASUREMENT_COLUMN_NAME],
    firstValidChacher.rawTelemetryMeter
  );

  // Verify JSON quality report writes cleanly to a separate temp output folder
  const tempOut = fs.mkdtempSync(path.join(os.tmpdir(), "jalrakshak-stage1-"));
  try {
    const saved = saveStage1ProcessedOutputs(validated, tempOut);
    assert.ok(fs.existsSync(saved.files.dataQualityReport));
    const parsedReport = JSON.parse(
      fs.readFileSync(saved.files.dataQualityReport, "utf8")
    );
    assert.equal(parsedReport.stationCount, 91);
    assert.equal(parsedReport.summary.totalRows, 299164);
    assert.equal(parsedReport.measurementConvention, "UNCONFIRMED_TELEMETRY_METER");
  } finally {
    fs.rmSync(tempOut, { recursive: true, force: true });
  }
});

if (!process.exitCode) {
  console.log(`\nAll ${passed} Stage 1 dataValidation tests passed!`);
}
