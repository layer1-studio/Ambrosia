// Shared product helpers for the storefront and admin: display order, pack sizes,
// and cart line identity.

// Products always appear in this order on both sites; anything not listed
// (e.g. a product the admin adds later) follows, in its existing order.
export const PRODUCT_ORDER = ['kuveni-reserve', 'ravana-blend', 'divine-essence'];

export const sortProducts = (products) => {
    const rank = (p) => {
        const i = PRODUCT_ORDER.indexOf(p.id);
        return i === -1 ? PRODUCT_ORDER.length : i;
    };
    return [...products].sort((a, b) => rank(a) - rank(b));
};

// Starting pack sizes (USD prices from the Ambrosia Ceylon price list) for products
// whose Firestore record has no `sizes` field yet. Stock starts at the product's
// current stock until the admin sets real values; saving the product in admin
// writes the sizes to Firestore, after which these are ignored.
// Keep in sync with DEFAULT_SIZES in functions/index.js, which prices payments.
export const DEFAULT_SIZES = {
    'kuveni-reserve': [{ label: '80g', price: 15 }, { label: '50g', price: 10 }, { label: '12g', price: 5 }],
    'ravana-blend': [{ label: '50g', price: 14 }, { label: '25g', price: 10 }],
    'divine-essence': [{ label: '30ml', price: 10 }, { label: '15ml', price: 5 }]
};

// A product's pack sizes as [{ label, price, stock }]. An empty array means the
// product is sold as a single item with its top-level price/stock.
export const getSizes = (product) => {
    if (!product) return [];
    if (Array.isArray(product.sizes)) {
        return product.sizes
            .filter(s => s && String(s.label || '').trim())
            .map(s => ({ label: String(s.label).trim(), price: Number(s.price) || 0, stock: Number(s.stock) || 0 }));
    }
    return (DEFAULT_SIZES[product.id] || []).map(s => ({
        ...s,
        stock: Number(product.stock) || 0
    }));
};

// Lowest price across sizes — what the product is shown "from" before a size is picked.
export const fromPrice = (product) => {
    const sizes = getSizes(product);
    return sizes.length ? Math.min(...sizes.map(s => s.price)) : Number(product.price) || 0;
};

export const totalStock = (product) => {
    const sizes = getSizes(product);
    return sizes.length ? sizes.reduce((sum, s) => sum + s.stock, 0) : Number(product.stock) || 0;
};

// Builds the cart line for a product (and chosen size). Different sizes of the same
// product are separate cart lines, keyed by `cartId`.
export const toCartItem = (product, size) => ({
    ...product,
    price: size ? size.price : Number(product.price) || 0,
    size: size ? size.label : null,
    cartId: size ? `${product.id}__${size.label}` : product.id
});

export const cartKey = (item) => item.cartId || item.id;

// "Kuveni's Reserve — 80g", for order records, emails and receipts.
export const lineName = (item) => {
    if (item.isGiftPack) return `${item.name} (${giftPackSummary(item)})`;
    return item.size ? `${item.name} — ${item.size}` : item.name;
};

// ---- Custom gift packs ----
// A gift pack is one cart line holding several catalogue items (`contents`), packed
// together by the team. Its price is the sum of its contents plus FEE (USD).
// Keep these limits in sync with GIFT_PACK in functions/index.js.
export const GIFT_PACK = {
    MIN_ITEMS: 2,
    MAX_ITEMS: 6,
    FEE: 0,
    MESSAGE_MAX: 200
};

export const giftPackItemCount = (contents) => contents.reduce((n, c) => n + c.quantity, 0);

export const giftPackPrice = (contents) =>
    contents.reduce((sum, c) => sum + c.price * c.quantity, 0) + GIFT_PACK.FEE;

// contents: [{ id, name, size, price, quantity, image }]
export const makeGiftPack = (contents, giftMessage = '') => ({
    id: 'gift-pack',
    cartId: `gift-pack__${Date.now()}`,
    name: 'Custom Gift Pack',
    isGiftPack: true,
    size: null,
    image: contents[0]?.image || null,
    contents: contents.map(({ id, name, size, price, quantity, image }) => ({ id, name, size: size || null, price, quantity, image: image || null })),
    giftMessage: giftMessage.trim().slice(0, GIFT_PACK.MESSAGE_MAX),
    price: giftPackPrice(contents)
});

// What each cart line takes out of stock: regular lines as-is, gift packs as their
// contents (times however many of that pack were ordered). `line` points back to
// the cart line, so an unavailable item can be traced to what to remove.
export const stockLines = (cartItems) => cartItems.flatMap(item =>
    item.isGiftPack
        ? (item.contents || []).map(c => ({ id: c.id, size: c.size, name: c.name, quantity: c.quantity * item.quantity, line: item }))
        : [{ id: item.id, size: item.size, name: item.name, quantity: item.quantity, line: item }]
);

// "Kuveni's Reserve 80g ×2, Divine Essence 15ml ×1"
export const giftPackSummary = (item) =>
    (item.contents || []).map(c => `${c.name}${c.size ? ` ${c.size}` : ''} ×${c.quantity}`).join(', ');

// Storefront names for product categories, after the five senses. The stored
// category values (and the admin's category list) stay as they are.
// "Sticks" is a legacy value some records still use for quills.
export const SENSE_LABELS = { Quills: 'Taste', Sticks: 'Taste', Powder: 'Smell', Wellness: 'Touch' };

export const categoryLabel = (category) => SENSE_LABELS[category] || category;
