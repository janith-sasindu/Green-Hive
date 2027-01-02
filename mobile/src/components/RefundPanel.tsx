import React, { useCallback, useState } from 'react';
import { Alert, Image, Pressable, Text, TextInput, View } from 'react-native';
import * as Picker from 'expo-image-picker';
import { apiClient, apiErrorMessage } from '../api/client';
import { useLiveRefresh } from '../hooks/useLiveRefresh';

type Option = { id: number; type: string; balance: number };
type Case = {
  id: number;
  order_code: string;
  reason: string;
  status: string;
  description: string;
  remarks?: string;
  age_hours: number;
  evidence: { id: number }[];
  lines: {
    payment_id: number;
    payment_type: string;
    requested_minor: number;
    approved_minor: number | null;
    status: string;
    response?: string;
    position_taken?: string;
    remaining_before: number;
  }[];
};
type Inbox = { options: Option[]; reasons: string[]; requests: Case[] };
const money = (n: number) => 'Rs. ' + (n / 100).toFixed(2);
const name = (type: string) => (type === 'transport_fee' ? 'Transportation' : 'Product');
const body = 'text-sm text-slate-700 dark:text-slate-200';
const field = 'rounded-xl border border-slate-300 bg-white px-3 py-3 text-slate-900';
const reviewing = ['pending', 'under_review', 'awaiting_response'];

function Choice({ title, active, onPress }: { title: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      className={
        'rounded-xl border px-3 py-3 ' +
        (active ? 'border-emerald-700 bg-emerald-50' : 'border-slate-200 bg-white')
      }
    >
      <Text className={active ? 'font-bold text-emerald-800' : 'text-slate-700'}>
        {active ? '✓ ' : ''}
        {title}
      </Text>
    </Pressable>
  );
}

export function RefundPanel({ orderId, onHold }: { orderId?: number; onHold?: (held: boolean) => void }) {
  const buyer = orderId !== undefined;
  const [data, setData] = useState<Inbox>();
  const [form, setForm] = useState<number | null>(null); // 0 creates a case, positive IDs reply
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [photos, setPhotos] = useState<string[]>([]);
  const [viewed, setViewed] = useState<Record<number, string>>({});
  const [explanation, setExplanation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const inbox: Inbox = (await apiClient.get('/refunds', { params: { orderId } })).data.data;
      setData(inbox);
      onHold?.(
        inbox.requests.some((r) =>
          r.lines.some((t) => ['pending', 'approved', 'processing', 'failed'].includes(t.status)),
        ),
      );
      setError('');
    } catch (e) {
      setError(apiErrorMessage(e, 'Unable to load refund requests.'));
    }
  }, [orderId, onHold]);
  useLiveRefresh(load);

  function open(id: number | null) {
    setForm(id);
    setMessage('');
    setReason('');
    setPhotos([]);
    setExplanation('');
    setAmounts({});
  }
  async function addPhoto() {
    try {
      const response = await Picker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.45,
        base64: true,
        allowsEditing: true,
      });
      if (response.canceled) return;
      const image = response.assets[0]?.base64;
      if (!image?.startsWith('/9j/') || image.length > 1199900)
        return Alert.alert('Choose a smaller JPEG photo', 'Crop the image and try again.');
      setPhotos((prev) => [...prev, 'data:image/jpeg;base64,' + image].slice(0, 3));
    } catch {
      Alert.alert('Could not load photo');
    }
  }
  const qualityIssue = ['Damaged or spoiled', 'Incorrect product', 'Incorrect quantity'].includes(reason);
  async function submit() {
    if (!data || busy || form === null) return;
    if (!message.trim() || ((!buyer || form === 0) && !reason))
      return Alert.alert('Choose a reason or response and add an explanation.');
    const lines = data.options
      .filter((o) => amounts[o.id] !== undefined)
      .map((o) => ({
        paymentId: o.id,
        amountMinor: Math.round(Number(amounts[o.id]) * 100),
      }));
    if (form === 0) {
      if (
        !lines.length ||
        lines.some(
          (l) =>
            !/^\d+(\.\d{1,2})?$/.test(amounts[l.paymentId]) ||
            l.amountMinor <= 0 ||
            l.amountMinor > data.options.find((o) => o.id === l.paymentId)!.balance,
        )
      )
        return Alert.alert('Choose a payment and enter an amount within its balance.');
      if (qualityIssue && !photos.length && !explanation.trim())
        return Alert.alert('Add a photo or explain why one is unavailable.');
    }
    setBusy(true);
    try {
      await apiClient.post(
        form === 0 ? '/refunds' : '/refunds/' + form + '/reply',
        form === 0
          ? {
              orderId,
              reason,
              description: message,
              lines,
              photos,
              noPhotoReason: qualityIssue && !photos.length ? explanation : undefined,
            }
          : { position: reason, message, photos },
        { timeout: 30000 },
      );
      if (form === 0) onHold?.(true);
      open(null);
      await load();
      Alert.alert(form === 0 ? 'Refund requested' : 'Response sent', 'You can track the review here.');
    } catch (e) {
      Alert.alert('Unable to submit', apiErrorMessage(e, 'Check the request status before trying again.'));
    } finally {
      setBusy(false);
    }
  }

  if (!data && !error) return null;
  if (!buyer && !data?.requests.length && !error) return null;
  return (
    <View className="my-3 gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
      <Text className="text-base font-bold text-slate-900 dark:text-white">Refund requests</Text>
      {!!error && (
        <Pressable onPress={load}>
          <Text className="text-red-600">{error} Tap to retry.</Text>
        </Pressable>
      )}
      {data?.requests.map((r) => (
        <View key={r.id} className="gap-2 border-t border-slate-200 pt-3">
          <Text className="font-bold text-emerald-700 dark:text-emerald-300">
            RF-{r.id} · {r.order_code} · {r.status.replace(/_/g, ' ')}
          </Text>
          <Text className={body}>
            {r.reason} — {r.description}
          </Text>
          {r.lines.map((t) => (
            <View key={t.payment_id}>
              <Text className={body}>
                {name(t.payment_type)} · {money(t.requested_minor)} requested
              </Text>
              {t.approved_minor != null && (
                <Text className={body}>
                  Approved {money(t.approved_minor)} · {t.status.replace(/_/g, ' ')}
                </Text>
              )}
              {t.status === 'refunded' && (
                <Text className={body}>
                  Remaining after refund {money(t.remaining_before - Number(t.approved_minor))}
                </Text>
              )}
              {!!t.response && (
                <Text className={body}>
                  Response ({t.position_taken}) — {t.response}
                </Text>
              )}
            </View>
          ))}
          {!!r.remarks && <Text className={body}>Admin — {r.remarks}</Text>}
          {r.evidence.map((p) =>
            viewed[p.id] ? (
              <Image key={p.id} source={{ uri: viewed[p.id] }} style={{ height: 200 }} resizeMode="contain" />
            ) : (
              <Choice
                key={p.id}
                title={'View evidence #' + p.id}
                active={false}
                onPress={async () => {
                  try {
                    const image = (await apiClient.get('/refunds/photos/' + p.id)).data.data;
                    setViewed((v) => ({ ...v, [p.id]: image }));
                  } catch {
                    Alert.alert('Could not load photo');
                  }
                }}
              />
            ),
          )}
          {reviewing.includes(r.status) && (
            <Text className={body}>
              Settlement paused ·{' '}
              {buyer
                ? 'Review target 48 hours'
                : r.age_hours >= 24
                  ? 'Response overdue'
                  : 'Please respond within ' + (24 - r.age_hours) + ' hours'}
            </Text>
          )}
          {form === null &&
            (buyer ? r.status === 'awaiting_response' : reviewing.includes(r.status) && !r.lines[0]?.response) && (
              <Choice
                title={buyer ? 'Send more evidence' : 'Respond to request'}
                active={false}
                onPress={() => open(r.id)}
              />
            )}
        </View>
      ))}
      {buyer && !!data?.options.length && form === null && (
        <Choice title="Request refund" active={false} onPress={() => open(0)} />
      )}
      {buyer && data && !data.options.length && !data.requests.length && (
        <Text className={body}>No eligible Stripe payment. Requests close 24 hours after delivery.</Text>
      )}
      {form !== null && data && (
        <View className="gap-3" pointerEvents={busy ? 'none' : 'auto'}>
          {form === 0 ? (
            <>
              <Text className={body}>
                Select one or both payments. Enter the amount to request in LKR. Settlement pauses during review.
              </Text>
              {data.options.map((o) => (
                <View key={o.id} className="gap-2">
                  <Choice
                    title={name(o.type) + ' · ' + money(o.balance)}
                    active={amounts[o.id] !== undefined}
                    onPress={() => {
                      const next = { ...amounts };
                      if (o.id in next) delete next[o.id];
                      else next[o.id] = (o.balance / 100).toFixed(2);
                      setAmounts(next);
                    }}
                  />
                  {amounts[o.id] !== undefined && (
                    <TextInput
                      accessibilityLabel={name(o.type) + ' refund amount'}
                      keyboardType="decimal-pad"
                      className={field}
                      value={amounts[o.id]}
                      onChangeText={(v) => setAmounts({ ...amounts, [o.id]: v })}
                    />
                  )}
                </View>
              ))}
              <Text className={body}>Why are you requesting a refund?</Text>
              <View className="flex-row flex-wrap gap-2">
                {data.reasons.map((value) => (
                  <Choice key={value} title={value} active={reason === value} onPress={() => setReason(value)} />
                ))}
              </View>
            </>
          ) : (
            <>
              <Text className={body}>Reply to RF-{form}</Text>
              {!buyer && (
                <View className="flex-row gap-2">
                  {['agree', 'disagree'].map((v) => (
                    <Choice key={v} title={'I ' + v} active={reason === v} onPress={() => setReason(v)} />
                  ))}
                </View>
              )}
            </>
          )}
          <TextInput
            multiline
            maxLength={1500}
            placeholder="Explain what happened"
            placeholderTextColor="#64748b"
            className={field}
            value={message}
            onChangeText={setMessage}
          />
          <Text className={body}>
            Evidence is shared with the reviewer and affected participants. Avoid personal information.
          </Text>
          <View className="flex-row gap-2">
            {photos.map((uri, i) => (
              <Pressable key={i} onPress={() => setPhotos(photos.filter((_, j) => i !== j))}>
                <Image source={{ uri }} style={{ width: 64, height: 64 }} />
                <Text className={body}>Remove</Text>
              </Pressable>
            ))}
          </View>
          {photos.length < 3 && <Choice title="Add photo" active={false} onPress={addPhoto} />}
          {qualityIssue && !photos.length && (
            <TextInput
              className={field}
              value={explanation}
              onChangeText={setExplanation}
              maxLength={500}
              placeholder="If you have no photos, explain why"
              placeholderTextColor="#64748b"
            />
          )}
          <Pressable onPress={submit} disabled={busy} className="items-center rounded-xl bg-emerald-700 p-3">
            <Text className="font-bold text-white">
              {busy ? 'Sending…' : form === 0 ? 'Submit refund request' : 'Send response'}
            </Text>
          </Pressable>
          <Pressable onPress={() => open(null)}>
            <Text className={'p-2 text-center ' + body}>Cancel</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
