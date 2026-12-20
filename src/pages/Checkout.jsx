import React, { useState, useRef, useEffect } from 'react';
import { useCart } from '../context/CartContext';
import { useNavigate } from 'react-router-dom';
import { useCurrency, EXCHANGE_RATES } from '../context/CurrencyContext';
import { db, storage } from '../firebase';
import { collection, doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { ref, uploadBytes } from 'firebase/storage';
import { Upload, FileText, X } from 'lucide-react';
import { cartKey } from '../utils/products';
import { orderCartRecord } from '../utils/orders';
import { BANK_DETAILS, PAYMENT_STATUS, SLIP_ACCEPT, validateSlip, slipPath } from '../utils/payments';
import { sendOrderReceivedEmail, sendSlipReceivedAdminEmail } from '../utils/email';
import { SHIPPING_OPTIONS, DEFAULT_SHIPPING_ID, DELIVERY_COUNTRY, shippingOption, shippingLabel, shippingCostUSD } from '../utils/shipping';
import { saveInvoice, INVOICE_STATUS } from '../utils/invoice';
import './Checkout.css';

// Payment is by bank transfer: the customer transfers the total, uploads the slip,
// and the order waits in admin until the team approves the payment. Stock is only
// taken, and the confirmation email only sent, once it's approved.
const Checkout = () => {
    const { cartItems, cartTotal, clearCart } = useCart();
    const { formatPrice, currency } = useCurrency();
    const navigate = useNavigate();
    const [isLoading, setIsLoading] = useState(false);
    // Set once the order is placed, so emptying the cart doesn't bounce to /cart.
    const placedRef = useRef(false);

    // An empty cart goes back to /cart. Not after placing an order: that
    // empties the cart on the way to the confirmation page.
    useEffect(() => {
        if (cartItems.length === 0 && !placedRef.current) navigate('/cart');
    }, [cartItems.length, navigate]);
    const [slipFile, setSlipFile] = useState(null);
    const [slipError, setSlipError] = useState('');
    // The order id is created up front so the customer can use it as the
    // transfer reference before submitting.
    const [orderRef] = useState(() => doc(collection(db, 'orders')));
    const reference = `ORD-${orderRef.id.slice(0, 5).toUpperCase()}`;

    // Form State
    const [formData, setFormData] = useState({
        firstName: '',
        lastName: '',
        email: '',
        address: '',
        city: '',
        state: '',
        zip: '',
        country: DELIVERY_COUNTRY,
        phone: '',
        shippingMethod: DEFAULT_SHIPPING_ID
    });

    // The chosen delivery option's charge is added to the order total.
    const selectedShipping = shippingOption(formData.shippingMethod);
    const shippingCost = shippingCostUSD(selectedShipping);
    const finalTotal = cartTotal + shippingCost;

    const handleInputChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleShippingChange = (id) => {
        setFormData(prev => ({ ...prev, shippingMethod: id }));
    };

    const handleSlipChange = (e) => {
        const file = e.target.files?.[0] || null;
        e.target.value = '';
        if (!file) return;
        const problem = validateSlip(file);
        setSlipError(problem);
        setSlipFile(problem ? null : file);
    };

    const handlePlaceOrder = async (e) => {
        e.preventDefault();

        // Robust Validation
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!emailRegex.test(formData.email)) {
            alert("Kindly provide a valid email address.");
            return;
        }

        if (!formData.firstName || !formData.lastName || !formData.address || !formData.city || !formData.zip || !formData.country) {
            alert("Please complete all required fields for delivery.");
            return;
        }

        const problem = validateSlip(slipFile);
        if (problem) {
            setSlipError(problem);
            return;
        }

        setIsLoading(true);
        try {
            // Upload the slip first, so an order never exists without its proof of payment.
            const path = slipPath(orderRef.id, slipFile);
            await uploadBytes(ref(storage, path), slipFile, { contentType: slipFile.type });

            const order = {
                ...formData,
                items: cartItems.length,
                subtotal: cartTotal,
                shippingCost,
                shippingLabel: shippingLabel(selectedShipping),
                shippingLKR: selectedShipping.lkr,
                total: finalTotal,
                cart: orderCartRecord(cartItems),
                hasGiftPack: cartItems.some(item => item.isGiftPack),
                status: 'New',
                paymentStatus: PAYMENT_STATUS.AWAITING,
                paymentMethod: 'Bank transfer',
                paymentReference: reference,
                paymentSlip: { path, name: slipFile.name, contentType: slipFile.type, size: slipFile.size },
                fulfillmentStatus: 'Pending',
                created_at: serverTimestamp(),
                user: formData.email,
                originalCurrency: currency,
                exchangeRate: EXCHANGE_RATES[currency] || 1,
            };
            await setDoc(orderRef, order);

            // Tell the customer we've got it, and the team there's a slip to review.
            // Neither throws, so a mail problem never blocks the order.
            const placed = { id: orderRef.id, ...order };
            // The invoice the emails link to, marked "payment approval pending".
            await saveInvoice(db, placed, INVOICE_STATUS.PENDING);
            await Promise.all([sendOrderReceivedEmail(placed), sendSlipReceivedAdminEmail(placed)]);

            placedRef.current = true;
            clearCart();
            navigate('/order-confirmation', { state: { orderId: reference, pending: true } });
        } catch (error) {
            console.error("Order failed:", error);
            alert("We couldn't submit your order. Please check your connection and try again.");
            setIsLoading(false);
        }
    };

    if (cartItems.length === 0) return null;

    return (
        <div className="checkout-page page-cream py-24">
            <div className="container">
                <h1 className="text-4xl font-heading text-maroon mb-12 pb-6 border-b-2 border-maroon/15">Checkout</h1>

                <form onSubmit={handlePlaceOrder} className="checkout-grid grid grid-cols-2 gap-16" noValidate>
                    <div className="checkout-form">
                        {/* Shipping Info */}
                        <section className="checkout-section mb-16">
                            <span className="checkout-eyebrow">01 — Delivery details</span>
                            <div className="grid grid-cols-2 gap-4 mt-6">
                                <input
                                    type="text" name="firstName" placeholder="First Name"
                                    className="form-input" required
                                    value={formData.firstName} onChange={handleInputChange}
                                />
                                <input
                                    type="text" name="lastName" placeholder="Last Name"
                                    className="form-input" required
                                    value={formData.lastName} onChange={handleInputChange}
                                />
                                <input
                                    type="email" name="email" placeholder="Email Address"
                                    className="form-input col-span-2" required
                                    value={formData.email} onChange={handleInputChange}
                                />
                                <input
                                    type="text" name="address" placeholder="Address"
                                    className="form-input col-span-2" required
                                    value={formData.address} onChange={handleInputChange}
                                />
                                <input
                                    type="text" name="city" placeholder="City"
                                    className="form-input" required
                                    value={formData.city} onChange={handleInputChange}
                                />
                                <input
                                    type="text" name="state" placeholder="State / Province"
                                    className="form-input"
                                    value={formData.state} onChange={handleInputChange}
                                />
                                <input
                                    type="text" name="zip" placeholder="Postal Code"
                                    className="form-input" required
                                    value={formData.zip} onChange={handleInputChange}
                                />
                                <input
                                    type="text" name="country" aria-label="Country"
                                    className="form-input" readOnly
                                    value={DELIVERY_COUNTRY}
                                    title="We currently deliver within Sri Lanka only"
                                />
                                <input
                                    type="tel" name="phone" placeholder="Contact Number (for delivery)"
                                    className="form-input col-span-2" required
                                    value={formData.phone} onChange={handleInputChange}
                                />
                            </div>
                        </section>

                        {/* Shipping Method */}
                        <section className="checkout-section mb-16">
                            <span className="checkout-eyebrow">02 — Delivery</span>
                            <div className="shipping-options mt-6 border-t border-maroon/15">
                                {SHIPPING_OPTIONS.map(option => (
                                    <label key={option.id} className={`shipping-option ${formData.shippingMethod === option.id ? 'active' : ''}`}>
                                        <input
                                            type="radio" name="shipping"
                                            checked={formData.shippingMethod === option.id}
                                            onChange={() => handleShippingChange(option.id)}
                                        />
                                        <span className="shipping-option-label">
                                            {option.speed}
                                            <span className="shipping-option-zone">{option.zone}</span>
                                        </span>
                                        <span className="shipping-option-price">{formatPrice(shippingCostUSD(option))}</span>
                                    </label>
                                ))}
                            </div>
                            <p className="shipping-note">We currently deliver within Sri Lanka only. For overseas orders, please <a href="#/contact">contact us</a>.</p>
                        </section>

                        {/* Payment: bank transfer + slip */}
                        <section className="checkout-section mb-16">
                            <span className="checkout-eyebrow">03 — Payment by bank transfer</span>
                            <p className="checkout-note mt-6">
                                Please transfer <strong>{formatPrice(finalTotal)}</strong> to the account below, using <strong>{reference}</strong> as
                                the payment reference, then upload your payment slip. We'll confirm your order by email once we've verified the payment.
                            </p>

                            <dl className="bank-details">
                                {BANK_DETAILS.map(({ label, value }) => (
                                    <div key={label} className="bank-details-row">
                                        <dt>{label}</dt>
                                        <dd>{value}</dd>
                                    </div>
                                ))}
                                <div className="bank-details-row">
                                    <dt>Reference</dt>
                                    <dd>{reference}</dd>
                                </div>
                                <div className="bank-details-row">
                                    <dt>Amount</dt>
                                    <dd>{formatPrice(finalTotal)}</dd>
                                </div>
                            </dl>

                            {slipFile ? (
                                <div className="slip-chosen">
                                    <FileText size={18} />
                                    <span className="slip-chosen-name">{slipFile.name}</span>
                                    <button type="button" onClick={() => setSlipFile(null)} aria-label="Remove payment slip"><X size={16} /></button>
                                </div>
                            ) : (
                                <label className="slip-upload">
                                    <Upload size={20} />
                                    <span className="slip-upload-title">Upload payment slip</span>
                                    <span className="slip-upload-hint">Photo or PDF of your transfer receipt · up to 5 MB</span>
                                    <input type="file" accept={SLIP_ACCEPT} onChange={handleSlipChange} hidden />
                                </label>
                            )}
                            {slipError && <p className="checkout-payment-error">{slipError}</p>}
                        </section>

                        <button
                            type="submit"
                            disabled={isLoading}
                            className={`btn w-full py-5 text-sm uppercase tracking-widest ${isLoading ? 'opacity-50 cursor-not-allowed' : ''}`}
                        >
                            {isLoading ? 'Submitting...' : 'Submit order'}
                        </button>
                    </div>

                    <div className="checkout-sidebar">
                        <div className="order-summary sticky top-32">
                            <span className="checkout-eyebrow">Order summary</span>
                            <div className="order-items mt-6">
                                {cartItems.map(item => (
                                    <div key={cartKey(item)} className="order-item-row">
                                        <div className="item-thumbnail-mini">
                                            <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                                        </div>
                                        <div className="order-item-info">
                                            <p className="order-item-name">{item.name}</p>
                                            <p className="order-item-qty">{item.isGiftPack ? `${item.contents.length} item${item.contents.length === 1 ? '' : 's'} · ` : item.size ? `${item.size} · ` : ''}Qty {item.quantity}</p>
                                        </div>
                                        <span className="order-item-price">{formatPrice(item.price * item.quantity)}</span>
                                    </div>
                                ))}
                            </div>
                            <div className="summary-details">
                                <div className="summary-row">
                                    <span>Subtotal</span>
                                    <span>{formatPrice(cartTotal)}</span>
                                </div>
                                <div className="summary-row">
                                    <span>Delivery <span className="summary-shipping-zone">({selectedShipping.speed}, {selectedShipping.zone})</span></span>
                                    <span>{formatPrice(shippingCost)}</span>
                                </div>
                                <div className="summary-row summary-total">
                                    <span>Total</span>
                                    <span>{formatPrice(finalTotal)}</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default Checkout;
