import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../../firebase';
import { collection, doc, onSnapshot, runTransaction, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Plus, X, Store, Check, AlertTriangle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { sortProducts, getSizes, toCartItem, cartKey } from '../../utils/products';
import { reserveStock, orderCartRecord } from '../../utils/orders';
import { sendLowStockAlert } from '../../utils/email';
import './Admin.css';

// Orders the team records by hand: walk-in sales at a physical store, or orders
// taken by phone/WhatsApp. They land in the same `orders` collection as online
// orders and take stock the same way (see reserveStock).

const CHANNELS = ['In-store', 'Phone', 'WhatsApp', 'Other'];
const PAYMENT_METHODS = ['Cash', 'Card', 'Bank transfer', 'Unpaid'];
const STORE_KEY = 'ambrosia_admin_store_location';

const readStoredLocation = () => {
    try { return localStorage.getItem(STORE_KEY) || ''; } catch { return ''; }
};

const EMPTY_CUSTOMER = { firstName: '', lastName: '', phone: '', email: '', address: '', city: '', state: '', zip: '', country: 'Sri Lanka' };

const Label = ({ children }) => (
    <label className="text-[11px] text-[#8a857e] font-bold uppercase">{children}</label>
);

const Segmented = ({ options, value, onChange }) => (
    <div className="flex flex-wrap gap-1.5">
        {options.map(opt => (
            <button
                key={opt}
                type="button"
                onClick={() => onChange(opt)}
                className={`h-[30px] px-3 text-[10px] font-bold uppercase tracking-[0.1em] border transition-colors ${value === opt ? 'bg-gold border-gold text-black' : 'border-[#1c1a17] text-[#8a857e] hover:border-[#3a352d] hover:text-white'}`}
            >
                {opt}
            </button>
        ))}
    </div>
);

const NewOrder = () => {
    const { currentUser } = useAuth();
    const [products, setProducts] = useState([]);
    const [lines, setLines] = useState([]); // cart-style lines with editable price
    const [pick, setPick] = useState({ productId: '', size: '', quantity: 1 });

    const [channel, setChannel] = useState('In-store');
    const [storeLocation, setStoreLocation] = useState(readStoredLocation);
    const [handedOver, setHandedOver] = useState(true);
    const [customer, setCustomer] = useState(EMPTY_CUSTOMER);
    const [paymentMethod, setPaymentMethod] = useState('Cash');
    const [shippingCost, setShippingCost] = useState('0');
    const [discount, setDiscount] = useState('0');
    const [notes, setNotes] = useState('');
    const [notifyCustomer, setNotifyCustomer] = useState(false);

    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [savedOrderId, setSavedOrderId] = useState(null);

    useEffect(() => {
        const unsubscribe = onSnapshot(collection(db, 'products'), (snapshot) => {
            const baseUrl = import.meta.env.BASE_URL;
            setProducts(sortProducts(snapshot.docs.map(d => {
                const data = d.data();
                return { id: d.id, ...data, image: data.imageUrl || `${baseUrl}images/${d.id}.jpg` };
            }).filter(p => p.name)));
        });
        return () => unsubscribe();
    }, []);

    const pickedProduct = products.find(p => p.id === pick.productId) || null;
    const pickedSizes = getSizes(pickedProduct);
    const pickedSize = pickedSizes.find(s => s.label === pick.size) || null;

    const choosePickProduct = (productId) => {
        const product = products.find(p => p.id === productId);
        const sizes = getSizes(product);
        setPick({ productId, size: (sizes.find(s => s.stock > 0) || sizes[0])?.label || '', quantity: 1 });
    };

    const stockOf = (line) => {
        const product = products.find(p => p.id === line.id);
        if (!product) return 0;
        const sizes = getSizes(product);
        return sizes.length ? (sizes.find(s => s.label === line.size)?.stock ?? 0) : Number(product.stock) || 0;
    };

    const addLine = () => {
        if (!pickedProduct || (pickedSizes.length > 0 && !pickedSize)) return;
        const quantity = Math.max(1, Math.floor(Number(pick.quantity)) || 1);
        const line = toCartItem(pickedProduct, pickedSize);
        setLines(prev => {
            const existing = prev.find(l => cartKey(l) === cartKey(line));
            if (existing) return prev.map(l => (cartKey(l) === cartKey(line) ? { ...l, quantity: l.quantity + quantity } : l));
            return [...prev, { ...line, quantity }];
        });
        setPick(p => ({ ...p, quantity: 1 }));
    };

    const updateLine = (key, field, value) =>
        setLines(prev => prev.map(l => (cartKey(l) === key ? { ...l, [field]: value } : l)));

    const subtotal = lines.reduce((sum, l) => sum + (Number(l.price) || 0) * (Number(l.quantity) || 0), 0);
    const shipping = handedOver ? 0 : Math.max(0, Number(shippingCost) || 0);
    const discountAmount = Math.min(Math.max(0, Number(discount) || 0), subtotal + shipping);
    const total = subtotal + shipping - discountAmount;
    const fmt = (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    const setField = (field) => (e) => setCustomer(c => ({ ...c, [field]: e.target.value }));

    const resetForm = () => {
        setLines([]);
        setCustomer(EMPTY_CUSTOMER);
        setShippingCost('0');
        setDiscount('0');
        setNotes('');
        setNotifyCustomer(false);
        setError('');
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setSavedOrderId(null);

        const cartItems = lines
            .map(l => ({ ...l, price: Number(l.price) || 0, quantity: Math.max(1, Math.floor(Number(l.quantity)) || 1) }));
        if (cartItems.length === 0) {
            setError('Add at least one item.');
            return;
        }
        if (!handedOver && !customer.address.trim()) {
            setError('Add a delivery address, or mark the order as handed over in store.');
            return;
        }
        if (notifyCustomer && !customer.phone.trim()) {
            setError('Add the customer’s phone number to send them WhatsApp updates.');
            return;
        }

        setSaving(true);
        try {
            const orderRef = doc(collection(db, 'orders'));
            let lowStockAlerts = [];
            const firstName = customer.firstName.trim() || (channel === 'In-store' ? 'Walk-in' : 'Customer');

            await runTransaction(db, async (transaction) => {
                lowStockAlerts = await reserveStock(transaction, db, cartItems);

                transaction.set(orderRef, {
                    ...customer,
                    firstName,
                    lastName: customer.lastName.trim(),
                    items: cartItems.length,
                    subtotal,
                    shippingCost: shipping,
                    discount: discountAmount,
                    total,
                    cart: orderCartRecord(cartItems),
                    hasGiftPack: false,
                    // Created as 'New' (what the order rules accept on create); a handed-over
                    // sale is moved to 'Delivered' right after.
                    status: 'New',
                    paymentStatus: paymentMethod === 'Unpaid' ? 'Unpaid' : 'Paid',
                    paymentMethod,
                    fulfillmentStatus: 'Pending',
                    created_at: serverTimestamp(),
                    user: customer.email.trim() || customer.phone.trim() || `${channel.toLowerCase()}-sale`,
                    originalCurrency: 'USD',
                    exchangeRate: 1,
                    source: 'admin',
                    channel,
                    storeLocation: channel === 'In-store' ? storeLocation.trim() : '',
                    handedOver,
                    notes: notes.trim(),
                    notifyCustomer,
                    createdBy: currentUser?.email || ''
                });
            });

            if (handedOver) {
                await updateDoc(orderRef, { status: 'Delivered' });
            }

            try { localStorage.setItem(STORE_KEY, storeLocation.trim()); } catch { /* not essential */ }
            await sendLowStockAlert(lowStockAlerts);

            setSavedOrderId(orderRef.id);
            resetForm();
        } catch (err) {
            console.error('Failed to save order:', err);
            if (err.missingItems?.length) {
                setError(`No longer in the catalogue: ${err.missingItems.map(i => i.name).join(', ')}. Remove them and try again.`);
            } else {
                setError(`Couldn't save the order: ${err.message}`);
            }
        } finally {
            setSaving(false);
        }
    };

    return (
        <form onSubmit={handleSubmit} className="grid min-h-[calc(100vh-64px)]" style={{ gridTemplateColumns: 'minmax(0, 1fr) 360px' }}>
            {/* ===== Left: items + customer ===== */}
            <div className="min-w-0 border-r-2 border-[#1c1a17]">
                {savedOrderId && (
                    <div className="mx-7 mt-6 p-3.5 border border-gold/40 bg-gold/[0.06] flex items-center justify-between gap-3">
                        <span className="flex items-center gap-2 text-sm text-[#f2efe9]">
                            <Check size={15} className="text-gold" />
                            Order ORD-{savedOrderId.slice(0, 5).toUpperCase()} saved.
                        </span>
                        <Link to="/secured-web-ambrosia/admin/orders" className="text-[11px] font-bold uppercase tracking-[0.12em] text-gold hover:text-white">
                            View in Orders
                        </Link>
                    </div>
                )}

                <section className="px-7 py-6 border-b border-[#141311] space-y-4">
                    <h3 className="text-label m-0">Items</h3>
                    <div className="grid gap-2 items-end" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr) 80px auto' }}>
                        <div className="space-y-1.5">
                            <Label>Product</Label>
                            <select value={pick.productId} onChange={e => choosePickProduct(e.target.value)} className="admin-input bg-black">
                                <option value="">Choose a product…</option>
                                {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </select>
                        </div>
                        <div className="space-y-1.5">
                            <Label>Size</Label>
                            <select
                                value={pick.size}
                                onChange={e => setPick(p => ({ ...p, size: e.target.value }))}
                                className="admin-input bg-black"
                                disabled={pickedSizes.length === 0}
                            >
                                {pickedSizes.length === 0 && <option value="">—</option>}
                                {pickedSizes.map(s => (
                                    <option key={s.label} value={s.label}>{s.label} · ${s.price} · {s.stock} in stock</option>
                                ))}
                            </select>
                        </div>
                        <div className="space-y-1.5">
                            <Label>Qty</Label>
                            <input type="number" min="1" value={pick.quantity} onChange={e => setPick(p => ({ ...p, quantity: e.target.value }))} className="admin-input font-mono" />
                        </div>
                        <button type="button" onClick={addLine} disabled={!pickedProduct} className="btn-premium btn-premium-gold h-[38px] disabled:opacity-30">
                            <Plus size={14} /> Add
                        </button>
                    </div>

                    {lines.length === 0 ? (
                        <p className="m-0 py-6 text-center text-xs text-[#615c54] border border-dashed border-[#1c1a17]">No items yet — pick a product above.</p>
                    ) : (
                        <table className="admin-table w-full">
                            <thead>
                                <tr>
                                    <th>Item</th>
                                    <th className="text-right">Unit price ($)</th>
                                    <th className="text-right">Qty</th>
                                    <th className="text-right">Line total</th>
                                    <th></th>
                                </tr>
                            </thead>
                            <tbody>
                                {lines.map(line => {
                                    const key = cartKey(line);
                                    const stock = stockOf(line);
                                    const over = Number(line.quantity) > stock;
                                    return (
                                        <tr key={key}>
                                            <td>
                                                <div className="flex items-center gap-3">
                                                    <img src={line.image} alt="" className="w-8 h-8 object-cover grayscale shrink-0" />
                                                    <div className="min-w-0">
                                                        <p className="m-0 text-[#f2efe9] font-medium">{line.name}</p>
                                                        <p className={`m-0 mt-0.5 text-[10px] font-mono ${over ? 'text-red-400' : 'text-[#615c54]'}`}>
                                                            {line.size ? `${line.size} · ` : ''}{over ? `only ${stock} in stock` : `${stock} in stock`}
                                                        </p>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="text-right">
                                                <input type="number" step="0.01" min="0" value={line.price} onChange={e => updateLine(key, 'price', e.target.value)} className="admin-input font-mono w-24 text-right" />
                                            </td>
                                            <td className="text-right">
                                                <input type="number" min="1" value={line.quantity} onChange={e => updateLine(key, 'quantity', e.target.value)} className="admin-input font-mono w-16 text-right" />
                                            </td>
                                            <td className="text-right font-mono">{fmt((Number(line.price) || 0) * (Number(line.quantity) || 0))}</td>
                                            <td className="text-right">
                                                <button type="button" onClick={() => setLines(prev => prev.filter(l => cartKey(l) !== key))} className="text-[#615c54] hover:text-red-500 transition-colors" aria-label={`Remove ${line.name}`}>
                                                    <X size={15} />
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}
                </section>

                <section className="px-7 py-6 space-y-4">
                    <h3 className="text-label m-0">Customer {handedOver && <span className="normal-case tracking-normal font-normal text-[#615c54]">— optional for walk-in sales</span>}</h3>
                    <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5"><Label>First name</Label><input type="text" value={customer.firstName} onChange={setField('firstName')} className="admin-input" placeholder={channel === 'In-store' ? 'Walk-in' : ''} /></div>
                        <div className="space-y-1.5"><Label>Last name</Label><input type="text" value={customer.lastName} onChange={setField('lastName')} className="admin-input" /></div>
                        <div className="space-y-1.5"><Label>Phone</Label><input type="tel" value={customer.phone} onChange={setField('phone')} className="admin-input font-mono" placeholder="+94…" /></div>
                        <div className="space-y-1.5"><Label>Email</Label><input type="email" value={customer.email} onChange={setField('email')} className="admin-input" /></div>
                    </div>

                    {!handedOver && (
                        <div className="grid grid-cols-2 gap-3 pt-2">
                            <div className="col-span-full space-y-1.5"><Label>Delivery address</Label><input type="text" value={customer.address} onChange={setField('address')} className="admin-input" required /></div>
                            <div className="space-y-1.5"><Label>City</Label><input type="text" value={customer.city} onChange={setField('city')} className="admin-input" /></div>
                            <div className="space-y-1.5"><Label>State / province</Label><input type="text" value={customer.state} onChange={setField('state')} className="admin-input" /></div>
                            <div className="space-y-1.5"><Label>Postal code</Label><input type="text" value={customer.zip} onChange={setField('zip')} className="admin-input font-mono" /></div>
                            <div className="space-y-1.5"><Label>Country</Label><input type="text" value={customer.country} onChange={setField('country')} className="admin-input" /></div>
                        </div>
                    )}

                    <div className="space-y-1.5 pt-2">
                        <Label>Notes</Label>
                        <textarea value={notes} onChange={e => setNotes(e.target.value)} className="admin-input min-h-[80px] resize-none" placeholder="Anything the team should know…" />
                    </div>
                </section>
            </div>

            {/* ===== Right: how it was sold + total ===== */}
            <aside className="bg-[#0a0a0a] flex flex-col">
                <div className="px-6 py-5 border-b border-[#141311] space-y-3">
                    <Label>Sold via</Label>
                    <Segmented
                        options={CHANNELS}
                        value={channel}
                        onChange={(c) => { setChannel(c); setHandedOver(c === 'In-store'); }}
                    />
                    {channel === 'In-store' && (
                        <div className="space-y-1.5 pt-1">
                            <Label>Store location</Label>
                            <div className="flex items-center gap-2">
                                <Store size={14} className="text-[#615c54] shrink-0" />
                                <input type="text" value={storeLocation} onChange={e => setStoreLocation(e.target.value)} className="admin-input" placeholder="e.g. Galle Fort shop" />
                            </div>
                        </div>
                    )}
                </div>

                <div className="px-6 py-5 border-b border-[#141311] space-y-3">
                    <Label>Fulfilment</Label>
                    <Segmented
                        options={['Handed over', 'To deliver']}
                        value={handedOver ? 'Handed over' : 'To deliver'}
                        onChange={(v) => setHandedOver(v === 'Handed over')}
                    />
                    <p className="m-0 text-[10px] text-[#615c54]">
                        {handedOver ? 'Saved as Delivered — the customer already has it.' : 'Saved as New, so it shows up in Orders to pack and ship.'}
                    </p>
                </div>

                <div className="px-6 py-5 border-b border-[#141311] space-y-3">
                    <Label>Payment</Label>
                    <Segmented options={PAYMENT_METHODS} value={paymentMethod} onChange={setPaymentMethod} />
                </div>

                <div className="px-6 py-5 border-b border-[#141311] space-y-2.5">
                    <div className="flex justify-between text-xs text-[#8a857e]"><span>Subtotal</span><span className="font-mono text-[#f2efe9]">{fmt(subtotal)}</span></div>
                    {!handedOver && (
                        <div className="flex justify-between items-center gap-3 text-xs text-[#8a857e]">
                            <span>Delivery ($)</span>
                            <input type="number" step="0.01" min="0" value={shippingCost} onChange={e => setShippingCost(e.target.value)} className="admin-input font-mono w-24 text-right" />
                        </div>
                    )}
                    <div className="flex justify-between items-center gap-3 text-xs text-[#8a857e]">
                        <span>Discount ($)</span>
                        <input type="number" step="0.01" min="0" value={discount} onChange={e => setDiscount(e.target.value)} className="admin-input font-mono w-24 text-right" />
                    </div>
                    <div className="flex justify-between items-baseline pt-3 border-t-2 border-[#1c1a17]">
                        <span className="text-[10px] font-bold tracking-[0.16em] uppercase text-[#8a857e]">Total</span>
                        <span className="font-mono text-xl font-semibold text-gold">{fmt(total)}</span>
                    </div>
                </div>

                <div className="px-6 py-5 space-y-4 mt-auto">
                    <label className="flex items-start gap-3 cursor-pointer">
                        <input type="checkbox" checked={notifyCustomer} onChange={() => setNotifyCustomer(n => !n)} className="accent-gold w-4 h-4 mt-0.5" />
                        <span>
                            <span className="block text-sm text-[#f2efe9]">Send WhatsApp updates to the customer</span>
                            <span className="block text-[10px] text-[#615c54]">Order confirmation and status changes, to the phone number above.</span>
                        </span>
                    </label>

                    {error && (
                        <p className="m-0 flex items-start gap-2 text-xs text-red-400">
                            <AlertTriangle size={14} className="shrink-0 mt-0.5" /> {error}
                        </p>
                    )}

                    <button type="submit" disabled={saving || lines.length === 0} className="w-full btn-premium btn-premium-gold justify-center disabled:opacity-30">
                        {saving ? 'Saving…' : `Save order · ${fmt(total)}`}
                    </button>
                </div>
            </aside>
        </form>
    );
};

export default NewOrder;
