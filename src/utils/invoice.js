import { doc, setDoc } from 'firebase/firestore';
import { SHIPPING_OPTIONS, shippingLabel } from './shipping';

// Invoices: one shared record per order, shown in the order emails and on the
// public invoice page (/#/invoice/<order id>), where the customer can save it as a PDF.
//
// The record lives in Firestore `invoices/<order id>`. Orders themselves are
// admin-only, so the invoice holds just what the customer needs to see. The
// order id is a random Firestore id, so the link can't be guessed.

export const INVOICE_STATUS = {
    PENDING: 'pending',   // slip uploaded, payment not yet verified
    PAID: 'paid',         // payment approved by the team
    REJECTED: 'rejected'  // payment could not be verified
};

export const STATUS_TEXT = {
    pending: {
        badge: 'Payment approval pending',
        terms: 'Bank transfer · slip received, awaiting verification'
    },
    paid: {
        badge: 'Paid · payment approved',
        terms: 'Paid by bank transfer'
    },
    rejected: {
        badge: 'Payment not verified',
        terms: 'Bank transfer · not verified'
    }
};

export const STORE_DETAILS = {
    bankName: 'Ratnayaka Estates (Pvt) Ltd · Bank of Ceylon',
    accountNo: '97551600',
    phone: '+94 777 339 119',
    tagline: 'Ambrosia Ceylon · Pure Ceylon cinnamon from the southern hills of Sri Lanka',
    site: 'https://ambrosiaceylon.com'
};

const CURRENCY_NAMES = {
    USD: 'US dollars',
    LKR: 'Sri Lankan rupees',
    EUR: 'euros',
    GBP: 'British pounds',
    AUD: 'Australian dollars',
    CAD: 'Canadian dollars'
};

export const invoiceUrl = (orderId) => `${STORE_DETAILS.site}/#/invoice/${orderId}`;

export const formatAmount = (n) =>
    (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Firestore Timestamp, ISO string, or (just after checkout) a serverTimestamp()
// placeholder, which isn't a date yet, so it falls back to now.
const toDate = (value) => {
    if (value && typeof value.toDate === 'function') return value.toDate();
    const d = new Date(value);
    return value && !Number.isNaN(d.getTime()) ? d : new Date();
};

/**
 * Saves (or replaces) the invoice for an order. Never throws: a missing invoice
 * must not block checkout or a payment review.
 */
export const saveInvoice = async (db, order, status) => {
    try {
        await setDoc(doc(db, 'invoices', order.id), buildInvoice(order, status));
        return true;
    } catch (error) {
        console.error(`Could not save invoice for order ${order.id}:`, error);
        return false;
    }
};

export const formatInvoiceDate = (iso) =>
    new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

// Cart lines store "Name — Size"; the invoice shows name and size in separate columns.
const baseName = (item) => {
    const suffix = item.size ? ` — ${item.size}` : '';
    return suffix && item.name?.endsWith(suffix) ? item.name.slice(0, -suffix.length) : (item.name || '');
};

const describe = (item) => {
    if (!item.isGiftPack) return '';
    const contents = (item.contents || [])
        .map(c => `${c.quantity > 1 ? `${c.quantity} × ` : ''}${c.name}${c.size ? ` (${c.size})` : ''}`)
        .join(', ');
    return ['Gift pack', contents].filter(Boolean).join(': ');
};

// The delivery option the customer picked, e.g. "Standard delivery — Within Colombo."
const deliveryNote = (order, delivery) => {
    const option = SHIPPING_OPTIONS.find(o => o.id === order.shippingMethod);
    if (option) return `${shippingLabel(option)}.`;
    return delivery === 0 ? 'Free delivery.' : '';
};

/**
 * Builds the invoice record for an order, in the customer's checkout currency.
 * Prices on orders are stored in USD; `exchangeRate` is what the customer saw.
 * @param {Object} order - The order, including its `id`.
 * @param {string} status - One of INVOICE_STATUS.
 */
export const buildInvoice = (order, status = INVOICE_STATUS.PENDING) => {
    const currency = order.originalCurrency || 'USD';
    const rate = Number(order.exchangeRate) || 1;
    const convert = (usd) => Math.round((Number(usd) || 0) * rate * 100) / 100;

    const items = (order.cart || []).map(item => ({
        name: baseName(item),
        description: describe(item),
        size: item.isGiftPack ? '' : (item.size || ''),
        quantity: Number(item.quantity) || 0,
        unitPrice: convert(item.price),
        amount: convert((Number(item.price) || 0) * (Number(item.quantity) || 0))
    }));

    const subtotal = items.reduce((n, i) => n + i.amount, 0);
    const delivery = convert(order.shippingCost);
    const address = [order.address, order.city, [order.state, order.zip].filter(Boolean).join(' '), order.country]
        .map(s => (s || '').trim())
        .filter(Boolean)
        .join(', ');

    return {
        orderId: order.id,
        invoiceNo: order.paymentReference || `ORD-${order.id.slice(0, 5).toUpperCase()}`,
        date: toDate(order.created_at).toISOString(),
        customerName: [order.firstName, order.lastName].filter(Boolean).join(' ') || 'Customer',
        address,
        email: order.email || order.user || '',
        currency,
        currencyName: CURRENCY_NAMES[currency] || currency,
        items,
        totalQuantity: items.reduce((n, i) => n + i.quantity, 0),
        subtotal: Math.round(subtotal * 100) / 100,
        delivery,
        total: Math.round((subtotal + delivery) * 100) / 100,
        deliveryNote: deliveryNote(order, delivery),
        status
    };
};

// ---------------------------------------------------------------------------
// Email HTML. Email clients ignore <style> blocks and modern CSS, so everything
// is tables with inline styles. The EmailJS template body is just {{{body_html}}}.
// ---------------------------------------------------------------------------

const MAROON = '#560a1e';
const CREAM = '#e6dcc9';
const GOLD = '#a87b2f';
const INK = '#560a1e';
const FONT = "'Outfit', 'Helvetica Neue', Helvetica, Arial, sans-serif";
const LOGO = `${STORE_DETAILS.site}/images/ambrosia-icon-cream.png`;

export const escapeHtml = (s) => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const label = (text, align = 'left') =>
    `<div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${INK};text-align:${align};">${text}</div>`;

const header = (right) => `
<tr><td style="background:${MAROON};padding:32px 40px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    <td style="vertical-align:middle;width:180px;text-align:center;">
      <img src="${LOGO}" width="54" height="95" alt="Ambrosia Ceylon" style="display:block;margin:0 auto 10px;border:0;">
      <div style="font-family:Georgia,'Times New Roman',serif;color:${CREAM};font-size:18px;letter-spacing:4px;">AMBROSIA</div>
      <div style="color:${CREAM};font-size:10px;letter-spacing:4px;margin-top:2px;">CEYLON</div>
    </td>
    <td style="vertical-align:middle;text-align:right;">${right}</td>
  </tr></table>
</td></tr>`;

const footer = () => `
<tr><td style="padding:18px 40px 28px;text-align:center;font-size:12px;color:${INK};">${escapeHtml(STORE_DETAILS.tagline)}</td></tr>`;

const shell = (rows) => `
<div style="margin:0;padding:24px 0;background:#f3efe8;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;margin:0 auto;background:${CREAM};font-family:${FONT};color:${INK};">
${rows}
</table>
</div>`;

const statusBanner = (status) => {
    const colors = {
        pending: { bg: '#f6e7c1', fg: '#7a5410' },
        paid: { bg: '#dcebd9', fg: '#2f5d2a' },
        rejected: { bg: '#f3d6d6', fg: '#7c1c1c' }
    }[status] || { bg: '#eee', fg: INK };
    return `<div style="display:inline-block;margin-top:14px;padding:6px 14px;background:${colors.bg};color:${colors.fg};font-size:11px;letter-spacing:2px;text-transform:uppercase;font-weight:600;">${STATUS_TEXT[status]?.badge || ''}</div>`;
};

/**
 * The invoice as email HTML, with a personal note above it and a link to the
 * downloadable PDF version.
 * @param {Object} invoice - From buildInvoice().
 * @param {Object} opts - { greetingName, intro }
 */
export const invoiceEmailHtml = (invoice, { greetingName, intro } = {}) => {
    const cur = invoice.currency;
    const rows = invoice.items.map(item => `
      <tr>
        <td style="padding:14px 0;border-bottom:1px solid #cdbfa6;vertical-align:top;">
          <div style="font-size:14px;letter-spacing:2px;text-transform:uppercase;">${escapeHtml(item.name)}</div>
          ${item.description ? `<div style="font-size:12px;color:#7a5347;margin-top:4px;">${escapeHtml(item.description)}</div>` : ''}
        </td>
        <td style="padding:14px 6px;border-bottom:1px solid #cdbfa6;vertical-align:top;font-size:13px;text-align:center;">${escapeHtml(item.size)}</td>
        <td style="padding:14px 6px;border-bottom:1px solid #cdbfa6;vertical-align:top;font-size:13px;text-align:center;">${item.quantity}</td>
        <td style="padding:14px 6px;border-bottom:1px solid #cdbfa6;vertical-align:top;font-size:13px;text-align:right;white-space:nowrap;">${formatAmount(item.unitPrice)}</td>
        <td style="padding:14px 0;border-bottom:1px solid #cdbfa6;vertical-align:top;font-size:13px;text-align:right;white-space:nowrap;font-weight:600;">${formatAmount(item.amount)}</td>
      </tr>`).join('');

    const right = `
      <div style="color:${CREAM};font-size:34px;letter-spacing:6px;font-weight:300;">INVOICE</div>
      <div style="display:inline-block;margin-top:10px;padding:4px 10px;border:1px solid ${CREAM};color:${CREAM};font-size:12px;letter-spacing:3px;">${escapeHtml(invoice.invoiceNo)}</div>`;

    return shell(`
${header(right)}
<tr><td style="padding:28px 40px 6px;font-size:15px;line-height:1.6;">
  <p style="margin:0 0 10px;">Dear ${escapeHtml(greetingName || invoice.customerName)},</p>
  <p style="margin:0;">${escapeHtml(intro || '')}</p>
  ${statusBanner(invoice.status)}
  <p style="margin:18px 0 0;">
    <a href="${invoiceUrl(invoice.orderId)}" style="display:inline-block;background:${MAROON};color:${CREAM};text-decoration:none;padding:11px 22px;font-size:12px;letter-spacing:2px;text-transform:uppercase;">Download invoice (PDF)</a>
  </p>
</td></tr>
<tr><td style="padding:28px 40px 0;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    <td style="vertical-align:top;">
      ${label('Billed to')}
      <div style="font-size:18px;margin-top:8px;">${escapeHtml(invoice.customerName)}</div>
      <div style="font-size:13px;margin-top:4px;">${escapeHtml(invoice.address)}</div>
    </td>
    <td style="vertical-align:top;text-align:right;">
      ${label('Invoice date', 'right')}
      <div style="font-size:18px;margin-top:8px;">${formatInvoiceDate(invoice.date)}</div>
      <div style="font-size:13px;margin-top:4px;">${STATUS_TEXT[invoice.status]?.terms || ''}</div>
    </td>
  </tr></table>
  <div style="border-top:1px solid ${MAROON};margin:24px 0 0;height:1px;line-height:1px;font-size:1px;">&nbsp;</div>
</td></tr>
<tr><td style="padding:16px 40px 0;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr>
      <td style="padding-bottom:10px;border-bottom:1px solid ${MAROON};">${label('Item')}</td>
      <td style="padding:0 6px 10px;border-bottom:1px solid ${MAROON};width:64px;">${label('Size', 'center')}</td>
      <td style="padding:0 6px 10px;border-bottom:1px solid ${MAROON};width:44px;">${label('Qty', 'center')}</td>
      <td style="padding:0 6px 10px;border-bottom:1px solid ${MAROON};width:96px;white-space:nowrap;">${label('Unit price', 'right')}</td>
      <td style="padding:0 0 10px 6px;border-bottom:1px solid ${MAROON};width:96px;">${label('Amount', 'right')}</td>
    </tr>
    ${rows}
  </table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;">
    <tr><td style="padding:6px 0;text-align:right;">${label('Subtotal', 'right')}</td><td style="padding:6px 0;text-align:right;width:130px;font-size:14px;">${formatAmount(invoice.subtotal)}</td></tr>
    <tr><td style="padding:6px 0;text-align:right;">${label('Delivery', 'right')}</td><td style="padding:6px 0;text-align:right;font-size:14px;">${formatAmount(invoice.delivery)}</td></tr>
    <tr><td style="padding:10px 0;text-align:right;">${label(`Total ${cur}`, 'right')}</td><td style="padding:10px 0;text-align:right;font-size:26px;font-weight:600;">${formatAmount(invoice.total)}</td></tr>
  </table>
  <div style="text-align:right;font-size:12px;">All prices in ${escapeHtml(invoice.currencyName)}. ${escapeHtml(invoice.deliveryNote)}</div>
</td></tr>
<tr><td style="padding:26px 40px 0;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${MAROON};">
    <tr>
      <td style="padding:20px 24px;vertical-align:top;font-size:13px;line-height:1.8;">
        ${label('Payment')}
        <div style="margin-top:6px;">${escapeHtml(STORE_DETAILS.bankName)}</div>
        <div>Account no. <strong>${STORE_DETAILS.accountNo}</strong></div>
        <div>Please quote <strong>${escapeHtml(invoice.invoiceNo)}</strong> with your payment.</div>
      </td>
      <td style="padding:20px 24px;vertical-align:top;text-align:right;">
        ${label('Questions', 'right')}
        <div style="font-size:18px;margin-top:8px;white-space:nowrap;">${STORE_DETAILS.phone}</div>
      </td>
    </tr>
  </table>
</td></tr>
${footer()}`);
};

/**
 * Plain branded email (status updates, alerts) in the same look as the invoice.
 * @param {Object} opts - { greetingName, message, orderNo }
 */
export const simpleEmailHtml = ({ greetingName, message, orderNo } = {}) => {
    const right = orderNo
        ? `<div style="display:inline-block;padding:4px 10px;border:1px solid ${CREAM};color:${CREAM};font-size:12px;letter-spacing:3px;">${escapeHtml(orderNo)}</div>`
        : '';
    return shell(`
${header(right)}
<tr><td style="padding:32px 40px 10px;font-size:15px;line-height:1.7;">
  <p style="margin:0 0 14px;">Dear ${escapeHtml(greetingName || 'Customer')},</p>
  <p style="margin:0;white-space:pre-line;">${escapeHtml(message || '')}</p>
  <p style="margin:24px 0 0;font-size:13px;">Questions? Reply to this email or call ${STORE_DETAILS.phone}.</p>
</td></tr>
${footer()}`);
};
