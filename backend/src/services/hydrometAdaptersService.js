import { DATA_PROVENANCE_TYPES } from "../config/rbac.js";
import { fetchMeteorologicalContext } from "./meteorologicalService.js";

/**
 * Modular Hydrometeorological & Geospatial Data Integration Registry.
 *
 * Strictly distinguishes:
 *  - CONNECTED_LIVE: verified external API actively returning observations (Open-Meteo)
 *  - ADAPTER_READY_PENDING_CREDENTIALS: modular integration adapter + sample schema ready;
 *    never fabricates placeholder observations as verified external data.
 */

export const HYDROMET_ADAPTERS = [
  {
    id: "open_meteo_live",
    name: "Open-Meteo Meteorological & FAO ET0 API",
    category: "Rainfall, Temperature & Reference Evapotranspiration",
    status: "CONNECTED_LIVE",
    dataSourceType: DATA_PROVENANCE_TYPES.LIVE_EXTERNAL,
    requiresCredentials: false,
    envVars: [],
    endpoint: "https://api.open-meteo.com/v1/forecast",
    sampleSchema: {
      date: "YYYY-MM-DD",
      rainfallMm: "number (mm/day)",
      temperatureC: "number (°C mean 2m)",
      et0Mm: "number (FAO-56 mm/day)",
    },
    notes: "Active verified source supplying daily rainfall, 2m mean temperature, and FAO ET0 for Nagpur stations.",
  },
  {
    id: "imd_rainfall",
    name: "IMD (India Meteorological Department) Rainfall Adapter",
    category: "Rainfall (Station & 0.25° Gridded)",
    status: process.env.IMD_API_KEY ? "CONFIGURED" : "ADAPTER_READY_PENDING_CREDENTIALS",
    dataSourceType: DATA_PROVENANCE_TYPES.UNAVAILABLE,
    requiresCredentials: true,
    envVars: ["IMD_API_URL", "IMD_API_KEY"],
    endpoint: process.env.IMD_API_URL || "https://mausam.imd.gov.in/api (requires agency credential)",
    sampleSchema: {
      stationCode: "string (e.g. IMD-42867-NAGPUR)",
      observedDateUtc: "ISO-8601 date",
      dailyRainfallMm: "number (mm)",
      normalRainfallMm: "number (mm)",
      departurePct: "number (%)",
      provenance: "IMD_VERIFIED",
    },
    notes: "Modular adapter ready for IMD API or gridded NetCDF/CSV ingestion. Does not fabricate IMD readings when unconfigured.",
  },
  {
    id: "trmm_gpm_rainfall",
    name: "TRMM / GPM IMERG Satellite Rainfall Adapter",
    category: "Satellite Precipitation",
    status: process.env.NASA_EARTHDATA_TOKEN ? "CONFIGURED" : "ADAPTER_READY_PENDING_CREDENTIALS",
    dataSourceType: DATA_PROVENANCE_TYPES.UNAVAILABLE,
    requiresCredentials: true,
    envVars: ["NASA_EARTHDATA_TOKEN", "GPM_IMERG_ENDPOINT"],
    endpoint: "NASA GES DISC GPM_3IMERGDF (requires Earthdata Bearer Token)",
    sampleSchema: {
      gridLat: "number (0.1° grid)",
      gridLng: "number (0.1° grid)",
      dateUtc: "YYYY-MM-DD",
      precipitationCalMm: "number (mm/day)",
      qualityIndex: "number (0-1)",
    },
    notes: "Supports TRMM 3B42 / GPM IMERG Daily Final Run precipitation ingestion once NASA Earthdata token is configured.",
  },
  {
    id: "era5_temperature",
    name: "Copernicus ERA5 Reanalysis Temperature Adapter",
    category: "Reanalysis Temperature & Soil Moisture",
    status: process.env.CDS_API_KEY ? "CONFIGURED" : "ADAPTER_READY_PENDING_CREDENTIALS",
    dataSourceType: DATA_PROVENANCE_TYPES.UNAVAILABLE,
    requiresCredentials: true,
    envVars: ["CDS_API_URL", "CDS_API_KEY"],
    endpoint: "https://cds.climate.copernicus.eu/api (requires CDS API Key)",
    sampleSchema: {
      dateUtc: "YYYY-MM-DD",
      latitude: "number",
      longitude: "number",
      t2mMeanC: "number (°C)",
      t2mMaxC: "number (°C)",
      volumetricSoilWaterL1: "number (m³/m³)",
    },
    notes: "Modular adapter for Copernicus Climate Data Store ERA5-Land daily aggregates. Falls back transparently to Open-Meteo 2m temperature.",
  },
  {
    id: "modis_evapotranspiration",
    name: "MODIS MOD16A2 Evapotranspiration Adapter",
    category: "Satellite Evapotranspiration (8-day Composite)",
    status: process.env.NASA_EARTHDATA_TOKEN ? "CONFIGURED" : "ADAPTER_READY_PENDING_CREDENTIALS",
    dataSourceType: DATA_PROVENANCE_TYPES.UNAVAILABLE,
    requiresCredentials: true,
    envVars: ["NASA_EARTHDATA_TOKEN", "MODIS_APPEEARS_ENDPOINT"],
    endpoint: "NASA AppEEARS / LP DAAC MOD16A2 v061 (requires Earthdata credential)",
    sampleSchema: {
      compositeStartDate: "YYYY-MM-DD",
      latitude: "number",
      longitude: "number",
      et8DayMm: "number (mm / 8 days)",
      pet8DayMm: "number (mm / 8 days)",
      qcBitmask: "integer",
    },
    notes: "Modular adapter for 500m MODIS ET/PET composites. Open-Meteo FAO ET0 is used as the live reference ET source until configured.",
  },
  {
    id: "nbss_soil_landuse",
    name: "NBSS&LUP Soil & Land-Use Geospatial Adapter",
    category: "Hydrogeological Soil Texture & LULC",
    status: process.env.NBSS_DATASET_PATH ? "CONFIGURED" : "ADAPTER_READY_PENDING_CREDENTIALS",
    dataSourceType: DATA_PROVENANCE_TYPES.UNAVAILABLE,
    requiresCredentials: false,
    envVars: ["NBSS_DATASET_PATH"],
    endpoint: "Local GeoJSON/Shapefile or NBSS&LUP Nagpur WFS Layer",
    sampleSchema: {
      tehsil: "string",
      soilSeries: "string (e.g. Vertisols / Inceptisols)",
      infiltrationRateMmHr: "number",
      specificYieldSy: "number (dimensionless, e.g. 0.02-0.05 for Deccan Basalt)",
      lulcClass: "string (Cropland | Urban | Forest | Wasteland)",
    },
    notes: "Provides schema for NBSS&LUP soil permeability and specific yield parameters required before claiming volumetric recharge.",
  },
  {
    id: "irrigation_extraction_demand",
    name: "GEC-2015 Irrigation & Groundwater Extraction Records",
    category: "Extraction & Resource Assessment",
    status: "USER_VERIFIED_INPUT_ADAPTER",
    dataSourceType: DATA_PROVENANCE_TYPES.UPLOADED_DATASET,
    requiresCredentials: false,
    envVars: [],
    endpoint: "POST /api/analytics/extraction-assessments",
    sampleSchema: {
      tehsil: "string",
      assessmentYear: "string (e.g. 2024-25)",
      annualExtractableResourceHam: "number (HAM — Hectare-Metres)",
      annualGroundwaterExtractionHam: "number (HAM)",
      irrigationExtractionHam: "number (HAM, optional)",
      domesticIndustrialExtractionHam: "number (HAM, optional)",
      sourceReference: "string (e.g. CGWB/GSDA Dynamic Ground Water Resources Report)",
    },
    notes: "Accepts verified CGWB/GSDA GEC-2015 annual extractable resource and extraction records. Never fabricates extraction stage percentages.",
  },
];

export async function getHydrometAdaptersSummary({ latitude, longitude } = {}) {
  const liveMeteo = await fetchMeteorologicalContext({
    latitude,
    longitude,
    pastDays: 14,
    forecastDays: 3,
  });

  return {
    checkedAt: new Date().toISOString(),
    liveMeteorologicalActive: liveMeteo.available,
    liveSource: liveMeteo.provenance,
    liveSummary: liveMeteo.summary,
    adapters: HYDROMET_ADAPTERS.map((a) => ({
      ...a,
      liveConnected: a.id === "open_meteo_live" ? liveMeteo.available : a.status === "CONFIGURED",
    })),
  };
}
