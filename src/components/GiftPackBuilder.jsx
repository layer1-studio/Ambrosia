import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Gift, Minus, Plus, X } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useCurrency } from '../context/CurrencyContext';
import SizePicker from './SizePicker';
import {
    getSizes, totalStock,
    GIFT_PACK, giftPackItemCount, giftPackPrice, makeGiftPack
} from '../utils/products';
import './GiftPackBuilder.css';

// Key for one product + size inside the box.
const boxKey = (id, size) => `${id}__${size || ''}`;

const PickerCard = ({ product, inBox, boxFull, onAdd }) => {
    const { formatPrice } = useCurrency();
    const sizes = getSizes(product);
    const [size, setSize] = useState(() => sizes.find(s => s.stock > 0) || sizes[0] || null);

    const stock = sizes.length ? (size?.stock ?? 0) : Number(product.stock) || 0;
    const price = size ? size.price : Number(product.price) || 0;
    const alreadyIn = inBox(product.id, size?.label);
    const canAdd = !boxFull && stock > alreadyIn;

    return (
        <div className={`gp-card ${totalStock(product) <= 0 ? 'gp-card-soldout' : ''}`}>
            <div className="gp-card-image">
                <img src={product.image} alt={product.name} />
            </div>
            <div className="gp-card-body">
                <h3>{product.name}</h3>
                <SizePicker sizes={sizes} selected={size?.label} onSelect={setSize} className="gp-sizes" />
                <div className="gp-card-footer">
                    <span className="gp-card-price">{formatPrice(price)}</span>
                    <button
                        type="button"
                        className="gp-add-btn"
                        disabled={!canAdd}
                        onClick={() => onAdd(product, size)}
                    >
                        {stock <= 0 ? 'Sold out' : stock <= alreadyIn ? 'No more stock' : boxFull ? 'Box full' : 'Add to box'}
                    </button>
                </div>
            </div>
        </div>
    );
};

// "Gift Pack" option in the Boutique: customers fill a box from the catalogue
// (`products`, already loaded and ordered by the Store page) and add it to the
// cart as a single gift pack line, which the team packs by hand.
const GiftPackBuilder = ({ products }) => {
    const navigate = useNavigate();
    const { addToCart } = useCart();
    const { formatPrice } = useCurrency();
    const [box, setBox] = useState([]); // [{ key, id, name, size, price, quantity, image, stock }]
    const [message, setMessage] = useState('');

    const count = giftPackItemCount(box);
    const boxFull = count >= GIFT_PACK.MAX_ITEMS;
    const ready = count >= GIFT_PACK.MIN_ITEMS;
    const inBox = (id, size) => box.find(b => b.key === boxKey(id, size))?.quantity || 0;

    const addItem = (product, size) => {
        if (boxFull) return;
        const key = boxKey(product.id, size?.label);
        setBox(prev => {
            const existing = prev.find(b => b.key === key);
            if (existing) return prev.map(b => (b.key === key ? { ...b, quantity: b.quantity + 1 } : b));
            return [...prev, {
                key,
                id: product.id,
                name: product.name,
                size: size?.label || null,
                price: size ? size.price : Number(product.price) || 0,
                stock: size ? size.stock : Number(product.stock) || 0,
                image: product.image,
                quantity: 1
            }];
        });
    };

    const changeQty = (key, delta) => {
        setBox(prev => prev
            .map(b => {
                if (b.key !== key) return b;
                const next = b.quantity + delta;
                if (delta > 0 && (boxFull || next > b.stock)) return b;
                return { ...b, quantity: next };
            })
            .filter(b => b.quantity > 0));
    };

    const addPackToCart = () => {
        if (!ready) return;
        addToCart(makeGiftPack(box, message));
        navigate('/cart');
    };

    return (
        <div className="gift-pack-builder">
            <div className="gp-intro">
                <span className="gp-eyebrow"><Gift size={14} /> Build your own gift pack</span>
                <p>
                    Choose {GIFT_PACK.MIN_ITEMS} to {GIFT_PACK.MAX_ITEMS} items from our collection. We'll pack them together
                    by hand, with your personal message.
                </p>
            </div>

            <div className="gp-layout">
                <div className="gp-products">
                    {products.map(product => (
                        <PickerCard
                            key={product.id}
                            product={product}
                            inBox={inBox}
                            boxFull={boxFull}
                            onAdd={addItem}
                        />
                    ))}
                </div>

                <aside className="gp-box">
                    <div className="gp-box-header">
                        <h2 className="font-heading">Your Gift Box</h2>
                        <span className={`gp-count ${ready ? 'ready' : ''}`}>{count} / {GIFT_PACK.MAX_ITEMS}</span>
                    </div>

                    {box.length === 0 ? (
                        <p className="gp-empty">Your box is empty. Add at least {GIFT_PACK.MIN_ITEMS} items to create a gift pack.</p>
                    ) : (
                        <ul className="gp-box-list">
                            {box.map(item => (
                                <li key={item.key} className="gp-box-item">
                                    <img src={item.image} alt="" />
                                    <div className="gp-box-item-info">
                                        <p className="gp-box-item-name">{item.name}</p>
                                        <p className="gp-box-item-meta">{item.size ? `${item.size} · ` : ''}{formatPrice(item.price)}</p>
                                    </div>
                                    <div className="gp-qty">
                                        <button type="button" onClick={() => changeQty(item.key, -1)} aria-label={`Remove one ${item.name}`}><Minus size={12} /></button>
                                        <span>{item.quantity}</span>
                                        <button type="button" onClick={() => changeQty(item.key, 1)} disabled={boxFull || item.quantity >= item.stock} aria-label={`Add one ${item.name}`}><Plus size={12} /></button>
                                    </div>
                                    <button type="button" className="gp-remove" onClick={() => changeQty(item.key, -item.quantity)} aria-label={`Remove ${item.name}`}><X size={14} /></button>
                                </li>
                            ))}
                        </ul>
                    )}

                    <label className="gp-message-label" htmlFor="gift-message">Gift message (optional)</label>
                    <textarea
                        id="gift-message"
                        className="gp-message"
                        maxLength={GIFT_PACK.MESSAGE_MAX}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        placeholder="Write a note to include in the box..."
                    />
                    <p className="gp-message-count">{message.length} / {GIFT_PACK.MESSAGE_MAX}</p>

                    {GIFT_PACK.FEE > 0 && (
                        <div className="gp-total-row gp-fee"><span>Gift packing</span><span>{formatPrice(GIFT_PACK.FEE)}</span></div>
                    )}
                    <div className="gp-total-row">
                        <span>Total</span>
                        <span className="gp-total">{formatPrice(box.length ? giftPackPrice(box) : 0)}</span>
                    </div>

                    <button type="button" className="gp-cart-btn" disabled={!ready} onClick={addPackToCart}>
                        {ready ? 'Add gift pack to cart' : `Add ${GIFT_PACK.MIN_ITEMS - count} more item${GIFT_PACK.MIN_ITEMS - count === 1 ? '' : 's'}`}
                    </button>
                </aside>
            </div>
        </div>
    );
};

export default GiftPackBuilder;
