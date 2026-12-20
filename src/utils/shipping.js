// Delivery options at checkout. Ambrosia delivers within Sri Lanka only.
// Rates are set in Sri Lankan rupees; the site stores money in USD (its base
// currency), so each rate is converted with the same LKR rate the price display
// uses — a customer viewing in LKR sees exactly these rupee amounts.
import { EXCHANGE_RATES } from '../context/CurrencyContext';

export const DELIVERY_COUNTRY = 'Sri Lanka';

export const SHIPPING_OPTIONS = [
    { id: 'standard-colombo', speed: 'Standard', zone: 'Within Colombo', lkr: 500 },
    { id: 'standard-island', speed: 'Standard', zone: 'Island-wide (outside Colombo)', lkr: 1000 },
    { id: 'express-colombo', speed: 'Express', zone: 'Within Colombo', lkr: 1500 },
    { id: 'express-island', speed: 'Express', zone: 'Island-wide (outside Colombo)', lkr: 2000 }
];

export const DEFAULT_SHIPPING_ID = SHIPPING_OPTIONS[0].id;

export const shippingOption = (id) =>
    SHIPPING_OPTIONS.find(o => o.id === id) || SHIPPING_OPTIONS[0];

// "Standard delivery — Within Colombo"
export const shippingLabel = (option) => `${option.speed} delivery — ${option.zone}`;

// The option's charge in the site's base currency (USD).
export const shippingCostUSD = (option) => option.lkr / EXCHANGE_RATES.LKR;
