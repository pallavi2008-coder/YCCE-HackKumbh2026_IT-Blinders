import { Router } from "express";
import {
  getAnalyticsOverview,
  getAnalyticsStationDetail,
  getAnalyticsStations,
  syncAnalyticsToSupabase,
} from "../services/analyticsDatabaseService.js";
import { syncLiveIndiaWrisToSupabase } from "../services/indiaWrisService.js";

const router = Router();

router.get("/overview", async (req, res) => {
  try {
    const topN = Number(req.query?.topN) || 15;
    const result = await getAnalyticsOverview(topN);
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to compute analytics overview.",
      error: error.message,
    });
  }
});

router.get("/stations", async (req, res) => {
  try {
    const { riskLevel, search } = req.query || {};
    const result = await getAnalyticsStations({ riskLevel, search });
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch analyzed stations.",
      error: error.message,
    });
  }
});

router.get("/stations/:stationName", async (req, res) => {
  try {
    const detail = await getAnalyticsStationDetail(req.params.stationName);
    if (!detail) {
      return res.status(404).json({
        success: false,
        message: `Station '${req.params.stationName}' not found.`,
      });
    }
    return res.json({ success: true, ...detail });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to fetch station analytics.",
      error: error.message,
    });
  }
});

router.post("/sync", async (_req, res) => {
  try {
    const result = await syncAnalyticsToSupabase();
    res.json({
      success: true,
      message: "Analytics stations synced to Supabase.",
      ...result,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message,
    });
  }
});

router.post("/sync-live", async (req, res) => {
  try {
    const days = Number(req.body?.days || req.query?.days) || 45;
    const result = await syncLiveIndiaWrisToSupabase({ days });
    res.json({
      success: true,
      message: "Live India-WRIS readings synced to Supabase.",
      ...result,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});

export default router;
