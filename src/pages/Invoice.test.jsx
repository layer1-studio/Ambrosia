import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import { buildInvoice, INVOICE_STATUS } from '../utils/invoice';

const invoice = buildInvoice({
    id: 'order123',
    firstName: 'Amaya',
    lastName: 'Perera',
    address: '12 Galle Road',
    city: 'Colombo',
    country: 'Sri Lanka',
    paymentReference: 'ORD-ORDER',
    originalCurrency: 'LKR',
    exchangeRate: 300,
    shippingCost: 5,
    created_at: '2026-12-20T10:00:00Z',
    cart: [{ name: "Kuveni's Reserve — 100g", size: '100g', quantity: 2, price: 24 }]
}, INVOICE_STATUS.PAID);

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
    doc: (_db, col, id) => ({ col, id }),
    getDoc: vi.fn(async (ref) => ({
        exists: () => ref.id === 'order123',
        data: () => invoice
    }))
}));

const { default: Invoice } = await import('./Invoice');

const renderAt = (id) => render(
    <MemoryRouter initialEntries={[`/invoice/${id}`]}>
        <Routes><Route path="/invoice/:id" element={<Invoice />} /></Routes>
    </MemoryRouter>
);

describe('Invoice page', () => {
    test('shows the invoice with its status and a PDF download button', async () => {
        renderAt('order123');
        expect(await screen.findByText('Amaya Perera')).toBeInTheDocument();
        expect(screen.getAllByText('ORD-ORDER').length).toBeGreaterThan(0);
        expect(screen.getByText('Paid · payment approved')).toBeInTheDocument();
        expect(screen.getByText('Total LKR')).toBeInTheDocument();
        expect(screen.getByText('15,900.00')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Download PDF' })).toBeInTheDocument();
    });

    test('explains when the invoice link is wrong', async () => {
        renderAt('nope');
        expect(await screen.findByText(/couldn't find this invoice/)).toBeInTheDocument();
    });
});
