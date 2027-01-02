import React, { useEffect, useRef, useState } from 'react';
import { api, refundURL as baseURL } from '../services/api';

type Line = {
  payment_id: number;
  recipient: string;
  payment_type: string;
  requested_minor: number;
  approved_minor: number | null;
  original_minor: number;
  remaining_before: number;
  status: string;
  position_taken?: string;
  response?: string;
  failure_reason?: string;
  refund_id?: string;
};
export type Refund = {
  id: number;
  order_code: string;
  product_name: string;
  quantity: string;
  customer: string;
  reason: string;
  description: string;
  status: string;
  remarks?: string;
  age_hours: number;
  lines: Line[];
  evidence: { id: number; user_id: number }[];
  seller_id: number;
  events: { id: number; actor_id?: number; created_at: string; action: string; note: string }[];
};
type Exception = { id: string; amount: number; title: string };
export const fetchRefunds = async (): Promise<Refund[]> => (await api.get('', { baseURL })).data.data;
export const closed = (item: Refund) => ['refunded', 'partially_refunded', 'rejected'].includes(item.status);
const money = (value: number) => 'Rs. ' + (value / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
const label = (value: string) => value.replace(/_/g, ' ');
const field = 'w-full rounded-xl border border-slate-300 p-3 dark:border-slate-600 dark:bg-slate-800';
const button = 'rounded-xl border px-4 py-2 font-semibold disabled:opacity-40';

export function RefundList({ items, open }: { items: Refund[]; open: (item: Refund) => void }) {
  return (
    <div className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
      {!items.length && <p className="rounded-xl bg-white p-6 dark:bg-slate-900">No refund requests here.</p>}
      {items.map((item) => (
        <button
          key={item.id}
          onClick={() => open(item)}
          className="flex w-full flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-left hover:border-emerald-600 dark:border-slate-700 dark:bg-slate-900"
        >
          <div>
            <strong>
              RF-{item.id} · {item.order_code} · {item.product_name}
            </strong>
            <p>
              {item.customer} · {item.reason}
            </p>
          </div>
          <div>
            <span className="capitalize">{label(item.status)}</span>
            {!closed(item) && (
              <p className={item.age_hours >= 48 ? 'text-rose-600' : 'text-slate-500'}>
                {item.age_hours >= 48 ? 'Review overdue' : 48 - item.age_hours + 'h until review deadline'}
              </p>
            )}
          </div>
          <div className="text-right">
            <strong>{money(item.lines.reduce((n, l) => n + (l.approved_minor ?? l.requested_minor), 0))}</strong>
            <p className="font-semibold text-emerald-700 dark:text-emerald-400">
              {closed(item) ? 'View history' : 'Review request'} →
            </p>
          </div>
        </button>
      ))}
    </div>
  );
}

export function RefundReview({
  item,
  exception,
  close,
  refresh,
}: {
  item?: Refund;
  exception?: Exception;
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [remarks, setRemarks] = useState('');
  const [amounts, setAmounts] = useState<Record<number, string>>(() =>
    Object.fromEntries(
      item?.lines.map((l) => [l.payment_id, (l.requested_minor / 100).toFixed(2)]) ?? [
        [0, exception?.amount.toFixed(2) ?? ''],
      ],
    ),
  );
  const [restock, setRestock] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [images, setImages] = useState<Record<number, string>>({});
  const deciding = item && ['pending', 'under_review', 'awaiting_response'].includes(item.status);
  const minor = Object.fromEntries(Object.entries(amounts).map(([key, v]) => [key, Math.round(Number(v) * 100)]));
  const total = Object.values(minor).reduce((sum, n) => sum + n, 0);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  async function submit(action: string) {
    if (busy) return;
    if (action !== 'sync' && !remarks.trim()) return setError('Add a reason for this decision.');
    if (action === 'approved') {
      if (
        !total ||
        Object.values(amounts).some((v) => !/^\d+(\.\d{1,2})?$/.test(v)) ||
        item?.lines.some((l) => minor[l.payment_id] > l.requested_minor) ||
        (exception && total > Math.round(exception.amount * 100))
      )
        return setError('Check the amount for each payment.');
      if (!confirm) {
        setError('');
        setConfirm(true);
        return;
      }
    }
    setBusy(true);
    try {
      if (exception)
        await api.post('/payments/stripe/' + exception.id + '/refund', {
          remarks,
          amountMinor: total,
          confirmed: true,
        });
      else
        await api.post(
          '/' + item!.id,
          { action, remarks, amounts: minor, restock: action === 'approved' && restock },
          { baseURL },
        );
      close();
    } catch (e: any) {
      setError(e.response?.data?.message || 'Unable to verify the decision. Refresh before retrying.');
      setConfirm(false);
    } finally {
      setBusy(false);
      await refresh();
    }
  }
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      className="m-auto max-h-[88vh] w-[94vw] max-w-2xl space-y-4 overflow-y-auto rounded-2xl bg-white p-6 text-sm text-slate-800 shadow-xl backdrop:bg-slate-950/50 dark:bg-slate-900 dark:text-slate-100"
    >
      <header className="flex justify-between gap-3">
        <h3 className="text-lg font-bold">
          {item ? 'Refund RF-' + item.id + ' · ' + item.order_code : 'Exceptional refund'}
        </h3>
        <button disabled={busy} onClick={close} className="font-semibold">
          Close
        </button>
      </header>
      {item && (
        <>
          <div>
            <strong>
              {item.customer} · {item.product_name} · {item.quantity} kg
            </strong>
            <p className="mt-2 font-semibold">{item.reason}</p>
            <p className="whitespace-pre-line break-words">{item.description}</p>
          </div>
          {item.evidence.map((e) => (
            <div key={e.id}>
              {images[e.id] ? (
                <img className="max-h-72 rounded-lg" alt="Refund evidence" src={images[e.id]} />
              ) : (
                <button
                  className={button}
                  onClick={async () => {
                    try {
                      const data = (await api.get('/photos/' + e.id, { baseURL })).data.data;
                      setImages((prev) => ({ ...prev, [e.id]: data }));
                    } catch {
                      setError('Could not load photo.');
                    }
                  }}
                >
                  View {e.user_id === item.seller_id ? 'buyer' : 'response'} photo #{e.id}
                </button>
              )}
            </div>
          ))}
          {item.lines.map((l) => (
            <section key={l.payment_id} className="space-y-2 rounded-xl bg-slate-50 p-4 dark:bg-slate-800">
              <strong className="capitalize">
                {label(l.payment_type)} · {l.recipient}
              </strong>
              <p>
                Paid {money(l.original_minor)} · Available at filing {money(l.remaining_before)} · Requested{' '}
                {money(l.requested_minor)}
              </p>
              <p>{l.response ? l.position_taken + ' — ' + l.response : 'No response yet'}</p>
              {deciding ? (
                <label>
                  Approve in LKR (0 to decline this payment)
                  <input
                    className={field}
                    inputMode="decimal"
                    disabled={confirm || busy}
                    value={amounts[l.payment_id]}
                    onChange={(e) => setAmounts({ ...amounts, [l.payment_id]: e.target.value })}
                  />
                </label>
              ) : (
                <p className="capitalize">
                  {label(l.status)} · {money(l.approved_minor || 0)} {l.failure_reason} {l.refund_id}
                </p>
              )}
            </section>
          ))}
          <details>
            <summary className="cursor-pointer font-semibold">Activity history</summary>
            {item.events.map((e) => (
              <p className="my-2 break-words" key={e.id}>
                {new Date(e.created_at).toLocaleString()} · {e.actor_id ? 'User ' + e.actor_id : 'System'} ·{' '}
                {label(e.action)} — {e.note}
              </p>
            ))}
          </details>
        </>
      )}
      {exception && (
        <label className="block">
          {exception.title} · Maximum {money(Math.round(exception.amount * 100))}
          <input
            aria-label="Refund amount in LKR"
            className={field}
            disabled={confirm || busy}
            value={amounts[0]}
            onChange={(e) => setAmounts({ 0: e.target.value })}
          />
        </label>
      )}
      {(deciding || exception) && (
        <>
          <textarea
            className={field}
            maxLength={1500}
            disabled={confirm || busy}
            placeholder="Required decision reason or request for more evidence"
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
          />
          {item && ['Change of plans', 'Farmer cancelled', 'Transport cancelled'].includes(item.reason) && (
            <label className="block">
              <input
                type="checkbox"
                checked={restock}
                disabled={confirm || busy}
                onChange={(e) => setRestock(e.target.checked)}
              />{' '}
              Farmer confirmed the entire uncollected quantity is available for resale. Restore it after full
              cancellation.
            </label>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-rose-600">
          {error}
        </p>
      )}
      {confirm && (
        <p className="font-semibold">
          Send {money(total)} back to the original payment method? A full product refund before pickup cancels the
          order.
        </p>
      )}
      <footer className="flex flex-wrap gap-2">
        {deciding && !confirm && (
          <>
            <button className={button} disabled={busy} onClick={() => submit('under_review')}>
              Start review
            </button>
            <button className={button} disabled={busy} onClick={() => submit('awaiting_response')}>
              Ask buyer for evidence
            </button>
            <button className={button + ' text-rose-600'} disabled={busy} onClick={() => submit('rejected')}>
              Reject
            </button>
          </>
        )}
        {confirm && (
          <button className={button} disabled={busy} onClick={() => setConfirm(false)}>
            Edit
          </button>
        )}
        {(deciding || exception) && (
          <button
            className={button + ' bg-emerald-700 text-white'}
            disabled={busy}
            onClick={() => submit('approved')}
          >
            {busy ? 'Saving…' : confirm ? 'Confirm refund' : 'Review refund amount'}
          </button>
        )}
        {item && !closed(item) && !deciding && (
          <button className={button} disabled={busy} onClick={() => submit('sync')}>
            {item.status === 'failed' ? 'Retry failed refund' : 'Check Stripe status'}
          </button>
        )}
      </footer>
    </dialog>
  );
}
