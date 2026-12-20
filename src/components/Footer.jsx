import React from 'react';
import './Footer.css';
import { Link } from 'react-router-dom';
import topoGold from '../assets/images/topo_gold.svg';

const Footer = () => {
    return (
        <footer className="footer" style={{ '--topo-url': `url(${topoGold})` }}>
            <div className="container">
                <div className="footer-divider"><span></span><i></i><span></span></div>
                <div className="footer-content">
                    <div className="footer-column">
                        <img
                            src={`${import.meta.env.BASE_URL}images/ambrosia-logo-cream.png`}
                            alt="Ambrosia Ceylon"
                            className="footer-logo"
                        />
                        <p className="text-gray-500 text-sm leading-7">
                            Delivering the 100% authentic essence of Sri Lankan Ceylon Cinnamon to the world. A commitment
                            to purity, heritage, and health.
                        </p>
                    </div>
                    <div className="footer-column">
                        <h4 className="font-heading text-white mb-8 tracking-widest text-[10px] uppercase">Navigation</h4>
                        <ul className="space-y-4">
                            <li><Link to="/shop" className="text-gray-500 hover:text-gold text-xs transition-colors">The Boutique</Link></li>
                            <li><Link to="/about-cinnamon" className="text-gray-500 hover:text-gold text-xs transition-colors">Tale of Origin</Link></li>
                            <li><Link to="/recipes" className="text-gray-500 hover:text-gold text-xs transition-colors">Recipes & Rites</Link></li>
                            <li><Link to="/faq" className="text-gray-500 hover:text-gold text-xs transition-colors">Inquiries</Link></li>
                        </ul>
                    </div>
                    <div className="footer-column">
                        <h4 className="font-heading text-white mb-8 tracking-widest text-[10px] uppercase">Information</h4>
                        <ul className="space-y-4">
                            <li><Link to="/contact" className="text-gray-500 hover:text-gold text-xs transition-colors">Contact Us</Link></li>
                            <li><Link to="/privacy" className="text-gray-500 hover:text-gold text-xs transition-colors">Data Protocol</Link></li>
                            <li><Link to="/terms" className="text-gray-500 hover:text-gold text-xs transition-colors">Terms and Conditions</Link></li>
                        </ul>
                    </div>
                </div>
                <div className="footer-bottom">
                    <p>&copy; 2026 Ambrosia 100% Sri Lankan Cinnamon. All rights reserved.</p>
                </div>
            </div>
        </footer>
    );
};

export default Footer;
