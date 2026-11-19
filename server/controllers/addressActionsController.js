import mongoose from "mongoose";
import Address from "../models/Address.js";

const editableFields = [
  "fullName",
  "phone",
  "addressLine1",
  "addressLine2",
  "city",
  "state",
  "postalCode",
  "country",
];

export async function editAddress(req, res) {
  try {
    const addressId = req.params.addressId;

    if (!mongoose.isObjectIdOrHexString(addressId)) {
      return res.status(400).json({
        message: "Invalid address ID",
      });
    }

    const changes = {};
    const fieldsToChange = Object.keys(req.body);

    if (fieldsToChange.length === 0) {
      return res.status(400).json({
        message: "Enter details to update",
      });
    }

    for (const field of fieldsToChange) {
      if (!editableFields.includes(field)) {
        return res.status(400).json({
          message: `You cannot edit ${field}`,
        });
      }

      const value = req.body[field];

      if (
        typeof value !== "string" ||
        value.length > 120 ||
        (field !== "addressLine2" && !value.trim())
      ) {
        return res.status(400).json({
          message: `Enter a valid ${field}`,
        });
      }

      if (field === "fullName" && !/^[a-zA-Z\s.-]{2,100}$/.test(value.trim())) {
        return res.status(400).json({
          message: "Enter a valid full name (letters only, min 2 characters)",
        });
      }

      if (field === "phone" && !/^[6-9]\d{9}$/.test(value.trim())) {
        return res.status(400).json({
          message: "Enter a valid 10-digit mobile number starting with 6-9",
        });
      }

      if (field === "postalCode" && !/^\d{5,6}$/.test(value.trim())) {
        return res.status(400).json({
          message: "Enter a valid 5 or 6 digit PIN code",
        });
      }

      if (
        (field === "city" || field === "state" || field === "country") &&
        !/^[a-zA-Z\s.-]{2,100}$/.test(value.trim())
      ) {
        return res.status(400).json({
          message: `Enter a valid ${field} (letters only)`,
        });
      }

      changes[field] = value.trim();
    }

    const address = await Address.findOneAndUpdate(
      {
        _id: addressId,
        userId: req.user._id,
      },
      { $set: changes },
      {
        returnDocument: "after",
        runValidators: true,
      }
    );

    if (!address) {
      return res.status(404).json({
        message: "Address not found",
      });
    }

    return res.json({
      message: "Address updated successfully",
      address: address,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Could not update address",
    });
  }
}

export async function deleteAddress(req, res) {
  try {
    const addressId = req.params.addressId;

    if (!mongoose.isObjectIdOrHexString(addressId)) {
      return res.status(400).json({
        message: "Invalid address ID",
      });
    }

    const address = await Address.findOne({
      _id: addressId,
      userId: req.user._id,
    });

    if (!address) {
      return res.status(404).json({
        message: "Address not found",
      });
    }

    const totalAddresses = await Address.countDocuments({
      userId: req.user._id,
    });

    if (address.isDefault && totalAddresses > 1) {
      return res.status(409).json({
        message: "Choose another default address before deleting this one",
      });
    }

    await Address.deleteOne({
      _id: addressId,
      userId: req.user._id,
    });

    return res.json({
      message: "Address deleted successfully",
    });
  } catch (error) {
    return res.status(500).json({
      message: "Could not delete address",
    });
  }
}
