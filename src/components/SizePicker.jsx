import './SizePicker.css';

// Pack-size chips. Clicks don't bubble, so it's safe inside a linked product card.
const SizePicker = ({ sizes, selected, onSelect, label = 'Size', className = '' }) => {
    if (!sizes || sizes.length === 0) return null;

    return (
        <div className={`size-picker ${className}`} role="radiogroup" aria-label={label}>
            {sizes.map(size => {
                const soldOut = size.stock <= 0;
                const isActive = selected === size.label;
                return (
                    <button
                        key={size.label}
                        type="button"
                        role="radio"
                        aria-checked={isActive}
                        disabled={soldOut}
                        title={soldOut ? `${size.label} — sold out` : size.label}
                        className={`size-chip ${isActive ? 'active' : ''} ${soldOut ? 'sold-out' : ''}`}
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            onSelect(size);
                        }}
                    >
                        {size.label}
                    </button>
                );
            })}
        </div>
    );
};

export default SizePicker;
