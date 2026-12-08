import * as addressService from "../services/addressService.js";

export async function setDefaultAddress(req, res) {
  const result = await addressService.setDefaultAddress({
    userId: req.user._id,
    addressId: req.params.addressId,
  });
  return res.status(result.status).json(result.body);
}
