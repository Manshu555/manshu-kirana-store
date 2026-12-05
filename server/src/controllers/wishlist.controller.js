import { addToWishlist, getWishlist, removeFromWishlist } from '../services/wishlist.service.js';

export async function fetchWishlist(req, res) {
  const data = await getWishlist(req.user._id);
  res.json({ success: true, data });
}

export async function postWishlistItem(req, res) {
  const data = await addToWishlist(req.user._id, req.valid.params.productId);
  res.json({ success: true, data });
}

export async function deleteWishlistItem(req, res) {
  const data = await removeFromWishlist(req.user._id, req.valid.params.productId);
  res.json({ success: true, data });
}
