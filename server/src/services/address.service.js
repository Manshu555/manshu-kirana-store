import { ADDRESS_MAX, User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';

export function toAddressDTO(a) {
  return {
    id: String(a._id),
    label: a.label || 'Home',
    name: a.name,
    phone: a.phone,
    line1: a.line1,
    line2: a.line2 || '',
    landmark: a.landmark || '',
    city: a.city,
    pincode: a.pincode,
    deliveryInstructions: a.deliveryInstructions || '',
    isDefault: Boolean(a.isDefault),
  };
}

function sortAddresses(list = []) {
  return [...list].sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0));
}

export async function listAddresses(userId) {
  const user = await User.findById(userId).select('addresses').lean();
  return sortAddresses(user?.addresses || []).map(toAddressDTO);
}

export async function addAddress(userId, payload) {
  const user = await User.findById(userId);
  if (!user) throw ApiError.unauthorized();

  if ((user.addresses?.length || 0) >= ADDRESS_MAX) {
    throw ApiError.coded(400, 'ADDRESS_LIMIT_REACHED', `You can save up to ${ADDRESS_MAX} addresses`, {
      max: ADDRESS_MAX,
    });
  }

  const makeDefault = user.addresses.length === 0 || Boolean(payload.isDefault);
  if (makeDefault) {
    for (const addr of user.addresses) addr.isDefault = false;
  }

  user.addresses.push({ ...payload, isDefault: makeDefault });
  await user.save();

  const added = user.addresses[user.addresses.length - 1];
  return {
    address: toAddressDTO(added),
    addresses: sortAddresses(user.addresses).map(toAddressDTO),
  };
}

export async function updateAddress(userId, addressId, payload) {
  const user = await User.findById(userId);
  if (!user) throw ApiError.unauthorized();

  const addr = user.addresses.id(addressId);
  if (!addr) {
    throw ApiError.notFound('Address not found', 'ADDRESS_NOT_FOUND');
  }

  const fields = ['label', 'name', 'phone', 'line1', 'line2', 'landmark', 'city', 'pincode', 'deliveryInstructions'];
  for (const key of fields) {
    if (payload[key] !== undefined) addr[key] = payload[key];
  }

  if (payload.isDefault === true) {
    for (const other of user.addresses) {
      other.isDefault = String(other._id) === String(addr._id);
    }
  } else if (payload.isDefault === false && user.addresses.length > 1 && addr.isDefault) {
    addr.isDefault = false;
    const fallback = user.addresses.find((other) => String(other._id) !== String(addr._id));
    if (fallback) fallback.isDefault = true;
  }

  await user.save();
  return {
    address: toAddressDTO(addr),
    addresses: sortAddresses(user.addresses).map(toAddressDTO),
  };
}

export async function setDefaultAddress(userId, addressId) {
  const user = await User.findById(userId);
  if (!user) throw ApiError.unauthorized();

  const addr = user.addresses.id(addressId);
  if (!addr) {
    throw ApiError.notFound('Address not found', 'ADDRESS_NOT_FOUND');
  }

  for (const other of user.addresses) {
    other.isDefault = String(other._id) === String(addr._id);
  }
  await user.save();

  return sortAddresses(user.addresses).map(toAddressDTO);
}

export async function deleteAddress(userId, addressId) {
  const user = await User.findById(userId);
  if (!user) throw ApiError.unauthorized();

  const addr = user.addresses.id(addressId);
  if (!addr) {
    throw ApiError.notFound('Address not found', 'ADDRESS_NOT_FOUND');
  }

  const wasDefault = addr.isDefault;
  addr.deleteOne();
  if (wasDefault && user.addresses.length > 0) {
    user.addresses[0].isDefault = true;
  }
  await user.save();

  return sortAddresses(user.addresses).map(toAddressDTO);
}

/** Looks up one saved address belonging cleanly to the user for order placement. */
export async function resolveUserAddress(userId, addressId) {
  const user = await User.findById(userId).select('addresses').lean();
  const found = (user?.addresses || []).find((a) => String(a._id) === String(addressId));
  if (!found) {
    throw ApiError.notFound('Address not found', 'ADDRESS_NOT_FOUND');
  }
  return toAddressDTO(found);
}
