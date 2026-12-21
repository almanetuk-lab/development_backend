import express from "express";
import { validateAccessToken } from "../middleware/verfiytoken.js";
import {
  getPlanStatus,
  getConversationUsageStatus,
} from "../controller/planController.js";

const router = express.Router();

// 🔐 PROTECTED ROUTE
router.get("/me/plan-status",validateAccessToken,getPlanStatus);
router.get(
  "/me/conversation-usage/:participantId",
  validateAccessToken,
  getConversationUsageStatus,
);

export default router;
