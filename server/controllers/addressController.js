import Address from "../models/Address.js";

export async function getAddresses(req, res) {
  try {
    const addresses = await Address.find({
      userId: req.user._id,
    }).sort({
      isDefault: -1,
      createdAt: -1,
    });

    return res.json({ addresses: addresses });
  } catch {
    return res.status(500).json({
      message: "Could not load addresses",
    });
  }
}

export async function addAddress(req, res) {
  try {
    const fields = [
      "fullName",
      "phone",
      "addressLine1",
      "city",
      "state",
      "postalCode",
      "country",
    ];

    for (const field of fields) {
      const value = req.body[field];

      if (
        typeof value !== "string" ||
        !value.trim() ||
        value.trim().length > 120
      ) {
        return res.status(400).json({
          message: `Enter a valid ${field}`,
        });
      }
    }

    if (!/^[\p{L}\p{M}\s.-]{2,100}$/u.test(req.body.fullName.trim())) {
      return res.status(400).json({
        message: "Enter a valid full name (letters only, min 2 characters)",
      });
    }

    if (!/^[6-9]\d{9}$/.test(req.body.phone.trim())) {
      return res.status(400).json({
        message: "Enter a valid 10-digit mobile number starting with 6-9",
      });
    }

    if (!/^\d{5,6}$/.test(req.body.postalCode.trim())) {
      return res.status(400).json({
        message: "Enter a valid 5 or 6 digit PIN code",
      });
    }

    if (!/^[\p{L}\p{M}\s.-]{2,100}$/u.test(req.body.city.trim())) {
      return res.status(400).json({
        message: "Enter a valid city (letters only)",
      });
    }

    if (!/^[\p{L}\p{M}\s.-]{2,100}$/u.test(req.body.state.trim())) {
      return res.status(400).json({
        message: "Enter a valid state (letters only)",
      });
    }

    if (!/^[\p{L}\p{M}\s.-]{2,100}$/u.test(req.body.country.trim())) {
      return res.status(400).json({
        message: "Enter a valid country (letters only)",
      });
    }

    const addressLine2 = req.body.addressLine2 || "";

    if (
      typeof addressLine2 !== "string" ||
      addressLine2.length > 120
    ) {
      return res.status(400).json({
        message: "Enter a valid addressLine2",
      });
    }

    const userId = req.user._id;

    const addressCount = await Address.countDocuments({
      userId: userId,
    });

    const address = await Address.create({
      userId: userId,
      fullName: req.body.fullName.trim(),
      phone: req.body.phone.trim(),
      addressLine1: req.body.addressLine1.trim(),
      addressLine2: addressLine2.trim(),
      city: req.body.city.trim(),
      state: req.body.state.trim(),
      postalCode: req.body.postalCode.trim(),
      country: req.body.country.trim(),
      isDefault: addressCount === 0,
    });

    return res.status(201).json({
      message: "Address added successfully",
      address: address,
    });
  } catch {
    return res.status(500).json({
      message: "Could not add address",
    });
  }
}
