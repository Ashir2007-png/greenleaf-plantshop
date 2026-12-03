import express from "express";
import {
  getPublicProducts,
  getPublicProductDetails,
} from "../controllers/productController.js";
import { streamCatalogEvents } from "../utils/catalogEvents.js";

const router = express.Router();

router.get("/", getPublicProducts);
router.get("/events", streamCatalogEvents);
router.get("/:id", getPublicProductDetails);

export default router;
