import express from 'express';
import { login, signUp, logout, updateProfile, getAllUsers, checkAuth, changePassword, forgotPassword, resetPassword, updateLastSeenVisibility } from "../controller/authController/authController.js"
import { protectRoute } from '../middlewares/protectRoute.js';


const router = express.Router();


router.get("/get-users", protectRoute, getAllUsers)
router.post("/signup", signUp)
router.post("/login", login)
router.delete("/logout", protectRoute, logout)

router.put("/update-profile", protectRoute, updateProfile)

router.put("/change-password", protectRoute, changePassword)
router.put("/last-seen-visibility", protectRoute, updateLastSeenVisibility)
router.post("/forgot-password", forgotPassword)
router.post("/reset-password", resetPassword)

router.get("/check", protectRoute, checkAuth)

export default router