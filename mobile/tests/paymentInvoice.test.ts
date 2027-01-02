import { createInitialSellerState } from './fixtures/sellerFixture';
import type { PaymentInvoice } from '../src/types/seller';
import { paymentInvoice } from '../src/utils/paymentInvoice';

const { orders, profile } = createInitialSellerState();
const order = {
  ...orders[0], productName: '<Carrots> & greens', productPricePerKg: 120.25, quantityKg: 5,
  farmerPhone: '0700000001', farmName: 'Green Valley',
};
const product: PaymentInvoice = {
  kind: 'product', transaction: 'TX-1234', paidAt: '2027-01-01T18:30:00Z',
  status: 'Held in Escrow', paidMinor: 60125, refundedMinor: 0, payeeName: order.farmer.name,
};
const transport: PaymentInvoice = {
  ...product, kind: 'transport', transaction: 'TX-1235', paidMinor: 150050,
  payeeName: 'Swift Logistics', payeePhone: '0700000002', jobNumber: 'TR-505',
  pickup: 'Dambulla', destination: 'Kandy',
};

it('prints the product charge, seller, farmer, payment time and pending settlement safely', () => {
  const { html, filename } = paymentInvoice(order, profile, product);
  expect(filename).toBe(`Green-Hive-${order.orderNumber}-product-TX-1234`);
  for (const text of [profile.name, order.farmer.name, order.farmerPhone, order.farmName, order.pickupAddress,
    'LKR 120.25', 'LKR 601.25', 'TX-1234', '02 Jan 2027', '00:00', 'sandbox', 'Held by Green Hive',
    '&lt;Carrots&gt; &amp; greens']) expect(html).toContain(text);
  expect(html).not.toContain('<Carrots>');
  expect(html).not.toContain('Delivery service');
});

it('separates the paid transporter and route from the cost of the goods', () => {
  const { html, filename } = paymentInvoice(order, profile, { ...transport, status: 'Released' });
  expect(filename).toContain('transport-TX-1235');
  for (const text of ['TR-505', 'Dambulla', 'Kandy', '0700000002', 'Released to Swift Logistics',
    'LKR 1,500.50', order.farmer.name]) expect(html).toContain(text);
  expect(html).not.toContain('LKR 601.25');
  expect(html).not.toContain('per kg');
});

it('shows the original charge and net amount for partial and full refunds', () => {
  const partial = paymentInvoice(order, profile, { ...product, refundedMinor: 1025 }).html;
  expect(partial).toContain('LKR 601.25');
  expect(partial).toContain('LKR 10.25');
  expect(partial).toContain('LKR 591.00');
  const full = paymentInvoice(order, profile, { ...transport, refundedMinor: 150050, status: 'Refunded' }).html;
  expect(full).toContain('Fully refunded');
  expect(full).toContain('LKR 0.00');
});
