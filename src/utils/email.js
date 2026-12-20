import emailjs from '@emailjs/browser';
import { EXCHANGE_RATES } from '../context/CurrencyContext';

// EmailJS settings. The address emails are actually SENT FROM is not set here:
// it's the Gmail account connected to SERVICE_ID in the EmailJS dashboard
// (Email Services). The template must use {{to_email}} as "To Email",
// {{from_name}} as "From Name" and {{reply_to}} as "Reply To".
const SERVICE_ID = 'service_vnv2zdj';
const PUBLIC_KEY = 'BsB9Xsr8nr5Yo-WuD';
const DEFAULT_TEMPLATE_ID = 'template_fcosgki';

// Where customer replies go, and the store's sending identity.
export const STORE_EMAIL = 'kavisharatnayaka@gmail.com';
const STORE_NAME = 'Ambrosia Ceylon';

// Where admin alerts go: new payment slips, low stock, status changes, contact messages.
export const ADMIN_NOTIFICATION_EMAIL = STORE_EMAIL;

// Every email goes through here so they all carry the store's name and reply-to.
const send = (params, templateId = DEFAULT_TEMPLATE_ID) =>
    emailjs.send(SERVICE_ID, templateId, {
        from_name: STORE_NAME,
        reply_to: STORE_EMAIL,
        ...params
    }, PUBLIC_KEY);

// Orders are stored in USD; emails always show rupees. An order placed in rupees
// keeps the rate it was placed at. "Rs." is part of the value, so the EmailJS
// template must not put its own currency sign before {{total_cost}} or {{shipping_cost}}.
const rupees = (usd, order) => {
    const rate = (order?.originalCurrency === 'LKR' && Number(order.exchangeRate)) || EXCHANGE_RATES.LKR;
    return `Rs. ${((Number(usd) || 0) * rate).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/**
 * Sends an order status update email.
 * @param {Object} order - The order object.
 * @param {string} status - The new fulfillment status.
 * @param {string} trackingNumber - Optional tracking number.
 * @returns {Promise}
 */
export const sendStatusEmail = async (order, status, trackingNumber = '') => {
    try {
        let message = '';
        let subject = `Order Update: ${status}`;

        switch (status) {
            case 'Shipped':
                message = `Great news! Your divine essence has been shipped. ${trackingNumber ? `Your tracking number is ${trackingNumber}.` : ''} We hope it brings you joy.`;
                break;
            case 'Delivered':
                message = `Your order #${order.id.slice(0, 8).toUpperCase()} has been successfully delivered. We hope you enjoy the authentic Ceylon Cinnamon experience.`;
                break;
            case 'Cancelled':
                message = `Your order #${order.id.slice(0, 8).toUpperCase()} has been cancelled as requested.`;
                break;
            case 'Refunded':
                message = `We have processed a refund for your order #${order.id.slice(0, 8).toUpperCase()}. The funds should appear in your account soon.`;
                break;
            default:
                message = `The status of your order #${order.id.slice(0, 8).toUpperCase()} has been updated to ${status}.`;
        }

        const totalValue = Number(order.total) || 0;
        const recipientEmail = order.user || order.email || '';
        const recipientName = order.firstName || 'Customer';

        console.log(`[Email Debug] Preparing to send status email:`, {
            status,
            orderId: order.id,
            email: recipientEmail,
            total: totalValue
        });

        if (!recipientEmail) {
            console.error(`[Email Error] No email found for order ${order.id}. Skipping.`);
            return;
        }

        const templateParams = {
            to_name: recipientName,
            to_email: recipientEmail,
            order_id: order.id,
            total_cost: rupees(totalValue, order),
            message: message,
            subject: subject,
            tracking_number: trackingNumber || 'N/A'
        };

        const response = await send(templateParams);
        console.log(`[Email Success] Status email sent for order ${order.id}: ${status}`);

        // Also notify the store admin of the status change
        try {
            const adminParams = {
                ...templateParams,
                to_name: 'Ambrosia Admin',
                to_email: ADMIN_NOTIFICATION_EMAIL,
                message: `Order #${order.id.slice(0, 8).toUpperCase()} (${recipientName}) status changed to ${status}. ${message}`
            };
            await send(adminParams);
            console.log(`[Email Success] Admin status notification sent for order ${order.id}: ${status}`);
        } catch (adminError) {
            console.error(`[Email Error] Failed to send admin status notification for order ${order.id}:`, adminError);
        }

        return response;
    } catch (error) {
        console.error(`[Email Error] Failed to send status email for order ${order.id}:`, error);
        throw error;
    }
};

/**
 * Emails the admin about items that just dropped to/below their reorder point.
 * Never throws — a failed alert must not block the order it came from.
 * @param {Array<{name: string, stock: number}>} alerts
 */
export const sendLowStockAlert = async (alerts) => {
    if (!alerts || alerts.length === 0) return;
    try {
        const lines = alerts.map(a => `${a.name}: ${a.stock} left`).join('\n');
        await send({
            to_name: 'Ambrosia Admin',
            to_email: ADMIN_NOTIFICATION_EMAIL,
            subject: 'Low Stock Alert',
            message: `These items are running low — stock up on the site:\n\n${lines}`
        });
    } catch (error) {
        console.error('Failed to send low-stock alert:', error);
    }
};

// ---- Bank-transfer order emails ----

const shortRef = (id) => id.slice(0, 8).toUpperCase();
// The reference the customer used for their transfer (ORD-XXXXX), else the short id.
const orderRef = (order) => order.paymentReference || `#${shortRef(order.id)}`;
const recipientOf = (order) => order.email || order.user || '';

// Email clients need absolute image URLs; product images are stored as site paths.
const absoluteImageUrl = (path) => {
    if (!path || path.startsWith('http')) return path || '';
    const base = import.meta.env.BASE_URL;
    const clean = path.startsWith(base) ? path.slice(base.length) : path.replace(/^\//, '');
    return `${window.location.origin}${base}${clean}`;
};

// HTML table rows for the order template's {{order_items_html}}.
const orderItemsHtml = (order) => (order.cart || []).map(item => `
    <tr style="vertical-align: top">
        <td style="padding: 24px 8px 0 4px; width: 64px;">
            ${item.image ? `<img width="64" height="64" style="height: 64px; width: 64px; object-fit: cover; border-radius: 4px;" src="${absoluteImageUrl(item.image)}" alt="${item.name}" />` : ''}
        </td>
        <td style="padding: 24px 8px 0 8px;">
            <div style="font-family: 'Playfair Display', serif; font-size: 16px; color: #1a1a1a;">${item.name}</div>
            <div style="font-size: 14px; color: #888; padding-top: 4px">Qty: ${item.quantity} × ${rupees(item.price, order)}</div>
        </td>
        <td style="padding: 24px 4px 0 0; white-space: nowrap; text-align: right;">
            <strong style="color: #5b0e22;">${rupees(item.price * item.quantity, order)}</strong>
        </td>
    </tr>
`).join('');

const orderTemplateParams = (order) => ({
    order_id: order.id,
    order_items_html: orderItemsHtml(order),
    shipping_cost: rupees(order.shippingCost, order),
    total_cost: rupees(order.total, order)
});

/**
 * Customer's order confirmation — sent when the team approves their payment slip.
 * Never throws (a failed email must not undo the approval); returns whether it
 * was sent, so the admin can be told and resend it.
 * @param {Object} order - The order, including its `id`.
 * @returns {Promise<boolean>}
 */
export const sendOrderConfirmationEmail = async (order) => {
    const to = recipientOf(order);
    if (!to) {
        console.error(`No customer email on order ${order.id}; confirmation not sent.`);
        return false;
    }
    try {
        await send({
            ...orderTemplateParams(order),
            to_name: order.firstName || 'Customer',
            to_email: to,
            subject: `Order confirmed ${orderRef(order)}`,
            message: `Your bank transfer for order ${orderRef(order)} has been verified and your order is confirmed. We are preparing your divine essence for dispatch, and will email you again when it ships.`
        });
        return true;
    } catch (error) {
        console.error(`Failed to send confirmation email for order ${order.id}:`, error);
        return false;
    }
};

/**
 * Tells the customer their payment slip was rejected, with the team's reason.
 * Never throws; returns whether it was sent.
 * @returns {Promise<boolean>}
 */
export const sendPaymentRejectedEmail = async (order, reason = '') => {
    const to = recipientOf(order);
    if (!to) return false;
    try {
        await send({
            ...orderTemplateParams(order),
            to_name: order.firstName || 'Customer',
            to_email: to,
            subject: `Payment not verified ${orderRef(order)}`,
            message: `We couldn't verify the bank transfer for your order ${orderRef(order)}, so it has not been placed.${reason ? ` Reason: ${reason}.` : ''} Please reply to this email if you believe this is a mistake.`
        });
        return true;
    } catch (error) {
        console.error(`Failed to send rejection email for order ${order.id}:`, error);
        return false;
    }
};

/**
 * Tells the customer their order and payment slip arrived and are being checked.
 * Never throws.
 */
export const sendOrderReceivedEmail = async (order) => {
    const to = recipientOf(order);
    if (!to) return;
    try {
        await send({
            ...orderTemplateParams(order),
            to_name: order.firstName || 'Customer',
            to_email: to,
            subject: `Order received ${orderRef(order)}`,
            message: `Thank you for your order ${orderRef(order)}. We have received your payment slip and will verify your bank transfer shortly. You'll get another email as soon as your order is confirmed.`
        });
    } catch (error) {
        console.error(`Failed to send order-received email for order ${order.id}:`, error);
    }
};

/**
 * Alerts the admin that a customer submitted a bank-transfer slip to review.
 * Never throws.
 */
export const sendSlipReceivedAdminEmail = async (order) => {
    try {
        await send({
            ...orderTemplateParams(order),
            to_name: 'Ambrosia Admin',
            to_email: ADMIN_NOTIFICATION_EMAIL,
            reply_to: recipientOf(order) || STORE_EMAIL,
            subject: `Payment slip to review ${orderRef(order)}`,
            message: `${order.firstName} ${order.lastName} (${recipientOf(order)}) placed order ${orderRef(order)} and uploaded a bank-transfer slip for ${rupees(order.total, order)}. Review it in the admin panel under Orders → Payment approval.`
        });
    } catch (error) {
        console.error(`Failed to send slip alert for order ${order.id}:`, error);
    }
};
