import React from 'react';
import { Link, useLocation } from 'react-router-dom';

const OrderConfirmation = () => {
    const location = useLocation();
    const orderId = location.state?.orderId;
    // Bank-transfer orders arrive here before the team has verified the payment.
    const pending = location.state?.pending;

    return (
        <div className="confirmation-page page-cream py-48">
            <div className="container text-center">
                <div className="success-icon text-maroon text-7xl mb-8">✓</div>
                <h1 className="text-6xl font-heading text-maroon mb-6">{pending ? 'Order Received' : 'Order Confirmed'}</h1>
                <p className="text-xl text-ink-muted max-w-2xl mx-auto leading-relaxed mb-12">
                    {pending
                        ? 'Thank you for choosing Ambrosia. We have received your order and payment slip, and will verify your bank transfer shortly.'
                        : 'Thank you for choosing Ambrosia. We have received your request and are meticulously preparing your selection for its journey to you.'}
                </p>
                <div className="order-details-summary bg-white p-10 rounded max-w-lg mx-auto border border-maroon/15 mb-16">
                    {orderId && <p className="text-ink-muted text-sm mb-4">Order {orderId}</p>}
                    <p className="text-ink">
                        {pending
                            ? 'Once your payment is approved, we will email your order confirmation and begin preparing your parcel.'
                            : 'A confirmation communiqué has been dispatched. You may track your delivery once the parcel is en route.'}
                    </p>
                </div>
                <div className="flex justify-center gap-8">
                    <Link to="/shop" className="btn btn-outline">Continue Shopping</Link>
                    <Link to="/" className="btn">Back to Home</Link>
                </div>
            </div>
        </div>
    );
};

export default OrderConfirmation;
