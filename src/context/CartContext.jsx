import React, { createContext, useContext, useState, useEffect } from 'react';
import { cartKey, toCartItem } from '../utils/products';

const CartContext = createContext();

export const useCart = () => useContext(CartContext);

export const CartProvider = ({ children }) => {
    const [cartItems, setCartItems] = useState(() => {
        try {
            const savedCart = localStorage.getItem('ambrosia_cart');
            // Lines saved before pack sizes existed have no cartId and no size, so
            // they can't be priced correctly any more — drop them.
            return savedCart ? JSON.parse(savedCart).filter(item => item.cartId) : [];
        } catch (error) {
            console.error("Failed to parse cart data:", error);
            return [];
        }
    });

    useEffect(() => {
        localStorage.setItem('ambrosia_cart', JSON.stringify(cartItems));
    }, [cartItems]);

    // `size` is the chosen pack size ({ label, price, stock }), if the product has sizes.
    // Each size is its own cart line; lines are identified by cartKey(item).
    const addToCart = (product, size = null, quantity = 1) => {
        // A gift pack (from makeGiftPack) is already a complete cart line.
        const line = product.isGiftPack ? product : toCartItem(product, size);
        const key = cartKey(line);
        setCartItems(prevItems => {
            const existingItem = prevItems.find(item => cartKey(item) === key);
            if (existingItem) {
                // Prevent unreasonable quantities
                const nextQty = Math.min(50, existingItem.quantity + quantity);
                return prevItems.map(item =>
                    cartKey(item) === key ? { ...item, quantity: nextQty } : item
                );
            }
            return [...prevItems, { ...line, quantity: Math.min(50, quantity) }];
        });
    };

    const removeFromCart = (key) => {
        setCartItems(prevItems => prevItems.filter(item => cartKey(item) !== key));
    };

    const updateQuantity = (key, quantity) => {
        if (quantity < 1) {
            removeFromCart(key);
            return;
        }
        if (quantity > 50) return; // Max limit per item

        setCartItems(prevItems =>
            prevItems.map(item =>
                cartKey(item) === key ? { ...item, quantity } : item
            )
        );
    };

    const clearCart = () => setCartItems([]);

    const cartTotal = cartItems.reduce((total, item) => total + (item.price * item.quantity), 0);
    const cartCount = cartItems.reduce((count, item) => count + item.quantity, 0);

    return (
        <CartContext.Provider value={{
            cartItems,
            addToCart,
            removeFromCart,
            updateQuantity,
            clearCart,
            cartTotal,
            cartCount
        }}>
            {children}
        </CartContext.Provider>
    );
};
