import * as addressService from "../services/addressService.js";

export async function editAddress(req, res) {
  const result = await addressService.editAddress({
    userId: req.user._id,
    addressId: req.params.addressId,
    body: req.body,
  });
  return res.status(result.status).json(result.body);
}

export async function deleteAddress(req, res) {
  const result = await addressService.deleteAddress({
    userId: req.user._id,
    addressId: req.params.addressId,
  });
  return res.status(result.status).json(result.body);
}
