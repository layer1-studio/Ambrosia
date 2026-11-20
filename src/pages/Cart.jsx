import React from 'react';
import { useCart } from '../context/CartContext';
import { Link } from 'react-router-dom';
import { useCurrency } from '../context/CurrencyContext';
import { cartKey } from '../utils/products';
import './Cart.css';
import '../components/GiftPackBuilder.css';

const Cart = () => {
    const { cartItems, removeFromCart, updateQuantity, cartTotal } = useCart();
    const { formatPrice } = useCurrency();

    if (cartItems.length === 0) {
        return (
            <div className="cart-page page-cream py-32">
                <div className="container text-center">
                    <h1 className="text-4xl font-heading text-maroon mb-8">Your Collection is Empty</h1>
                    <p className="text-ink-muted mb-12">The essence of Ceylon awaits. Begin your curation.</p>
                    <Link to="/shop" className="btn empty-cart-btn">View Collection</Link>
                </div>
            </div>
        );
    }

    return (
        <div className="cart-page page-cream py-32">
            <div className="container">
                <h1 className="text-5xl font-heading text-maroon mb-12">Your Selection</h1>

                <div className="cart-grid">
                    <div className="cart-items">
                        <div className="cart-header grid grid-cols-4 gap-4 text-xs uppercase tracking-widest text-ink-muted pb-4 border-b border-maroon/15 mb-8">
                            <div className="col-span-2">Product</div>
                            <div className="text-center">Quantity</div>
                            <div className="text-right">Total</div>
                        </div>

                        {cartItems.map(item => (
                            <div key={cartKey(item)} className="cart-item-row grid grid-cols-4 gap-4 items-center py-6 border-b border-maroon/15">
                                <div className="col-span-2 flex gap-6 items-center">
                                    <div className="item-thumbnail w-24 h-24 bg-white overflow-hidden rounded">
                                        <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                                    </div>
                                    <div>
                                        <h3 className="text-ink font-heading text-xl mb-1">{item.name}</h3>
                                        {item.size && <p className="text-ink-muted text-xs uppercase tracking-widest mb-1">Size: {item.size}</p>}
                                        {item.isGiftPack && (
                                            <>
                                                <ul className="gp-contents-list">
                                                    {item.contents.map(c => (
                                                        <li key={`${c.id}-${c.size}`}>{c.quantity} × {c.name}{c.size ? ` (${c.size})` : ''}</li>
                                                    ))}
                                                </ul>
                                                {item.giftMessage && <p className="text-ink-muted text-xs italic mt-1">“{item.giftMessage}”</p>}
                                            </>
                                        )}
                                        <p className="text-maroon text-sm">{formatPrice(item.price)}</p>
                                        <button onClick={() => removeFromCart(cartKey(item))} className="text-ink-muted text-xs mt-2 hover:text-red-500 transition-colors uppercase">Remove</button>
                                    </div>
                                </div>
                                <div className="flex justify-center items-center gap-4">
                                    <button onClick={() => updateQuantity(cartKey(item), item.quantity - 1)} className="qty-btn">-</button>
                                    <span className="text-ink">{item.quantity}</span>
                                    <button onClick={() => updateQuantity(cartKey(item), item.quantity + 1)} className="qty-btn">+</button>
                                </div>
                                <div className="text-right text-ink font-bold">
                                    {formatPrice(item.price * item.quantity)}
                                </div>
                            </div>
                        ))}
                    </div>

                    <div className="cart-summary bg-white p-8 rounded-lg border border-maroon/15 h-fit">
                        <h2 className="summary-title font-heading text-maroon">Summary</h2>

                        <div className="summary-row subtotal">
                            <span className="summary-label">Subtotal</span>
                            <span className="summary-value">{formatPrice(cartTotal)}</span>
                        </div>

                        <div className="summary-row shipping">
                            <span className="summary-label">Shipping</span>
                            <span className="summary-value text-maroon">Calculated at checkout</span>
                        </div>

                        <div className="summary-row total">
                            <span className="total-label font-heading">Total</span>
                            <span className="total-value">{formatPrice(cartTotal)}</span>
                        </div>

                        <Link to="/checkout" className="btn w-full text-center proceed-btn">
                            Proceed to Checkout
                        </Link>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default Cart;
