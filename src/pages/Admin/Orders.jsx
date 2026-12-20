import React, { useState, useEffect } from 'react';
import { useCurrency } from '../../context/CurrencyContext';
import { db, storage } from '../../firebase';
import { collection, onSnapshot, updateDoc, doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { ref, getDownloadURL } from 'firebase/storage';
import { Link } from 'react-router-dom';
import { Search, X, Trash2, Gift, Check, Store, Plus, FileText, ExternalLink, ShieldCheck, Ban } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { sendStatusEmail, sendOrderConfirmationEmail, sendPaymentRejectedEmail, sendLowStockAlert } from '../../utils/email';
import { saveInvoice, INVOICE_STATUS } from '../../utils/invoice';
import { reserveStock } from '../../utils/orders';
import { PAYMENT_STATUS, isCapturedOrder } from '../../utils/payments';
import './Admin.css';

const Orders = () => {
    const { formatPrice, currencySymbols } = useCurrency();
    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState('All');
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedOrderId, setSelectedOrderId] = useState(null);
    const selectedOrder = orders.find(o => o.id === selectedOrderId) || null;
    const [trackingInput, setTrackingInput] = useState('');
    const [deleteConfirm, setDeleteConfirm] = useState({ show: false, id: null });
    const [giftOnly, setGiftOnly] = useState(false);
    const { currentUser } = useAuth();

    // Bank-transfer review: online orders arrive 'Awaiting approval' with a payment
    // slip; they only become real orders (stock taken, confirmation emailed) once
    // approved here. `paymentView` switches the list to that queue or to rejections.
    const [paymentView, setPaymentView] = useState(null); // null | 'awaiting' | 'rejected'
    const [slipUrl, setSlipUrl] = useState(null);
    const [reviewBusy, setReviewBusy] = useState(false);
    const [rejecting, setRejecting] = useState(false);
    const [rejectReason, setRejectReason] = useState('');

    const hasGiftPack = (order) => !!order?.hasGiftPack || !!order?.cart?.some(item => item.isGiftPack);

    useEffect(() => {
        const unsubscribe = onSnapshot(collection(db, "orders"), (snapshot) => {
            const ordersData = snapshot.docs.map(doc => {
                const data = doc.data();
                return {
                    id: doc.id,
                    ...data,
                    dateFormatted: data.created_at?.toDate().toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' }) || new Date().toLocaleDateString(),
                    fulfillmentStatus: data.status || 'Pending',
                    paymentStatus: data.paymentStatus || 'Paid',
                    trackingNumber: data.trackingNumber || ''
                };
            });
            ordersData.sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
            setOrders(ordersData);
            setLoading(false);
        });

        return () => unsubscribe();
    }, []);

    const slipPathOfSelected = selectedOrder?.paymentSlip?.path || null;
    useEffect(() => {
        setSlipUrl(null);
        setRejecting(false);
        setRejectReason('');
        if (!slipPathOfSelected) return;
        let cancelled = false;
        getDownloadURL(ref(storage, slipPathOfSelected))
            .then(url => { if (!cancelled) setSlipUrl(url); })
            .catch(err => console.error('Could not load payment slip:', err));
        return () => { cancelled = true; };
    }, [selectedOrderId, slipPathOfSelected]);

    const handleApprovePayment = async () => {
        if (!selectedOrder) return;
        const order = selectedOrder;
        const orderRef = doc(db, 'orders', order.id);
        setReviewBusy(true);
        try {
            let lowStockAlerts = [];
            await runTransaction(db, async (transaction) => {
                const snap = await transaction.get(orderRef);
                if (!snap.exists() || snap.data().paymentStatus !== PAYMENT_STATUS.AWAITING) {
                    throw new Error('This payment has already been reviewed.');
                }
                // Assigned (not appended) since Firestore may retry the transaction.
                lowStockAlerts = await reserveStock(transaction, db, snap.data().cart || []);
                transaction.update(orderRef, {
                    paymentStatus: PAYMENT_STATUS.PAID,
                    paymentReviewedAt: serverTimestamp(),
                    paymentReviewedBy: currentUser?.email || ''
                });
            });
            // Mark the invoice paid before emailing, so its link shows "Paid".
            await saveInvoice(db, order, INVOICE_STATUS.PAID);
            const emailed = await sendOrderConfirmationEmail(order);
            await recordConfirmationEmail(order.id, emailed);
            await sendLowStockAlert(lowStockAlerts);
            setPaymentView(null);
            if (!emailed) {
                alert(`Payment approved, but the confirmation email to ${order.email || order.user || 'the customer'} could not be sent. Use "Resend confirmation email" on the order to try again.`);
            }
        } catch (error) {
            console.error('Approval failed:', error);
            if (error.missingItems?.length) {
                alert(`Can't approve: these items are no longer in the catalogue — ${error.missingItems.map(i => i.name).join(', ')}. Reject the payment or restore the products first.`);
            } else {
                alert('Approval failed: ' + error.message);
            }
        } finally {
            setReviewBusy(false);
        }
    };

    // Remembers on the order whether the customer got their confirmation, so the
    // panel can flag a missing one. Best effort: the approval itself already succeeded.
    const recordConfirmationEmail = async (orderId, sent) => {
        try {
            await updateDoc(doc(db, 'orders', orderId), sent
                ? { confirmationEmailSentAt: serverTimestamp(), confirmationEmailFailed: false }
                : { confirmationEmailFailed: true });
        } catch (error) {
            console.error('Could not record confirmation email status:', error);
        }
    };

    const [resending, setResending] = useState(false);
    const handleResendConfirmation = async () => {
        if (!selectedOrder) return;
        setResending(true);
        try {
            const sent = await sendOrderConfirmationEmail(selectedOrder);
            await recordConfirmationEmail(selectedOrder.id, sent);
            alert(sent
                ? `Confirmation email sent to ${selectedOrder.email || selectedOrder.user}.`
                : 'The confirmation email still could not be sent. Check the EmailJS dashboard (quota and connected Gmail account).');
        } finally {
            setResending(false);
        }
    };

    const handleRejectPayment = async () => {
        if (!selectedOrder) return;
        const order = selectedOrder;
        const reason = rejectReason.trim();
        setReviewBusy(true);
        try {
            await updateDoc(doc(db, 'orders', order.id), {
                paymentStatus: PAYMENT_STATUS.REJECTED,
                status: 'Cancelled',
                rejectionReason: reason,
                paymentReviewedAt: serverTimestamp(),
                paymentReviewedBy: currentUser?.email || ''
            });
            await saveInvoice(db, order, INVOICE_STATUS.REJECTED);
            await sendPaymentRejectedEmail(order, reason);
            setRejecting(false);
            setRejectReason('');
        } catch (error) {
            alert('Rejection failed: ' + error.message);
        } finally {
            setReviewBusy(false);
        }
    };

    // Helper to format price based on order's original currency or fallback to admin's current
    const formatOrderPrice = (amount, order) => {
        if (order?.originalCurrency && order?.exchangeRate) {
            const sym = currencySymbols[order.originalCurrency] || '$';
            const val = (amount * order.exchangeRate).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            return `${sym}${val}`;
        }
        return formatPrice(amount);
    };

    const handleStatusChange = async (orderId, newStatus) => {
        try {
            await updateDoc(doc(db, "orders", orderId), { status: newStatus });
            const order = orders.find(o => o.id === orderId);
            if (order && ['Delivered', 'Cancelled', 'Refunded', 'Shipped'].includes(newStatus)) {
                await sendStatusEmail(order, newStatus);
            }
        } catch (error) {
            alert("Update failed: " + error.message);
        }
    };

    const handleTogglePacked = async () => {
        if (!selectedOrder) return;
        const packed = !selectedOrder.giftPacked;
        try {
            await updateDoc(doc(db, "orders", selectedOrder.id), {
                giftPacked: packed,
                giftPackedAt: packed ? new Date().toISOString() : null
            });
        } catch (error) {
            alert("Update failed: " + error.message);
        }
    };

    const handleSaveTracking = async () => {
        if (!selectedOrder) return;
        try {
            await updateDoc(doc(db, "orders", selectedOrder.id), {
                trackingNumber: trackingInput,
                status: 'Shipped'
            });
            await sendStatusEmail(selectedOrder, 'Shipped', trackingInput);
            setTrackingInput('');
            alert("Order #" + selectedOrder.id.slice(0, 8) + " marked as Shipped.");
        } catch (error) {
            alert("Failed to save tracking: " + error.message);
        }
    };

    const handlePrint = () => {
        if (!selectedOrder) return;
        const printWindow = window.open('', '_blank');
        const invoiceContent = `
            <html>
                <head>
                    <title>Invoice - ${selectedOrder.id}</title>
                    <style>
                        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; padding: 40px; color: #333; line-height: 1.6; }
                        .header { display: flex; justify-content: space-between; border-bottom: 2px solid #5b0e22; padding-bottom: 20px; margin-bottom: 30px; align-items: center; }
                        .logo { color: #5b0e22; font-size: 28px; font-weight: bold; text-transform: uppercase; letter-spacing: 4px; }
                        .invoice-info { text-align: right; }
                        .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 60px; margin-bottom: 40px; }
                        .section-title { color: #5b0e22; text-transform: uppercase; font-size: 13px; font-weight: 700; letter-spacing: 2px; margin-bottom: 12px; border-bottom: 1px solid #f0f0f0; padding-bottom: 6px; }
                        table { width: 100%; border-collapse: collapse; margin-bottom: 40px; }
                        th { text-align: left; padding: 15px; border-bottom: 2px solid #f0f0f0; color: #888; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; }
                        td { padding: 15px; border-bottom: 1px solid #f8f8f8; font-size: 14px; }
                        .total-row { text-align: right; font-size: 20px; font-weight: bold; margin-top: 30px; border-top: 2px solid #5b0e22; padding-top: 15px; }
                        .footer { margin-top: 80px; text-align: center; color: #bbb; font-size: 11px; letter-spacing: 1px; text-transform: uppercase; }
                    </style>
                </head>
                <body>
                    <div class="header">
                        <div class="logo">Ambrosia</div>
                        <div class="invoice-info">
                            <h1 style="margin: 0; font-size: 24px; letter-spacing: 2px;">INVOICE</h1>
                            <p style="margin: 5px 0; font-family: monospace;">#ORD-${selectedOrder.id.slice(0, 8).toUpperCase()}</p>
                            <p style="margin: 5px 0; color: #666; font-size: 14px;">Date: ${selectedOrder.dateFormatted}</p>
                        </div>
                    </div>

                    <div class="grid">
                        <div>
                            <div class="section-title">Customer Information</div>
                            <strong style="font-size: 16px;">${selectedOrder.firstName} ${selectedOrder.lastName}</strong><br>
                            ${selectedOrder.email}<br>
                            ${selectedOrder.phone || 'No phone provided'}
                        </div>
                        <div>
                            <div class="section-title">Shipping Logistics</div>
                            <p style="margin: 0;">${selectedOrder.address}</p>
                            <p style="margin: 0;">${[selectedOrder.city, selectedOrder.state].filter(Boolean).join(', ')} ${selectedOrder.zip || ''}</p>
                            <p style="margin: 0;">${selectedOrder.country || ''}</p>
                            <p style="margin: 10px 0 0; color: #5b0e22; font-size: 12px; font-weight: bold;">METHOD: ${selectedOrder.shippingLabel || 'Standard Delivery'}</p>
                        </div>
                    </div>

                    <table>
                        <thead>
                            <tr>
                                <th>Product Details</th>
                                <th style="text-align: center;">Quantity</th>
                                <th style="text-align: right;">Unit Price</th>
                                <th style="text-align: right;">Subtotal</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${selectedOrder.cart?.map(item => `
                                <tr>
                                    <td><strong>${item.name}</strong>${item.isGiftPack ? `
                                        <ul style="margin: 6px 0 0; padding-left: 18px; color: #555; font-size: 13px;">
                                            ${(item.contents || []).map(c => `<li>${c.quantity} × ${c.name}${c.size ? ` (${c.size})` : ''}</li>`).join('')}
                                        </ul>
                                        ${item.giftMessage ? `<p style="margin: 6px 0 0; font-style: italic; color: #5b0e22; font-size: 13px;">Gift message: “${item.giftMessage}”</p>` : ''}` : ''}</td>
                                    <td style="text-align: center;">${item.quantity || 1}</td>
                                    <td style="text-align: right;">${formatOrderPrice(item.price, selectedOrder)}</td>
                                    <td style="text-align: right;">${formatOrderPrice(item.price * (item.quantity || 1), selectedOrder)}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>

                    <div class="total-row">
                        <span style="font-size: 14px; color: #888; font-weight: normal; margin-right: 20px;">GRAND TOTAL</span>
                        ${formatOrderPrice(selectedOrder.total, selectedOrder)}
                    </div>

                    <div class="footer">
                        Authentic Ceylon Cinnamon &bull; Curated by Divine Essence
                    </div>
                </body>
            </html>
        `;
        printWindow.document.write(invoiceContent);
        printWindow.document.close();
        setTimeout(() => {
            printWindow.print();
        }, 500);
    };

    const getStatusPill = (status) => {
        const s = status.toLowerCase();
        if (s === 'delivered' || s === 'completed') return 'success';
        if (s === 'pending' || s === 'processing') return 'warning';
        if (s === 'shipped') return 'info';
        if (s === 'new') return 'new-status';
        if (s === 'reviews') return 'reviews-status';
        if (s === 'cancelled' || s === 'refunded') return 'danger';
        return 'default';
    };

    const awaitingOrders = orders.filter(o => o.paymentStatus === PAYMENT_STATUS.AWAITING);
    const rejectedOrders = orders.filter(o => o.paymentStatus === PAYMENT_STATUS.REJECTED);
    const capturedOrders = orders.filter(isCapturedOrder);

    const listOrders = paymentView === 'awaiting' ? awaitingOrders
        : paymentView === 'rejected' ? rejectedOrders
            : capturedOrders;

    const filteredOrders = listOrders.filter(o => {
        const matchesFilter = paymentView || filter === 'All' || o.fulfillmentStatus === filter;
        if (!matchesFilter) return false;
        if (giftOnly && !hasGiftPack(o)) return false;
        if (!searchTerm.trim()) return true;
        const term = searchTerm.toLowerCase().trim();
        const searchable = [
            o.id || '',
            (o.firstName || '') + ' ' + (o.lastName || ''),
            o.user || o.email || '',
            o.phone || ''
        ].join(' ').toLowerCase();
        return searchable.includes(term);
    });

    const statusTabs = ['All', 'New', 'Pending', 'Processing', 'Shipped', 'Delivered', 'Reviews', 'Cancelled'];
    const counts = { All: capturedOrders.length };
    statusTabs.slice(1).forEach(s => { counts[s] = capturedOrders.filter(o => o.fulfillmentStatus === s).length; });
    // Gift packs still waiting to be packed (ignoring cancelled/refunded ones).
    const giftToPack = capturedOrders.filter(o => hasGiftPack(o) && !o.giftPacked && !['Cancelled', 'Refunded'].includes(o.fulfillmentStatus)).length;

    const steps = ['New', 'Pending', 'Processing', 'Shipped', 'Delivered', 'Reviews'];
    const statusToStep = { New: 0, Pending: 1, Processing: 2, Shipped: 3, Delivered: 4, Reviews: 5 };
    const stepIndex = selectedOrder ? (statusToStep[selectedOrder.fulfillmentStatus] ?? 1) : 0;

    return (
        <>
            {/* Status tabs + search */}
            <div className="border-b-2 border-[#1c1a17] px-7 h-12 flex items-center justify-between gap-4">
                <div className="flex items-center min-w-0 overflow-x-auto no-scrollbar">
                    <button
                        type="button"
                        onClick={() => { setPaymentView('awaiting'); setSelectedOrderId(null); }}
                        className={`admin-pill ${paymentView === 'awaiting' ? 'active' : ''}`}
                        title="Bank transfers waiting for you to approve or reject"
                        style={awaitingOrders.length > 0 && paymentView !== 'awaiting' ? { color: '#f5b942' } : undefined}
                    >
                        <ShieldCheck size={12} className="inline -mt-0.5 mr-1" />
                        Payment approval
                        <span className="pill-count">{awaitingOrders.length}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => { setPaymentView('rejected'); setSelectedOrderId(null); }}
                        className={`admin-pill ${paymentView === 'rejected' ? 'active' : ''}`}
                    >
                        Rejected
                        <span className="pill-count">{rejectedOrders.length}</span>
                    </button>
                    <span className="w-px h-5 bg-[#1c1a17] mx-2 shrink-0" />
                    {statusTabs.map(t => (
                        <button key={t} type="button" onClick={() => { setFilter(t); setPaymentView(null); }} className={`admin-pill ${!paymentView && filter === t ? 'active' : ''}`}>
                            {t}
                            <span className="pill-count">{counts[t]}</span>
                        </button>
                    ))}
                    <button
                        type="button"
                        onClick={() => setGiftOnly(g => !g)}
                        className={`admin-pill ${giftOnly ? 'active' : ''}`}
                        title="Show only orders with a custom gift pack"
                    >
                        <Gift size={12} className="inline -mt-0.5 mr-1" />
                        Gift packs
                        <span className="pill-count">{giftToPack} to pack</span>
                    </button>
                </div>
                <Link to="/secured-web-ambrosia/admin/orders/new" className="btn-premium btn-premium-gold shrink-0">
                    <Plus size={14} />
                    New order
                </Link>
                <div className="hidden md:flex items-center gap-2 h-[34px] px-3 border border-[#1c1a17] bg-[#0a0a0a] w-56 shrink-0">
                    <Search size={13} className="text-[#615c54] shrink-0" />
                    <input
                        type="text"
                        placeholder="Search orders..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="flex-1 min-w-0 bg-transparent border-none text-[#f2efe9] text-xs outline-none placeholder:text-[#615c54]"
                    />
                </div>
            </div>

            {/* Table + detail panel */}
            <div className="grid" style={{ gridTemplateColumns: selectedOrder ? '1fr 380px' : '1fr', minHeight: 'calc(100vh - 176px)' }}>
                <div className="min-w-0" style={{ borderRight: selectedOrder ? '2px solid #1c1a17' : 'none' }}>
                    <table className="admin-table w-full">
                        <thead>
                            <tr>
                                <th>Order</th>
                                <th>Customer</th>
                                <th>Date</th>
                                <th>Payment</th>
                                <th>Status</th>
                                <th className="text-right">Total</th>
                            </tr>
                        </thead>
                        <tbody>
                            {loading ? (
                                <tr>
                                    <td colSpan={6} className="py-24 text-center">
                                        <div className="flex flex-col items-center gap-3">
                                            <div className="w-6 h-6 border-2 border-gold/20 border-t-gold animate-spin" />
                                            <span className="text-sm text-[#615c54]">Syncing with database...</span>
                                        </div>
                                    </td>
                                </tr>
                            ) : filteredOrders.length === 0 ? (
                                <tr>
                                    <td colSpan={6} className="py-24 text-center text-[#615c54] font-medium">
                                        No matching orders found.
                                    </td>
                                </tr>
                            ) : (
                                filteredOrders.map(order => (
                                    <tr
                                        key={order.id}
                                        onClick={() => setSelectedOrderId(order.id)}
                                        className="cursor-pointer"
                                        style={{ background: order.id === selectedOrderId ? 'rgba(217, 214, 186,.06)' : 'transparent' }}
                                    >
                                        <td className="font-mono text-[11.5px] text-gold">
                                            ORD-{order.id.slice(0, 5).toUpperCase()}
                                            {order.source === 'admin' && (
                                                <span className="ml-2 inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.1em] font-sans border border-[#3a352d] text-[#c9c4bb]" title={order.storeLocation || order.channel}>
                                                    <Store size={10} /> {order.channel || 'Admin'}
                                                </span>
                                            )}
                                            {hasGiftPack(order) && (
                                                <span
                                                    className={`ml-2 inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.1em] font-sans border ${order.giftPacked ? 'border-[#1c1a17] text-[#615c54]' : 'border-gold/50 text-gold'}`}
                                                    title={order.giftPacked ? 'Gift pack packed' : 'Gift pack needs packing'}
                                                >
                                                    <Gift size={10} /> {order.giftPacked ? 'Packed' : 'Gift pack'}
                                                </span>
                                            )}
                                        </td>
                                        <td>{order.firstName} {order.lastName}</td>
                                        <td className="text-[#8a857e]">{order.dateFormatted}</td>
                                        <td>
                                            <span className={`status-pill ${order.paymentStatus === 'Paid' ? 'new-status' : order.paymentStatus === PAYMENT_STATUS.AWAITING ? 'warning' : 'danger'}`}>
                                                {order.paymentStatus}{order.paymentMethod && order.paymentMethod !== 'Unpaid' ? ` · ${order.paymentMethod}` : ''}
                                            </span>
                                        </td>
                                        <td>
                                            <span className={`status-pill ${getStatusPill(order.fulfillmentStatus)}`}>
                                                {order.fulfillmentStatus}
                                            </span>
                                        </td>
                                        <td className="text-right font-mono font-semibold">{formatOrderPrice(order.total, order)}</td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>

                {selectedOrder && (
                    <aside className="bg-[#0a0a0a] min-w-0 flex flex-col">
                        <div className="h-14 border-b-2 border-[#1c1a17] px-6 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <p className="m-0 font-mono text-[13px] font-semibold text-[#f2efe9]">ORD-{selectedOrder.id.slice(0, 5).toUpperCase()}</p>
                                <p className="m-0 mt-0.5 text-[10px] tracking-[0.12em] uppercase text-[#615c54]">{selectedOrder.dateFormatted}</p>
                            </div>
                            <button type="button" onClick={() => setSelectedOrderId(null)} className="w-7 h-7 border border-[#1c1a17] text-[#8a857e] hover:text-white hover:border-[#3a352d] transition-colors flex items-center justify-center shrink-0">
                                <X size={14} />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto">
                            {selectedOrder.paymentSlip && (
                                <div className="px-6 py-5 border-b border-[#141311]">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[9px] font-bold tracking-[0.18em] uppercase text-gold">Bank transfer</span>
                                        <span className={`status-pill ${selectedOrder.paymentStatus === PAYMENT_STATUS.PAID ? 'success' : selectedOrder.paymentStatus === PAYMENT_STATUS.REJECTED ? 'danger' : 'warning'}`}>
                                            {selectedOrder.paymentStatus}
                                        </span>
                                    </div>
                                    <div className="mt-3 flex flex-col gap-1.5">
                                        <div className="flex justify-between gap-3"><span className="text-[11px] text-[#615c54]">Expected amount</span><span className="font-mono text-[12px] text-gold">{formatOrderPrice(selectedOrder.total, selectedOrder)}{selectedOrder.originalCurrency && selectedOrder.originalCurrency !== 'USD' ? ` (USD ${Number(selectedOrder.total).toFixed(2)})` : ''}</span></div>
                                        {selectedOrder.paymentReference && (
                                            <div className="flex justify-between gap-3"><span className="text-[11px] text-[#615c54]">Reference</span><span className="font-mono text-[11px] text-[#c9c4bb]">{selectedOrder.paymentReference}</span></div>
                                        )}
                                        {selectedOrder.paymentReviewedBy && (
                                            <div className="flex justify-between gap-3"><span className="text-[11px] text-[#615c54]">Reviewed by</span><span className="text-[11px] text-[#c9c4bb] truncate">{selectedOrder.paymentReviewedBy}</span></div>
                                        )}
                                        {selectedOrder.rejectionReason && (
                                            <p className="m-0 mt-1 text-[11px] text-red-400">Reason: {selectedOrder.rejectionReason}</p>
                                        )}
                                    </div>

                                    <div className="mt-3.5 border border-[#1c1a17] bg-[#050505]">
                                        {!slipUrl ? (
                                            <p className="m-0 p-4 text-[11px] text-[#615c54]">Loading slip…</p>
                                        ) : selectedOrder.paymentSlip.contentType?.startsWith('image/') ? (
                                            <a href={slipUrl} target="_blank" rel="noreferrer" title="Open full size">
                                                <img src={slipUrl} alt="Payment slip" className="w-full max-h-[320px] object-contain" />
                                            </a>
                                        ) : (
                                            <a href={slipUrl} target="_blank" rel="noreferrer" className="flex items-center gap-2 p-4 text-xs text-[#f2efe9] hover:text-gold">
                                                <FileText size={16} /> {selectedOrder.paymentSlip.name}
                                            </a>
                                        )}
                                    </div>
                                    {slipUrl && (
                                        <a href={slipUrl} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.12em] text-[#8a857e] hover:text-gold">
                                            <ExternalLink size={11} /> Open slip
                                        </a>
                                    )}

                                    {selectedOrder.paymentStatus === PAYMENT_STATUS.AWAITING && (
                                        rejecting ? (
                                            <div className="mt-3.5 space-y-2">
                                                <textarea
                                                    value={rejectReason}
                                                    onChange={e => setRejectReason(e.target.value)}
                                                    placeholder="Reason (sent to the customer), e.g. amount doesn't match"
                                                    className="w-full min-h-[70px] p-2.5 bg-[#050505] border border-[#1c1a17] text-[#f2efe9] text-xs outline-none focus:border-red-500/50 resize-none"
                                                />
                                                <div className="flex gap-2">
                                                    <button type="button" onClick={() => setRejecting(false)} disabled={reviewBusy} className="flex-1 h-[34px] border border-[#3a352d] text-[#8a857e] text-[10px] font-bold uppercase tracking-[0.14em] hover:text-white">Back</button>
                                                    <button type="button" onClick={handleRejectPayment} disabled={reviewBusy} className="flex-1 h-[34px] bg-red-600 text-white text-[10px] font-bold uppercase tracking-[0.14em] disabled:opacity-40">
                                                        {reviewBusy ? 'Rejecting…' : 'Confirm reject'}
                                                    </button>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="mt-3.5 flex gap-2">
                                                <button type="button" onClick={() => setRejecting(true)} disabled={reviewBusy} className="flex-1 h-[34px] flex items-center justify-center gap-1.5 border border-red-500/40 text-red-400 text-[10px] font-bold uppercase tracking-[0.14em] hover:bg-red-500/10 disabled:opacity-40">
                                                    <Ban size={13} /> Reject
                                                </button>
                                                <button type="button" onClick={handleApprovePayment} disabled={reviewBusy || !slipUrl} className="flex-1 h-[34px] flex items-center justify-center gap-1.5 bg-gold text-black text-[10px] font-bold uppercase tracking-[0.14em] hover:bg-[#c2bfa0] disabled:opacity-40">
                                                    <Check size={13} /> {reviewBusy ? 'Approving…' : 'Approve'}
                                                </button>
                                            </div>
                                        )
                                    )}
                                    {selectedOrder.paymentStatus === PAYMENT_STATUS.PAID && (
                                        <div className="mt-3.5">
                                            <p className={`m-0 text-[11px] ${selectedOrder.confirmationEmailFailed ? 'text-red-400' : 'text-[#615c54]'}`}>
                                                {selectedOrder.confirmationEmailFailed
                                                    ? 'Confirmation email failed to send.'
                                                    : selectedOrder.confirmationEmailSentAt
                                                        ? `Confirmation emailed ${selectedOrder.confirmationEmailSentAt.toDate?.().toLocaleString() || ''}`
                                                        : 'Confirmation email status unknown.'}
                                            </p>
                                            <button type="button" onClick={handleResendConfirmation} disabled={resending} className="mt-2 w-full h-[34px] flex items-center justify-center gap-1.5 border border-[#3a352d] text-[#c9c4bb] text-[10px] font-bold uppercase tracking-[0.14em] hover:border-gold hover:text-gold disabled:opacity-40">
                                                {resending ? 'Sending…' : 'Resend confirmation email'}
                                            </button>
                                        </div>
                                    )}
                                    {selectedOrder.paymentStatus === PAYMENT_STATUS.AWAITING && !rejecting && (
                                        <p className="m-0 mt-2 text-[10px] text-[#615c54]">Approving takes the items out of stock and emails the customer their order confirmation.</p>
                                    )}
                                </div>
                            )}

                            {isCapturedOrder(selectedOrder) && (
                            <>
                            <div className="px-6 py-5 border-b border-[#141311]">
                                <span className="text-[9px] font-bold tracking-[0.18em] uppercase text-[#615c54]">Progress</span>
                                <div className="admin-order-steps mt-3.5">
                                    {steps.map((step, i) => (
                                        <div key={step} className={`admin-order-step ${i <= stepIndex ? (i < stepIndex ? 'done' : 'active') : ''}`}>
                                            <div className="admin-order-step-dot" />
                                            <span>{step}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            </>
                            )}

                            <div className="px-6 py-5 border-b border-[#141311]">
                                <span className="text-[9px] font-bold tracking-[0.18em] uppercase text-[#615c54]">Customer</span>
                                <p className="m-0 mt-3 text-sm font-semibold text-[#f2efe9]">{selectedOrder.firstName} {selectedOrder.lastName}</p>
                                <div className="mt-2.5 flex flex-col gap-1.5">
                                    <div className="flex justify-between gap-3"><span className="text-[11px] text-[#615c54]">Email</span><span className="text-[11px] text-[#c9c4bb] truncate">{selectedOrder.email}</span></div>
                                    <div className="flex justify-between gap-3"><span className="text-[11px] text-[#615c54]">Phone</span><span className="font-mono text-[11px] text-[#c9c4bb]">{selectedOrder.phone || '—'}</span></div>
                                    <div className="flex justify-between gap-3"><span className="text-[11px] text-[#615c54] shrink-0">Ship to</span><span className="text-[11px] text-[#c9c4bb] text-right">{[selectedOrder.address, selectedOrder.city, selectedOrder.state, selectedOrder.zip, selectedOrder.country].filter(Boolean).join(', ')}</span></div>
                                    {selectedOrder.shippingLabel && (
                                        <div className="flex justify-between gap-3"><span className="text-[11px] text-[#615c54] shrink-0">Delivery</span><span className="text-[11px] text-[#c9c4bb] text-right">{selectedOrder.shippingLabel}{selectedOrder.shippingLKR ? ` · Rs. ${Number(selectedOrder.shippingLKR).toLocaleString('en-US')}` : ''}</span></div>
                                    )}
                                </div>
                            </div>

                            {selectedOrder.source === 'admin' && (
                                <div className="px-6 py-5 border-b border-[#141311]">
                                    <span className="text-[9px] font-bold tracking-[0.18em] uppercase text-[#615c54]">Sale</span>
                                    <div className="mt-3 flex flex-col gap-1.5">
                                        <div className="flex justify-between gap-3"><span className="text-[11px] text-[#615c54]">Sold via</span><span className="text-[11px] text-[#c9c4bb]">{selectedOrder.channel}{selectedOrder.storeLocation ? ` · ${selectedOrder.storeLocation}` : ''}</span></div>
                                        <div className="flex justify-between gap-3"><span className="text-[11px] text-[#615c54]">Payment</span><span className="text-[11px] text-[#c9c4bb]">{selectedOrder.paymentMethod || selectedOrder.paymentStatus}</span></div>
                                        <div className="flex justify-between gap-3"><span className="text-[11px] text-[#615c54]">Fulfilment</span><span className="text-[11px] text-[#c9c4bb]">{selectedOrder.handedOver ? 'Handed over in store' : 'To deliver'}</span></div>
                                        {Number(selectedOrder.discount) > 0 && (
                                            <div className="flex justify-between gap-3"><span className="text-[11px] text-[#615c54]">Discount</span><span className="font-mono text-[11px] text-[#c9c4bb]">−{formatOrderPrice(Number(selectedOrder.discount), selectedOrder)}</span></div>
                                        )}
                                        {selectedOrder.createdBy && (
                                            <div className="flex justify-between gap-3"><span className="text-[11px] text-[#615c54]">Recorded by</span><span className="text-[11px] text-[#c9c4bb] truncate">{selectedOrder.createdBy}</span></div>
                                        )}
                                        {selectedOrder.notes && (
                                            <p className="m-0 mt-1.5 text-[11px] text-[#c9c4bb] whitespace-pre-wrap">{selectedOrder.notes}</p>
                                        )}
                                    </div>
                                </div>
                            )}

                            <div className="px-6 py-5 border-b border-[#141311]">
                                <span className="text-[9px] font-bold tracking-[0.18em] uppercase text-[#615c54]">Items</span>
                                <div className="mt-3 flex flex-col">
                                    {selectedOrder.cart?.map((item, i) => (
                                        <div key={i} className="flex items-center gap-3 py-2.5 border-b border-[#141311] last:border-0">
                                            <div className="w-9 h-9 bg-black overflow-hidden shrink-0 grayscale flex items-center justify-center text-[#4a463f]">
                                                {item.image ? <img src={item.image} alt={item.name} className="w-full h-full object-cover" /> : <span className="text-xs">×</span>}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <p className="m-0 text-xs text-[#f2efe9] truncate">{item.name}</p>
                                                <p className="m-0 mt-0.5 font-mono text-[10px] text-[#615c54]">× {item.quantity || 1}</p>
                                                {item.isGiftPack && (
                                                    <p className="m-0 mt-0.5 text-[10px] text-[#8a857e] truncate">
                                                        {(item.contents || []).map(c => `${c.quantity}× ${c.name}${c.size ? ` ${c.size}` : ''}`).join(', ')}
                                                    </p>
                                                )}
                                            </div>
                                            <span className="font-mono text-xs text-[#f2efe9]">{formatOrderPrice(item.price * (item.quantity || 1), selectedOrder)}</span>
                                        </div>
                                    ))}
                                </div>
                                <div className="mt-3.5 flex justify-between items-baseline pt-3 border-t-2 border-[#1c1a17]">
                                    <span className="text-[10px] font-bold tracking-[0.16em] uppercase text-[#8a857e]">Total</span>
                                    <span className="font-mono text-lg font-semibold text-gold">{formatOrderPrice(selectedOrder.total, selectedOrder)}</span>
                                </div>
                            </div>

                            {hasGiftPack(selectedOrder) && isCapturedOrder(selectedOrder) && (
                                <div className="px-6 py-5 border-b border-[#141311]">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[9px] font-bold tracking-[0.18em] uppercase text-gold flex items-center gap-1.5">
                                            <Gift size={11} /> Gift pack — packing list
                                        </span>
                                        <span className={`status-pill ${selectedOrder.giftPacked ? 'success' : 'warning'}`}>
                                            {selectedOrder.giftPacked ? 'Packed' : 'To pack'}
                                        </span>
                                    </div>
                                    {selectedOrder.cart.filter(item => item.isGiftPack).map((pack, i) => (
                                        <div key={i} className="mt-3.5 p-3.5 border border-[#1c1a17] bg-[#050505]">
                                            <p className="m-0 text-[10px] font-bold uppercase tracking-[0.12em] text-[#8a857e]">
                                                {pack.quantity > 1 ? `${pack.quantity} identical boxes, each with:` : 'Box contents:'}
                                            </p>
                                            <ul className="m-0 mt-2 p-0 list-none flex flex-col gap-1.5">
                                                {(pack.contents || []).map((c, j) => (
                                                    <li key={j} className="flex justify-between gap-3 text-xs text-[#f2efe9]">
                                                        <span>{c.name}{c.size ? <span className="text-[#8a857e]"> · {c.size}</span> : null}</span>
                                                        <span className="font-mono text-gold">× {c.quantity}</span>
                                                    </li>
                                                ))}
                                            </ul>
                                            <div className="mt-3 pt-3 border-t border-[#1c1a17]">
                                                <p className="m-0 text-[10px] font-bold uppercase tracking-[0.12em] text-[#8a857e]">Gift message</p>
                                                <p className="m-0 mt-1.5 text-xs text-[#c9c4bb] italic whitespace-pre-wrap">
                                                    {pack.giftMessage ? `“${pack.giftMessage}”` : 'No message'}
                                                </p>
                                            </div>
                                        </div>
                                    ))}
                                    <button
                                        type="button"
                                        onClick={handleTogglePacked}
                                        className={`mt-3.5 w-full h-[34px] flex items-center justify-center gap-2 text-[10px] font-bold uppercase tracking-[0.14em] border transition-colors ${selectedOrder.giftPacked ? 'bg-transparent border-[#3a352d] text-[#8a857e] hover:text-white' : 'bg-gold border-gold text-black hover:bg-[#c2bfa0]'}`}
                                    >
                                        <Check size={13} /> {selectedOrder.giftPacked ? 'Mark as not packed' : 'Mark as packed'}
                                    </button>
                                </div>
                            )}

                            {isCapturedOrder(selectedOrder) && (
                            <div className="px-6 py-5">
                                <span className="text-[9px] font-bold tracking-[0.18em] uppercase text-[#615c54]">Set status</span>
                                <div className="mt-3 flex flex-wrap gap-1.5">
                                    {['New', 'Pending', 'Processing', 'Shipped', 'Delivered', 'Reviews', 'Cancelled', 'Refunded'].map(status => (
                                        <button
                                            key={status}
                                            type="button"
                                            onClick={() => handleStatusChange(selectedOrder.id, status)}
                                            className={`h-[26px] px-2.5 text-[9px] font-bold uppercase tracking-[0.1em] border transition-colors ${selectedOrder.fulfillmentStatus === status ? 'bg-gold border-gold text-black' : 'border-[#1c1a17] text-[#8a857e] hover:border-[#3a352d]'}`}
                                        >
                                            {status}
                                        </button>
                                    ))}
                                </div>
                                <div className="mt-4 flex">
                                    <input
                                        type="text"
                                        value={trackingInput}
                                        onChange={(e) => setTrackingInput(e.target.value)}
                                        placeholder="Tracking number"
                                        className="flex-1 min-w-0 h-[34px] px-3 bg-[#050505] border border-[#1c1a17] text-[#f2efe9] font-mono text-xs outline-none focus:border-gold/50"
                                    />
                                    <button onClick={handleSaveTracking} disabled={!trackingInput.trim()} className="h-[34px] px-4 bg-gold border-none text-black text-[10px] font-bold uppercase tracking-[0.14em] disabled:opacity-30 hover:bg-[#c2bfa0] transition-colors whitespace-nowrap">
                                        Ship
                                    </button>
                                </div>
                                <button onClick={handlePrint} className="mt-2 w-full h-[34px] bg-transparent border border-[#3a352d] text-[#f2efe9] text-[10px] font-bold uppercase tracking-[0.14em] text-left px-3.5 hover:border-gold hover:text-gold transition-colors">
                                    Print invoice
                                </button>
                            </div>
                            )}
                        </div>
                    </aside>
                )}
            </div>

            {/* Delete confirmation */}
            {deleteConfirm.show && (
                <div className="admin-modal-overlay">
                    <div className="admin-modal-content p-7 text-center">
                        <div className="w-12 h-12 bg-red-500/10 flex items-center justify-center mx-auto mb-5 text-red-500">
                            <Trash2 size={22} />
                        </div>
                        <h3 className="text-lg font-semibold text-[#f2efe9] mb-2">Delete order #{deleteConfirm.id?.slice(0, 8)}?</h3>
                        <p className="text-[#8a857e] text-sm mb-7">This can't be undone.</p>
                        <div className="flex gap-3">
                            <button className="flex-1 btn-premium btn-premium-outline justify-center" onClick={() => setDeleteConfirm({ show: false, id: null })}>Cancel</button>
                            <button className="flex-1 btn-premium bg-red-600 text-white justify-center" onClick={() => alert("Action restricted in demo mode")}>Delete</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};

export default Orders;
