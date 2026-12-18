import "dotenv/config";
import mongoose from "mongoose";
import { envConfig, validateEnvironment } from "./config/env.js";
import app from "./app.js";

const startServer = async () => {
  try {
    const envStatus = validateEnvironment();
    if (!envStatus.valid) {
      console.error("Environment validation failed:", envStatus.errors);
      process.exit(1);
    }
    for (const warning of envStatus.warnings) {
      console.warn(`[CONFIG WARNING] ${warning}`);
    }

    if (envConfig.mongodbUri) {
      await mongoose.connect(envConfig.mongodbUri);
      console.log("MongoDB connected successfully!");
    }

    app.listen(envConfig.port, () => {
      console.log(
        `JALRAKSHAK API running at http://localhost:${envConfig.port} (${envConfig.nodeEnv})`
      );
    });
  } catch (error) {
    console.error("Server startup failed:", error.message);
    process.exit(1);
  }
};

startServer();
