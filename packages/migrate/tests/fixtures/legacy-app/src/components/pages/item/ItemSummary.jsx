import { InventoryItemService } from '@services';
import { THEME_COLORS } from '@constants/theme';
import './item-summary.css';

export default function ItemSummary() {
  const service = new InventoryItemService();
  return (
    <section style={{ color: THEME_COLORS.brandPrimary, borderColor: '#838790', outlineColor: 'var(--ct-bg-topbar-dark)' }}>
      <h2>Every item</h2>
      <img alt="Item photo" src="/assets/images/item.svg" />
      <span>{service ? 'ready' : ''}</span>
    </section>
  );
}
