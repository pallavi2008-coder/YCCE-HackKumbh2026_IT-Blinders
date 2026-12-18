import express from "express";
import cors from "cors";
import { checkSupabaseHealth } from "./config/supabase.js";
import analyticsRoutes from "./routes/analyticsRoutes.js";

const app = express();

// Middleware
app.use(cors());
app.use(express.json());

// Health check
app.get("/api/health", async (req, res) => {
  const supabase = await checkSupabaseHealth();
  res.json({
    success: true,
    message: "JALRAKSHAK API is running!",
    supabase,
  });
});

// Analytics + Database integration routes
app.use("/api/analytics", analyticsRoutes);

export default app;