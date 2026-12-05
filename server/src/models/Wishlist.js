import mongoose from 'mongoose';

export const WISHLIST_MAX = 200;

const wishlistSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    products: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
      default: [],
      validate: [
        {
          validator: (list) => Array.isArray(list) && list.length <= WISHLIST_MAX,
          message: `Wishlist cannot exceed ${WISHLIST_MAX} items`,
        },
        {
          validator: (list) => {
            if (!Array.isArray(list)) return true;
            const seen = new Set();
            for (const id of list) {
              const s = String(id);
              if (seen.has(s)) return false;
              seen.add(s);
            }
            return true;
          },
          message: 'Duplicate products are not allowed in wishlist',
        },
      ],
    },
  },
  { timestamps: true },
);

export const Wishlist = mongoose.model('Wishlist', wishlistSchema);
