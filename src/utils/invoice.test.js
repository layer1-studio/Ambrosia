import { buildInvoice, invoiceEmailHtml, INVOICE_STATUS } from './invoice';

const order = {
    id: 'abcdefgh1234',
    firstName: 'Nimal',
    lastName: 'Perera',
    email: 'customer@example.com',
    address: '12 Galle Road',
    city: 'Colombo',
    zip: '00300',
    country: 'Sri Lanka',
    paymentReference: 'ORD-ABCDE',
    originalCurrency: 'LKR',
    exchangeRate: 300,
    shippingCost: 5,
    created_at: '2026-12-20T10:00:00Z',
    cart: [
        { name: "Kuveni's Reserve — 100g", size: '100g', quantity: 2, price: 24 },
        { name: 'Gift box', isGiftPack: true, quantity: 1, price: 30,
          contents: [{ name: 'Divine Essence', size: '15ml', quantity: 1 }, { name: "Ravana's Blend", size: '50g', quantity: 2 }] }
    ]
};

describe('buildInvoice', () => {
    test('converts to the checkout currency and adds up', () => {
        const inv = buildInvoice(order);
        expect(inv.currency).toBe('LKR');
        expect(inv.currencyName).toBe('Sri Lankan rupees');
        expect(inv.items[0]).toMatchObject({ name: "Kuveni's Reserve", size: '100g', quantity: 2, unitPrice: 7200, amount: 14400 });
        expect(inv.subtotal).toBe(14400 + 9000);
        expect(inv.delivery).toBe(1500);
        expect(inv.total).toBe(24900);
        expect(inv.totalQuantity).toBe(3);
        expect(inv.invoiceNo).toBe('ORD-ABCDE');
        expect(inv.address).toBe('12 Galle Road, Colombo, 00300, Sri Lanka');
        expect(inv.status).toBe(INVOICE_STATUS.PENDING);
        expect(inv.deliveryNote).toBe('');
        expect(buildInvoice({ ...order, shippingMethod: 'express-colombo' }).deliveryNote).toBe('Express delivery — Within Colombo.');
    });

    test('gift packs list their contents as the description', () => {
        const gift = buildInvoice(order).items[1];
        expect(gift.size).toBe('');
        expect(gift.description).toBe("Gift pack: Divine Essence (15ml), 2 × Ravana's Blend (50g)");
    });

    test('falls back to USD for older orders without a currency', () => {
        const inv = buildInvoice({ ...order, originalCurrency: undefined, exchangeRate: undefined });
        expect(inv.currency).toBe('USD');
        expect(inv.total).toBe(83);
    });

    test('email shows the status and escapes customer text', () => {
        const html = invoiceEmailHtml(buildInvoice({ ...order, firstName: '<b>x</b>' }, INVOICE_STATUS.PAID), { intro: 'Hi' });
        expect(html).toContain('Paid · payment approved');
        expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
        expect(html).toContain('TOTAL LKR'.replace('TOTAL', 'Total'));
    });
});
