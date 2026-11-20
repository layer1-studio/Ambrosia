/**
 * WhatsApp order notifications for Ambrosia Ceylon.
 *
 * Two Firestore triggers, both purely reactive — nothing in the frontend
 * (Checkout.jsx, Admin/Orders.jsx) needs to change. They already write to
 * the `orders` collection; these functions just watch for it.
 *
 *   - notifyOnOrderCreated:      fires once when a new order document is
 *                                created. Online orders are paid by bank
 *                                transfer and wait for the team to approve
 *                                the slip, so this only alerts the admin;
 *                                admin-recorded orders may message the customer.
 *   - notifyOnOrderStatusChanged: fires when an existing order changes. Messages
 *                                the customer when their payment is approved,
 *                                and on each later `status` change.
 *
 * Requires the Blaze (pay-as-you-go) plan — Cloud Functions cannot run on
 * the free Spark plan.
 *
 * Required secrets (set once via `firebase functions:secrets:set NAME`,
 * never hardcoded here — see functions/README.md):
 *   TWILIO_ACCOUNT_SID
 *   TWILIO_AUTH_TOKEN
 *   TWILIO_WHATSAPP_FROM   e.g. "whatsapp:+14155238886" (Twilio sandbox
 *                          number) or your approved WhatsApp sender
 *   ADMIN_WHATSAPP_TO      e.g. "+94771234567" — where new-order alerts go
 */

const { onDocumentCreated, onDocumentUpdated } = require('firebase-functions/v2/firestore');
const { defineSecret } = require('firebase-functions/params');
const { setGlobalOptions } = require('firebase-functions/v2');
const logger = require('firebase-functions/logger');
const admin = require('firebase-admin');
const twilio = require('twilio');

admin.initializeApp();
setGlobalOptions({ region: 'us-central1' });

const TWILIO_ACCOUNT_SID = defineSecret('TWILIO_ACCOUNT_SID');
const TWILIO_AUTH_TOKEN = defineSecret('TWILIO_AUTH_TOKEN');
const TWILIO_WHATSAPP_FROM = defineSecret('TWILIO_WHATSAPP_FROM');
const ADMIN_WHATSAPP_TO = defineSecret('ADMIN_WHATSAPP_TO');

const SECRETS = [TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM, ADMIN_WHATSAPP_TO];

/**
 * Sends one WhatsApp message. Swallows and logs errors rather than
 * throwing, so one bad phone number (e.g. missing country code from the
 * checkout form) never prevents the rest of an order's notifications, or
 * retries the whole function forever.
 */
async function sendWhatsApp(toRaw, body) {
    const to = normalizePhone(toRaw);
    if (!to) {
        logger.warn('Skipping WhatsApp send - no usable phone number', { toRaw });
        return;
    }
    const client = twilio(TWILIO_ACCOUNT_SID.value(), TWILIO_AUTH_TOKEN.value());
    try {
        await client.messages.create({
            from: TWILIO_WHATSAPP_FROM.value(),
            to: `whatsapp:${to}`,
            body,
        });
    } catch (err) {
        logger.error('WhatsApp send failed', { to, error: err.message });
    }
}

/**
 * Very light phone normalization: Twilio requires E.164 (+countrycode...).
 * The checkout form is free text with no country-code enforcement, so this
 * only handles the common case (already has a leading +) and otherwise
 * gives up rather than guessing a country code.
 */
function normalizePhone(raw) {
    if (!raw) return null;
    const trimmed = String(raw).trim();
    return trimmed.startsWith('+') ? trimmed.replace(/[^\d+]/g, '') : null;
}

function shortId(orderId) {
    return orderId.slice(0, 8).toUpperCase();
}

function formatTotal(order) {
    const amount = Number(order.total) || 0;
    return amount.toFixed(2);
}

// Must match PAYMENT_STATUS in src/utils/payments.js.
const AWAITING_APPROVAL = 'Awaiting approval';
const REJECTED = 'Rejected';

const customerConfirmation = (order, id) =>
    `Hi ${order.firstName || 'there'}, thanks for your order! Order #${id} is confirmed - total $${formatTotal(order)}. We'll message you again once it ships.`;

exports.notifyOnOrderCreated = onDocumentCreated(
    { document: 'orders/{orderId}', secrets: SECRETS },
    async (event) => {
        const order = event.data?.data();
        if (!order) return;
        const id = shortId(event.params.orderId);
        const name = [order.firstName, order.lastName].filter(Boolean).join(' ') || 'a customer';

        // Online orders wait for the team to verify the bank-transfer slip; the
        // customer hears from us once it's approved (see notifyOnOrderStatusChanged).
        if (order.paymentStatus === AWAITING_APPROVAL) {
            await sendWhatsApp(
                ADMIN_WHATSAPP_TO.value(),
                `New order #${id} from ${name} - $${formatTotal(order)}. Payment slip uploaded; approve or reject it in the admin panel.`
            );
            return;
        }

        // Orders recorded by the team in admin (in-store sales, phone orders) only
        // message the customer when the team ticked "Send WhatsApp updates", and
        // never alert the admin about a sale they recorded themselves.
        if (order.notifyCustomer !== false) await sendWhatsApp(order.phone, customerConfirmation(order, id));

        if (order.source !== 'admin') await sendWhatsApp(
            ADMIN_WHATSAPP_TO.value(),
            `New order #${id} from ${name} - $${formatTotal(order)}.`
        );
    }
);

exports.notifyOnOrderStatusChanged = onDocumentUpdated(
    { document: 'orders/{orderId}', secrets: SECRETS },
    async (event) => {
        const before = event.data?.before?.data();
        const after = event.data?.after?.data();
        if (!before || !after) return;
        if (after.notifyCustomer === false) return;

        const id = shortId(event.params.orderId);

        // The team approved the bank transfer: this is the customer's confirmation.
        if (before.paymentStatus === AWAITING_APPROVAL && after.paymentStatus === 'Paid') {
            await sendWhatsApp(after.phone, customerConfirmation(after, id));
            return;
        }

        if (before.status === after.status) return;

        const messages = {
            Shipped: `Your order #${id} has shipped!${after.trackingNumber ? ` Tracking number: ${after.trackingNumber}` : ''}`,
            Delivered: `Your order #${id} has been delivered. We hope you enjoy it!`,
            Cancelled: after.paymentStatus === REJECTED
                ? `We couldn't verify the bank transfer for order #${id}, so it hasn't been placed. Please contact us if you think this is a mistake.`
                : `Your order #${id} has been cancelled.`,
            Refunded: `Your order #${id} has been refunded.`,
        };
        const body = messages[after.status] || `Your order #${id} status is now: ${after.status}.`;

        await sendWhatsApp(after.phone, body);
    }
);
