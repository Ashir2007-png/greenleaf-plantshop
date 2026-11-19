import mongoose from "mongoose";
import Address from "../models/Address.js";

export async function setDefaultAddress(req, res) {
  try {
    const addressId = req.params.addressId;
    const userId = req.user._id;

    if (!mongoose.isObjectIdOrHexString(addressId)) {
      return res.status(400).json({
        message: "Invalid address ID",
      });
    }

    const selectedAddress = await Address.findOne({
      _id: addressId,
      userId: userId,
    });

    if (!selectedAddress) {
      return res.status(404).json({
        message: "Address not found",
      });
    }

    if (selectedAddress.isDefault) {
      return res.json({
        message: "This is already your default address",
        address: selectedAddress,
      });
    }

    const oldDefault = await Address.findOne({
      userId: userId,
      isDefault: true,
    });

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

    return res.json({
      message: "Default address updated successfully",
      address: selectedAddress,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Could not update default address",
    });
  }
}
