import React, { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { db } from '../firebase';
import { doc, getDoc, collection, getDocs } from 'firebase/firestore';
import { useCart } from '../context/CartContext';
import { useCurrency } from '../context/CurrencyContext';
import { ArrowLeft, Minus, Plus, ShoppingBag } from 'lucide-react';
import { productDetails } from '../data/productDetails';
import SizePicker from '../components/SizePicker';
import { sortProducts, getSizes, fromPrice, totalStock, categoryLabel } from '../utils/products';
import './ProductDetail.css';

// Extra gallery angles for products that have more than one product shot.
const EXTRA_IMAGES = {
    'ravana-blend': ['ravana-blend-2.jpg']
};

const ProductDetail = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const { addToCart } = useCart();
    const { formatPrice } = useCurrency();

    const [product, setProduct] = useState(null);
    const [related, setRelated] = useState([]);
    const [loading, setLoading] = useState(true);
    const [quantity, setQuantity] = useState(1);
    const [activeImage, setActiveImage] = useState(null);
    const [size, setSize] = useState(null);

    useEffect(() => {
        window.scrollTo(0, 0);
        setQuantity(1);
        fetchProduct();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);

    const resolveImage = (data, docId) => {
        const baseUrl = import.meta.env.BASE_URL;
        // Prefer an explicit imageUrl; otherwise use the product's own real photo
        // (named after its doc id). The legacy imageType map pointed at old
        // placeholder renders and is no longer used, even if a record still has it.
        return data.imageUrl || `${baseUrl}images/${docId}.jpg`;
    };

    const fetchProduct = async () => {
        setLoading(true);
        try {
            const snap = await getDoc(doc(db, 'products', id));
            if (snap.exists()) {
                const data = snap.data();
                const mainImage = resolveImage(data, snap.id);
                const baseUrl = import.meta.env.BASE_URL;
                const gallery = [mainImage, ...(EXTRA_IMAGES[snap.id] || []).map(f => `${baseUrl}images/${f}`)];
                const loaded = { id: snap.id, ...data, image: mainImage, gallery };
                const sizes = getSizes(loaded);
                setProduct(loaded);
                setSize(sizes.find(s => s.stock > 0) || sizes[0] || null);
                setActiveImage(mainImage);
            } else {
                setProduct(null);
            }

            const allSnap = await getDocs(collection(db, 'products'));
            const others = allSnap.docs
                .filter(d => d.id !== id)
                .map(d => {
                    const data = d.data();
                    return { id: d.id, ...data, image: resolveImage(data, d.id) };
                });
            setRelated(sortProducts(others));
        } catch (error) {
            console.error('Error fetching product:', error);
        } finally {
            setLoading(false);
        }
    };

    if (loading) {
        return (
            <div className="product-detail-page page-cream">
                <div className="pd-loading">Loading...</div>
            </div>
        );
    }

    if (!product) {
        return (
            <div className="min-h-screen bg-cream flex flex-col items-center justify-center text-ink">
                <h2 className="text-3xl font-heading mb-6 tracking-widest text-maroon text-center">Product Not Found</h2>
                <Link to="/shop" className="text-ink-muted hover:text-ink uppercase tracking-widest text-xs border-b border-maroon/20 pb-1">Return to the Boutique</Link>
            </div>
        );
    }

    const sizes = getSizes(product);
    // With sizes, stock and price follow the chosen size; otherwise the product's own.
    const stock = sizes.length ? (size?.stock ?? 0) : Number(product.stock) || 0;
    const price = size ? size.price : product.price;
    const isOutOfStock = totalStock(product) <= 0;
    const sizeSoldOut = !isOutOfStock && stock <= 0;
    const displayCategory = categoryLabel(product.category);
    const details = productDetails[product.id];

    return (
        <div className="product-detail-page page-cream">
            <div className="pd-wrapper">
                <button onClick={() => navigate('/shop')} className="back-link-top">
                    <ArrowLeft size={14} /> Back to the Boutique
                </button>

                <div className="pd-grid">
                    <div className="pd-image-col">
                        <div className="pd-image-frame">
                            <img src={activeImage || product.image} alt={product.name} />
                            <span className="pd-origin-badge">{product.origin || '100% Sri Lankan'}</span>
                        </div>
                        {product.gallery.length > 1 && (
                            <div className="pd-thumb-row">
                                {product.gallery.map((src, idx) => (
                                    <button
                                        key={src}
                                        className={`pd-thumb ${activeImage === src ? 'active' : ''}`}
                                        onClick={() => setActiveImage(src)}
                                        aria-label={`View image ${idx + 1}`}
                                    >
                                        <img src={src} alt="" />
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="pd-info-col">
                        {displayCategory && <span className="pd-category">{displayCategory}</span>}
                        <h1 className="pd-title">{product.name}</h1>
                        {details?.tagline && <p className="pd-tagline">{details.tagline}</p>}
                        <div className="pd-price-row">
                            <span className="pd-price">{formatPrice(price)}</span>
                            <span className="pd-unit">{size ? size.label : (product.unit || 'per unit')}</span>
                        </div>

                        <p className="pd-description">{product.description || details?.story || 'The finest grade Ceylon Cinnamon, crafted with reverence for a thousand-year-old tradition.'}</p>

                        {sizes.length > 0 && (
                            <div className="pd-size-row">
                                <span className="pd-size-label">Size</span>
                                <SizePicker
                                    sizes={sizes}
                                    selected={size?.label}
                                    onSelect={(s) => { setSize(s); setQuantity(1); }}
                                />
                            </div>
                        )}

                        {isOutOfStock || sizeSoldOut ? (
                            <div className="pd-out-of-stock">{sizeSoldOut ? `${size.label} is currently sold out` : 'Currently Sold Out'}</div>
                        ) : (
                            <>
                                {stock < 10 && (
                                    <p className="pd-low-stock">Only {stock} left</p>
                                )}
                                <div className="pd-purchase-row">
                                    <div className="pd-qty">
                                        <button onClick={() => setQuantity(q => Math.max(1, q - 1))} aria-label="Decrease quantity"><Minus size={14} /></button>
                                        <span>{quantity}</span>
                                        <button onClick={() => setQuantity(q => Math.min(stock || 99, q + 1))} aria-label="Increase quantity"><Plus size={14} /></button>
                                    </div>
                                    <button
                                        className="pd-add-btn"
                                        onClick={() => {
                                            addToCart(product, size, quantity);
                                        }}
                                    >
                                        <ShoppingBag size={16} /> Add to Cart
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                </div>

                {details && (
                    <div className="pd-facts-grid">
                        <div className="pd-facts-section">
                            <div className="pd-section-header">
                                <h3>Product Details</h3>
                                <div className="pd-section-line"></div>
                            </div>
                            <dl className="pd-spec-list">
                                {Object.entries(details.specs).map(([label, value]) => (
                                    <div key={label} className="pd-spec-row">
                                        <dt>{label}</dt>
                                        <dd>{label === 'Net Weight' && size ? size.label : value}</dd>
                                    </div>
                                ))}
                            </dl>
                        </div>

                        <div className="pd-facts-section">
                            <div className="pd-section-header">
                                <h3>How to Use</h3>
                                <div className="pd-section-line"></div>
                            </div>
                            <ul className="pd-usage-list">
                                {details.usage.map((tip, idx) => (
                                    <li key={idx}>
                                        <span className="pd-usage-bullet">●</span>
                                        <span>{tip}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </div>
                )}

                {related.length > 0 && (
                    <div className="pd-related-section">
                        <div className="pd-section-header">
                            <h3>You May Also Like</h3>
                            <div className="pd-section-line"></div>
                        </div>
                        <div className="pd-related-grid">
                            {related.map(r => (
                                <Link to={`/shop/${r.id}`} key={r.id} className="pd-related-card">
                                    <div className="pd-related-image">
                                        <img src={r.image} alt={r.name} />
                                    </div>
                                    <div className="pd-related-info">
                                        <h4>{r.name}</h4>
                                        <span>{getSizes(r).length > 1 ? 'From ' : ''}{formatPrice(fromPrice(r))}</span>
                                    </div>
                                </Link>
                            ))}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default ProductDetail;
