// Bank-transfer payments: the customer transfers the order total, uploads the
// payment slip at checkout, and the team approves or rejects it in admin.
// An order only counts (stock taken, confirmation email sent, revenue shown)
// once it has been approved.

// Account shown to customers at checkout.
// TODO: replace these placeholders with Ambrosia Ceylon's real account details.
export const BANK_DETAILS = [
    { label: 'Account name', value: '[Account name]' },
    { label: 'Bank', value: '[Bank name]' },
    { label: 'Branch', value: '[Branch]' },
    { label: 'Account number', value: '[Account number]' },
    { label: 'SWIFT / BIC', value: '[SWIFT code]' }
];

export const PAYMENT_STATUS = {
    AWAITING: 'Awaiting approval',
    PAID: 'Paid',
    REJECTED: 'Rejected',
    UNPAID: 'Unpaid'
};

// Slip uploads: images or PDF, up to 5 MB. Keep in sync with storage.rules.
export const SLIP_MAX_BYTES = 5 * 1024 * 1024;
export const SLIP_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,application/pdf';

export const validateSlip = (file) => {
    if (!file) return 'Please upload your payment slip.';
    const okType = file.type.startsWith('image/') || file.type === 'application/pdf';
    if (!okType) return 'The slip must be an image (JPG, PNG) or a PDF.';
    if (file.size > SLIP_MAX_BYTES) return 'The slip must be smaller than 5 MB.';
    return '';
};

// Storage path for an order's slip, e.g. paymentSlips/abc123/1699999999-receipt.jpg
export const slipPath = (orderId, file) =>
    `paymentSlips/${orderId}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, '_').slice(-80)}`;

// Orders awaiting approval or rejected aren't real sales yet — leave them out of
// revenue, customer totals and the regular order lists.
export const isCapturedOrder = (order) =>
    order.paymentStatus !== PAYMENT_STATUS.AWAITING && order.paymentStatus !== PAYMENT_STATUS.REJECTED;
