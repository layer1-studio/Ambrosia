import emailjs from '@emailjs/browser';
import { EXCHANGE_RATES } from '../context/CurrencyContext';
import { buildInvoice, invoiceEmailHtml, simpleEmailHtml, INVOICE_STATUS } from './invoice';

// EmailJS settings. The address emails are actually SENT FROM is not set here:
// it's the Gmail account connected to SERVICE_ID in the EmailJS dashboard
// (Email Services). The template must use {{to_email}} as "To Email",
// {{from_name}} as "From Name", {{reply_to}} as "Reply To", {{subject}} as
// "Subject", and its whole content must be {{{body_html}}}: every email's
// HTML is built here (see utils/invoice.js).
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

// Orders are stored in USD; amounts in alerts and status emails are in rupees. An order placed in rupees
// keeps the rate it was placed at. (The invoice itself uses the currency the
// customer checked out in; see buildInvoice.)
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
            tracking_number: trackingNumber || 'N/A',
            body_html: simpleEmailHtml({ greetingName: recipientName, message, orderNo: `#${order.id.slice(0, 8).toUpperCase()}` })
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
            adminParams.body_html = simpleEmailHtml({ greetingName: 'Ambrosia team', message: adminParams.message, orderNo: `#${order.id.slice(0, 8).toUpperCase()}` });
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
        const message = `These items are running low — stock up on the site:\n\n${lines}`;
        await send({
            to_name: 'Ambrosia Admin',
            to_email: ADMIN_NOTIFICATION_EMAIL,
            subject: 'Low Stock Alert',
            message,
            body_html: simpleEmailHtml({ greetingName: 'Ambrosia team', message })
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
        const message = `Your payment for order ${orderRef(order)} has been approved and your order is confirmed. Your paid invoice is below. We are preparing your divine essence for dispatch, and will email you again when it ships.`;
        await send({
            order_id: order.id,
            to_name: order.firstName || 'Customer',
            to_email: to,
            subject: `Payment approved: order confirmed ${orderRef(order)}`,
            message,
            body_html: invoiceEmailHtml(buildInvoice(order, INVOICE_STATUS.PAID), { greetingName: order.firstName, intro: message })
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
        const message = `We couldn't verify the bank transfer for your order ${orderRef(order)}, so it has not been placed.${reason ? ` Reason: ${reason}.` : ''} Please reply to this email if you believe this is a mistake.`;
        await send({
            order_id: order.id,
            to_name: order.firstName || 'Customer',
            to_email: to,
            subject: `Payment not verified ${orderRef(order)}`,
            message,
            body_html: simpleEmailHtml({ greetingName: order.firstName, message, orderNo: orderRef(order) })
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
        const message = `Thank you for your order ${orderRef(order)}. We have received your payment slip and are now verifying your bank transfer, so payment approval is pending. Your invoice is below. You'll get another email with the paid invoice as soon as your payment is approved.`;
        await send({
            order_id: order.id,
            to_name: order.firstName || 'Customer',
            to_email: to,
            subject: `Order received ${orderRef(order)}: payment approval pending`,
            message,
            body_html: invoiceEmailHtml(buildInvoice(order, INVOICE_STATUS.PENDING), { greetingName: order.firstName, intro: message })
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
        const message = `${order.firstName} ${order.lastName} (${recipientOf(order)}) placed order ${orderRef(order)} and uploaded a bank-transfer slip for ${rupees(order.total, order)}. Review it in the admin panel under Orders → Payment approval.`;
        await send({
            order_id: order.id,
            to_name: 'Ambrosia Admin',
            to_email: ADMIN_NOTIFICATION_EMAIL,
            reply_to: recipientOf(order) || STORE_EMAIL,
            subject: `Payment slip to review ${orderRef(order)}`,
            message,
            body_html: simpleEmailHtml({ greetingName: 'Ambrosia team', message, orderNo: orderRef(order) })
        });
    } catch (error) {
        console.error(`Failed to send slip alert for order ${order.id}:`, error);
    }
};
