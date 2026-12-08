import mongoose from "mongoose";
import Address from "../models/Address.js";

const REQUIRED_FIELDS = [
  "fullName",
  "phone",
  "addressLine1",
  "city",
  "state",
  "postalCode",
  "country",
];

const EDITABLE_FIELDS = [
  "fullName",
  "phone",
  "addressLine1",
  "addressLine2",
  "city",
  "state",
  "postalCode",
  "country",
];

const ALPHA_FIELD_PATTERN = /^[\p{L}\p{M}\s.-]{2,100}$/u;
const PHONE_PATTERN = /^[6-9]\d{9}$/;
const POSTAL_PATTERN = /^\d{5,6}$/;

export async function getAddresses({ userId }) {
  try {
    const addresses = await Address.find({ userId })
      .sort({ isDefault: -1, createdAt: -1 })
      .lean();
    return { status: 200, body: { addresses } };
  } catch {
    return { status: 500, body: { message: "Could not load addresses" } };
  }
}

export async function addAddress({ userId, body = {} }) {
  try {
    for (const field of REQUIRED_FIELDS) {
      const value = body[field];
      if (typeof value !== "string" || !value.trim() || value.trim().length > 120) {
        return { status: 400, body: { message: `Enter a valid ${field}` } };
      }
    }

    if (!ALPHA_FIELD_PATTERN.test(body.fullName.trim())) {
      return {
        status: 400,
        body: { message: "Enter a valid full name (letters only, min 2 characters)" },
      };
    }

    if (!PHONE_PATTERN.test(body.phone.trim())) {
      return {
        status: 400,
        body: { message: "Enter a valid 10-digit mobile number starting with 6-9" },
      };
    }

    if (!POSTAL_PATTERN.test(body.postalCode.trim())) {
      return {
        status: 400,
        body: { message: "Enter a valid 5 or 6 digit PIN code" },
      };
    }

    if (!ALPHA_FIELD_PATTERN.test(body.city.trim())) {
      return { status: 400, body: { message: "Enter a valid city (letters only)" } };
    }

    if (!ALPHA_FIELD_PATTERN.test(body.state.trim())) {
      return { status: 400, body: { message: "Enter a valid state (letters only)" } };
    }

    if (!ALPHA_FIELD_PATTERN.test(body.country.trim())) {
      return { status: 400, body: { message: "Enter a valid country (letters only)" } };
    }

    const addressLine2 = body.addressLine2 || "";
    if (typeof addressLine2 !== "string" || addressLine2.length > 120) {
      return { status: 400, body: { message: "Enter a valid addressLine2" } };
    }

    const existingAddress = await Address.exists({ userId });
    const address = await Address.create({
      userId,
      fullName: body.fullName.trim(),
      phone: body.phone.trim(),
      addressLine1: body.addressLine1.trim(),
      addressLine2: addressLine2.trim(),
      city: body.city.trim(),
      state: body.state.trim(),
      postalCode: body.postalCode.trim(),
      country: body.country.trim(),
      isDefault: !existingAddress,
    });

    return {
      status: 201,
      body: { message: "Address added successfully", address },
    };
  } catch {
    return { status: 500, body: { message: "Could not add address" } };
  }
}

export async function editAddress({ userId, addressId, body = {} }) {
  try {
    if (!mongoose.isObjectIdOrHexString(addressId)) {
      return { status: 400, body: { message: "Invalid address ID" } };
    }

    const changes = {};
    const fieldsToChange = Object.keys(body);
    if (fieldsToChange.length === 0) {
      return { status: 400, body: { message: "Enter details to update" } };
    }

    for (const field of fieldsToChange) {
      if (!EDITABLE_FIELDS.includes(field)) {
        return { status: 400, body: { message: `You cannot edit ${field}` } };
      }

      const value = body[field];
      if (
        typeof value !== "string" ||
        value.length > 120 ||
        (field !== "addressLine2" && !value.trim())
      ) {
        return { status: 400, body: { message: `Enter a valid ${field}` } };
      }

      if (field === "fullName" && !ALPHA_FIELD_PATTERN.test(value.trim())) {
        return {
          status: 400,
          body: { message: "Enter a valid full name (letters only, min 2 characters)" },
        };
      }

      if (field === "phone" && !PHONE_PATTERN.test(value.trim())) {
        return {
          status: 400,
          body: { message: "Enter a valid 10-digit mobile number starting with 6-9" },
        };
      }

      if (field === "postalCode" && !POSTAL_PATTERN.test(value.trim())) {
        return {
          status: 400,
          body: { message: "Enter a valid 5 or 6 digit PIN code" },
        };
      }

      if (["city", "state", "country"].includes(field) && !ALPHA_FIELD_PATTERN.test(value.trim())) {
        return {
          status: 400,
          body: { message: `Enter a valid ${field} (letters only)` },
        };
      }

      changes[field] = value.trim();
    }

    const address = await Address.findOneAndUpdate(
      { _id: addressId, userId },
      { $set: changes },
      { returnDocument: "after", runValidators: true }
    );

    if (!address) {
      return { status: 404, body: { message: "Address not found" } };
    }

    return {
      status: 200,
      body: { message: "Address updated successfully", address },
    };
  } catch {
    return { status: 500, body: { message: "Could not update address" } };
  }
}

export async function deleteAddress({ userId, addressId }) {
  try {
    if (!mongoose.isObjectIdOrHexString(addressId)) {
      return { status: 400, body: { message: "Invalid address ID" } };
    }

    const address = await Address.findOne({ _id: addressId, userId });
    if (!address) {
      return { status: 404, body: { message: "Address not found" } };
    }

    const totalAddresses = await Address.countDocuments({ userId });
    if (address.isDefault && totalAddresses > 1) {
      return {
        status: 409,
        body: { message: "Choose another default address before deleting this one" },
      };
    }

    await Address.deleteOne({ _id: addressId, userId });
    return { status: 200, body: { message: "Address deleted successfully" } };
  } catch {
    return { status: 500, body: { message: "Could not delete address" } };
  }
}

export async function setDefaultAddress({ userId, addressId }) {
  try {
    if (!mongoose.isObjectIdOrHexString(addressId)) {
      return { status: 400, body: { message: "Invalid address ID" } };
    }

    const selectedAddress = await Address.findOne({ _id: addressId, userId });
    if (!selectedAddress) {
      return { status: 404, body: { message: "Address not found" } };
    }

    if (selectedAddress.isDefault) {
      return {
        status: 200,
        body: {
          message: "This is already your default address",
          address: selectedAddress,
        },
      };
    }

    const oldDefault = await Address.findOne({ userId, isDefault: true });
    if (oldDefault) {
      oldDefault.isDefault = false;
      await oldDefault.save();
    }

    try {
      selectedAddress.isDefault = true;
      await selectedAddress.save();
    } catch (error) {
      if (oldDefault) {
        oldDefault.isDefault = true;
        await oldDefault.save();
      }
      throw error;
    }

    return {
      status: 200,
      body: { message: "Default address updated successfully", address: selectedAddress },
    };
  } catch {
    return { status: 500, body: { message: "Could not update default address" } };
  }
}
