import { db } from '../firebase';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import { useCart } from '../context/CartContext';
import { useCurrency } from '../context/CurrencyContext';
import Reveal from './Reveal';
import SizePicker from './SizePicker';
import { sortProducts, getSizes } from '../utils/products';
import './Products.css';
import { Image as ImageIcon } from 'lucide-react';
import { useState, useEffect } from 'react';

const ProductCard = ({ product }) => {
    const { addToCart } = useCart();
    const { formatPrice } = useCurrency();
    const sizes = getSizes(product);
    const [size, setSize] = useState(() => sizes.find(s => s.stock > 0) || sizes[0] || null);

    const soldOut = sizes.length ? !size || size.stock <= 0 : Number(product.stock) <= 0;

    return (
        <div className="product-card">
            <div className="product-image-wrapper">
                {product.image ? (
                    <img src={product.image} alt={product.name} className="product-image" />
                ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gray-900 text-gray-700">
                        <ImageIcon size={48} />
                    </div>
                )}
            </div>
            <div className="product-info">
                <h3 className="product-name">{product.name}</h3>
                <p className="product-desc line-clamp-2">{product.description || product.category || "Premium Cinnamon Product"}</p>
                <SizePicker sizes={sizes} selected={size?.label} onSelect={setSize} className="product-size-picker" />
                <span className="product-price">{formatPrice(size ? size.price : product.price)}</span>
                <button
                    onClick={() => addToCart(product, size)}
                    disabled={soldOut}
                    className={`product-btn uppercase ${soldOut ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                    {soldOut ? 'Out of Stock' : 'Add to Cart'}
                </button>
                            </div>
        </div>
    );
};

const Products = () => {
    const [products, setProducts] = useState([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchProducts = async () => {
            try {
                const q = query(collection(db, "products"), limit(5));
                const querySnapshot = await getDocs(q);
                const productsData = querySnapshot.docs.map(doc => {
                    const data = doc.data();
                    // Prefer an explicit imageUrl; otherwise use the product's own real
                    // photo (named after its doc id). The legacy imageType map pointed at
                    // old placeholder renders and is no longer used, even when a product
                    // record still has that field set.
                    const baseUrl = import.meta.env.BASE_URL;
                    const displayImage = data.imageUrl || `${baseUrl}images/${doc.id}.jpg`;
                    return {
                        id: doc.id,
                        ...data,
                        image: displayImage
                    };
                });
                // Filter out products without names or prices if any
                const validProducts = productsData.filter(p => p.name && p.price);
                setProducts(sortProducts(validProducts));
            } catch (error) {
                console.error("Error fetching home products:", error);
            } finally {
                setLoading(false);
            }
        };

        fetchProducts();
    }, []);

    if (loading) return null; // Or a spinner/skeleton

    return (
        <section id="products" className="products-section">
            <div className="container">
                <Reveal as="div" className="section-header">
                    <h2 className="section-title">Royal Collections</h2>
                    <p className="section-subtitle">Curated from the ancient gardens of Ceylon.</p>
                </Reveal>

                <Reveal as="div" className="products-grid" stagger delay={100}>
                    {products.map((product) => (
                        <ProductCard key={product.id} product={product} />
                    ))}
                </Reveal>
            </div>
        </section>
    );
};

export default Products;
