import { useCallback, useEffect, useRef, useState } from "react";
import Modal from "../common/Modal.jsx";
import useDebouncedSearch from "../../hooks/useDebouncedSearch.js";
import { ADMIN_PRODUCTS_API, CATEGORIES_API } from "../../config/api.js";
import { DEFAULT_PRODUCT_IMAGE } from "../../config/cloudinaryAssets.js";
import {
  computeCropPlacement,
  getMaxCropOffset,
  PRODUCT_CROP_OUTPUT_SIZE,
  PRODUCT_CROP_PREVIEW_SIZE,
  PRODUCT_MAX_IMAGE_BYTES,
  validateDecodedImageDimensions,
  validateSelectedProductFile,
} from "../../utils/productCrop.js";

const ADMIN_PRODUCTS_PAGE_SIZE = 8;

function formatAdminPrice(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return "0";
  return num.toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function getPaginationItems(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const items = [1];
  const left = Math.max(2, currentPage - 1);
  const right = Math.min(totalPages - 1, currentPage + 1);
  if (left > 2) items.push("ellipsis-left");
  for (let p = left; p <= right; p += 1) {
    items.push(p);
  }
  if (right < totalPages - 1) items.push("ellipsis-right");
  items.push(totalPages);
  return items;
}

export default function AdminProducts({ token, refreshKey = 0 }) {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [total, setTotal] = useState(0);
  const [allProductsCount, setAllProductsCount] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [activeSearch, setActiveSearch] = useState("");
  const { value: search, update: setSearch, cancel: cancelSearch } = useDebouncedSearch((nextSearch) => {
    if (nextSearch === activeSearch) return;
    setActiveSearch(nextSearch);
    setPage(1);
  });
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef(null);

  const [productModal, setProductModal] = useState(null);
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [formData, setFormData] = useState({
    name: "",
    description: "",
    category: "",
    price: "",
    discountPrice: "",
    costPrice: "",
    stock: "",
    images: [],
    highlights: [],
    isPublished: true,
  });

  const [highlightInput, setHighlightInput] = useState("");
  const [stagedCrops, setStagedCrops] = useState([]);
  const [activeCropId, setActiveCropId] = useState(null);
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffset, setCropOffset] = useState({ x: 0, y: 0 });
  const [cropError, setCropError] = useState("");
  const [preparingImages, setPreparingImages] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [stockTarget, setStockTarget] = useState(null);
  const [stockValue, setStockValue] = useState("");
  const [stockBusy, setStockBusy] = useState(false);
  const [stockError, setStockError] = useState("");
  const [busyProductId, setBusyProductId] = useState(null);

  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const multiFileInputRef = useRef(null);
  const dragPanRef = useRef(null);
  const imageDecodeRef = useRef(null);
  const [uploadProgress, setUploadProgress] = useState("");
  const [urlImageInput, setUrlImageInput] = useState("");

  const activeCropItem = stagedCrops.find((item) => item.id === activeCropId) || null;
  const imageControlsBusy = formBusy || uploadingImage || preparingImages;

  useEffect(() => () => {
    imageDecodeRef.current = null;
  }, []);

  const fetchProducts = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setLoading(true);
    setError("");
    try {
      const queryParams = new URLSearchParams({
        page: String(page),
        limit: String(ADMIN_PRODUCTS_PAGE_SIZE),
        q: activeSearch.trim(),
        category: categoryFilter,
        status: statusFilter,
      });

      const response = await fetch(`${ADMIN_PRODUCTS_API}?${queryParams.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });

      const data = await response.json().catch(() => ({}));
      if (requestId !== requestIdRef.current) return;
      if (!response.ok) {
        throw new Error(data.message || "Could not load products");
      }

      setProducts(data.products || []);
      setTotal(data.total || 0);
      setAllProductsCount(data.allProductsCount ?? data.total ?? 0);
      setTotalPages(data.totalPages || 1);
    } catch (err) {
      if (err?.name === "AbortError" || requestId !== requestIdRef.current) return;
      setError(err.message || "Network error. Please try again.");
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [token, page, activeSearch, categoryFilter, statusFilter]);

  useEffect(() => {
    let active = true;
    async function syncCategories() {
      try {
        const res = await fetch(CATEGORIES_API);
        if (!active) return;
        if (res.ok) {
          const data = await res.json();
          if (active) setCategories(data.categories || []);
        }
      } catch {
        if (active) setCategories([]);
      }
    }
    syncCategories();
    return () => {
      active = false;
    };
  }, [refreshKey]);

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    async function syncProducts() {
      try {
        const queryParams = new URLSearchParams({
          page: String(page),
          limit: String(ADMIN_PRODUCTS_PAGE_SIZE),
          q: activeSearch.trim(),
          category: categoryFilter,
          status: statusFilter,
        });

        const response = await fetch(`${ADMIN_PRODUCTS_API}?${queryParams.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });

        const data = await response.json().catch(() => ({}));
        if (requestId !== requestIdRef.current) return;
        if (!response.ok) {
          throw new Error(data.message || "Could not load products");
        }

        setError("");
        setProducts(data.products || []);
        setTotal(data.total || 0);
        setAllProductsCount(data.allProductsCount ?? data.total ?? 0);
        setTotalPages(data.totalPages || 1);
      } catch (err) {
        if (err?.name === "AbortError" || requestId !== requestIdRef.current) return;
        setError(err.message || "Network error. Please try again.");
      } finally {
        if (requestId === requestIdRef.current) setLoading(false);
      }
    }

    syncProducts();
    return () => {
      requestIdRef.current += 1;
      controller.abort();
    };
  }, [token, page, activeSearch, categoryFilter, statusFilter, refreshKey]);

  function handleSearchSubmit(e) {
    e.preventDefault();
    cancelSearch();
    const trimmed = search.trim();
    setPage(1);
    if (page === 1 && trimmed === activeSearch) {
      fetchProducts();
    } else {
      setActiveSearch(trimmed);
    }
  }

  function handleClearSearch() {
    setSearch("");
    setActiveSearch("");
    setPage(1);
  }

  function openCreateModal() {
    setFormData({
      name: "",
      description: "",
      category: categories[0]?._id || "",
      price: "",
      discountPrice: "",
      costPrice: "",
      stock: "10",
      images: [],
      highlights: ["Air Purifying", "Easy Care"],
      isPublished: true,
    });
    setFormError("");
    setUrlImageInput("");
    setUploadProgress("");
    setStagedCrops([]);
    setActiveCropId(null);
    setCropError("");
    setProductModal({ mode: "create" });
  }

  function openEditModal(prod) {
    setFormData({
      name: prod.name || "",
      description: prod.description || "",
      category: prod.category?._id || prod.category || categories[0]?._id || "",
      price: prod.price !== undefined ? String(prod.price) : "",
      discountPrice: prod.discountPrice !== undefined ? String(prod.discountPrice) : "",
      costPrice: prod.costPrice == null ? "" : String(prod.costPrice),
      stock: prod.stock !== undefined ? String(prod.stock) : "0",
      images: prod.images || [],
      highlights: prod.highlights || [],
      isPublished: prod.isPublished !== false,
    });
    setFormError("");
    setUrlImageInput("");
    setUploadProgress("");
    setStagedCrops([]);
    setActiveCropId(null);
    setCropError("");
    setProductModal({
      mode: "edit",
      id: prod._id,
      initialStock: prod.stock !== undefined ? Number(prod.stock) : 0,
      version: prod.__v,
    });
  }

  function closeProductModal() {
    if (formBusy || uploadingImage || activeCropItem) return;
    imageDecodeRef.current = null;
    setPreparingImages(false);
    setProductModal(null);
  }

  function handleAddHighlight() {
    const clean = highlightInput.trim();
    if (clean && !formData.highlights.includes(clean)) {
      setFormData({
        ...formData,
        highlights: [...formData.highlights, clean],
      });
      setHighlightInput("");
    }
  }

  function handleRemoveHighlight(index) {
    setFormData({
      ...formData,
      highlights: formData.highlights.filter((_, i) => i !== index),
    });
  }

  function readAndDecodeImageFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const dimCheck = validateDecodedImageDimensions(img.width, img.height, file.name);
          if (!dimCheck.valid) {
            reject(new Error(dimCheck.message));
            return;
          }
          resolve({
            id: `crop-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
            name: file.name || "product-image.jpg",
            mime: String(file.type || "image/jpeg").toLowerCase(),
            size: file.size,
            src: reader.result,
            img,
            naturalWidth: img.width,
            naturalHeight: img.height,
            zoom: 1,
            offset: { x: 0, y: 0 },
            croppedDataUrl: "",
            status: "pending",
            error: "",
          });
        };
        img.onerror = () => reject(new Error(`Could not decode "${file.name || "image"}"`));
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error(`Could not read "${file.name || "image"}"`));
      reader.readAsDataURL(file);
    });
  }

  async function handleSelectFilesForCropping(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length || !productModal || imageControlsBusy || imageDecodeRef.current || activeCropItem) return;

    if (formData.images.length + stagedCrops.length + files.length > 12) {
      setFormError("Maximum 12 product images allowed in total");
      return;
    }

    for (const file of files) {
      const fileCheck = validateSelectedProductFile(file);
      if (!fileCheck.valid) {
        setFormError(fileCheck.message);
        return;
      }
    }

    setFormError("");
    setCropError("");
    setPreparingImages(true);
    const request = Symbol("image selection");
    imageDecodeRef.current = request;

    try {
      const decoded = await Promise.all(files.map(readAndDecodeImageFile));
      if (imageDecodeRef.current !== request) return;
      setStagedCrops((prev) => [...prev, ...decoded]);
      setActiveCropId(decoded[0].id);
      setCropZoom(decoded[0].zoom);
      setCropOffset(decoded[0].offset);
    } catch (err) {
      if (imageDecodeRef.current === request) {
        setFormError(err.message || "Selected image failed validation");
      }
    } finally {
      if (imageDecodeRef.current === request) {
        imageDecodeRef.current = null;
        setPreparingImages(false);
      }
    }
  }

  function handleOpenRecrop(item) {
    setCropError("");
    setActiveCropId(item.id);
    setCropZoom(item.zoom ?? 1);
    setCropOffset(item.offset ?? { x: 0, y: 0 });
  }

  function handleCancelCropModal() {
    if (uploadingImage || !activeCropItem) {
      setActiveCropId(null);
      return;
    }
    const closingItem = activeCropItem;
    const remainingPending = stagedCrops.filter(
      (entry) => entry.id !== closingItem.id && entry.status === "pending"
    );
    if (closingItem.status === "pending") {
      setStagedCrops((prev) => prev.filter((entry) => entry.id !== closingItem.id));
    }
    if (remainingPending.length > 0 && closingItem.status === "pending") {
      const next = remainingPending[0];
      setActiveCropId(next.id);
      setCropZoom(next.zoom ?? 1);
      setCropOffset(next.offset ?? { x: 0, y: 0 });
    } else {
      setActiveCropId(null);
    }
    setCropError("");
  }

  function handleCanvasPointerDown(e) {
    dragPanRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: cropOffset.x,
      origY: cropOffset.y,
    };
  }

  function handleCanvasPointerMove(e) {
    if (!dragPanRef.current || !activeCropItem) return;
    const { maxX, maxY } = getMaxCropOffset({
      imgWidth: activeCropItem.naturalWidth || activeCropItem.img?.width,
      imgHeight: activeCropItem.naturalHeight || activeCropItem.img?.height,
      zoom: cropZoom,
      previewSize: PRODUCT_CROP_PREVIEW_SIZE,
    });
    const dx = Math.round(e.clientX - dragPanRef.current.startX);
    const dy = Math.round(e.clientY - dragPanRef.current.startY);
    setCropOffset({
      x: Math.max(-maxX, Math.min(maxX, dragPanRef.current.origX + dx)),
      y: Math.max(-maxY, Math.min(maxY, dragPanRef.current.origY + dy)),
    });
  }

  function handleCanvasPointerUp() {
    dragPanRef.current = null;
  }

  useEffect(() => {
    if (!activeCropItem || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const size = PRODUCT_CROP_PREVIEW_SIZE;
    canvas.width = size;
    canvas.height = size;

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);

    const img = activeCropItem.img;
    const { drawX, drawY, drawW, drawH } = computeCropPlacement({
      imgWidth: img.width,
      imgHeight: img.height,
      targetSize: size,
      zoom: cropZoom,
      offsetX: cropOffset.x,
      offsetY: cropOffset.y,
      previewSize: size,
    });

    ctx.drawImage(img, drawX, drawY, drawW, drawH);
  }, [activeCropItem, cropZoom, cropOffset]);

  function handleConfirmCropStep() {
    if (!activeCropItem) return;
    setCropError("");

    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = PRODUCT_CROP_OUTPUT_SIZE;
    exportCanvas.height = PRODUCT_CROP_OUTPUT_SIZE;
    const ctx = exportCanvas.getContext("2d");
    if (!ctx) {
      setCropError("Browser canvas context is unavailable");
      return;
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, PRODUCT_CROP_OUTPUT_SIZE, PRODUCT_CROP_OUTPUT_SIZE);

    const img = activeCropItem.img;
    const { drawX, drawY, drawW, drawH } = computeCropPlacement({
      imgWidth: img.width,
      imgHeight: img.height,
      targetSize: PRODUCT_CROP_OUTPUT_SIZE,
      zoom: cropZoom,
      offsetX: cropOffset.x,
      offsetY: cropOffset.y,
      previewSize: PRODUCT_CROP_PREVIEW_SIZE,
    });
    ctx.drawImage(img, drawX, drawY, drawW, drawH);

    const outputMime = activeCropItem.mime === "image/png" ? "image/png" : "image/jpeg";
    const croppedDataUrl =
      outputMime === "image/png"
        ? exportCanvas.toDataURL("image/png")
        : exportCanvas.toDataURL("image/jpeg", 0.9);

    if (!croppedDataUrl || croppedDataUrl.length > PRODUCT_MAX_IMAGE_BYTES * 1.4) {
      setCropError("Cropped image exceeds maximum upload size (10 MB)");
      return;
    }

    let nextPending = null;
    const nextList = stagedCrops.map((entry) => {
      if (entry.id === activeCropItem.id) {
        return {
          ...entry,
          zoom: cropZoom,
          offset: { ...cropOffset },
          croppedDataUrl,
          status: "confirmed",
          error: "",
        };
      }
      if (!nextPending && entry.status === "pending") {
        nextPending = entry;
      }
      return entry;
    });

    setStagedCrops(nextList);
    if (nextPending) {
      setActiveCropId(nextPending.id);
      setCropZoom(nextPending.zoom ?? 1);
      setCropOffset(nextPending.offset ?? { x: 0, y: 0 });
    } else {
      setActiveCropId(null);
    }
  }

  function handleRemoveStagedCrop(cropId) {
    setStagedCrops((prev) => prev.filter((item) => item.id !== cropId));
  }

  async function uploadConfirmedStagedCrops() {
    const readyItems = stagedCrops.filter((item) => item.croppedDataUrl && (item.status === "confirmed" || item.status === "error"));
    if (!readyItems.length) return { uploadedUrls: [], failed: false };

    setUploadingImage(true);
    setFormError("");
    const uploadedUrls = [];

    try {
      for (let i = 0; i < readyItems.length; i += 1) {
        const target = readyItems[i];
        setUploadProgress(`Uploading cropped image ${i + 1} of ${readyItems.length}...`);

        const response = await fetch(`${ADMIN_PRODUCTS_API}/upload-image`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            image: target.croppedDataUrl,
            cropped: true,
            minWidth: PRODUCT_CROP_OUTPUT_SIZE >= 200 ? 200 : 1,
            minHeight: PRODUCT_CROP_OUTPUT_SIZE >= 200 ? 200 : 1,
            requireSquare: true,
          }),
        });

        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.url) {
          const message = data.message || `Failed to upload cropped "${target.name}"`;
          setStagedCrops((prev) =>
            prev.map((entry) =>
              entry.id === target.id
                ? { ...entry, status: "error", error: message }
                : uploadedUrls.some((u) => u.id === entry.id)
                  ? null
                  : entry
            ).filter(Boolean)
          );
          if (uploadedUrls.length) {
            setFormData((prev) => ({
              ...prev,
              images: [...prev.images, ...uploadedUrls.map((u) => u.url)],
            }));
          }
          setFormError(message);
          return { uploadedUrls: uploadedUrls.map((u) => u.url), failed: true };
        }

        uploadedUrls.push({ id: target.id, url: data.url });
      }

      const uploadedIds = new Set(uploadedUrls.map((u) => u.id));
      const newUrls = uploadedUrls.map((u) => u.url);
      setStagedCrops((prev) => prev.filter((entry) => !uploadedIds.has(entry.id)));
      setFormData((prev) => ({
        ...prev,
        images: [...prev.images, ...newUrls],
      }));
      return { uploadedUrls: newUrls, failed: false };
    } catch (err) {
      if (uploadedUrls.length) {
        const uploadedIds = new Set(uploadedUrls.map((u) => u.id));
        setStagedCrops((prev) => prev.filter((entry) => !uploadedIds.has(entry.id)));
        setFormData((prev) => ({
          ...prev,
          images: [...prev.images, ...uploadedUrls.map((u) => u.url)],
        }));
      }
      setFormError(err.message || "Could not upload cropped images");
      return { uploadedUrls: uploadedUrls.map((u) => u.url), failed: true };
    } finally {
      setUploadingImage(false);
      setUploadProgress("");
    }
  }

  function handleRemoveImage(index) {
    setFormData((prev) => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== index),
    }));
  }

  async function handleAddUrlImage() {
    if (imageControlsBusy || imageDecodeRef.current) return;
    const trimmed = urlImageInput.trim();
    if (!trimmed) return;
    if (!/^https?:\/\/[^\s]+$/i.test(trimmed)) {
      setFormError("Please enter a valid image URL");
      return;
    }
    if (formData.images.length + stagedCrops.length >= 12) {
      setFormError("Maximum 12 product images allowed");
      return;
    }

    if (/^https:\/\/res\.cloudinary\.com\//i.test(trimmed)) {
      setFormData((prev) => ({
        ...prev,
        images: [...prev.images, trimmed],
      }));
      setUrlImageInput("");
      setFormError("");
      return;
    }

    setUploadingImage(true);
    setUploadProgress("Uploading image URL to Cloudinary...");
    setFormError("");
    try {
      const response = await fetch(`${ADMIN_PRODUCTS_API}/upload-image`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ image: trimmed }),
      });

      const data = await response.json().catch(() => ({}));
      const uploadedUrl = data.url || (Array.isArray(data.urls) ? data.urls[0] : null);
      if (!response.ok || !uploadedUrl) {
        throw new Error(data.message || "Could not upload image URL to Cloudinary");
      }

      setFormData((prev) => ({
        ...prev,
        images: [...prev.images, uploadedUrl],
      }));
      setUrlImageInput("");
    } catch (err) {
      setFormError(err.message || "Could not upload image URL to Cloudinary");
    } finally {
      setUploadingImage(false);
      setUploadProgress("");
    }
  }

  function handleMakeCover(index) {
    if (index === 0) return;
    setFormData((prev) => {
      const list = [...prev.images];
      const [item] = list.splice(index, 1);
      return { ...prev, images: [item, ...list] };
    });
  }

  async function handleSaveProduct(e) {
    e.preventDefault();
    if (imageControlsBusy || imageDecodeRef.current) return;
    setFormError("");

    if (!formData.name.trim() || formData.name.trim().length < 2) {
      setFormError("Product title must be at least 2 characters long");
      return;
    }

    if (formData.description.trim().length < 5) {
      setFormError("Product description must be at least 5 characters long");
      return;
    }

    if (!formData.category) {
      setFormError("Please select a valid botanical category");
      return;
    }

    const rawPrice = String(formData.price ?? "").trim();
    const priceNum = Number(rawPrice);
    if (rawPrice === "" || !Number.isFinite(priceNum) || priceNum < 0) {
      setFormError("Price must be a valid non-negative number");
      return;
    }

    const rawDiscount = String(formData.discountPrice ?? "").trim();
    const discountNum = rawDiscount === "" ? 0 : Number(rawDiscount);
    if (!Number.isFinite(discountNum) || discountNum < 0) {
      setFormError("Discount price must be a non-negative number");
      return;
    }
    if (discountNum > priceNum) {
      setFormError("Discount price cannot exceed the original price");
      return;
    }

    const rawCost = formData.costPrice.trim();
    const costNum = rawCost === "" ? null : Number(rawCost);
    if (costNum !== null && (!Number.isFinite(costNum) || costNum < 0 || !Number.isSafeInteger(Math.round(costNum * 100)))) {
      setFormError("Product cost must be a valid non-negative number");
      return;
    }

    const rawStock = String(formData.stock ?? "").trim();
    const stockNum = Number(rawStock);
    if (rawStock === "" || !Number.isSafeInteger(stockNum) || stockNum < 0) {
      setFormError("Stock quantity must be a non-negative whole number");
      return;
    }

    if (stagedCrops.some((item) => item.status === "pending")) {
      setFormError("Please confirm or cancel all pending image crops before saving.");
      return;
    }

    const confirmedStagedCount = stagedCrops.filter((item) => item.croppedDataUrl).length;
    if ((!formData.images || formData.images.length === 0) && confirmedStagedCount === 0) {
      setFormError("At least one product image is required");
      return;
    }

    setFormBusy(true);

    try {
      let finalImages = [...formData.images];
      if (confirmedStagedCount > 0) {
        const uploadOutcome = await uploadConfirmedStagedCrops();
        if (uploadOutcome.failed) {
          setFormBusy(false);
          return;
        }
        finalImages = [...finalImages, ...uploadOutcome.uploadedUrls];
      }

      const isEdit = productModal.mode === "edit";
      const url = isEdit ? `${ADMIN_PRODUCTS_API}/${productModal.id}` : ADMIN_PRODUCTS_API;
      const method = isEdit ? "PUT" : "POST";

      const { stock: _ignoredStock, ...restFormData } = formData;
      const payload = {
        ...restFormData,
        images: finalImages,
        price: priceNum,
        discountPrice: discountNum,
        costPrice: costNum,
      };
      if (!isEdit || stockNum !== productModal.initialStock) {
        payload.stock = stockNum;
      }
      if (isEdit && stockNum !== productModal.initialStock && productModal.version !== undefined) {
        payload.expectedVersion = productModal.version;
      }

      const response = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      if (!response.ok) {
        if (response.status === 409) {
          fetchProducts();
        }
        throw new Error(data.message || "Failed to save product");
      }

      setProductModal(null);
      fetchProducts();
    } catch (err) {
      setFormError(err.message || "Failed to save product");
    } finally {
      setFormBusy(false);
    }
  }

  async function handleTogglePublish(prod) {
    if (busyProductId === prod._id) return;
    setBusyProductId(prod._id);
    try {
      const response = await fetch(`${ADMIN_PRODUCTS_API}/${prod._id}/publish`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || "Could not change publication status");
      }

      fetchProducts();
    } catch (err) {
      setError(err.message || "Could not change publication status");
    } finally {
      setBusyProductId(null);
    }
  }

  async function handleSaveQuickStock() {
    if (!stockTarget || stockBusy) return;
    const raw = String(stockValue ?? "").trim();
    const parsed = Number(raw);
    if (raw === "" || !Number.isSafeInteger(parsed) || parsed < 0) {
      setStockError("Enter a valid non-negative whole number");
      return;
    }
    setStockBusy(true);
    setStockError("");
    try {
      const response = await fetch(`${ADMIN_PRODUCTS_API}/${stockTarget._id}/stock`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          stock: parsed,
          ...(stockTarget.__v !== undefined ? { expectedVersion: stockTarget.__v } : {}),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setStockError(data.message || "Could not update stock");
        if (response.status === 409) {
          fetchProducts();
        }
        return;
      }
      setStockTarget(null);
      fetchProducts();
    } catch {
      setStockError("Network error updating stock");
    } finally {
      setStockBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);

    try {
      const isCurrentlyDeleted = deleteTarget.isDeleted;
      const url = isCurrentlyDeleted
        ? `${ADMIN_PRODUCTS_API}/${deleteTarget._id}/restore`
        : `${ADMIN_PRODUCTS_API}/${deleteTarget._id}`;
      const method = isCurrentlyDeleted ? "PATCH" : "DELETE";

      const response = await fetch(url, {
        method,
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.message || "Failed to update product status");
      }

      setDeleteTarget(null);
      fetchProducts();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  const safePage = Math.min(page, totalPages);
  const rangeStart = total > 0 ? (safePage - 1) * ADMIN_PRODUCTS_PAGE_SIZE + 1 : 0;
  const rangeEnd = total > 0 ? Math.min(safePage * ADMIN_PRODUCTS_PAGE_SIZE, total) : 0;
  const hasActiveFilters = Boolean(search || activeSearch || categoryFilter || statusFilter !== "all");
  const paginationItems = getPaginationItems(safePage, totalPages);

  return (
    <div className="gl-admin-page-container">
      <div className="gl-admin-page-header">
        <div>
          <h2 className="gl-admin-page-title">Product Catalog Management</h2>
          <p className="gl-admin-page-sub">
            Add new living plant specimens, crop gallery photos, and manage inventory stock.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="gl-admin-primary-btn"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          <span>Add Product</span>
        </button>
      </div>

      <div className="gl-admin-filter-bar gl-admin-prod-filter-bar">
        <div className="gl-admin-filter-top">
          <form onSubmit={handleSearchSubmit} className="gl-admin-search-wrap">
            <div className="gl-admin-search-input-box">
              <svg className="gl-admin-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="text"
                className="gl-admin-search-input"
                placeholder="Search products by title or keyword..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {(search || activeSearch) && (
                <button
                  type="button"
                  className="gl-admin-clear-btn"
                  onClick={handleClearSearch}
                  title="Clear search"
                  aria-label="Clear search"
                >
                  ✕
                </button>
              )}
            </div>
            <button type="submit" className="gl-admin-search-btn">
              Search
            </button>
          </form>

          <div className="gl-admin-filter-right">
            <select
              className="gl-admin-select-filter"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                className="gl-admin-secondary-btn gl-admin-filter-reset-btn"
                onClick={() => {
                  setSearch("");
                  setActiveSearch("");
                  setCategoryFilter("");
                  setStatusFilter("all");
                  setPage(1);
                }}
              >
                Reset
              </button>
            )}
          </div>
        </div>

        <div className="gl-admin-filter-pills">
          <button
            type="button"
            className={`gl-admin-pill-btn ${statusFilter === "all" ? "active" : ""}`}
            onClick={() => {
              setStatusFilter("all");
              setPage(1);
            }}
          >
            All ({statusFilter === "all" && !activeSearch && !categoryFilter ? total : allProductsCount})
          </button>
          <button
            type="button"
            className={`gl-admin-pill-btn ${statusFilter === "published" ? "active" : ""}`}
            onClick={() => {
              setStatusFilter("published");
              setPage(1);
            }}
          >
            Published
          </button>
          <button
            type="button"
            className={`gl-admin-pill-btn ${statusFilter === "unpublished" ? "active" : ""}`}
            onClick={() => {
              setStatusFilter("unpublished");
              setPage(1);
            }}
          >
            Drafts
          </button>
          <button
            type="button"
            className={`gl-admin-pill-btn ${statusFilter === "deleted" ? "active" : ""}`}
            onClick={() => {
              setStatusFilter("deleted");
              setPage(1);
            }}
          >
            Soft-Deleted
          </button>
          <button
            type="button"
            className={`gl-admin-pill-btn ${statusFilter === "low_stock" ? "active" : ""}`}
            onClick={() => {
              setStatusFilter("low_stock");
              setPage(1);
            }}
          >
            Low Stock (≤5)
          </button>
          <button
            type="button"
            className={`gl-admin-pill-btn ${statusFilter === "out_of_stock" ? "active" : ""}`}
            onClick={() => {
              setStatusFilter("out_of_stock");
              setPage(1);
            }}
          >
            Out of Stock
          </button>
        </div>
      </div>

      {error && (
        <div className="gl-admin-error-banner" role="alert">
          {error}
        </div>
      )}

      {loading && products.length === 0 ? (
        <div className="gl-admin-table-card">
          <div className="gl-admin-table-loader">
            <div className="gl-auth-guard-spinner" />
            <p>Loading catalog inventory...</p>
          </div>
        </div>
      ) : error && products.length === 0 ? (
        <div className="gl-admin-empty-card">
          <h3>Could not load catalog inventory</h3>
          <p>{error}</p>
          <button type="button" onClick={fetchProducts} className="gl-admin-primary-btn">
            Retry
          </button>
        </div>
      ) : products.length === 0 ? (
        <div className="gl-admin-empty-card">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
          </svg>
          <h3>No products found</h3>
          <p>
            {hasActiveFilters
              ? "No plant specimens match the selected filters. Try clearing filters."
              : "Start by cultivating your first plant listing."}
          </p>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setActiveSearch("");
                setCategoryFilter("");
                setStatusFilter("all");
                setPage(1);
              }}
              className="gl-admin-secondary-btn"
            >
              Reset Filters
            </button>
          ) : (
            <button
              type="button"
              onClick={openCreateModal}
              className="gl-admin-primary-btn"
            >
              Add First Product
            </button>
          )}
        </div>
      ) : (
        <div className={`gl-admin-table-card${loading ? " is-refreshing" : ""}`}>
          <div className="gl-admin-prod-list-bar">
            <div className="gl-admin-prod-list-title">
              <span>Catalog Specimens</span>
              <span className="gl-admin-prod-count-pill">
                {rangeStart}–{rangeEnd} of {total}
              </span>
            </div>
            {loading && (
              <span className="gl-admin-prod-sync-pill">Updating list...</span>
            )}
          </div>
          <div className="gl-admin-table-wrap">
            <table className="gl-admin-table gl-admin-prod-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Category</th>
                  <th>Price</th>
                  <th>Stock</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {products.map((prod) => {
                  const photoCount = prod.images?.length || 0;
                  const hasDiscount = prod.discountPrice > 0 && prod.discountPrice < prod.price;
                  const discountPct = hasDiscount
                    ? Math.round(((prod.price - prod.discountPrice) / prod.price) * 100)
                    : 0;
                  const isBusy = busyProductId === prod._id;

                  return (
                    <tr key={prod._id} className={prod.isDeleted ? "row-soft-deleted" : ""}>
                      <td data-label="Product">
                        <div className="gl-admin-table-item-cell">
                          <div className="gl-admin-prod-thumb">
                            <img
                              src={prod.images?.[0] || DEFAULT_PRODUCT_IMAGE}
                              alt={prod.name}
                              loading="lazy"
                              onError={(e) => {
                                e.currentTarget.onerror = null;
                                e.currentTarget.src = DEFAULT_PRODUCT_IMAGE;
                              }}
                            />
                          </div>
                          <div className="gl-admin-item-title-wrap">
                            <span className="gl-admin-item-title" title={prod.name}>
                              {prod.name}
                            </span>
                            <span className="gl-admin-item-sub">
                              <span>
                                {photoCount} {photoCount === 1 ? "photo" : "photos"}
                              </span>
                              {hasDiscount && discountPct > 0 && (
                                <span className="gl-admin-discount-tag">-{discountPct}%</span>
                              )}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td data-label="Category">
                        <span
                          className={`gl-admin-cat-chip${prod.category?.isDeleted ? " is-deleted" : ""}`}
                          title={prod.category?.name || "Uncategorized"}
                        >
                          {prod.category?.name || "Uncategorized"}
                          {prod.category?.isDeleted ? " (Archived)" : ""}
                        </span>
                      </td>
                      <td data-label="Price">
                        <div className="gl-admin-price-cell">
                          {hasDiscount ? (
                            <>
                              <span className="gl-admin-price-discount">
                                ₹{formatAdminPrice(prod.discountPrice)}
                              </span>
                              <span className="gl-admin-price-original">
                                ₹{formatAdminPrice(prod.price)}
                              </span>
                            </>
                          ) : (
                            <span className="gl-admin-price-normal">
                              ₹{formatAdminPrice(prod.price)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td data-label="Stock">
                        <span
                          className={`gl-admin-stock-badge ${
                            prod.stock === 0
                              ? "stock-out"
                              : prod.stock <= 5
                              ? "stock-low"
                              : "stock-good"
                          }`}
                        >
                          {prod.stock === 0
                            ? "Out of Stock"
                            : prod.stock <= 5
                            ? `Only ${prod.stock} left`
                            : `${prod.stock} in stock`}
                        </span>
                      </td>
                      <td data-label="Status">
                        <div className="gl-admin-status-col">
                          {prod.isDeleted ? (
                            <span className="gl-admin-status-badge badge-deleted">
                              Deleted
                            </span>
                          ) : prod.isPublished ? (
                            <span className="gl-admin-status-badge badge-active">
                              Published
                            </span>
                          ) : (
                            <span
                              className="gl-admin-status-badge badge-draft"
                              title="Hidden from customer storefront"
                            >
                              Draft
                            </span>
                          )}
                        </div>
                      </td>
                      <td data-label="Actions" className="gl-admin-prod-actions-cell">
                        <div className="gl-admin-row-actions">
                          {!prod.isDeleted && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleTogglePublish(prod)}
                                className={`gl-admin-action-btn ${
                                  prod.isPublished ? "btn-unpublish" : "btn-publish"
                                }`}
                                title={prod.isPublished ? "Unpublish from catalog" : "Publish to catalog"}
                                disabled={isBusy}
                              >
                                {isBusy ? "..." : prod.isPublished ? "Unpublish" : "Publish"}
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setStockTarget(prod);
                                  setStockValue(String(prod.stock ?? 0));
                                  setStockError("");
                                }}
                                className="gl-admin-action-btn btn-stock"
                                title="Adjust inventory stock"
                              >
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                                  <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
                                  <line x1="12" y1="22.08" x2="12" y2="12" />
                                </svg>
                                <span>Stock</span>
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => openEditModal(prod)}
                            className="gl-admin-action-btn btn-edit"
                            title="Edit product"
                          >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                            </svg>
                            <span>Edit</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setDeleteTarget(prod)}
                            className={`gl-admin-action-btn ${
                              prod.isDeleted ? "btn-restore" : "btn-delete"
                            }`}
                            title={prod.isDeleted ? "Restore product" : "Soft-delete product"}
                          >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              {prod.isDeleted ? (
                                <>
                                  <path d="M3 12a9 9 0 0 1 15-6.7L21 8" />
                                  <path d="M21 3v5h-5" />
                                  <path d="M21 12a9 9 0 0 1-15 6.7L3 16" />
                                  <path d="M3 21v-5h5" />
                                </>
                              ) : (
                                <>
                                  <polyline points="3 6 5 6 21 6" />
                                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                </>
                              )}
                            </svg>
                            <span>{prod.isDeleted ? "Restore" : "Delete"}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="gl-admin-pagination-footer">
            <span className="gl-admin-pagination-info">
              Showing {rangeStart}–{rangeEnd} of {total} product{total === 1 ? "" : "s"}
              {totalPages > 1 ? ` · Page ${safePage} of ${totalPages}` : ""}
            </span>
            {totalPages > 1 && (
              <div className="gl-admin-pagination-controls">
                <button
                  type="button"
                  className="gl-admin-page-nav-btn"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, Math.min(p, totalPages) - 1))}
                >
                  Previous
                </button>
                {paginationItems.map((item) =>
                  typeof item === "string" ? (
                    <span key={item} className="gl-admin-page-ellipsis" aria-hidden="true">
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      className={`gl-admin-page-num-btn ${safePage === item ? "active" : ""}`}
                      onClick={() => setPage(item)}
                    >
                      {item}
                    </button>
                  )
                )}
                <button
                  type="button"
                  className="gl-admin-page-nav-btn"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {productModal && (
        <Modal
          isOpen={true}
          onClose={closeProductModal}
          title={productModal.mode === "create" ? "Add Botanical Product" : "Edit Botanical Product"}
          subtitle="Configure specimen details, crop high-resolution photos, and set pricing."
          type="info"
          confirmText={formBusy ? "Saving..." : productModal.mode === "create" ? "Publish Specimen" : "Save Changes"}
          cancelText="Cancel"
          isLoading={formBusy || uploadingImage}
          confirmDisabled={preparingImages || Boolean(activeCropItem)}
          maxWidth="640px"
          onConfirm={handleSaveProduct}
        >
          <form onSubmit={handleSaveProduct} className="gl-admin-modal-form">
            {formError && (
              <div className="gl-field-inline-error" style={{ marginBottom: "14px" }}>
                <span>{formError}</span>
              </div>
            )}

            <div className="gl-form-field">
              <label className="gl-form-label">Plant / Product Title *</label>
              <input
                type="text"
                className="gl-form-input"
                placeholder="e.g. Philodendron Pink Princess"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
                disabled={formBusy}
              />
            </div>

            <div className="gl-form-row-2">
              <div className="gl-form-field">
                <label className="gl-form-label">Category *</label>
                <select
                  className="gl-form-select"
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  required
                  disabled={formBusy}
                >
                  <option value="">Select Category</option>
                  {categories.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="gl-form-field">
                <label className="gl-form-label">Inventory Stock *</label>
                <input
                  type="number"
                  className="gl-form-input"
                  min="0"
                  placeholder="e.g. 15"
                  value={formData.stock}
                  onChange={(e) => setFormData({ ...formData, stock: e.target.value })}
                  required
                  disabled={formBusy}
                />
              </div>
            </div>

            <div className="gl-form-row-2">
              <div className="gl-form-field">
                <label className="gl-form-label">Regular Price (₹) *</label>
                <input
                  type="number"
                  className="gl-form-input"
                  min="0"
                  step="0.01"
                  placeholder="e.g. 1499"
                  value={formData.price}
                  onChange={(e) => setFormData({ ...formData, price: e.target.value })}
                  required
                  disabled={formBusy}
                />
              </div>

              <div className="gl-form-field">
                <label className="gl-form-label">Offer / Discount Price (₹)</label>
                <input
                  type="number"
                  className="gl-form-input"
                  min="0"
                  step="0.01"
                  placeholder="e.g. 1199 (optional)"
                  value={formData.discountPrice}
                  onChange={(e) => setFormData({ ...formData, discountPrice: e.target.value })}
                  disabled={formBusy}
                />
              </div>
            </div>

            <div className="gl-form-field">
              <label className="gl-form-label" htmlFor="admin-product-cost">Product Cost per Unit (₹)</label>
              <input
                id="admin-product-cost"
                type="number"
                className="gl-form-input"
                min="0"
                step="0.01"
                placeholder="Optional"
                value={formData.costPrice}
                onChange={(e) => setFormData({ ...formData, costPrice: e.target.value })}
                disabled={formBusy}
              />
            </div>

            <div className="gl-form-field">
              <label className="gl-form-label">Product Images (1:1 Cropper &amp; Cloudinary Stored) *</label>
              <input
                type="file"
                ref={multiFileInputRef}
                accept="image/png, image/jpeg, image/webp, image/jpg"
                multiple
                style={{ display: "none" }}
                onChange={handleSelectFilesForCropping}
              />
              <input
                type="file"
                ref={fileInputRef}
                accept="image/png, image/jpeg, image/webp, image/jpg"
                style={{ display: "none" }}
                onChange={handleSelectFilesForCropping}
              />
              <div className="gl-admin-image-upload-zone">
                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", justifyContent: "center" }}>
                  <button
                    type="button"
                    className="gl-admin-upload-pick-btn"
                    onClick={() => multiFileInputRef.current?.click()}
                    disabled={imageControlsBusy}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ width: "16px", height: "16px" }}>
                      <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                      <circle cx="8.5" cy="8.5" r="1.5" />
                      <polyline points="21 15 16 10 5 21" />
                    </svg>
                    <span>
                      {uploadingImage ? (uploadProgress || "Uploading to Cloudinary...") : "Select & Crop Multiple Images"}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="gl-admin-secondary-btn"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={imageControlsBusy}
                    title="Select and crop a single photo at 1:1"
                  >
                    <span>Crop Single Photo</span>
                  </button>
                </div>
                <span className="gl-admin-upload-hint">
                  Each selected photo opens in the 1:1 square cropper (1000×1000px). You can re-crop staged images before uploading.
                </span>
                {preparingImages && <span role="status" className="gl-admin-upload-hint">Preparing images…</span>}
              </div>

              {stagedCrops.length > 0 && (
                <div className="gl-admin-staged-crops-box">
                  <div className="gl-admin-staged-crops-head">
                    <span>
                      Staged Cropped Images ({stagedCrops.length}) — Ready to Upload
                    </span>
                    <button
                      type="button"
                      className="gl-admin-primary-btn"
                      style={{ fontSize: "12px", padding: "5px 12px" }}
                      disabled={imageControlsBusy || !stagedCrops.some((s) => s.croppedDataUrl)}
                      onClick={uploadConfirmedStagedCrops}
                    >
                      {uploadingImage ? (uploadProgress || "Uploading...") : "Upload Cropped Images Now"}
                    </button>
                  </div>
                  <div className="gl-admin-thumbs-grid">
                    {stagedCrops.map((crop) => (
                      <div key={crop.id} className="gl-admin-thumb-item gl-admin-staged-thumb">
                        <img src={crop.croppedDataUrl || crop.src} alt={crop.name} />
                        <button
                          type="button"
                          className="gl-admin-thumb-del-btn"
                          onClick={() => handleRemoveStagedCrop(crop.id)}
                          disabled={imageControlsBusy}
                          title="Discard staged crop"
                        >
                          ✕
                        </button>
                        <button
                          type="button"
                          className="gl-admin-cover-tag"
                          style={{ cursor: "pointer", border: "none", background: crop.status === "error" ? "#dc2626" : "#214c34" }}
                          onClick={() => handleOpenRecrop(crop)}
                          disabled={imageControlsBusy}
                          title="Adjust crop framing"
                        >
                          {crop.status === "error" ? "Retry / Re-crop" : "Re-crop"}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ display: "flex", gap: "8px", marginTop: "10px" }}>
                <input
                  type="url"
                  className="gl-form-input"
                  placeholder="Or enter direct image URL (https://...)"
                  value={urlImageInput}
                  onChange={(e) => setUrlImageInput(e.target.value)}
                  disabled={imageControlsBusy}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddUrlImage();
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={handleAddUrlImage}
                  className="gl-admin-secondary-btn"
                  disabled={imageControlsBusy || !urlImageInput.trim()}
                  style={{ whiteSpace: "nowrap" }}
                >
                  Add URL
                </button>
              </div>

              {formData.images.length > 0 && (
                <div className="gl-admin-thumbs-grid">
                  {formData.images.map((imgUrl, index) => (
                    <div key={index} className="gl-admin-thumb-item">
                      <img src={imgUrl} alt={`Product ${index + 1}`} />
                      <button
                        type="button"
                        className="gl-admin-thumb-del-btn"
                        onClick={() => handleRemoveImage(index)}
                        disabled={imageControlsBusy}
                        title="Remove image"
                      >
                        ✕
                      </button>
                      {index === 0 ? (
                        <span className="gl-admin-cover-tag">Cover</span>
                      ) : (
                        <button
                          type="button"
                          className="gl-admin-cover-tag"
                          style={{ cursor: "pointer", border: "none", background: "#2563eb" }}
                          onClick={() => handleMakeCover(index)}
                          disabled={imageControlsBusy}
                          title="Set as main cover image"
                        >
                          Set Cover
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="gl-form-field">
              <label className="gl-form-label">Product Highlights (Key features)</label>
              <div className="gl-admin-highlight-input-row">
                <input
                  type="text"
                  className="gl-form-input"
                  placeholder="e.g. Low Light Tolerant, NASA Purifier"
                  value={highlightInput}
                  onChange={(e) => setHighlightInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddHighlight();
                    }
                  }}
                  disabled={formBusy}
                />
                <button
                  type="button"
                  onClick={handleAddHighlight}
                  className="gl-admin-secondary-btn"
                >
                  Add Tag
                </button>
              </div>

              {formData.highlights.length > 0 && (
                <div className="gl-admin-highlight-tags">
                  {formData.highlights.map((tag, idx) => (
                    <span key={idx} className="gl-admin-highlight-pill">
                      <span>{tag}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveHighlight(idx)}
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="gl-form-field">
              <label className="gl-form-label">Detailed Botanical Description *</label>
              <textarea
                className="gl-form-textarea"
                rows={4}
                placeholder="Care requirements, sunlight, watering schedule, vessel specifications..."
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                required
                disabled={formBusy}
              />
            </div>

            <div className="gl-form-field-checkbox">
              <input
                type="checkbox"
                id="isPublishedCheck"
                checked={formData.isPublished}
                onChange={(e) => setFormData({ ...formData, isPublished: e.target.checked })}
              />
              <label htmlFor="isPublishedCheck">
                Publish immediately to living sanctuary storefront
              </label>
            </div>
          </form>
        </Modal>
      )}

      {activeCropItem && (() => {
        const cropIdx = stagedCrops.findIndex((c) => c.id === activeCropItem.id);
        const pendingRemaining = stagedCrops.filter((c) => c.status === "pending" && c.id !== activeCropItem.id).length;
        const { maxX, maxY } = getMaxCropOffset({
          imgWidth: activeCropItem.naturalWidth || activeCropItem.img?.width,
          imgHeight: activeCropItem.naturalHeight || activeCropItem.img?.height,
          zoom: cropZoom,
          previewSize: PRODUCT_CROP_PREVIEW_SIZE,
        });
        return (
          <Modal
            isOpen={true}
            onClose={handleCancelCropModal}
            title={`Crop Product Image ${stagedCrops.length > 1 ? `(${cropIdx + 1} of ${stagedCrops.length})` : ""}`}
            subtitle={`${activeCropItem.name} (${activeCropItem.naturalWidth}×${activeCropItem.naturalHeight}px) → 1:1 square (${PRODUCT_CROP_OUTPUT_SIZE}×${PRODUCT_CROP_OUTPUT_SIZE}px)`}
            type="info"
            confirmText={pendingRemaining > 0 ? "Confirm Crop & Next" : "Confirm Crop"}
            cancelText="Cancel"
            isLoading={uploadingImage}
            onConfirm={handleConfirmCropStep}
          >
            <div className="gl-admin-crop-container">
              {cropError && (
                <div className="gl-field-inline-error" role="alert" style={{ width: "100%" }}>
                  <span>{cropError}</span>
                </div>
              )}
              <div
                className="gl-admin-crop-canvas-wrap"
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerLeave={handleCanvasPointerUp}
                style={{ cursor: "grab", touchAction: "none" }}
              >
                <canvas ref={canvasRef} className="gl-admin-crop-canvas" />
              </div>

              <div className="gl-admin-crop-controls">
                <div className="gl-admin-crop-control-row">
                  <label>Zoom Level ({cropZoom.toFixed(1)}x)</label>
                  <input
                    type="range"
                    min="1"
                    max="3"
                    step="0.05"
                    value={cropZoom}
                    onChange={(e) => {
                      const nextZoom = parseFloat(e.target.value);
                      const nextBounds = getMaxCropOffset({
                        imgWidth: activeCropItem.naturalWidth || activeCropItem.img?.width,
                        imgHeight: activeCropItem.naturalHeight || activeCropItem.img?.height,
                        zoom: nextZoom,
                        previewSize: PRODUCT_CROP_PREVIEW_SIZE,
                      });
                      setCropZoom(nextZoom);
                      setCropOffset((prev) => ({
                        x: Math.max(-nextBounds.maxX, Math.min(nextBounds.maxX, prev.x)),
                        y: Math.max(-nextBounds.maxY, Math.min(nextBounds.maxY, prev.y)),
                      }));
                    }}
                  />
                </div>

                <div className="gl-admin-crop-control-row">
                  <label>Pan Horizontal ({maxX === 0 ? 0 : cropOffset.x}px)</label>
                  <input
                    type="range"
                    min={-Math.max(1, maxX)}
                    max={Math.max(1, maxX)}
                    disabled={maxX === 0}
                    value={maxX === 0 ? 0 : Math.max(-maxX, Math.min(maxX, cropOffset.x))}
                    onChange={(e) => setCropOffset({ ...cropOffset, x: parseInt(e.target.value, 10) })}
                  />
                </div>

                <div className="gl-admin-crop-control-row">
                  <label>Pan Vertical ({maxY === 0 ? 0 : cropOffset.y}px)</label>
                  <input
                    type="range"
                    min={-Math.max(1, maxY)}
                    max={Math.max(1, maxY)}
                    disabled={maxY === 0}
                    value={maxY === 0 ? 0 : Math.max(-maxY, Math.min(maxY, cropOffset.y))}
                    onChange={(e) => setCropOffset({ ...cropOffset, y: parseInt(e.target.value, 10) })}
                  />
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    className="gl-admin-secondary-btn"
                    style={{ fontSize: "12px", padding: "5px 10px" }}
                    onClick={() => {
                      setCropZoom(1);
                      setCropOffset({ x: 0, y: 0 });
                    }}
                  >
                    Reset Framing
                  </button>
                </div>
              </div>
            </div>
          </Modal>
        );
      })()}

      {deleteTarget && (
        <Modal
          isOpen={true}
          onClose={() => !deleteBusy && setDeleteTarget(null)}
          title={deleteTarget.isDeleted ? "Restore Product" : "Soft-Delete Product"}
          subtitle={
            deleteTarget.isDeleted
              ? `Restore "${deleteTarget.name}". It will be reinstated to the inventory.`
              : `Soft-delete "${deleteTarget.name}". It will be hidden from the customer storefront.`
          }
          type={deleteTarget.isDeleted ? "safe" : "danger"}
          confirmText={deleteBusy ? "Processing..." : deleteTarget.isDeleted ? "Restore Product" : "Soft-Delete Product"}
          cancelText="Cancel"
          isLoading={deleteBusy}
          onConfirm={handleConfirmDelete}
        >
          <div style={{ background: "#f5f8f1", padding: "14px", borderRadius: "10px", border: "1px solid #e5ece7" }}>
            <strong style={{ color: "#183f2b" }}>{deleteTarget.name}</strong>
            <p style={{ margin: "4px 0 0 0", fontSize: "13px", color: "#546e60" }}>
              Current stock: {deleteTarget.stock} | Price: ₹{deleteTarget.price}
            </p>
          </div>
        </Modal>
      )}

      {stockTarget && (
        <Modal
          isOpen={true}
          onClose={() => !stockBusy && setStockTarget(null)}
          title={`Update Stock — ${stockTarget.name}`}
          subtitle="Set the available inventory count for this botanical specimen."
          type="safe"
          confirmText={stockBusy ? "Saving..." : "Update Stock"}
          cancelText="Cancel"
          isLoading={stockBusy}
          onConfirm={handleSaveQuickStock}
        >
          {stockError && (
            <p style={{ color: "#dc2626", fontWeight: 600, fontSize: "13px", marginTop: 0 }}>
              {stockError}
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSaveQuickStock();
            }}
          >
            <label
              htmlFor="quick-stock-input"
              style={{ display: "block", fontSize: "13px", fontWeight: 700, marginBottom: "6px" }}
            >
              Available Stock Quantity
            </label>
            <input
              id="quick-stock-input"
              type="number"
              min="0"
              step="1"
              value={stockValue}
              onChange={(e) => setStockValue(e.target.value)}
              style={{
                width: "100%",
                boxSizing: "border-box",
                padding: "10px 12px",
                borderRadius: "9px",
                border: "1px solid #dce7dc",
                fontSize: "14px",
              }}
            />
          </form>
        </Modal>
      )}
    </div>
  );
}
