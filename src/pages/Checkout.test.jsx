import { render, screen, fireEvent } from '@testing-library/react';
import Checkout from '../pages/Checkout';
import { CartProvider } from '../context/CartContext';
import { CurrencyProvider } from '../context/CurrencyContext';
import { BrowserRouter } from 'react-router-dom';
import { vi } from 'vitest';

// Mock dependencies
vi.mock('../context/CartContext', async () => {
    const actual = await vi.importActual('../context/CartContext');
    return {
        ...actual,
        useCart: () => ({
            cartItems: [{ id: 1, name: 'Product', price: 10, quantity: 1 }],
            cartTotal: 10,
            clearCart: vi.fn(),
        }),
    };
});

window.alert = vi.fn();

describe('Checkout Page', () => {
    test('renders checkout form', () => {
        render(
            <BrowserRouter>
                <CurrencyProvider>
                    <Checkout />
                </CurrencyProvider>
            </BrowserRouter>
        );
        expect(screen.getByText('Checkout')).toBeInTheDocument();
        expect(screen.getByText(/Delivery Details/i)).toBeInTheDocument();
    });

    test('validates incomplete form submission', async () => {
        render(
            <BrowserRouter>
                <CurrencyProvider>
                    <Checkout />
                </CurrencyProvider>
            </BrowserRouter>
        );

        const form = screen.getByRole('button', { name: /Submit order/i }).closest('form');
        fireEvent.submit(form);

        expect(window.alert).toHaveBeenCalledWith('Kindly provide a valid email address.');
    });

    test('validates invalid email', () => {
        render(
            <BrowserRouter>
                <CurrencyProvider>
                    <Checkout />
                </CurrencyProvider>
            </BrowserRouter>
        );

        const emailInput = screen.getByPlaceholderText('Email Address');
        fireEvent.change(emailInput, { target: { value: 'invalid-email' } });

        const form = screen.getByRole('button', { name: /Submit order/i }).closest('form');
        fireEvent.submit(form);

        expect(window.alert).toHaveBeenCalledWith('Kindly provide a valid email address.');
    });

    test('validates missing required fields', () => {
        render(
            <BrowserRouter>
                <CurrencyProvider>
                    <Checkout />
                </CurrencyProvider>
            </BrowserRouter>
        );

        // Fill email correctly but leave others empty
        fireEvent.change(screen.getByPlaceholderText('Email Address'), { target: { value: 'test@example.com' } });

        const form = screen.getByRole('button', { name: /Submit order/i }).closest('form');
        fireEvent.submit(form);

        // Expect alert for missing fields
        expect(window.alert).toHaveBeenCalledWith('Please complete all required fields for delivery.');
    });

    test('asks for the payment slip once delivery details are complete', () => {
        render(
            <BrowserRouter>
                <CurrencyProvider>
                    <Checkout />
                </CurrencyProvider>
            </BrowserRouter>
        );

        const fill = (placeholder, value) => fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
        fill('Email Address', 'test@example.com');
        fill('First Name', 'Ada');
        fill('Last Name', 'Perera');
        fill('Address', '1 Galle Road');
        fill('City', 'Colombo');
        fill('Postal Code', '00300');
        // Country is fixed to Sri Lanka (we only deliver locally).
        expect(screen.getByLabelText('Country')).toHaveValue('Sri Lanka');

        fireEvent.submit(screen.getByRole('button', { name: /Submit order/i }).closest('form'));

        expect(screen.getByText('Please upload your payment slip.')).toBeInTheDocument();
    });

    test('shows the bank details and amount to transfer', () => {
        render(
            <BrowserRouter>
                <CurrencyProvider>
                    <Checkout />
                </CurrencyProvider>
            </BrowserRouter>
        );
        expect(screen.getByText(/Payment by bank transfer/i)).toBeInTheDocument();
        expect(screen.getByText('Account number')).toBeInTheDocument();
        expect(screen.getByText(/Upload payment slip/i)).toBeInTheDocument();
    });

    test('adds the chosen delivery charge to the total', () => {
        render(
            <BrowserRouter>
                <CurrencyProvider>
                    <Checkout />
                </CurrencyProvider>
            </BrowserRouter>
        );
        // Cart is Rs. 3,000 ($10 at 300), shown in rupees by default; standard delivery within Colombo (Rs. 500) is preselected.
        const totalText = () => screen.getByText('Total').nextElementSibling.textContent;
        expect(totalText()).toBe('Rs.3,500.00');

        // Express, island-wide = Rs. 2,000.
        const radios = screen.getAllByRole('radio', { name: /Express/i });
        fireEvent.click(radios[radios.length - 1]);
        expect(totalText()).toBe('Rs.5,000.00');
    });
});
