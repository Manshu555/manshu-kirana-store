import {
  addAddress,
  deleteAddress,
  listAddresses,
  setDefaultAddress,
  updateAddress,
} from '../services/address.service.js';

export async function getMyAddresses(req, res) {
  const addresses = await listAddresses(req.user._id);
  res.json({ success: true, data: { addresses } });
}

export async function postMyAddress(req, res) {
  const data = await addAddress(req.user._id, req.valid.body);
  res.status(201).json({ success: true, data });
}

export async function patchMyAddress(req, res) {
  const data = await updateAddress(req.user._id, req.valid.params.addressId, req.valid.body);
  res.json({ success: true, data });
}

export async function patchDefaultAddress(req, res) {
  const addresses = await setDefaultAddress(req.user._id, req.valid.params.addressId);
  res.json({ success: true, data: { addresses } });
}

export async function deleteMyAddress(req, res) {
  const addresses = await deleteAddress(req.user._id, req.valid.params.addressId);
  res.json({ success: true, data: { addresses } });
}
