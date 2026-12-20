import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { STATUS_TEXT, STORE_DETAILS, formatAmount, formatInvoiceDate } from '../utils/invoice';
import './Invoice.css';

// Public invoice page, linked from the order emails: /#/invoice/<order id>.
// "Download PDF" opens the browser's print dialog, where the customer picks
// "Save as PDF"; the print styles lay it out as one A4 page.
const Invoice = () => {
    const { id } = useParams();
    const [invoice, setInvoice] = useState(null);
    const [state, setState] = useState('loading');

    useEffect(() => {
        let cancelled = false;
        getDoc(doc(db, 'invoices', id))
            .then(snap => {
                if (cancelled) return;
                if (snap.exists()) {
                    setInvoice(snap.data());
                    setState('ready');
                } else {
                    setState('missing');
                }
            })
            .catch(() => !cancelled && setState('missing'));
        return () => { cancelled = true; };
    }, [id]);

    useEffect(() => {
        if (invoice) document.title = `Invoice ${invoice.invoiceNo} · Ambrosia Ceylon`;
    }, [invoice]);

    if (state === 'loading') return <div className="invoice-page"><p className="invoice-msg">Loading invoice…</p></div>;
    if (state === 'missing') {
        return (
            <div className="invoice-page">
                <p className="invoice-msg">We couldn't find this invoice. Please check the link in your email, or call {STORE_DETAILS.phone}.</p>
            </div>
        );
    }

    const status = STATUS_TEXT[invoice.status] || STATUS_TEXT.pending;

    return (
        <div className="invoice-page">
            <div className="invoice-actions no-print">
                <button type="button" onClick={() => window.print()}>Download PDF</button>
                <span>In the print window, choose “Save as PDF”.</span>
            </div>

            <article className="invoice-sheet">
                <header className="inv-head">
                    <img src="/images/topo_gold.svg" alt="" className="inv-topo" />
                    <div className="inv-brand">
                        <img src="/images/ambrosia-icon-cream.png" alt="Ambrosia Ceylon" />
                        <div className="inv-wordmark">AMBROSIA</div>
                        <div className="inv-sub">CEYLON</div>
                    </div>
                    <div className="inv-title">
                        <h1>INVOICE</h1>
                        <div className="inv-no">{invoice.invoiceNo}</div>
                    </div>
                </header>

                <section className="inv-meta">
                    <div>
                        <div className="inv-label">Billed to</div>
                        <div className="inv-big">{invoice.customerName}</div>
                        <div className="inv-small">{invoice.address}</div>
                    </div>
                    <div className="right">
                        <div className="inv-label">Invoice date</div>
                        <div className="inv-big">{formatInvoiceDate(invoice.date)}</div>
                        <div className="inv-small">{status.terms}</div>
                    </div>
                </section>

                <div className={`inv-status inv-status-${invoice.status}`}>{status.badge}</div>

                <div className="inv-divider"><span>◆</span></div>

                <table className="inv-table">
                    <thead>
                        <tr>
                            <th>Item</th>
                            <th className="c">Size</th>
                            <th className="c">Qty</th>
                            <th className="r">Unit price</th>
                            <th className="r">Amount</th>
                        </tr>
                    </thead>
                    <tbody>
                        {invoice.items.map((item, i) => (
                            <tr key={i}>
                                <td>
                                    <div className="inv-item">{item.name}</div>
                                    {item.description && <div className="inv-desc">{item.description}</div>}
                                </td>
                                <td className="c">{item.size}</td>
                                <td className="c">{item.quantity}</td>
                                <td className="r">{formatAmount(item.unitPrice)}</td>
                                <td className="r strong">{formatAmount(item.amount)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>

                <div className="inv-totals">
                    <div className="row"><span className="qty">{invoice.totalQuantity}</span><span className="inv-label">Subtotal</span><span>{formatAmount(invoice.subtotal)}</span></div>
                    <div className="row"><span /><span className="inv-label">Delivery</span><span>{formatAmount(invoice.delivery)}</span></div>
                    <div className="row total"><span /><span className="inv-label">Total {invoice.currency}</span><span>{formatAmount(invoice.total)}</span></div>
                    <div className="inv-note">All prices in {invoice.currencyName}. {invoice.deliveryNote}</div>
                </div>

                <section className="inv-pay">
                    <div>
                        <div className="inv-label">Payment</div>
                        <p>{STORE_DETAILS.bankName}</p>
                        <p>Account no. <strong>{STORE_DETAILS.accountNo}</strong></p>
                        <p>Please quote <strong>{invoice.invoiceNo}</strong> with your payment.</p>
                    </div>
                    <div className="right">
                        <div className="inv-label">Questions</div>
                        <div className="inv-phone">{STORE_DETAILS.phone}</div>
                    </div>
                </section>

                <footer className="inv-foot">{STORE_DETAILS.tagline}</footer>
            </article>
        </div>
    );
};

export default Invoice;
