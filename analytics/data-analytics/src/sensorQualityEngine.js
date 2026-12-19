/**
 * sensorQualityEngine.js
 *
 * JALRAKSHAK Master Prompt 02 — Phase 2 & Phase 3
 * Sensor Quality Control (QC) & Real Depletion vs. Sensor Failure Discrimination.
 *
 * Non-negotiable scientific principles:
 *  - Preserves every raw observation separately from quality classifications.
 *  - Never assumes measurement direction when convention is unconfirmed or signed raw telemetry.
 *  - A single anomalous reading NEVER triggers a genuine depletion crisis.
 *  - Faulty sensors trigger SENSOR_QUALITY alerts, NOT aquifer depletion alerts.
 */

import { computeLinearRegression, roundTo } from "./groundwaterAnalytics.js";

export const QC_STATUS = {
  VALID: "VALID",
  SUSPECT: "SUSPECT",
  INVALID: "INVALID",
  MISSING: "MISSING",
  UNCONFIRMED: "UNCONFIRMED",
};

export const QC_FLAGS = {
  INVALID_VALUE: "INVALID_VALUE",
  IMPOSSIBLE_VALUE: "IMPOSSIBLE_VALUE",
  MISSING_TIMESTAMP: "MISSING_TIMESTAMP",
  MISSING_VALUE: "MISSING_VALUE",
  DUPLICATE_TIMESTAMP: "DUPLICATE_TIMESTAMP",
  IRREGULAR_INTERVAL: "IRREGULAR_INTERVAL",
  MISSING_OBSERVATION_GAP: "MISSING_OBSERVATION_GAP",
  SUDDEN_SPIKE: "SUDDEN_SPIKE",
  SUDDEN_IMPLAUSIBLE_CHANGE: "SUDDEN_IMPLAUSIBLE_CHANGE",
  FLATLINE_STUCK: "FLATLINE_STUCK",
  SENSOR_DRIFT: "SENSOR_DRIFT",
  UNCONFIRMED_CONVENTION: "UNCONFIRMED_CONVENTION",
  IQR_OUTLIER: "IQR_OUTLIER",
  CADENCE_VIOLATION_6H: "CADENCE_VIOLATION_6H",
  STALE_STATION: "STALE_STATION",
};

export const QC_FLAG_DESCRIPTIONS = {
  INVALID_VALUE: "Non-numeric or unparseable sensor measurement.",
  IMPOSSIBLE_VALUE: "Value outside physically plausible piezometer depth/head range.",
  MISSING_TIMESTAMP: "Observation timestamp is missing or unparseable.",
  MISSING_VALUE: "Water-level value is null or blank.",
  DUPLICATE_TIMESTAMP: "Duplicate reading recorded for the exact same station timestamp.",
  IRREGULAR_INTERVAL: "Sampling interval deviates significantly from baseline station cadence.",
  MISSING_OBSERVATION_GAP: "Extended telemetry gap (> 2.5x expected sampling interval).",
  SUDDEN_SPIKE: "Isolated spike exceeding rolling median/MAD threshold that reverts on next reading.",
  SUDDEN_IMPLAUSIBLE_CHANGE: "Single-step water-level jump exceeding 2.5 m physical rate-of-change limit.",
  FLATLINE_STUCK: "Zero-variance stuck sensor across 5+ consecutive observations.",
  SENSOR_DRIFT: "Synthetic monotonic linear drift (R² >= 0.999, near-zero hydrogeologic noise).",
  UNCONFIRMED_CONVENTION: "Vertical datum (m bgl vs m MSL) unconfirmed; directional depletion gated.",
  IQR_OUTLIER: "Value lies outside 2.5x Interquartile Range (IQR) statistical fence.",
  CADENCE_VIOLATION_6H: "Interval violates expected 6-hour DWLR cadence (4 readings/day).",
  STALE_STATION: "Latest valid reading is older than the 48-hour freshness threshold.",
};

export const MEASUREMENT_CONVENTIONS = {
  DEPTH_BGL_M: "depth_bgl_m",
  PIEZOMETRIC_HEAD_MSL_M: "piezometric_head_msl_m",
  SIGNED_RAW_TELEMETRY_M: "signed_raw_telemetry_m",
  UNCONFIRMED: "unconfirmed_convention",
};

export const CONDITION_CLASSIFICATIONS = {
  GENUINE_DEPLETION: "GENUINE_DEPLETION",
  SENSOR_FAILURE: "SENSOR_FAILURE",
  RECHARGE_RECOVERY: "RECHARGE_RECOVERY",
  NORMAL_STABLE: "NORMAL_STABLE",
  UNCONFIRMED: "UNCONFIRMED",
};

export const DEFAULT_QC_CONFIG = {
  minPlausibleMeter: -100,
  maxPlausibleMeter: 200,
  maxSingleStepDeltaM: 2.5,
  spikeMadMultiplier: 4.5,
  flatlineMinRun: 5,
  flatlineEpsilon: 0.0005,
  driftMinPoints: 6,
  driftMaxNoiseRmse: 0.008,
  driftMinTotalShiftM: 0.45,
  gapMultiplier: 2.5,
  irregularRatioLow: 0.4,
  irregularRatioHigh: 2.0,
  depletionMinPersistencePoints: 4,
  depletionMinTotalShiftM: 0.4,
  depletionMinRatePerDayM: 0.05,
  expectedCadenceHours: 6,
  cadenceToleranceHours: 1.5,
  iqrMultiplier: 2.5,
  staleThresholdHours: 48,
};

function quantile(sorted, q) {
  if (!sorted || sorted.length === 0) return null;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

function median(values) {
  if (!values || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function mad(values, med) {
  if (!values || values.length === 0 || med === null) return 0;
  const deviations = values.map((v) => Math.abs(v - med));
  return median(deviations) || 0;
}

function parseUtcTimestamp(raw) {
  if (!raw) return null;
  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isNaN(ms) ? null : { ms, iso: raw.toISOString() };
  }
  const str = String(raw).trim();
  if (!str) return null;

  // Support DD-MM-YYYY HH:MM
  const dmy = /^(\d{2})-(\d{2})-(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(str);
  if (dmy) {
    const ms = Date.UTC(
      Number(dmy[3]),
      Number(dmy[2]) - 1,
      Number(dmy[1]),
      Number(dmy[4]),
      Number(dmy[5]),
      Number(dmy[6] || 0)
    );
    return Number.isNaN(ms) ? null : { ms, iso: new Date(ms).toISOString() };
  }

  const ms = Date.parse(str);
  if (Number.isNaN(ms)) return null;
  return { ms, iso: new Date(ms).toISOString() };
}

/**
 * Returns +1 if increasing values mean groundwater depletion,
 * -1 if decreasing values mean groundwater depletion,
 * or null if convention is unconfirmed / signed raw telemetry.
 */
export function getDepletionSignForConvention(convention) {
  if (convention === MEASUREMENT_CONVENTIONS.DEPTH_BGL_M) return 1;
  if (convention === MEASUREMENT_CONVENTIONS.PIEZOMETRIC_HEAD_MSL_M) return -1;
  return null;
}

/**
 * Evaluates a station's raw observations for all 8 sensor quality failure modes.
 * Preserves raw values and attaches quality flags without deleting rows.
 */
export function runSensorQualityControl(
  rawObservations = [],
  {
    stationId = "UNKNOWN",
    measurementConvention = MEASUREMENT_CONVENTIONS.UNCONFIRMED,
    expectedIntervalMs = null,
    config = {},
  } = {}
) {
  const startedAt = Date.now();
  const cfg = { ...DEFAULT_QC_CONFIG, ...config };
  const conventionConfirmed = getDepletionSignForConvention(measurementConvention) !== null;

  // Step 1: Parse timestamps, preserve raw values, check invalid/missing/duplicates
  const seenTimestamps = new Set();
  const records = rawObservations.map((obs, index) => {
    const rawTs = obs.timestamp ?? obs.measured_at ?? obs.measuredAt ?? obs.date ?? null;
    const rawVal = obs.value ?? obs.level_m ?? obs.levelM ?? obs.avgMeter ?? null;
    const parsedTs = parseUtcTimestamp(rawTs);
    const flags = [];
    let status = QC_STATUS.VALID;

    if (!parsedTs) {
      flags.push(QC_FLAGS.MISSING_TIMESTAMP);
      status = QC_STATUS.MISSING;
    }

    let numericValue = null;
    if (rawVal === null || rawVal === undefined || String(rawVal).trim() === "") {
      flags.push(QC_FLAGS.MISSING_VALUE);
      status = QC_STATUS.MISSING;
    } else {
      const n = Number(rawVal);
      if (!Number.isFinite(n)) {
        flags.push(QC_FLAGS.INVALID_VALUE);
        status = QC_STATUS.INVALID;
      } else {
        numericValue = n;
        const maxBound =
          measurementConvention === MEASUREMENT_CONVENTIONS.PIEZOMETRIC_HEAD_MSL_M
            ? 1500
            : cfg.maxPlausibleMeter;
        const minBound =
          measurementConvention === MEASUREMENT_CONVENTIONS.DEPTH_BGL_M
            ? 0
            : cfg.minPlausibleMeter;
        const outOfRange = n < minBound || n > maxBound;
        if (outOfRange) {
          flags.push(QC_FLAGS.IMPOSSIBLE_VALUE);
          status = QC_STATUS.INVALID;
        }
      }
    }

    if (parsedTs) {
      if (seenTimestamps.has(parsedTs.iso)) {
        flags.push(QC_FLAGS.DUPLICATE_TIMESTAMP);
        if (status === QC_STATUS.VALID) status = QC_STATUS.SUSPECT;
      } else {
        seenTimestamps.add(parsedTs.iso);
      }
    }

    return {
      index,
      stationId: obs.stationId || obs.station_id || stationId,
      rawTimestamp: rawTs,
      timestampUtc: parsedTs?.iso || null,
      timestampMs: parsedTs?.ms ?? null,
      rawValue: rawVal,
      numericValue,
      dischargeLps:
        obs.dischargeLps !== undefined && obs.dischargeLps !== null && obs.dischargeLps !== ""
          ? Number.isFinite(Number(obs.dischargeLps))
            ? Number(obs.dischargeLps)
            : null
          : obs.discharge_lps !== undefined && obs.discharge_lps !== null && obs.discharge_lps !== ""
            ? Number.isFinite(Number(obs.discharge_lps))
              ? Number(obs.discharge_lps)
              : null
            : null,
      status,
      flags,
    };
  });

  // Sort chronologically for temporal checks (keep non-timestamped records in output too)
  const chronological = records
    .filter((r) => r.timestampMs !== null && !r.flags.includes(QC_FLAGS.DUPLICATE_TIMESTAMP))
    .sort((a, b) => a.timestampMs - b.timestampMs);

  // Step 2: Detect sampling intervals, irregular intervals, and missing observation gaps
  const deltasMs = [];
  for (let i = 1; i < chronological.length; i += 1) {
    const dt = chronological[i].timestampMs - chronological[i - 1].timestampMs;
    if (dt > 0) deltasMs.push(dt);
  }
  const baselineIntervalMs = expectedIntervalMs || median(deltasMs) || 24 * 60 * 60 * 1000;
  const detectedGaps = [];

  for (let i = 1; i < chronological.length; i += 1) {
    const dt = chronological[i].timestampMs - chronological[i - 1].timestampMs;
    if (dt > baselineIntervalMs * cfg.gapMultiplier) {
      chronological[i].flags.push(QC_FLAGS.MISSING_OBSERVATION_GAP);
      detectedGaps.push({
        fromUtc: chronological[i - 1].timestampUtc,
        toUtc: chronological[i].timestampUtc,
        gapHours: roundTo(dt / (3600 * 1000), 2),
        expectedHours: roundTo(baselineIntervalMs / (3600 * 1000), 2),
      });
    } else if (
      dt > 0 &&
      (dt < baselineIntervalMs * cfg.irregularRatioLow ||
        dt > baselineIntervalMs * cfg.irregularRatioHigh)
    ) {
      chronological[i].flags.push(QC_FLAGS.IRREGULAR_INTERVAL);
    }
  }

  // Step 3: Filter numeric candidates for temporal value anomalies (spike, step jump, flatline, drift)
  const numericChrono = chronological.filter(
    (r) => r.numericValue !== null && r.status !== QC_STATUS.INVALID
  );

  // 3a. Sudden spikes (rolling median + MAD) & sudden implausible single-step changes
  for (let i = 0; i < numericChrono.length; i += 1) {
    const curr = numericChrono[i];
    const windowStart = Math.max(0, i - 4);
    const windowEnd = Math.min(numericChrono.length - 1, i + 4);
    const neighbors = [];
    for (let j = windowStart; j <= windowEnd; j += 1) {
      if (j !== i) neighbors.push(numericChrono[j].numericValue);
    }

    if (neighbors.length >= 3) {
      const localMed = median(neighbors);
      const localMad = Math.max(mad(neighbors, localMed), 0.08);
      const robustZ = Math.abs(curr.numericValue - localMed) / (1.4826 * localMad);

      const prev = i > 0 ? numericChrono[i - 1] : null;
      const next = i < numericChrono.length - 1 ? numericChrono[i + 1] : null;
      const jumpFromPrev = prev ? Math.abs(curr.numericValue - prev.numericValue) : 0;
      const revertsToNext =
        prev && next
          ? Math.abs(next.numericValue - prev.numericValue) < jumpFromPrev * 0.45
          : false;

      if (
        (robustZ >= cfg.spikeMadMultiplier && jumpFromPrev >= 1.2) ||
        (jumpFromPrev >= cfg.maxSingleStepDeltaM && revertsToNext)
      ) {
        curr.flags.push(QC_FLAGS.SUDDEN_SPIKE);
        curr.status = QC_STATUS.SUSPECT;
      } else if (jumpFromPrev >= cfg.maxSingleStepDeltaM) {
        curr.flags.push(QC_FLAGS.SUDDEN_IMPLAUSIBLE_CHANGE);
        curr.status = QC_STATUS.SUSPECT;
      }
    }
  }

  // Step 3a-ii: Global IQR outlier check (non-destructive, flags extreme statistical outliers)
  const numericValsSorted = numericChrono.map((r) => r.numericValue).sort((a, b) => a - b);
  let iqrBounds = null;
  if (numericValsSorted.length >= 8) {
    const q1 = quantile(numericValsSorted, 0.25);
    const q3 = quantile(numericValsSorted, 0.75);
    const iqr = q3 - q1;
    if (iqr > 0.05) {
      const lowerFence = q1 - cfg.iqrMultiplier * iqr;
      const upperFence = q3 + cfg.iqrMultiplier * iqr;
      iqrBounds = {
        q1: roundTo(q1, 3),
        q3: roundTo(q3, 3),
        iqr: roundTo(iqr, 3),
        lowerFence: roundTo(lowerFence, 3),
        upperFence: roundTo(upperFence, 3),
      };
      for (const curr of numericChrono) {
        if (curr.numericValue < lowerFence || curr.numericValue > upperFence) {
          if (!curr.flags.includes(QC_FLAGS.IQR_OUTLIER)) {
            curr.flags.push(QC_FLAGS.IQR_OUTLIER);
          }
          if (curr.status === QC_STATUS.VALID && curr.flags.includes(QC_FLAGS.SUDDEN_SPIKE)) {
            curr.status = QC_STATUS.SUSPECT;
          }
        }
      }
    }
  }

  // Step 2b: Six-hour DWLR cadence compliance check (4 readings/day target)
  const targetCadenceMs = (cfg.expectedCadenceHours || 6) * 3600 * 1000;
  const tolMs = (cfg.cadenceToleranceHours || 1.5) * 3600 * 1000;
  let sixHourCompliantSteps = 0;
  let sixHourViolations = 0;
  for (let i = 1; i < chronological.length; i += 1) {
    const dt = chronological[i].timestampMs - chronological[i - 1].timestampMs;
    if (Math.abs(dt - targetCadenceMs) <= tolMs) {
      sixHourCompliantSteps += 1;
    } else if (dt > 0) {
      sixHourViolations += 1;
      if (expectedIntervalMs && Math.abs(expectedIntervalMs - targetCadenceMs) <= 1000) {
        if (!chronological[i].flags.includes(QC_FLAGS.CADENCE_VIOLATION_6H)) {
          chronological[i].flags.push(QC_FLAGS.CADENCE_VIOLATION_6H);
        }
      }
    }
  }
  const totalIntervals = Math.max(0, chronological.length - 1);
  const cadenceSummary = {
    expectedCadenceHours: cfg.expectedCadenceHours,
    expectedReadingsPerDay: roundTo(24 / (cfg.expectedCadenceHours || 6), 1),
    actualMedianIntervalHours: roundTo(baselineIntervalMs / (3600 * 1000), 2),
    totalIntervals,
    sixHourCompliantSteps,
    sixHourViolations,
    sixHourCompliancePct:
      totalIntervals > 0 ? roundTo((sixHourCompliantSteps / totalIntervals) * 100, 1) : null,
  };

  // Step 3b. Flatline / stuck sensor detection
  let runStart = 0;
  for (let i = 1; i <= numericChrono.length; i += 1) {
    const sameAsPrev =
      i < numericChrono.length &&
      Math.abs(numericChrono[i].numericValue - numericChrono[i - 1].numericValue) <=
        cfg.flatlineEpsilon;
    if (!sameAsPrev) {
      const runLen = i - runStart;
      if (runLen >= cfg.flatlineMinRun) {
        for (let k = runStart; k < i; k += 1) {
          numericChrono[k].flags.push(QC_FLAGS.FLATLINE_STUCK);
          if (numericChrono[k].status === QC_STATUS.VALID) {
            numericChrono[k].status = QC_STATUS.SUSPECT;
          }
        }
      }
      runStart = i;
    }
  }

  // 3c. Gradual sensor drift detection
  // Sensor drift signature: near-perfect monotonic synthetic ramp (extremely high R² >= 0.995
  // and ultra-low natural hydrogeologic noise RMSE <= driftMaxNoiseRmse) over >= driftMinPoints
  // with a non-trivial total shift.
  const recentValidForDrift = numericChrono
    .filter((r) => !r.flags.includes(QC_FLAGS.SUDDEN_SPIKE))
    .slice(-Math.max(cfg.driftMinPoints, 10));

  let driftDetected = false;
  let driftMetrics = null;
  if (recentValidForDrift.length >= cfg.driftMinPoints) {
    const t0 = recentValidForDrift[0].timestampMs;
    const pts = recentValidForDrift.map((r) => ({
      x: (r.timestampMs - t0) / (24 * 60 * 60 * 1000),
      y: r.numericValue,
    }));
    const reg = computeLinearRegression(pts);
    const totalShift = Math.abs(
      recentValidForDrift.at(-1).numericValue - recentValidForDrift[0].numericValue
    );

    // Check strict monotonicity of step diffs (zero diurnal/pumping reversals)
    const diffs = [];
    for (let i = 1; i < recentValidForDrift.length; i += 1) {
      diffs.push(recentValidForDrift[i].numericValue - recentValidForDrift[i - 1].numericValue);
    }
    const allSameSign =
      diffs.every((d) => d > 0.001) || diffs.every((d) => d < -0.001);
    const diffMedian = median(diffs.map(Math.abs)) || 0;
    const diffMad = mad(diffs.map(Math.abs), diffMedian);
    const constantStepSignature = diffMedian > 0 && diffMad / diffMedian < 0.05;

    if (
      totalShift >= cfg.driftMinTotalShiftM &&
      reg.rSquared >= 0.999 &&
      reg.rmse <= cfg.driftMaxNoiseRmse &&
      allSameSign &&
      constantStepSignature
    ) {
      driftDetected = true;
      driftMetrics = {
        pointsAnalyzed: recentValidForDrift.length,
        totalShiftM: roundTo(totalShift, 3),
        slopePerDayM: roundTo(reg.slope, 4),
        rSquared: roundTo(reg.rSquared, 4),
        residualRmseM: roundTo(reg.rmse, 5),
      };
      for (const r of recentValidForDrift) {
        r.flags.push(QC_FLAGS.SENSOR_DRIFT);
        if (r.status === QC_STATUS.VALID) {
          r.status = QC_STATUS.SUSPECT;
        }
      }
    }
  }

  // If convention is unconfirmed, mark valid observations with UNCONFIRMED_CONVENTION flag
  // while keeping their raw QC status transparent
  if (!conventionConfirmed) {
    for (const r of records) {
      if (r.status === QC_STATUS.VALID) {
        r.flags.push(QC_FLAGS.UNCONFIRMED_CONVENTION);
        r.status = QC_STATUS.UNCONFIRMED;
      }
    }
  }

  // Aggregate counts
  const counts = {
    total: records.length,
    VALID: 0,
    SUSPECT: 0,
    INVALID: 0,
    MISSING: 0,
    UNCONFIRMED: 0,
  };
  const flagCounts = {};

  for (const r of records) {
    counts[r.status] = (counts[r.status] || 0) + 1;
    r.reasons = r.flags.map((f) => QC_FLAG_DESCRIPTIONS[f] || f);
    for (const f of r.flags) {
      flagCounts[f] = (flagCounts[f] || 0) + 1;
    }
  }

  const usableCount = counts.VALID + counts.UNCONFIRMED;
  const qualityScorePct =
    counts.total > 0 ? roundTo((usableCount / counts.total) * 100, 1) : 0;

  // Stale station detection against latest valid timestamp
  const latestTimestampMs = chronological.length > 0 ? chronological.at(-1).timestampMs : null;
  const stalenessHours =
    latestTimestampMs !== null
      ? roundTo(Math.max(0, (Date.now() - latestTimestampMs) / (3600 * 1000)), 1)
      : null;
  const isStale =
    stalenessHours !== null && stalenessHours > (cfg.staleThresholdHours || 48);
  if (isStale) {
    flagCounts[QC_FLAGS.STALE_STATION] = 1;
  }

  // Separate raw, validated, flagged, and rejected records (never deleting raw data)
  const validatedRecords = records.filter(
    (r) => r.status === QC_STATUS.VALID || r.status === QC_STATUS.UNCONFIRMED
  );
  const flaggedRecords = records.filter((r) => r.status === QC_STATUS.SUSPECT);
  const rejectedRecords = records.filter(
    (r) => r.status === QC_STATUS.INVALID || r.status === QC_STATUS.MISSING
  );

  return {
    stationId,
    measurementConvention,
    conventionConfirmed,
    baselineIntervalHours: roundTo(baselineIntervalMs / (3600 * 1000), 2),
    cadenceSummary,
    iqrBounds,
    staleness: {
      latestTimestampUtc: latestTimestampMs !== null ? new Date(latestTimestampMs).toISOString() : null,
      stalenessHours,
      staleThresholdHours: cfg.staleThresholdHours || 48,
      isStale,
    },
    counts,
    bucketCounts: {
      raw: records.length,
      validated: validatedRecords.length,
      flagged: flaggedRecords.length,
      rejected: rejectedRecords.length,
    },
    flagCounts,
    detectedGaps,
    driftDetected,
    driftMetrics,
    qualityScorePct,
    processingMetadata: {
      processedAtUtc: new Date().toISOString(),
      qcEngineVersion: "2.1.0-smart-qc",
      methodsUsed: [
        "rolling_median_mad",
        "iqr_fence",
        "rate_of_change_step_jump",
        "flatline_variance",
        "monotonic_drift_ols",
        "six_hour_cadence_check",
        "duplicate_and_gap_detection",
        "staleness_check",
      ],
    },
    processingTimeMs: Date.now() - startedAt,
    observations: records,
    buckets: {
      raw: records,
      validated: validatedRecords,
      flagged: flaggedRecords,
      rejected: rejectedRecords,
    },
  };
}

/**
 * Phase 3: Real Depletion vs. Sensor Failure Discrimination Engine.
 *
 * Guarantees:
 * - Single anomalous spike never triggers depletion.
 * - Flatline / drift / invalid burst triggers SENSOR_FAILURE (SENSOR_QUALITY alert).
 * - Unconfirmed measurement convention triggers UNCONFIRMED (never depletion).
 * - Genuine depletion requires sustained VALID readings in the verified depletion direction.
 */
export function classifyGroundwaterCondition(
  rawObservations = [],
  {
    stationId = "UNKNOWN",
    measurementConvention = MEASUREMENT_CONVENTIONS.UNCONFIRMED,
    historicalBaselineM = null,
    expectedIntervalMs = null,
    config = {},
  } = {}
) {
  const startedAt = Date.now();
  const cfg = { ...DEFAULT_QC_CONFIG, ...config };
  const qc = runSensorQualityControl(rawObservations, {
    stationId,
    measurementConvention,
    expectedIntervalMs,
    config: cfg,
  });

  const depletionSign = getDepletionSignForConvention(measurementConvention);

  // 1. Check for dominant sensor faults in the recent window first
  const chrono = qc.observations
    .filter((o) => o.timestampMs !== null && !o.flags.includes(QC_FLAGS.DUPLICATE_TIMESTAMP))
    .sort((a, b) => a.timestampMs - b.timestampMs);

  const recentWindow = chrono.slice(-8);
  const recentFlags = recentWindow.flatMap((o) => o.flags);
  const recentSpikes = recentWindow.filter((o) => o.flags.includes(QC_FLAGS.SUDDEN_SPIKE)).length;
  const recentFlatline = recentWindow.filter((o) => o.flags.includes(QC_FLAGS.FLATLINE_STUCK)).length;
  const recentDrift = recentWindow.filter((o) => o.flags.includes(QC_FLAGS.SENSOR_DRIFT)).length;
  const recentInvalid = recentWindow.filter((o) => o.status === QC_STATUS.INVALID).length;

  const latestObs = chrono.at(-1) || null;
  const latestIsSpike = latestObs?.flags.includes(QC_FLAGS.SUDDEN_SPIKE) || false;

  if (recentFlatline >= cfg.flatlineMinRun) {
    return {
      stationId,
      classification: CONDITION_CLASSIFICATIONS.SENSOR_FAILURE,
      alertCategory: "SENSOR_QUALITY",
      faultType: QC_FLAGS.FLATLINE_STUCK,
      confidenceScore: 0.94,
      measurementConvention,
      explanation: `Sensor flatline detected across ${recentFlatline} recent observations (near-zero variance). Classified as SENSOR_FAILURE — aquifer depletion alert suppressed.`,
      evidence: { recentFlatline, qualityScorePct: qc.qualityScorePct },
      qcSummary: { counts: qc.counts, flagCounts: qc.flagCounts },
      processingTimeMs: Date.now() - startedAt,
    };
  }

  if (qc.driftDetected && recentDrift >= cfg.driftMinPoints) {
    return {
      stationId,
      classification: CONDITION_CLASSIFICATIONS.SENSOR_FAILURE,
      alertCategory: "SENSOR_QUALITY",
      faultType: QC_FLAGS.SENSOR_DRIFT,
      confidenceScore: 0.89,
      measurementConvention,
      explanation: `Synthetic monotonic sensor drift detected (R²=${qc.driftMetrics.rSquared}, RMSE=${qc.driftMetrics.residualRmseM} m across ${qc.driftMetrics.pointsAnalyzed} readings). Classified as SENSOR_FAILURE rather than aquifer depletion.`,
      evidence: { driftMetrics: qc.driftMetrics },
      qcSummary: { counts: qc.counts, flagCounts: qc.flagCounts },
      processingTimeMs: Date.now() - startedAt,
    };
  }

  if (recentInvalid >= 3 || (recentWindow.length > 0 && recentInvalid / recentWindow.length >= 0.5)) {
    return {
      stationId,
      classification: CONDITION_CLASSIFICATIONS.SENSOR_FAILURE,
      alertCategory: "SENSOR_QUALITY",
      faultType: QC_FLAGS.INVALID_VALUE,
      confidenceScore: 0.95,
      measurementConvention,
      explanation: `${recentInvalid} of ${recentWindow.length} recent readings are invalid/impossible values. Classified as SENSOR_FAILURE.`,
      evidence: { recentInvalid, recentWindowSize: recentWindow.length },
      qcSummary: { counts: qc.counts, flagCounts: qc.flagCounts },
      processingTimeMs: Date.now() - startedAt,
    };
  }

  if (latestIsSpike || (recentSpikes >= 1 && recentWindow.filter((o) => o.status === QC_STATUS.VALID).length < cfg.depletionMinPersistencePoints)) {
    return {
      stationId,
      classification: CONDITION_CLASSIFICATIONS.SENSOR_FAILURE,
      alertCategory: "SENSOR_QUALITY",
      faultType: QC_FLAGS.SUDDEN_SPIKE,
      confidenceScore: 0.92,
      measurementConvention,
      explanation: `Sudden isolated telemetry spike detected (${recentSpikes} spike(s) in recent window). A single anomalous reading never triggers a depletion crisis — classified as SENSOR_FAILURE.`,
      evidence: { recentSpikes, latestValue: latestObs?.rawValue },
      qcSummary: { counts: qc.counts, flagCounts: qc.flagCounts },
      processingTimeMs: Date.now() - startedAt,
    };
  }

  // 2. Enforce verified measurement convention before making any directional depletion claim
  if (depletionSign === null) {
    return {
      stationId,
      classification: CONDITION_CLASSIFICATIONS.UNCONFIRMED,
      alertCategory: "CONVENTION_UNCONFIRMED",
      faultType: QC_FLAGS.UNCONFIRMED_CONVENTION,
      confidenceScore: 0.4,
      measurementConvention,
      explanation: `Measurement convention is '${measurementConvention}'. Directional depletion calculations are blocked until the convention (depth_bgl_m or piezometric_head_msl_m) is confirmed.`,
      evidence: { usableReadings: qc.counts.UNCONFIRMED, recentFlags: [...new Set(recentFlags)] },
      qcSummary: { counts: qc.counts, flagCounts: qc.flagCounts },
      processingTimeMs: Date.now() - startedAt,
    };
  }

  // 3. Evaluate sustained VALID observations for genuine depletion or recovery
  const validChrono = chrono.filter(
    (o) => o.status === QC_STATUS.VALID && o.numericValue !== null
  );

  if (validChrono.length < cfg.depletionMinPersistencePoints) {
    return {
      stationId,
      classification: CONDITION_CLASSIFICATIONS.UNCONFIRMED,
      alertCategory: "INSUFFICIENT_EVIDENCE",
      faultType: null,
      confidenceScore: 0.35,
      measurementConvention,
      explanation: `Only ${validChrono.length} valid readings available (minimum ${cfg.depletionMinPersistencePoints} required for persistence verification).`,
      evidence: { validCount: validChrono.length },
      qcSummary: { counts: qc.counts, flagCounts: qc.flagCounts },
      processingTimeMs: Date.now() - startedAt,
    };
  }

  const evalWindow = validChrono.slice(-Math.max(cfg.depletionMinPersistencePoints + 2, 8));
  const t0 = evalWindow[0].timestampMs;
  const regPts = evalWindow.map((r) => ({
    x: (r.timestampMs - t0) / (24 * 60 * 60 * 1000),
    y: r.numericValue,
  }));
  const reg = computeLinearRegression(regPts);
  const totalShiftRaw = evalWindow.at(-1).numericValue - evalWindow[0].numericValue;
  const signedDepletionShift = totalShiftRaw * depletionSign;
  const signedDepletionRatePerDay = reg.slope * depletionSign;

  // Count step persistence in the depletion direction across the last N transitions
  let depletionSteps = 0;
  let recoverySteps = 0;
  const recentTransitions = evalWindow.slice(-Math.max(cfg.depletionMinPersistencePoints, 5));
  for (let i = 1; i < recentTransitions.length; i += 1) {
    const step = (recentTransitions[i].numericValue - recentTransitions[i - 1].numericValue) * depletionSign;
    if (step > 0.01) depletionSteps += 1;
    else if (step < -0.01) recoverySteps += 1;
  }
  const totalTransitions = Math.max(1, recentTransitions.length - 1);
  const persistenceRatio = depletionSteps / totalTransitions;

  const baselineDelta =
    historicalBaselineM !== null && Number.isFinite(Number(historicalBaselineM))
      ? roundTo((evalWindow.at(-1).numericValue - Number(historicalBaselineM)) * depletionSign, 3)
      : null;

  if (
    signedDepletionShift >= cfg.depletionMinTotalShiftM &&
    signedDepletionRatePerDay >= cfg.depletionMinRatePerDayM &&
    persistenceRatio >= 0.65
  ) {
    const confidenceScore = roundTo(
      Math.min(0.97, 0.72 + persistenceRatio * 0.15 + Math.min(0.1, reg.rSquared * 0.1)),
      2
    );
    return {
      stationId,
      classification: CONDITION_CLASSIFICATIONS.GENUINE_DEPLETION,
      alertCategory: "AQUIFER_DEPLETION",
      faultType: null,
      confidenceScore,
      measurementConvention,
      explanation: `Sustained genuine groundwater depletion confirmed over ${evalWindow.length} valid observations (${roundTo(signedDepletionShift, 3)} m shift, ${roundTo(signedDepletionRatePerDay, 3)} m/day rate, ${Math.round(persistenceRatio * 100)}% step persistence under verified '${measurementConvention}' convention).`,
      evidence: {
        validObservationsUsed: evalWindow.length,
        depletionShiftM: roundTo(signedDepletionShift, 3),
        depletionRatePerDayM: roundTo(signedDepletionRatePerDay, 4),
        persistenceRatio: roundTo(persistenceRatio, 2),
        rSquared: roundTo(reg.rSquared, 3),
        residualRmseM: roundTo(reg.rmse, 4),
        baselineDeltaM: baselineDelta,
      },
      qcSummary: { counts: qc.counts, flagCounts: qc.flagCounts },
      processingTimeMs: Date.now() - startedAt,
    };
  }

  if (
    signedDepletionShift <= -cfg.depletionMinTotalShiftM &&
    recoverySteps / totalTransitions >= 0.65
  ) {
    return {
      stationId,
      classification: CONDITION_CLASSIFICATIONS.RECHARGE_RECOVERY,
      alertCategory: "NONE",
      faultType: null,
      confidenceScore: 0.85,
      measurementConvention,
      explanation: `Observed groundwater recharge/recovery across ${evalWindow.length} valid observations (${roundTo(Math.abs(signedDepletionShift), 3)} m improvement under '${measurementConvention}').`,
      evidence: {
        validObservationsUsed: evalWindow.length,
        recoveryShiftM: roundTo(Math.abs(signedDepletionShift), 3),
        ratePerDayM: roundTo(Math.abs(signedDepletionRatePerDay), 4),
      },
      qcSummary: { counts: qc.counts, flagCounts: qc.flagCounts },
      processingTimeMs: Date.now() - startedAt,
    };
  }

  return {
    stationId,
    classification: CONDITION_CLASSIFICATIONS.NORMAL_STABLE,
    alertCategory: "NONE",
    faultType: recentSpikes > 0 ? QC_FLAGS.SUDDEN_SPIKE : null,
    confidenceScore: 0.86,
    measurementConvention,
    explanation: `Valid telemetry within stable range across ${evalWindow.length} observations (${roundTo(signedDepletionShift, 3)} m net shift).${recentSpikes > 0 ? ` (${recentSpikes} isolated spike(s) filtered out by QC.)` : ""}`,
    evidence: {
      validObservationsUsed: evalWindow.length,
      netShiftM: roundTo(signedDepletionShift, 3),
      ratePerDayM: roundTo(signedDepletionRatePerDay, 4),
      filteredSpikes: recentSpikes,
    },
    qcSummary: { counts: qc.counts, flagCounts: qc.flagCounts },
    processingTimeMs: Date.now() - startedAt,
  };
}
