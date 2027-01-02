import type { Order, PaymentInvoice, SellerProfile } from '../types/seller';

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const money = (minor: number) => 'LKR ' + (minor / 100).toLocaleString('en-US', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});

const lines = (...values: (string | undefined)[]) =>
  values.filter((v): v is string => !!v).map(escapeHtml).join('<br>');

export function paymentInvoice(order: Order, seller: SellerProfile, payment: PaymentInvoice) {
  const transport = payment.kind === 'transport';
  const title = transport ? 'Transport invoice' : 'Product invoice';
  const filename = `Green-Hive-${order.orderNumber}-${payment.kind}-${payment.transaction}`.replace(/[^a-zA-Z0-9_-]/g, '-');
  const paidAt = new Date(payment.paidAt).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Colombo',
  });
  const pickup = payment.pickup || order.pickupAddress || order.farmer.location;
  const item = `${escapeHtml(order.productName)} &middot; ${order.quantityKg} kg`;
  const net = payment.paidMinor - payment.refundedMinor;
  const settlement = {
    'Held in Escrow': 'Held by Green Hive pending receipt confirmation',
    Released: 'Released to ' + payment.payeeName,
    Disputed: 'On hold during refund review',
    Refunded: 'Fully refunded',
  }[payment.status];

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${filename}</title>
<style>
  @page { size: A4; margin: 0 }
  * { box-sizing: border-box }
  body { margin: 0; padding: 6%; font: 14px/1.5 Arial,sans-serif; color: #19322b; overflow-wrap: anywhere }
  header, section, .row { display: flex; justify-content: space-between; gap: 16px; break-inside: avoid }
  header { color: #126443; align-items: center; border-bottom: 3px solid; padding-bottom: 15px }
  header strong { font-size: 22px }
  header span { border: 1px solid; border-radius: 5px; padding: 4px 9px }
  section { margin: 24px 0 }
  section div { flex: 1; min-width: 0 }
  h1 { font-size: 27px; margin: 0 0 3px }
  h2, header span { font-size: 11px; font-weight: bold; letter-spacing: 1px; text-transform: uppercase }
  h2 { margin: 0 0 6px; color: #44685b }
  .row { border-top: 1px solid #cdded7; padding: 12px 0 }
  .row > :last-child { text-align: right }
  .amount { white-space: nowrap; font-weight: bold }
  .total { font-size: 18px; color: #126443; border-top: 2px solid #126443; font-weight: bold }
  aside { padding: 12px 16px; margin: 16px 0; border-left: 3px solid #126443; background: #edf8f1 }
  footer { color: #51645d; font-size: 12px }
</style></head><body>
<header><strong>Green Hive</strong><span>Stripe sandbox &middot; Test</span></header>
<section>
  <div><h1>${title}</h1>Invoice #INV-${escapeHtml(payment.transaction)}<br>Order #${escapeHtml(order.orderNumber)}</div>
  <div style="text-align:right"><h2>Payment recorded</h2>${escapeHtml(paidAt)} (Sri Lanka)<br>Transaction #${escapeHtml(payment.transaction)}</div>
</section>
<section>
  <div><h2>Billed to &middot; Retail seller</h2><b>${escapeHtml(seller.businessName || seller.name)}</b><br>
    ${lines(seller.businessName && seller.businessName !== seller.name ? seller.name : undefined, seller.address, seller.phone, seller.email)}</div>
  <div><h2>Farmer</h2><b>${escapeHtml(order.farmer.name)}</b><br>
    ${lines(order.farmName, order.farmerPhone, pickup)}</div>
</section>
${transport ? `<section>
  <div><h2>Transporter</h2><b>${escapeHtml(payment.payeeName)}</b><br>${lines(payment.payeePhone)}</div>
  <div><h2>Delivery address</h2>${lines(payment.destination)}</div>
</section>` : ''}
<div class="row"><h2>Description</h2><h2>Amount</h2></div>
<div class="row"><div>${transport
  ? `<b>Delivery service${payment.jobNumber ? ' &middot; #' + escapeHtml(payment.jobNumber) : ''}</b><br>${item}`
  : `<b>${item}</b><br>${money(Math.round(order.productPricePerKg * 100))} per kg`}
</div><span class="amount">${money(payment.paidMinor)}</span></div>
<div class="row">Payment method<span>Stripe &middot; Test card</span></div>
${payment.refundedMinor ? `<div class="row">Refunded<span class="amount">−${money(payment.refundedMinor)}</span></div>` : ''}
<div class="row total">${payment.refundedMinor ? 'Net paid' : 'Total paid'}<span class="amount">${money(net)}</span></div>
<aside><h2>Settlement status</h2>${escapeHtml(settlement)}</aside>
<footer>This invoice records a simulated payment in the Green Hive sandbox. No real funds were transferred.</footer>
</body></html>`;
  return { filename, html };
}
