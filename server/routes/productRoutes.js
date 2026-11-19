import express from "express";
import {
  getPublicProducts,
  getPublicProductDetails,
} from "../controllers/productController.js";

const router = express.Router();

router.get("/", getPublicProducts);
router.get("/:id", getPublicProductDetails);

export default router;
