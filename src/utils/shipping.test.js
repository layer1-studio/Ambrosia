import { EXCHANGE_RATES } from '../context/CurrencyContext';
import { SHIPPING_OPTIONS, DEFAULT_SHIPPING_ID, shippingOption, shippingLabel, shippingCostUSD } from './shipping';

const inLKR = (usd) => Math.round(usd * EXCHANGE_RATES.LKR * 100) / 100;

describe('delivery options', () => {
    test('has the four Sri Lanka rates', () => {
        expect(SHIPPING_OPTIONS.map(o => [o.speed, o.zone, o.lkr])).toEqual([
            ['Standard', 'Within Colombo', 500],
            ['Standard', 'Island-wide (outside Colombo)', 1000],
            ['Express', 'Within Colombo', 1500],
            ['Express', 'Island-wide (outside Colombo)', 2000]
        ]);
    });

    test('each rate converts back to its exact rupee amount', () => {
        SHIPPING_OPTIONS.forEach(o => expect(inLKR(shippingCostUSD(o))).toBe(o.lkr));
    });

    test('defaults to standard delivery within Colombo', () => {
        expect(shippingOption(DEFAULT_SHIPPING_ID).lkr).toBe(500);
        expect(shippingOption('unknown').lkr).toBe(500);
    });

    test('labels read naturally for the order record', () => {
        expect(shippingLabel(shippingOption('express-island'))).toBe('Express delivery — Island-wide (outside Colombo)');
    });
});
