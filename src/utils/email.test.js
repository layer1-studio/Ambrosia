import { vi } from 'vitest';
import emailjs from '@emailjs/browser';
import {
    STORE_EMAIL,
    sendOrderConfirmationEmail,
    sendOrderReceivedEmail,
    sendSlipReceivedAdminEmail
} from './email';

vi.mock('@emailjs/browser', () => ({ default: { send: vi.fn() } }));

const order = {
    id: 'abcdefgh1234',
    firstName: 'Nimal',
    lastName: 'Perera',
    email: 'customer@example.com',
    paymentReference: 'ORD-ABCDE',
    total: 25,
    shippingCost: 10,
    cart: [{ name: 'Divine Essence — 15ml', quantity: 1, price: 15, image: null }]
};

const lastParams = () => emailjs.send.mock.calls.at(-1)[2];

describe('order emails', () => {
    beforeEach(() => { emailjs.send.mockReset(); });

    test('confirmation goes to the customer, replies to the store, and uses their transfer reference', async () => {
        emailjs.send.mockResolvedValue({ status: 200 });
        await expect(sendOrderConfirmationEmail(order)).resolves.toBe(true);
        const p = lastParams();
        expect(p.to_email).toBe('customer@example.com');
        expect(p.reply_to).toBe(STORE_EMAIL);
        expect(STORE_EMAIL).toBe('kavisharatnayaka@gmail.com');
        expect(p.subject).toContain('ORD-ABCDE');
        expect(p.body_html).toContain('Paid · payment approved');
    });

    test('confirmation reports failure instead of throwing', async () => {
        emailjs.send.mockImplementation(async () => { throw new Error('quota'); });
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const sent = await sendOrderConfirmationEmail(order);
        expect(sent).toBe(false);
        expect(spy).toHaveBeenCalled();
        spy.mockRestore();
    });

    test('confirmation without a customer email is reported as not sent', async () => {
        await expect(sendOrderConfirmationEmail({ ...order, email: '', user: '' })).resolves.toBe(false);
        expect(emailjs.send).not.toHaveBeenCalled();
    });

    test('customer gets an order-received email at checkout', async () => {
        emailjs.send.mockResolvedValue({ status: 200 });
        await sendOrderReceivedEmail(order);
        expect(lastParams().to_email).toBe('customer@example.com');
        expect(lastParams().subject).toBe('Order received ORD-ABCDE: payment approval pending');
        expect(lastParams().body_html).toContain('Payment approval pending');
        expect(lastParams().body_html).toContain('#/invoice/abcdefgh1234');
    });

    test('admin slip alert lets the admin reply straight to the customer', async () => {
        emailjs.send.mockResolvedValue({ status: 200 });
        await sendSlipReceivedAdminEmail(order);
        expect(lastParams().reply_to).toBe('customer@example.com');
        expect(lastParams().to_email).toBe('kavisharatnayaka@gmail.com');
    });

    test('an order placed in rupees is invoiced in rupees, delivery included', async () => {
        emailjs.send.mockResolvedValue({ status: 200 });
        await sendOrderConfirmationEmail({ ...order, originalCurrency: 'LKR', exchangeRate: 300, shippingCost: 500 / 300 });
        const html = lastParams().body_html;
        expect(html).toContain('Total LKR');
        expect(html).toContain('>4,500.00<');
        expect(html).toContain('>500.00<');
        expect(html).toContain('>5,000.00<');
    });

    test('a rupee order keeps the rate it was placed at', async () => {
        emailjs.send.mockResolvedValue({ status: 200 });
        await sendSlipReceivedAdminEmail({ ...order, originalCurrency: 'LKR', exchangeRate: 310 });
        expect(lastParams().message).toContain('Rs. 7,750.00');
    });
});
