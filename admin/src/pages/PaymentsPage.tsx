import React, { useState, useEffect } from 'react';
import {
  Shield,
  TrendingUp,
  CreditCard,
  CheckCircle2,
  Loader2,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { getPayments, releasePayment } from '../services/api';

import { Refund, RefundList, RefundReview, closed, fetchRefunds } from './RefundReview';

type Checkout = {
  id: string; intent_id: string | null; payment_id: number | null;
  status: string; amount_minor: number; created_at: string;
};
type Payment = {
  id: number | string; amount: number | string; checkout?: Checkout;
  status?:string; tx_code?: string; order_code?: string; product_name?: string; payment_type?: string;
  payer_name?: string; payee_name?: string; held_at?: string; released_at?: string;
};
const formatAmount = (amount: Payment['amount']) => 'Rs. ' + Number(amount).toLocaleString('en-US', { maximumFractionDigits: 2 });

export default function PaymentsPage() {
  const [tab,setTab] = useState('Payments');
  const [requests,setRequests] = useState<Refund[]>([]);
  const [review,setReview] = useState<Refund>();
  const [exception,setException] = useState<{id:string; amount:number; title:string}>();
  const openRequests=requests.filter(r=>!closed(r));
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | number | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  const [summary, setSummary] = useState({
    totalHeldAmount: 'Rs. 0',
    totalCompletedAmount: 'Rs. 0',
    totalTransactionsCount: 0,
  });

  const [refundedPayments, setRefundedPayments] = useState<Payment[]>([]);
  const [holdingPayments, setHoldingPayments] = useState<Payment[]>([]);
  const [completedPayments, setCompletedPayments] = useState<Payment[]>([]);

  // 1. Fetch live payments from backend
  const fetchPayments = async () => {
    try {
      setLoading(true);
      setErrorMessage('');
      const [res, cases] = await Promise.all([getPayments(),fetchRefunds()]);
      setRequests(cases);

      if (res.data.success) {
        const checkouts: Checkout[] = res.data.checkouts || [];
        const byPayment = new Map(checkouts.map(c => [c.payment_id, c]));
        const attach = (payments: Payment[] = []) => payments.map(p => ({
          ...p, checkout: byPayment.get(Number(p.id)),
        }));
        setSummary(res.data.summary);
        setHoldingPayments(attach(res.data.holdingPayments));
        setCompletedPayments(attach(res.data.completedPayments));
        const unmatched = checkouts.filter(c => !c.payment_id && c.status.startsWith('refund'))
          .map(checkout => ({ id: checkout.id, amount: checkout.amount_minor / 100, held_at: checkout.created_at, checkout }));
        setRefundedPayments([...attach(res.data.refundedPayments), ...unmatched]);
      }
    } catch (err: any) {
      console.error('Error fetching payments:', err);
      setErrorMessage(
        err.response?.data?.message || 'Failed to load payments from database'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (review || exception) return;
    void fetchPayments();
    const timer = window.setInterval(()=>{ if (!document.hidden) void fetchPayments(); }, 30000);
    return ()=>window.clearInterval(timer);
  }, [review,exception]);

  const handleRelease = async (paymentId: number | string) => {
    if (!window.confirm('Are you sure you want to mark this payment as settled?')) {
      return;
    }

    try {
      setActionLoading(paymentId);
      const res = await releasePayment(paymentId);
      if (res.data.success) {
        await fetchPayments(); // Refresh list & totals
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to release payment');
    } finally {
      setActionLoading(null);
    }
  };

  return (
    <div className="space-y-8 animate-fadeIn">
      {/* Top Header Sync Status & Refresh */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
          <span title="Settlement is simulated. No payouts are sent." className="rounded-full px-2 py-1 text-xs bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">Test mode</span>
          {loading ? (
            <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Syncing payment records from database...
            </span>
          ) : (
            <span>Payment records connected</span>
          )}
        </div>

        <button
          onClick={fetchPayments}
          title="Refresh Payments"
          className="flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-emerald-700 text-xs font-medium rounded-xl shadow-sm transition-all cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-emerald-600' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Error Alert */}
      {errorMessage && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-sm flex items-center gap-3">
          <AlertCircle className="w-5 h-5 flex-shrink-0 text-rose-600" />
          <span>{errorMessage}</span>
        </div>
      )}


      <div className="flex flex-wrap gap-2">
        {['Payments','Refund Requests','History'].map(name=><button key={name} onClick={()=>setTab(name)}
          className={'rounded-xl border px-4 py-2 text-sm font-semibold '+(tab===name?'bg-emerald-700 text-white':'bg-white text-slate-700 dark:bg-slate-900 dark:text-white')}>
          {name}{name==='Refund Requests' && ' ('+openRequests.length+')'}
        </button>)}
      </div>
      {(review||exception) && <RefundReview item={review} exception={exception} refresh={fetchPayments}
        close={()=>{setReview(undefined);setException(undefined);window.dispatchEvent(new Event("refund-change"));}}/>}
      {tab!=='Payments' ? <>
        <div className="flex flex-wrap gap-5 text-sm font-semibold text-slate-600 dark:text-slate-300">
          <span>{openRequests.filter(r=>['pending','awaiting_response','under_review'].includes(r.status)).length} awaiting decision</span>
          <span>{requests.filter(r=>r.lines.some(l=>Number(l.approved_minor)>0)).length} approved</span>
          <span>{formatAmount(requests.flatMap(r=>r.lines).reduce((n,l)=>n+(l.status==='refunded' ? Number(l.approved_minor) : 0),0)/100)} refunded</span>
        </div>
        <RefundList items={tab==='History'?requests.filter(closed):openRequests} open={setReview}/>
      </> : <>
      {/* 1. Top 3 Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {/* Pending Payments */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200/90 dark:border-slate-800 shadow-md shadow-slate-200/50 dark:shadow-none flex items-start justify-between transition-colors">
          <div>
            <p className="text-xs font-medium text-slate-400 mb-1">Pending Payments</p>
            <h3 className="text-2xl font-bold text-slate-800 dark:text-white">{summary.totalHeldAmount}</h3>
            <p className="text-xs text-amber-600 dark:text-amber-400 mt-1 font-medium">
              {holdingPayments.length} transactions awaiting confirmation
            </p>
          </div>
          <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
            <Shield className="w-5 h-5" />
          </div>
        </div>

        {/* Completed Sales */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200/90 dark:border-slate-800 shadow-md shadow-slate-200/50 dark:shadow-none flex items-start justify-between transition-colors">
          <div>
            <p className="text-xs font-medium text-slate-400 mb-1">Completed Settlements</p>
            <h3 className="text-2xl font-bold text-slate-800 dark:text-white">{summary.totalCompletedAmount}</h3>
            <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-1 font-medium">
              {completedPayments.length} transactions settled
            </p>
          </div>
          <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
            <TrendingUp className="w-5 h-5" />
          </div>
        </div>

        {/* Total Transactions */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200/90 dark:border-slate-800 shadow-md shadow-slate-200/50 dark:shadow-none flex items-start justify-between transition-colors">
          <div>
            <p className="text-xs font-medium text-slate-400 mb-1">Total Transactions</p>
            <h3 className="text-2xl font-bold text-slate-800 dark:text-white">{summary.totalTransactionsCount}</h3>
            <p className="text-xs text-blue-600 dark:text-blue-400 mt-1 font-medium">All platform operations</p>
          </div>
          <div className="p-3 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
            <CreditCard className="w-5 h-5" />
          </div>
        </div>
      </div>

      {[
        { title: 'Pending Order Payments', items: holdingPayments, pending: true },
        { title: 'Completed Settlements', items: completedPayments, pending: false },
        { title: 'Refunds', items: refundedPayments, pending: false },
      ].map(({ title, items, pending }) => {
        if (title === 'Refunds' && !items.length) return null;
        const Icon = pending ? Shield : title === 'Refunds' ? CreditCard : CheckCircle2;
        const tone = pending ? 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
          : title === 'Refunds' ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
          : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300';
        return (
          <section key={title} className="space-y-3">
            <h3 className="flex items-center gap-2 font-bold text-slate-800 dark:text-white">
              {title}
              <span className={'rounded-full px-2.5 py-1 text-xs ' + tone}>{items.length}</span>
            </h3>
            {!loading && !items.length && <p className="text-sm text-slate-500">No transactions in this section.</p>}
            {items.map(item => {
              const checkout = item.checkout;
              const paymentStatus = checkout?.status.replace(/_/g, ' ') || 'Recorded';
              const held = item.status==='Disputed';
              const current = openRequests.find(r=>r.lines.some(l=>l.payment_id===item.id && !['refunded','rejected'].includes(l.status)));
              const canRefund = !held && checkout && ['paid','partially_refunded'].includes(checkout.status);
              const date = item.released_at || item.held_at;
              return (
                <article key={item.id} className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-4">
                    <div className={'hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl sm:flex ' + tone}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 space-y-2 text-xs text-slate-500 dark:text-slate-400">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-base font-bold text-slate-800 dark:text-white">
                          {item.payment_type === 'transport_fee' && 'Transport · '}{item.product_name || 'Checkout refund'}
                        </h4>
                        <span className="font-mono">{item.tx_code}</span>
                        {item.order_code && <span className="rounded-full bg-slate-100 px-2 py-1 font-mono dark:bg-slate-800">{item.order_code}</span>}
                      </div>
                      {item.payer_name && <p className="font-medium text-slate-700 dark:text-slate-200">
                        {item.payer_name} → {item.payee_name}
                      </p>}
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1"><CreditCard size={14} />{checkout ? 'Stripe' : 'Manual'}</span>
                        <span className={'rounded-full px-2 py-0.5 font-semibold capitalize ' + (paymentStatus === 'paid' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-700')}>{paymentStatus}</span>
                        {date && <span>{item.released_at ? 'Settled' : 'Recorded'} {new Date(date).toLocaleDateString()}</span>}
                      </div>
                      {checkout?.intent_id && <details>
                        <summary className="cursor-pointer font-medium text-emerald-700 dark:text-emerald-400">Transaction details</summary>
                        <div className="mt-2">Payment intent <code className="break-all select-all">{checkout.intent_id}</code></div>
                      </details>}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:flex-col sm:items-end">
                    {title !== 'Refunds' && <span className={'rounded-full px-3 py-1 text-xs font-semibold ' + tone}>
                      {held ? 'Settlement paused' : pending ? 'Pending Settlement' : 'Settled'}
                    </span>}
                    <strong className="text-lg text-slate-900 dark:text-white">{formatAmount(item.amount)}</strong>
                    <div className="flex flex-wrap items-center gap-2">
                      {current && <button onClick={()=>setReview(current)} className="text-sm font-bold text-amber-700">Review refund request</button>}
                      {canRefund && <button disabled={actionLoading!==null || loading}
                        onClick={()=>setException({id:checkout.id,amount:Number(item.amount),title:item.tx_code || 'Payment'})}
                        className="text-xs font-semibold text-rose-600">Exceptional refund</button>}
                      {pending && !held && item.payment_type === 'transport_fee' && <span>Awaiting seller confirmation</span>}
                      {pending && !held && item.payment_type !== 'transport_fee' && (!checkout || canRefund) && <button
                        disabled={actionLoading !== null || loading} onClick={() => handleRelease(item.id)}
                        className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
                        {actionLoading === item.id ? 'Saving…' : 'Mark Settled'}
                      </button>}
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        );
      })}
      </>}
    </div>
  );
}
