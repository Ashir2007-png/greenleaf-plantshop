import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
  getAddresses,
  addAddress,
} from "../controllers/addressController.js";
import {
  editAddress,
  deleteAddress,
} from "../controllers/addressActionsController.js";
import { setDefaultAddress } from "../controllers/defaultAddressController.js";

const router = express.Router();

router.use(protect);

router.get("/", getAddresses);
router.post("/", addAddress);
router.patch("/:addressId", editAddress);
router.delete("/:addressId", deleteAddress);
router.patch("/:addressId/default", setDefaultAddress);

export default router;