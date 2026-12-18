# JALRAKSHAK — Data Analytics & Prediction Module (Real Nagpur CSV)

Modular Node.js (ESM) analytics, forecasting, risk assessment, and alert engine built on your **real-world Nagpur district 6-hourly groundwater telemetry CSV** (`299,164` readings across `91` stations, Dec 2022 – Dec 2025).

---

## Important Measurement & Data-Integrity Rules

1. **Original Values Preserved:** All calculations preserve the raw telemetry values in `'Groundwater Level Telemetry 6 Hourly (meter)'`. Values are **never** silently negated (`* -1`) or converted to `mbgl`.
2. **Unconfirmed Sign/Datum Convention Documented:** `98.53%` of numeric rows are negative (rising toward `0` post-monsoon), while `0.68%` (`2,039` rows) are positive and `0.78%` (`2,347` rows) are exact `0`. Because the CSV metadata does not explicitly confirm whether negative means meters below ground level, **no unconfirmed `mbgl` thresholds are applied** (`mbglThresholdsApplied: false`).
3. **Non-Destructive Validation:** Rows with `"NaN"`, `0`, `+1`/`-1` sentinels, positive readings, or extreme spikes (`> 50` or `< -100`) are **flagged** in `dataQuality` and excluded from trend/forecast aggregation by default, while remaining preserved in `rawNumericStats`.
4. **No Fabricated Readings:** Missing days or sparse stations are never backfilled with synthetic values; stations below quality thresholds return `forecastAvailable: false` / `Insufficient Data`.

---

## Folder Structure

```text
data-analytics/
├── package.json
├── README.md
├── data/
│   └── README.md               # CSV resolution order (keeps original CSV untouched)
├── src/
│   ├── dataLoader.js           # Streaming CSV parser for 299k+ rows
│   ├── dataValidation.js       # Non-destructive quality tagging & daily aggregation
│   ├── groundwaterAnalytics.js # Station stats, monthly trends, OLS regression, rates
│   ├── forecasting.js          # Quality-gated, explainable 7-day & 30-day forecasts
│   ├── riskAssessment.js       # Configurable unit-safe risk scoring & distribution
│   ├── alertEngine.js          # Configurable threshold, trend, and sensor-quality alerts
│   ├── dashboardData.js        # Recharts & Leaflet-ready JSON payloads
│   └── index.js                # Public exports, Express handlers & CLI demo
└── test/
    └── analytics.test.js       # Unit & real-CSV integration test suite
```

---

## Backend Integration (Member 2 — Express + MongoDB)

Member 2 can mount all analytics endpoints in `backend/src/app.js` (without copying or modifying any analytics code):

```js
// Example: backend/src/routes/analyticsRoutes.js
import express from "express";
import { createAnalyticsHandlers } from "../../../analytics/data-analytics/src/index.js";

const router = express.Router();
const analytics = createAnalyticsHandlers({
  // Optional: override path or use NAGPUR_CSV_PATH env var
  // csvPath: "C:\\path\\to\\nagpur.csv"
});

router.get("/overview", analytics.getOverview);
router.get("/stations", analytics.getStations);
router.get("/stations/:stationName", analytics.getStationDetail);
router.get("/alerts", analytics.getAlerts);
router.get("/data-quality", analytics.getDataQuality);

export default router;
```

---

## Sample JSON API Responses (Member 1 — React + Recharts)

### 1. `GET /api/analytics/overview`
```json
{
  "success": true,
  "data": {
    "district": "Nagpur",
    "measurementInfo": {
      "unit": "meter (raw telemetry)",
      "convention": "UNCONFIRMED_TELEMETRY_METER",
      "mbglThresholdsApplied": false
    },
    "kpis": {
      "totalStations": 91,
      "activeStations": 91,
      "totalRawReadings": 299164,
      "averageRiskScore": 41.2,
      "totalAlerts": 58
    },
    "charts": {
      "riskDistribution": [
        { "name": "Critical", "count": 4, "percentage": 4.4, "color": "#dc2626" },
        { "name": "High", "count": 14, "percentage": 15.4, "color": "#f97316" }
      ],
      "topRiskStations": [
        {
          "station": "ExampleStation",
          "riskScore": 78.5,
          "riskLevel": "Critical",
          "latestMeter": -32.4,
          "annualizedRateMeterPerYear": -2.35
        }
      ],
      "districtMonthlyTrend": [
        { "month": "2023-01", "averageMeter": -10.82, "reportingStations": 24 }
      ]
    }
  }
}
```

### 2. `GET /api/analytics/stations/:stationName?horizon=30&historyDays=90`
```json
{
  "success": true,
  "data": {
    "stationMeta": { "station": "Chacher", "tehsil": "MOUDA", "rlMsl": 289 },
    "usableStats": { "latestMeter": -3.05, "averageMeter": -4.82, "minMeter": -12.791, "maxMeter": -0.5 },
    "forecast": {
      "forecastAvailable": true,
      "confidence": "Moderate",
      "summary7DayEnd": { "dayOffset": 7, "date": "2026-01-07", "predictedMeter": -3.12 },
      "summary30DayEnd": { "dayOffset": 30, "date": "2026-01-30", "predictedMeter": -3.38 }
    },
    "charts": {
      "dailyAndForecast": [
        { "date": "2025-12-31", "type": "historical", "actualMeter": -3.05, "predictedMeter": -3.05 },
        { "date": "2026-01-01", "type": "forecast", "actualMeter": null, "predictedMeter": -3.06, "confidenceRange": [-4.1, -2.02] }
      ]
    }
  }
}
```

---

## Running Tests & Demo

```bash
node test/analytics.test.js
node src/index.js --demo
```
