import * as offerService from "../services/offerService.js";

export const { getBestActiveOfferForProduct, getBestActiveOffersForProducts } = offerService;

export async function getOfferProductOptions(req, res) {
  const result = await offerService.getOfferProductOptions(req.query);
  return res.status(result.status).json(result.body);
}

export async function getAdminOffers(req, res) {
  const result = await offerService.getAdminOffers({
    page: req.query?.page,
    limit: req.query?.limit,
    search: req.query?.search,
    type: req.query?.type,
  });
  return res.status(result.status).json(result.body);
}

export async function createOffer(req, res) {
  const result = await offerService.createOffer(req.body ?? {});
  return res.status(result.status).json(result.body);
}

export async function updateOffer(req, res) {
  const result = await offerService.updateOffer({
    ...req.body,
    id: req.params.id,
  });
  return res.status(result.status).json(result.body);
}

export async function toggleOfferStatus(req, res) {
  const result = await offerService.toggleOfferStatus({ id: req.params.id });
  return res.status(result.status).json(result.body);
}

export async function deleteOffer(req, res) {
  const result = await offerService.deleteOffer({ id: req.params.id });
  return res.status(result.status).json(result.body);
}

export async function getActiveOffers(_req, res) {
  const result = await offerService.getActiveOffers();
  return res.status(result.status).json(result.body);
}
