import { makeGiftPack, stockLines, giftPackPrice, getSizes, sortProducts, lineName } from './products';

describe('product helpers', () => {
    test('orders products Kuveni, Ravana, Divine, then anything else', () => {
        const ids = sortProducts([{ id: 'soap' }, { id: 'divine-essence' }, { id: 'kuveni-reserve' }, { id: 'ravana-blend' }]).map(p => p.id);
        expect(ids).toEqual(['kuveni-reserve', 'ravana-blend', 'divine-essence', 'soap']);
    });

    test('uses saved sizes, falling back to the price-list defaults', () => {
        expect(getSizes({ id: 'divine-essence', stock: 7 })).toEqual([
            { label: '30ml', price: 10, stock: 7 },
            { label: '15ml', price: 5, stock: 7 }
        ]);
        expect(getSizes({ id: 'divine-essence', sizes: [] })).toEqual([]);
    });
});

describe('gift packs', () => {
    const contents = [
        { id: 'kuveni-reserve', name: "Kuveni's Reserve", size: '80g', price: 15, quantity: 2 },
        { id: 'divine-essence', name: 'Divine Essence', size: '30ml', price: 10, quantity: 1 }
    ];

    test('is priced as the sum of its contents', () => {
        expect(giftPackPrice(contents)).toBe(40);
        expect(makeGiftPack(contents, '  Happy birthday  ').giftMessage).toBe('Happy birthday');
    });

    test('takes its contents out of stock, times the number of packs', () => {
        const pack = { ...makeGiftPack(contents), quantity: 2 };
        const regular = { id: 'kuveni-reserve', name: "Kuveni's Reserve", size: '80g', quantity: 1 };
        const lines = stockLines([pack, regular]).map(({ id, size, quantity }) => ({ id, size, quantity }));
        expect(lines).toEqual([
            { id: 'kuveni-reserve', size: '80g', quantity: 4 },
            { id: 'divine-essence', size: '30ml', quantity: 2 },
            { id: 'kuveni-reserve', size: '80g', quantity: 1 }
        ]);
    });

    test('names its contents in order records and emails', () => {
        expect(lineName(makeGiftPack(contents))).toBe("Custom Gift Pack (Kuveni's Reserve 80g ×2, Divine Essence 30ml ×1)");
    });
});
