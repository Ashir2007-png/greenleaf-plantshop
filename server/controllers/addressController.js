import * as addressService from "../services/addressService.js";

export async function getAddresses(req, res) {
  const result = await addressService.getAddresses({
    userId: req.user._id,
  });
  return res.status(result.status).json(result.body);
}

export async function addAddress(req, res) {
  const result = await addressService.addAddress({
    userId: req.user._id,
    body: req.body,
  });
  return res.status(result.status).json(result.body);
}
