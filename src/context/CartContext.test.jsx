import { render, screen, act } from '@testing-library/react';
import { CartProvider, useCart } from '../context/CartContext';
import { useEffect } from 'react';

// Test Component to consume the context
const TestComponent = () => {
    const { cartItems, addToCart, removeFromCart, clearCart, cartTotal } = useCart();

    return (
        <div>
            <div data-testid="cart-total">{cartTotal}</div>
            <div data-testid="cart-count">{cartItems.length}</div>
            <button onClick={() => addToCart({ id: 1, name: 'Cinnamon', price: 10 })} data-testid="add-btn">Add</button>
            <button onClick={() => removeFromCart(1)} data-testid="remove-btn">Remove</button>
            <button onClick={() => clearCart()} data-testid="clear-btn">Clear</button>
        </div>
    );
};

describe('CartContext', () => {
    test('provides initial empty state', () => {
        render(
            <CartProvider>
                <TestComponent />
            </CartProvider>
        );
        expect(screen.getByTestId('cart-total')).toHaveTextContent('0');
        expect(screen.getByTestId('cart-count')).toHaveTextContent('0');
    });

    test('adds item to cart and updates total', async () => {
        render(
            <CartProvider>
                <TestComponent />
            </CartProvider>
        );

        const addBtn = screen.getByTestId('add-btn');
        await act(async () => {
            addBtn.click();
        });

        expect(screen.getByTestId('cart-count')).toHaveTextContent('1');
        expect(screen.getByTestId('cart-total')).toHaveTextContent('10');
    });

    test('removes item from cart', async () => {
        render(
            <CartProvider>
                <TestComponent />
            </CartProvider>
        );

        const addBtn = screen.getByTestId('add-btn');
        const removeBtn = screen.getByTestId('remove-btn');

        await act(async () => {
            addBtn.click();
        });
        expect(screen.getByTestId('cart-count')).toHaveTextContent('1');

        await act(async () => {
            removeBtn.click();
        });
        expect(screen.getByTestId('cart-count')).toHaveTextContent('0');
    });

    test('clears cart', async () => {
        render(
            <CartProvider>
                <TestComponent />
            </CartProvider>
        );

        const addBtn = screen.getByTestId('add-btn');
        const clearBtn = screen.getByTestId('clear-btn');

        await act(async () => {
            addBtn.click();
            addBtn.click();
        });
        expect(screen.getByTestId('cart-total')).toHaveTextContent('20');

        await act(async () => {
            clearBtn.click();
        });
        expect(screen.getByTestId('cart-total')).toHaveTextContent('0');
        expect(screen.getByTestId('cart-count')).toHaveTextContent('0');
    });

    test('keeps each pack size as its own line at its own price', async () => {
        const Sized = () => {
            const { cartItems, addToCart, removeFromCart, cartTotal } = useCart();
            const product = { id: 'kuveni-reserve', name: 'Kuveni', price: 45 };
            return (
                <div>
                    <div data-testid="cart-total">{cartTotal}</div>
                    <div data-testid="cart-count">{cartItems.length}</div>
                    <div data-testid="sizes">{cartItems.map(i => `${i.size}x${i.quantity}`).join(',')}</div>
                    <button onClick={() => addToCart(product, { label: '80g', price: 40, stock: 5 })} data-testid="add-80">80g</button>
                    <button onClick={() => addToCart(product, { label: '12g', price: 9, stock: 5 }, 2)} data-testid="add-12">12g</button>
                    <button onClick={() => removeFromCart('kuveni-reserve__80g')} data-testid="remove-80">Remove</button>
                </div>
            );
        };
        render(<CartProvider><Sized /></CartProvider>);

        await act(async () => {
            screen.getByTestId('add-80').click();
            screen.getByTestId('add-80').click();
            screen.getByTestId('add-12').click();
        });
        expect(screen.getByTestId('cart-count')).toHaveTextContent('2');
        expect(screen.getByTestId('sizes')).toHaveTextContent('80gx2,12gx2');
        expect(screen.getByTestId('cart-total')).toHaveTextContent('98');

        await act(async () => {
            screen.getByTestId('remove-80').click();
        });
        expect(screen.getByTestId('sizes')).toHaveTextContent('12gx2');
    });
});
