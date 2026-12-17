import { Router, json } from "express";
import {
  forgotPassword,
  getAuthRoles,
  getCurrentUser,
  googleAuth,
  loginAccount,
  registerAccount,
  resetPassword,
} from "../controllers/auth.controller";

const router = Router();

// Welcome / Role Selection / Auth Capabilities
router.get("/roles", getAuthRoles);

// Account Registration (supports up to 10 MB National ID photo encoded as base64)
router.post("/register", json({ limit: "15mb" }), registerAccount);

// Email + Password Login
router.post("/login", json(), loginAccount);

// Google Sign-In & Sign-Up (supports up to 10 MB National ID photo when completing signup)
router.post("/google", json({ limit: "15mb" }), googleAuth);

// Current Authenticated Session
router.get("/me", getCurrentUser);

// Forgot & Reset Password
router.post("/forgot-password", json(), forgotPassword);
router.post("/reset-password", json(), resetPassword);

export default router;
