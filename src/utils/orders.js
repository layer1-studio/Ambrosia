// Order-writing helpers shared by the storefront checkout and the admin
// "New order" page, so both take stock and record lines the same way.
import { doc } from 'firebase/firestore';
import { getSizes, stockLines, lineName } from './products';

// Inside a Firestore transaction: checks every cart line is still available and
// takes its quantity out of stock (per pack size; gift packs by their contents).
// Returns low-stock alerts as [{ name, stock }]. If anything is no longer available
// it throws an error whose `missingItems` lists the affected cart lines.
// All reads happen before any write, as Firestore transactions require.
export const reserveStock = async (transaction, db, cartItems) => {
    // What actually leaves the shelf: regular lines plus each gift pack's
    // contents. Several of these can be sizes of the same product, so read
    // each product once and apply all of its lines together.
    const shelfLines = stockLines(cartItems);
    const productIds = [...new Set(shelfLines.map(item => item.id))];
    const productRefs = productIds.map(id => doc(db, 'products', id));
    const productSnaps = await Promise.all(productRefs.map(ref => transaction.get(ref)));

    const products = {};
    productSnaps.forEach((snap, i) => {
        if (snap.exists()) products[productIds[i]] = { ref: productRefs[i], data: snap.data() };
    });

    // A line is unavailable if its product was deleted, or its size was removed.
    // For a gift pack, any unavailable item makes the whole pack unavailable.
    const missing = [...new Set(shelfLines.filter(item => {
        const product = products[item.id];
        if (!product) return true;
        const sizes = getSizes({ id: item.id, ...product.data });
        return sizes.length > 0 && !sizes.some(s => s.label === item.size);
    }).map(item => item.line))];

    if (missing.length > 0) {
        const err = new Error('Some items are no longer available.');
        err.missingItems = missing;
        throw err;
    }

    const lowStockAlerts = [];
    productIds.forEach(id => {
        const { ref, data } = products[id];
        const lines = shelfLines.filter(item => item.id === id);
        const qtyFor = (matches) => lines.filter(matches).reduce((n, item) => n + item.quantity, 0);
        // Admin sets this per-product in the Products panel (defaults to 10).
        const reorderPoint = Number(data.reorderPoint) || 10;
        const sizes = getSizes({ id, ...data });

        if (sizes.length > 0) {
            const updatedSizes = sizes.map(s => ({ ...s, stock: s.stock - qtyFor(item => item.size === s.label) }));
            transaction.update(ref, {
                sizes: updatedSizes,
                stock: updatedSizes.reduce((n, s) => n + s.stock, 0)
            });
            updatedSizes.forEach(s => {
                if (lines.some(item => item.size === s.label) && s.stock <= reorderPoint) {
                    lowStockAlerts.push({ name: `${data.name} — ${s.label}`, stock: s.stock });
                }
            });
        } else {
            const newStock = (Number(data.stock) || 0) - qtyFor(() => true);
            transaction.update(ref, { stock: newStock });
            if (newStock <= reorderPoint) {
                lowStockAlerts.push({ name: data.name, stock: newStock });
            }
        }
    });

    return lowStockAlerts;
};

// The `cart` field stored on an order: one entry per line, with gift packs
// carrying their contents and message for the team to pack.
export const orderCartRecord = (cartItems) => cartItems.map(item => ({
    id: item.id,
    name: item.isGiftPack ? item.name : lineName(item),
    size: item.size || null,
    quantity: item.quantity,
    price: item.price,
    image: item.image || null,
    ...(item.isGiftPack && {
        isGiftPack: true,
        contents: item.contents.map(({ id, name, size, quantity, price }) => ({ id, name, size, quantity, price })),
        giftMessage: item.giftMessage || ''
    })
}));
