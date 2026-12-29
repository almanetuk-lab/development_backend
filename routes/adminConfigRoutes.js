import express from "express";
import {
  getMemberApproval,
  updateMemberApproval,
  getMyMatchesSettings,
  updateMyMatchesSettings,
  getStripeSettings,
  updateStripeSettings,
} from "../controller/adminConfigController.js";
import { verifyAdminToken } from "../middleware/verifyAdminToken.js";

const router = express.Router();

router.get("/get-member-approval",verifyAdminToken,getMemberApproval);  // New route to get member approval setting
router.put("/update-member-approval",verifyAdminToken,updateMemberApproval); // New route to update member approval setting

router.get("/my-matches-config", verifyAdminToken, getMyMatchesSettings);
router.put("/my-matches-config", verifyAdminToken, updateMyMatchesSettings);

router.get("/stripe-config", verifyAdminToken, getStripeSettings);
router.put("/stripe-config", verifyAdminToken, updateStripeSettings);

export default router;