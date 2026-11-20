import emailjs from '@emailjs/browser';

const SERVICE_ID = 'service_vnv2zdj';
const PUBLIC_KEY = 'BsB9Xsr8nr5Yo-WuD';
const DEFAULT_TEMPLATE_ID = 'template_fcosgki';

const ADMIN_NOTIFICATION_EMAIL = 'ambrosiaceylon@gmail.com';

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
            total_cost: totalValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            message: message,
            subject: subject,
            tracking_number: trackingNumber || 'N/A'
        };

        const response = await emailjs.send(SERVICE_ID, DEFAULT_TEMPLATE_ID, templateParams, PUBLIC_KEY);
        console.log(`[Email Success] Status email sent for order ${order.id}: ${status}`);

        // Also notify the store admin of the status change
        try {
            const adminParams = {
                ...templateParams,
                to_name: 'Ambrosia Admin',
                to_email: ADMIN_NOTIFICATION_EMAIL,
                message: `Order #${order.id.slice(0, 8).toUpperCase()} (${recipientName}) status changed to ${status}. ${message}`
            };
            await emailjs.send(SERVICE_ID, DEFAULT_TEMPLATE_ID, adminParams, PUBLIC_KEY);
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
        await emailjs.send(SERVICE_ID, DEFAULT_TEMPLATE_ID, {
            to_name: 'Ambrosia Admin',
            to_email: ADMIN_NOTIFICATION_EMAIL,
            subject: 'Low Stock Alert',
            message: `These items are running low — stock up on the site:\n\n${lines}`
        }, PUBLIC_KEY);
    } catch (error) {
        console.error('Failed to send low-stock alert:', error);
    }
};

// ---- Bank-transfer order emails ----

const money = (n) => (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const shortRef = (id) => id.slice(0, 8).toUpperCase();
const recipientOf = (order) => order.email || order.user || '';

// Email clients need absolute image URLs; product images are stored as site paths.
const absoluteImageUrl = (path) => {
    if (!path || path.startsWith('http')) return path || '';
    const base = import.meta.env.BASE_URL;
    const clean = path.startsWith(base) ? path.slice(base.length) : path.replace(/^\//, '');
    return `${window.location.origin}${base}${clean}`;
};

// HTML table rows for the order template's {{order_items_html}}.
const orderItemsHtml = (cart = []) => cart.map(item => `
    <tr style="vertical-align: top">
        <td style="padding: 24px 8px 0 4px; width: 64px;">
            ${item.image ? `<img width="64" height="64" style="height: 64px; width: 64px; object-fit: cover; border-radius: 4px;" src="${absoluteImageUrl(item.image)}" alt="${item.name}" />` : ''}
        </td>
        <td style="padding: 24px 8px 0 8px;">
            <div style="font-family: 'Playfair Display', serif; font-size: 16px; color: #1a1a1a;">${item.name}</div>
            <div style="font-size: 14px; color: #888; padding-top: 4px">Qty: ${item.quantity} × $${money(item.price)}</div>
        </td>
        <td style="padding: 24px 4px 0 0; white-space: nowrap; text-align: right;">
            <strong style="color: #5b0e22;">$${money(item.price * item.quantity)}</strong>
        </td>
    </tr>
`).join('');

const orderTemplateParams = (order) => ({
    order_id: order.id,
    order_items_html: orderItemsHtml(order.cart),
    shipping_cost: money(order.shippingCost),
    total_cost: money(order.total)
});

/**
 * Customer's order confirmation — sent when the team approves their payment slip.
 * Never throws; a failed email must not undo the approval.
 * @param {Object} order - The order, including its `id`.
 */
export const sendOrderConfirmationEmail = async (order) => {
    const to = recipientOf(order);
    if (!to) return;
    try {
        await emailjs.send(SERVICE_ID, DEFAULT_TEMPLATE_ID, {
            ...orderTemplateParams(order),
            to_name: order.firstName || 'Customer',
            to_email: to,
            subject: `Order confirmed #${shortRef(order.id)}`,
            message: 'Your bank transfer has been verified and your order is confirmed. We are preparing your divine essence for dispatch.'
        }, PUBLIC_KEY);
    } catch (error) {
        console.error(`Failed to send confirmation email for order ${order.id}:`, error);
    }
};

/**
 * Tells the customer their payment slip was rejected, with the team's reason.
 * Never throws.
 */
export const sendPaymentRejectedEmail = async (order, reason = '') => {
    const to = recipientOf(order);
    if (!to) return;
    try {
        await emailjs.send(SERVICE_ID, DEFAULT_TEMPLATE_ID, {
            ...orderTemplateParams(order),
            to_name: order.firstName || 'Customer',
            to_email: to,
            subject: `Payment not verified #${shortRef(order.id)}`,
            message: `We couldn't verify the bank transfer for your order #${shortRef(order.id)}, so it has not been placed.${reason ? ` Reason: ${reason}.` : ''} Please contact us if you believe this is a mistake.`
        }, PUBLIC_KEY);
    } catch (error) {
        console.error(`Failed to send rejection email for order ${order.id}:`, error);
    }
};

/**
 * Alerts the admin that a customer submitted a bank-transfer slip to review.
 * Never throws.
 */
export const sendSlipReceivedAdminEmail = async (order) => {
    try {
        await emailjs.send(SERVICE_ID, DEFAULT_TEMPLATE_ID, {
            ...orderTemplateParams(order),
            to_name: 'Ambrosia Admin',
            to_email: ADMIN_NOTIFICATION_EMAIL,
            subject: `Payment slip to review #${shortRef(order.id)}`,
            message: `${order.firstName} ${order.lastName} (${recipientOf(order)}) placed an order and uploaded a bank-transfer slip for $${money(order.total)}. Review it in the admin panel under Orders → Payment approval.`
        }, PUBLIC_KEY);
    } catch (error) {
        console.error(`Failed to send slip alert for order ${order.id}:`, error);
    }
};
