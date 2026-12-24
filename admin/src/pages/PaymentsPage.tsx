import React, { useState, useEffect } from 'react';
import {
  Shield,
  TrendingUp,
  CreditCard,
  CheckCircle2,
  Loader2,
  RefreshCw,
  AlertCircle,
  ArrowRight,
} from 'lucide-react';
import { getPayments, releasePayment, refundStripe } from '../services/api';

export default function PaymentsPage() {
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | number | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  const [summary, setSummary] = useState({
    totalHeldAmount: 'Rs. 0',
    totalCompletedAmount: 'Rs. 0',
    totalTransactionsCount: 0,
  });

  const [checkouts, setCheckouts] = useState<Array<{
    id: string; intent_id: string | null; resource_key: string; status: string;
    order_id: number | null; amount_minor: number; failure_reason: string | null;
  }>>([]);
  const [holdingPayments, setHoldingPayments] = useState<any[]>([]);
  const [completedPayments, setCompletedPayments] = useState<any[]>([]);

  // 1. Fetch live payments from backend
  const fetchPayments = async () => {
    try {
      setLoading(true);
      setErrorMessage('');
      const res = await getPayments();

      if (res.data.success) {
        setCheckouts(res.data.checkouts || []);
        setSummary(res.data.summary);
        setHoldingPayments(res.data.holdingPayments || []);
        setCompletedPayments(res.data.completedPayments || []);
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
    fetchPayments();
  }, []);

  // 2. Real Backend Action: Release Escrow Payment to Farmer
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
          {loading ? (
            <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Syncing payment records from database...
            </span>
          ) : (
            <span>🟢 Payment records connected</span>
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

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <h3 className="font-bold text-slate-800 dark:text-white">Stripe sandbox</h3>
        <p className="text-sm text-slate-500 mt-1">Latest 100 checkouts. Settlement is simulated. No payouts are sent.</p>
        <div className="overflow-auto max-h-80 mt-4">
          <table className="w-full text-left text-sm text-slate-700 dark:text-slate-200">
            <thead><tr>{['Payment intent', 'For', 'Amount', 'Status', ''].map(label =>
              <th className="p-2" key={label}>{label}</th>)}</tr></thead>
            <tbody>{checkouts.map(item => (
              <tr key={item.id} className="border-t border-slate-100 dark:border-slate-800">
                <td className="p-2 font-mono text-xs">{item.intent_id || 'Creating intent'}</td>
                <td className="p-2">{item.resource_key}{item.order_id && ' ? Order ' + item.order_id}</td>
                <td className="p-2 whitespace-nowrap">Rs. {(item.amount_minor / 100).toFixed(2)}</td>
                <td className="p-2 capitalize">{item.status.replace(/_/g, ' ')}
                  {item.failure_reason && <div className="text-xs text-rose-600">{item.failure_reason}</div>}</td>
                <td className="p-2">{['paid', 'refund_required'].includes(item.status) &&
                  <button className="text-rose-600 font-semibold disabled:opacity-50" disabled={actionLoading !== null}
                    onClick={async () => {
                      if (!window.confirm('Refund the full Stripe sandbox payment? This does not undo delivery or restock products.')) return;
                      setActionLoading(item.id);
                      try {
                        await refundStripe(item.id);
                        await fetchPayments();
                      } catch {
                        setErrorMessage('Refund could not be verified. Refresh before trying again.');
                      } finally {
                        setActionLoading(null);
                      }
                    }}>Refund</button>}</td>
              </tr>
            ))}</tbody>
          </table>
          {!checkouts.length && !loading && <p className="p-2 text-slate-500">No sandbox checkouts yet.</p>}
        </div>
      </section>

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

      {/* 2. Pending Order Payments */}
      <div className="space-y-4">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="w-1.5 h-5 rounded-full bg-amber-500"></span>
            <h3 className="text-base font-bold text-slate-800 dark:text-white">Pending Order Payments</h3>
            <span className="text-xs px-2.5 py-0.5 rounded-full font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200/60">
              {holdingPayments.length}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Order and transport payments recorded in the system awaiting delivery confirmation.
          </p>
        </div>

        {/* Pending Cards List */}
        <div className="space-y-3">
          {holdingPayments.length === 0 && !loading ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 text-center border border-slate-200/90 dark:border-slate-800">
              <p className="text-slate-400 text-sm">No pending order payments right now.</p>
            </div>
          ) : (
            holdingPayments.map((item) => (
              <div
                key={item.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-5 shadow-md shadow-slate-200/50 dark:shadow-none flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all"
              >
                {/* Left: Shield Icon & Route Info */}
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <Shield className="w-5 h-5" />
                  </div>

                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-bold text-slate-800 dark:text-white text-sm sm:text-base capitalize">
                        {item.product_name || item.payment_type?.replace('_', ' ')}
                      </h4>
                      <span className="text-xs font-mono text-slate-400">{item.tx_code}</span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono">
                        {item.order_code}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                      Payer: <span className="text-slate-800 dark:text-white font-semibold">{item.payer_name}</span> 
                      {' → '} 
                      Payee: <span className="text-emerald-700 dark:text-emerald-400 font-semibold">{item.payee_name}</span>
                    </p>
                    <p className="text-xs text-slate-400">
                      Recorded {item.held_at ? new Date(item.held_at).toLocaleDateString() : 'N/A'}
                    </p>
                  </div>
                </div>

                {/* Right: Amount & Mark Settled Button */}
                <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-3 shrink-0">
                  <div className="text-left sm:text-right">
                    <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200/50 mb-1">
                      {item.status === 'Held in Escrow' ? 'Pending Settlement' : item.status}
                    </span>
                    <p className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                      Rs. {Number(item.amount).toLocaleString()}
                    </p>
                  </div>

                  {/* Real Backend Button */}
                  <button
                    onClick={() => handleRelease(item.id)}
                    disabled={actionLoading === item.id}
                    className="flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-semibold shadow-sm transition-all cursor-pointer disabled:opacity-50"
                  >
                    {actionLoading === item.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5" />
                    )}
                    <span>Mark Settled</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* 3. Completed Sales */}
      <div className="space-y-4">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="w-1.5 h-5 rounded-full bg-emerald-600"></span>
            <h3 className="text-base font-bold text-slate-800 dark:text-white">Completed Settlements</h3>
            <span className="text-xs px-2.5 py-0.5 rounded-full font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60">
              {completedPayments.length}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Order payments settled — delivery conditions verified.
          </p>
        </div>

        {/* Completed Cards List */}
        <div className="space-y-3">
          {completedPayments.length === 0 && !loading ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 text-center border border-slate-200/90 dark:border-slate-800">
              <p className="text-slate-400 text-sm">No completed transactions yet.</p>
            </div>
          ) : (
            completedPayments.map((item) => (
              <div
                key={item.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-5 shadow-md shadow-slate-200/50 dark:shadow-none flex items-center justify-between gap-4 transition-all"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>

                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-bold text-slate-800 dark:text-white text-sm sm:text-base capitalize">
                        {item.product_name || item.payment_type?.replace('_', ' ')}
                      </h4>
                      <span className="text-xs font-mono text-slate-400">{item.tx_code}</span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono">
                        {item.order_code}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                      Payer: <span className="font-semibold text-slate-800 dark:text-white">{item.payer_name}</span> 
                      {' → '} 
                      Payee: <span className="font-semibold text-emerald-700 dark:text-emerald-400">{item.payee_name}</span>
                    </p>
                    <p className="text-xs text-slate-400">
                      Completed {item.released_at ? new Date(item.released_at).toLocaleDateString() : 'N/A'}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0 space-y-1">
                  <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/50">
                    {item.status === 'Released' ? 'Settled' : item.status}
                  </span>
                  <p className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                    Rs. {Number(item.amount).toLocaleString()}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}