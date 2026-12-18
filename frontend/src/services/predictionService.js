import { apiClient } from './apiClient';

/**
 * Prediction & Scenario Simulation Adapter
 * ---------------------------------------------------------------------------
 * Connects to the backend Groundwater Forecasting API (historical DWLR + live India-WRIS)
 * while retaining existing deterministic scenario helpers.
 */

export async function fetchLiveForecasts(horizonDays, accessToken) {
  const response = await apiClient.get('/forecasting', {
    params: { horizon: horizonDays },
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return response.data;
}

export async function refreshLiveForecasts(horizonDays, accessToken) {
  const response = await apiClient.post(
    '/forecasting/refresh',
    { horizon: horizonDays },
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  return response.data;
}

export async function proposePreventiveAction(stationId, horizonDays, accessToken) {
  const response = await apiClient.post(
    '/forecasting/propose-action',
    { stationId, horizonDays },
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  return response.data;
}

export function computeForecastSummary(stations, horizonDays = 60) {
  return stations.map((station) => {
    const dailyRate = (station.change30dM / 30) * 0.85 + (station.change90dM / 90) * 0.15;
    const projectedLevelM = Number(Math.max(2.0, station.currentLevelM + dailyRate * horizonDays).toFixed(2));

    let projectedRisk = 'safe';
    if (projectedLevelM >= station.criticalThresholdM) {
      projectedRisk = 'critical';
    } else if (projectedLevelM >= station.moderateThresholdM) {
      projectedRisk = 'moderate';
    }

    const willTransition = projectedRisk !== station.risk;
    const daysToCritical =
      station.currentLevelM >= station.criticalThresholdM
        ? 0
        : dailyRate > 0.002
          ? Math.round((station.criticalThresholdM - station.currentLevelM) / dailyRate)
          : null;

    return {
      stationId: station.id,
      stationName: station.name,
      tehsil: station.tehsil,
      currentLevelM: station.currentLevelM,
      projectedLevelM,
      deltaM: Number((projectedLevelM - station.currentLevelM).toFixed(2)),
      currentRisk: station.risk,
      projectedRisk,
      willTransition,
      daysToCritical,
      confidencePct: Math.max(68, Math.round(station.reliabilityPct - horizonDays * 0.12)),
    };
  });
}

/**
 * Deterministic What-If Crisis Simulator (Signature Feature B)
 * Explicitly exposes assumptions and mathematical drivers.
 */
export function runWhatIfSimulation(station, params) {
  const {
    extractionStressPct = 20, // +0% to +60% pumping increase or -30% conservation
    rechargeDeficitPct = 15, // 0% to 50% recharge shortfall
    inspectionDelayDays = 14, // 0 to 45 days delay before intervention
    horizonDays = 60,
  } = params;

  const baseDailyDecline = Math.max(0.005, station.change30dM / 30);
  const stressMultiplier = 1 + extractionStressPct / 100 + rechargeDeficitPct / 150;
  const delayPenaltyFactor = 1 + (inspectionDelayDays / 90) * 0.35;
  const simulatedDailyRate = baseDailyDecline * stressMultiplier * delayPenaltyFactor;

  const baselineSeries = [];
  const simulatedSeries = [];

  for (let d = 0; d <= horizonDays; d += 5) {
    const baselineVal = Number((station.currentLevelM + baseDailyDecline * d).toFixed(2));
    const simulatedVal = Number((station.currentLevelM + simulatedDailyRate * d).toFixed(2));
    baselineSeries.push({ day: `Day +${d}`, dayNum: d, baseline: baselineVal, simulated: simulatedVal, criticalThreshold: station.criticalThresholdM });
    simulatedSeries.push(simulatedVal);
  }

  const endLevelBaseline = baselineSeries[baselineSeries.length - 1].baseline;
  const endLevelSimulated = baselineSeries[baselineSeries.length - 1].simulated;

  const daysToCriticalBaseline =
    station.currentLevelM >= station.criticalThresholdM
      ? 0
      : Math.round((station.criticalThresholdM - station.currentLevelM) / baseDailyDecline);

  const daysToCriticalSimulated =
    station.currentLevelM >= station.criticalThresholdM
      ? 0
      : Math.round((station.criticalThresholdM - station.currentLevelM) / simulatedDailyRate);

  let projectedRisk = 'safe';
  if (endLevelSimulated >= station.criticalThresholdM) projectedRisk = 'critical';
  else if (endLevelSimulated >= station.moderateThresholdM) projectedRisk = 'moderate';

  return {
    stationId: station.id,
    stationName: station.name,
    horizonDays,
    endLevelBaseline,
    endLevelSimulated,
    additionalDropM: Number((endLevelSimulated - endLevelBaseline).toFixed(2)),
    daysToCriticalBaseline,
    daysToCriticalSimulated,
    projectedRisk,
    chartData: baselineSeries,
    assumptions: [
      `Baseline drawdown anchored to 30-day observed slope (${baseDailyDecline.toFixed(3)} m/day).`,
      `Extraction stress (${extractionStressPct >= 0 ? '+' : ''}${extractionStressPct}%) scales net aquifer depletion linearly.`,
      `Recharge deficit (${rechargeDeficitPct}%) reduces natural lateral replenishment proportionally.`,
      `Inspection delay (${inspectionDelayDays} days) increases unmitigated peak-pumping drift by ${Math.round((delayPenaltyFactor - 1) * 100)}%.`,
    ],
  };
}
