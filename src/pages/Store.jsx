import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Gift } from 'lucide-react';
import { db } from '../firebase';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { useCart } from '../context/CartContext';
import { useCurrency } from '../context/CurrencyContext';
import SizePicker from '../components/SizePicker';
import GiftPackBuilder from '../components/GiftPackBuilder';
import { sortProducts, getSizes, fromPrice, totalStock, categoryLabel } from '../utils/products';
import './Store.css';

// Default to the first size that's in stock (or the first size if all are sold out).
const initialSize = (sizes) => sizes.find(s => s.stock > 0) || sizes[0] || null;

const StoreCard = ({ product }) => {
    const { addToCart } = useCart();
    const { formatPrice } = useCurrency();
    const sizes = getSizes(product);
    const [size, setSize] = useState(() => initialSize(sizes));

    const stock = sizes.length ? (size?.stock ?? 0) : Number(product.stock) || 0;
    const isOutOfStock = totalStock(product) <= 0;
    const sizeSoldOut = !isOutOfStock && stock <= 0;
    const price = size ? size.price : product.price;

    return (
        <Link
            to={`/shop/${product.id}`}
            className={`store-item-card ${isOutOfStock ? 'opacity-75 grayscale' : ''}`}
        >
            <div className="item-image relative">
                <img src={product.image} alt={product.name} />
                {isOutOfStock && (
                    <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                        <span className="text-red-500 font-bold uppercase tracking-widest border border-red-500 px-4 py-2">Sold Out</span>
                    </div>
                )}
                {!isOutOfStock && stock > 0 && stock < 10 && (
                    <span className="absolute top-2 right-2 bg-yellow-600 text-white text-[10px] uppercase font-bold px-2 py-1 rounded">
                        Low Stock: {stock}
                    </span>
                )}
                <span className="origin-badge">{product.origin || "100% Sri Lankan"}</span>
            </div>
            <div className="item-info">
                <span className="item-cat">{categoryLabel(product.category)}</span>
                <h3 className="item-name">{product.name}</h3>
                <SizePicker
                    sizes={sizes}
                    selected={size?.label}
                    onSelect={setSize}
                    className="store-size-picker"
                />
                <div className="flex justify-between items-center w-full mb-4">
                    <p className="item-price">{formatPrice(price)}</p>
                    <span className="text-xs text-ink-muted">{size ? size.label : (product.unit || 'per unit')}</span>
                </div>
                <button
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (!isOutOfStock && !sizeSoldOut) addToCart(product, size);
                    }}
                    disabled={isOutOfStock || sizeSoldOut}
                    className={`add-cart-btn uppercase w-full ${isOutOfStock || sizeSoldOut ? 'cursor-not-allowed opacity-40' : ''}`}
                >
                    {isOutOfStock || sizeSoldOut ? 'Out of Stock' : 'Add to Cart'}
                </button>
            </div>
        </Link>
    );
};

const Store = () => {
    const [products, setProducts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");
    const [sortOrder, setSortOrder] = useState("featured");
    const [filter, setFilter] = useState("All");
    const categories = ["All", "Quills", "Powder", "Wellness"];
    const GIFT_TAB = "Gift Pack";
    const isGiftMode = filter === GIFT_TAB;

    useEffect(() => {
        // Real-time listener for products
        const unsubscribe = onSnapshot(collection(db, "products"), (snapshot) => {
            const productData = snapshot.docs.map(doc => {
                const data = doc.data();
                // Prefer an explicit imageUrl; otherwise use the product's own real photo
                // (named after its doc id). The legacy imageType map pointed at old
                // placeholder renders and is no longer used, even if a record still has it.
                const baseUrl = import.meta.env.BASE_URL;
                const displayImage = data.imageUrl || `${baseUrl}images/${doc.id}.jpg`;

                return {
                    id: doc.id,
                    ...data,
                    image: displayImage
                };
            });
            setProducts(productData);
            setLoading(false);
        });
        return () => unsubscribe();
    }, []);

    const filteredProducts = sortProducts(products)
        // "Sticks" is a legacy category value some existing product records still use;
        // treat it as equivalent to "Quills" so the filter keeps matching them.
        .filter(p => filter === "All" || p.category === filter || (filter === "Quills" && p.category === "Sticks"))
        .filter(p => (p.name || "").toLowerCase().includes(searchQuery.toLowerCase()))
        .sort((a, b) => {
            if (sortOrder === 'price-asc') return fromPrice(a) - fromPrice(b);
            if (sortOrder === 'price-desc') return fromPrice(b) - fromPrice(a);
            return 0; // Featured (default order)
        });

    console.log("Store Render Debug:", { productsCount: products.length, filteredCount: filteredProducts.length, loading });

    if (loading) return <div className="text-center py-20 text-maroon">Loading Collection...</div>;

    return (
        <div className="store-page page-cream">
            <section className="store-header">
                <div className="container">
                    <h1 className="text-5xl font-heading text-maroon mb-4">The Ambrosia Collection</h1>
                    <p className="text-ink-muted">Purveyors of the world's finest authentic Ceylon Cinnamon.</p>
                </div>
            </section>

            <section className="store-content py-12">
                <div className="container">
                    <div className="filters-bar mb-12 flex flex-col lg:flex-row justify-between items-center gap-8">
                        <div className="categories flex gap-4 overflow-x-auto pb-4 lg:pb-0 w-full lg:w-auto scrollbar-hide">
                            {categories.map(cat => (
                                <button
                                    key={cat}
                                    onClick={() => setFilter(cat)}
                                    className={`filter-btn whitespace-nowrap ${filter === cat ? 'active' : ''}`}
                                >
                                    {cat === 'All' ? cat : categoryLabel(cat)}
                                </button>
                            ))}
                            <button
                                onClick={() => setFilter(GIFT_TAB)}
                                className={`filter-btn filter-btn-gift whitespace-nowrap ${isGiftMode ? 'active' : ''}`}
                            >
                                <Gift size={14} /> {GIFT_TAB}
                            </button>
                        </div>

                        {!isGiftMode && (
                        <div className="search-sort flex flex-row gap-4 w-full lg:w-auto">
                            <input
                                type="text"
                                placeholder="Search products..."
                                className="input-premium-cream flex-grow min-w-0 lg:w-64"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                            />
                            <select
                                className="input-premium-cream cursor-pointer shrink-0 w-[140px] sm:w-auto sm:min-w-[140px]"
                                value={sortOrder}
                                onChange={(e) => setSortOrder(e.target.value)}
                            >
                                <option value="featured" className="bg-white text-ink">Featured</option>
                                <option value="price-asc" className="bg-white text-ink">Price: Low to High</option>
                                <option value="price-desc" className="bg-white text-ink">Price: High to Low</option>
                            </select>
                        </div>
                        )}
                    </div>

                    {isGiftMode ? (
                        <GiftPackBuilder products={sortProducts(products).filter(p => p.name)} />
                    ) : (
                    <div className="store-grid">
                        {filteredProducts.length === 0 ? (
                            <div className="col-span-3 text-center text-ink-muted py-20">
                                No products found in this category.
                            </div>
                        ) : (
                            filteredProducts.map(product => (
                                <StoreCard key={product.id} product={product} />
                            ))
                        )}
                    </div>
                    )}
                </div>
            </section>
        </div>
    );
};

export default Store;
