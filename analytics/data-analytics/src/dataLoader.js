/**
 * dataLoader.js
 *
 * Stage 1 — CSV Loading & Station-Wise Grouping
 * Streams and parses the original Nagpur groundwater telemetry CSV dataset
 * (~299,164 rows across 91 stations) without modifying the source file,
 * fabricating missing readings, or converting measurement units.
 */

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(CURRENT_DIR, "../data");
const DEFAULT_DOWNLOADS_CSV =
  "C:\\Users\\tejas\\Downloads\\5b0a8a48-83cf-4ffd-8cf2-5e299e51dc60.csv";

export const MEASUREMENT_COLUMN_NAME =
  "Groundwater Level Telemetry 6 Hourly (meter)";

export const EXPECTED_CSV_COLUMNS = [
  "_id",
  "SlNo",
  "Station",
  "Agency",
  "State LGD Code",
  "State",
  "District LGD Code",
  "District",
  "Tehsil",
  "River",
  "Basin",
  "Tributary",
  "Subtributary",
  "SubSubtributary",
  "Local River",
  "Latitude",
  "Longitude",
  "RL_MSL",
  "Data Acquisition Time",
  MEASUREMENT_COLUMN_NAME,
];

/**
 * Parses a single RFC-4180 CSV line while handling quoted fields and escaped quotes.
 * @param {string} line
 * @returns {string[]}
 */
export function parseCsvLine(line) {
  const fields = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      fields.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

/**
 * Resolves the CSV file path in priority order without copying or modifying it.
 * @param {string} [customPath]
 * @returns {string}
 */
export function resolveCsvPath(customPath) {
  if (customPath && fs.existsSync(customPath)) {
    return path.resolve(customPath);
  }

  if (process.env.NAGPUR_CSV_PATH && fs.existsSync(process.env.NAGPUR_CSV_PATH)) {
    return path.resolve(process.env.NAGPUR_CSV_PATH);
  }

  if (fs.existsSync(DATA_DIR)) {
    for (const preferred of ["groundwater_data.csv", "groundwater_data.csv.csv"]) {
      const candidate = path.join(DATA_DIR, preferred);
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
    const csvInDataDir = fs
      .readdirSync(DATA_DIR)
      .find((fileName) => fileName.toLowerCase().endsWith(".csv"));
    if (csvInDataDir) {
      return path.join(DATA_DIR, csvInDataDir);
    }
  }

  if (fs.existsSync(DEFAULT_DOWNLOADS_CSV)) {
    return DEFAULT_DOWNLOADS_CSV;
  }

  throw new Error(
    `Nagpur groundwater CSV not found. Checked customPath (${customPath || "none"}), NAGPUR_CSV_PATH env, ${DATA_DIR}, and ${DEFAULT_DOWNLOADS_CSV}.`
  );
}

/**
 * Maps a raw CSV row array using header indices, preserving all original columns and values.
 * @param {string[]} cols
 * @param {Map<string, number>} headerIndex
 * @returns {object}
 */
function mapRowToRecord(cols, headerIndex) {
  const get = (colName) => {
    const idx = headerIndex.get(colName);
    return idx !== undefined && cols[idx] !== undefined ? cols[idx].trim() : "";
  };

  const latStr = get("Latitude");
  const lngStr = get("Longitude");
  const rlMslStr = get("RL_MSL");
  const latNum = latStr === "" ? Number.NaN : Number(latStr);
  const lngNum = lngStr === "" ? Number.NaN : Number(lngStr);
  const rlMslNum = rlMslStr === "" ? Number.NaN : Number(rlMslStr);

  const rawTelemetryStr = get(MEASUREMENT_COLUMN_NAME);
  const parsedTelemetry =
    rawTelemetryStr === "" ? Number.NaN : Number(rawTelemetryStr);

  return {
    _id: get("_id"),
    slNo: get("SlNo"),
    station: get("Station"),
    agency: get("Agency"),
    stateLgdCode: get("State LGD Code"),
    state: get("State"),
    districtLgdCode: get("District LGD Code"),
    district: get("District"),
    tehsil: get("Tehsil"),
    river: get("River"),
    basin: get("Basin"),
    tributary: get("Tributary"),
    subtributary: get("Subtributary"),
    subSubtributary: get("SubSubtributary"),
    localRiver: get("Local River"),
    rawLatitude: latStr,
    rawLongitude: lngStr,
    latitude: Number.isFinite(latNum) ? latNum : null,
    longitude: Number.isFinite(lngNum) ? lngNum : null,
    rlMsl: Number.isFinite(rlMslNum) ? rlMslNum : null,
    rawTimestamp: get("Data Acquisition Time"),
    rawTelemetryStr,
    // Preserve exact original measurement column name and value (never converted to mbgl)
    [MEASUREMENT_COLUMN_NAME]: Number.isFinite(parsedTelemetry)
      ? parsedTelemetry
      : rawTelemetryStr,
    rawTelemetryMeter: Number.isFinite(parsedTelemetry) ? parsedTelemetry : null,
  };
}

/**
 * Core async line consumer shared by file streaming and in-memory CSV string loading.
 * Groups readings station-wise while keeping all source metadata intact.
 *
 * @param {AsyncIterable<string> | Iterable<string>} lines
 * @param {object} [options]
 * @returns {Promise<object>}
 */
export async function parseGroundwaterLines(lines, options = {}) {
  const stationFilter = options.station
    ? String(options.station).trim().toLowerCase()
    : null;
  const maxRows =
    Number.isFinite(options.maxRows) && options.maxRows > 0
      ? options.maxRows
      : Infinity;

  let headers = null;
  let headerIndex = null;
  let totalRows = 0;
  let malformedRows = 0;

  const stationsMap = new Map();

  for await (const rawLine of lines) {
    if (!rawLine || !rawLine.trim()) continue;

    const cols = parseCsvLine(rawLine);
    if (!headers) {
      headers = cols.map((h) => h.trim());
      headerIndex = new Map(headers.map((h, i) => [h, i]));
      continue;
    }

    if (totalRows >= maxRows) break;
    totalRows += 1;

    if (cols.length !== headers.length) {
      malformedRows += 1;
      continue;
    }

    const record = mapRowToRecord(cols, headerIndex);
    const stationKey = record.station || "__MISSING_STATION__";

    if (stationFilter && stationKey.toLowerCase() !== stationFilter) {
      continue;
    }

    if (!stationsMap.has(stationKey)) {
      stationsMap.set(stationKey, {
        station: record.station,
        agency: record.agency,
        state: record.state,
        stateLgdCode: record.stateLgdCode,
        district: record.district,
        districtLgdCode: record.districtLgdCode,
        tehsil: record.tehsil,
        river: record.river,
        basin: record.basin,
        tributary: record.tributary,
        subtributary: record.subtributary,
        subSubtributary: record.subSubtributary,
        localRiver: record.localRiver,
        latitude: record.latitude,
        longitude: record.longitude,
        rlMsl: record.rlMsl,
        readings: [],
      });
    }

    stationsMap.get(stationKey).readings.push(record);
  }

  return {
    headers: headers || [],
    totalRows,
    malformedRows,
    stationCount: stationsMap.size,
    stations: [...stationsMap.values()],
  };
}

/**
 * Streams and loads the Nagpur groundwater CSV file from disk.
 *
 * @param {object} [options]
 * @param {string} [options.csvPath] - Optional override path to the CSV file
 * @param {string} [options.station] - Optional single station name filter
 * @param {number} [options.maxRows] - Optional row limit for quick debugging
 * @returns {Promise<object>}
 */
export async function loadGroundwaterDataset(options = {}) {
  const csvPath = resolveCsvPath(options.csvPath);
  const fileStats = fs.statSync(csvPath);
  const stream = fs.createReadStream(csvPath, { encoding: "utf8" });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

  const parsed = await parseGroundwaterLines(rl, options);
  return {
    sourceFile: csvPath,
    sourceFileSizeBytes: fileStats.size,
    loadedAt: new Date().toISOString(),
    measurementColumn: MEASUREMENT_COLUMN_NAME,
    measurementConvention: "UNCONFIRMED_TELEMETRY_METER",
    ...parsed,
  };
}

/**
 * Parses an in-memory CSV string (useful for unit tests without duplicating parser logic).
 * @param {string} csvText
 * @param {object} [options]
 * @returns {Promise<object>}
 */
export async function loadGroundwaterFromString(csvText, options = {}) {
  const lines = String(csvText || "").split(/\r?\n/);
  const parsed = await parseGroundwaterLines(lines, options);
  return {
    sourceFile: "in-memory-csv",
    sourceFileSizeBytes: Buffer.byteLength(String(csvText || ""), "utf8"),
    loadedAt: new Date().toISOString(),
    measurementColumn: MEASUREMENT_COLUMN_NAME,
    measurementConvention: "UNCONFIRMED_TELEMETRY_METER",
    ...parsed,
  };
}
