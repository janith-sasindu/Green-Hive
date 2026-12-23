import { Router, json } from "express";
import {
  forgotPassword,
  getAuthRoles,
  getCurrentUser,
  googleAuth,
  loginAccount,
  registerAccount,
  resetPassword,
  sendRegistrationOtp,
  verifyRegistrationOtp,
} from "../controllers/auth.controller";

const router = Router();

// Welcome / Role Selection / Auth Capabilities
router.get("/roles", getAuthRoles);

// Email Verification OTP (Registration)
router.post("/send-otp", json(), sendRegistrationOtp);
router.post("/verify-otp", json(), verifyRegistrationOtp);

// Account Registration
router.post("/register", json(), registerAccount);

// Email + Password Login
router.post("/login", json(), loginAccount);

// Google Sign-In & Sign-Up
router.post("/google", json(), googleAuth);

// Current Authenticated Session
router.get("/me", getCurrentUser);

// Forgot & Reset Password
router.post("/forgot-password", json(), forgotPassword);
router.post("/reset-password", json(), resetPassword);

export default router;
