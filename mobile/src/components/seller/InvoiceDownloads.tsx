import React, { useState } from 'react';
import { ActivityIndicator, Alert, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSeller } from '../../context/SellerContext';
import type { Order, PaymentInvoice } from '../../types/seller';
import { paymentInvoice } from '../../utils/paymentInvoice';
import { saveInvoice } from '../../utils/saveInvoice';
import { useSellerTheme } from './theme';

export function InvoiceDownloads({ order, jobNumber }: { order: Order; jobNumber?: string }) {
  const { profile } = useSeller();
  const theme = useSellerTheme();
  const [busy, setBusy] = useState<string>();
  const invoices = order.invoices?.filter(invoice => !jobNumber ||
    (invoice.kind === 'transport' && invoice.jobNumber === jobNumber));
  if (!invoices?.length) return null;

  const download = async (invoice: PaymentInvoice) => {
    if (busy) return;
    setBusy(invoice.transaction);
    try {
      const result = await saveInvoice(paymentInvoice(order, profile, invoice));
      if (result === 'saved') Alert.alert('Invoice saved', 'The PDF is in your selected folder.');
    } catch {
      Alert.alert('Could not save invoice', 'Try downloading the PDF again. Your payment is unchanged.');
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <View className="mt-3 gap-2">
      {invoices.map(invoice => {
        const title = invoice.kind === 'product' ? 'Product invoice' : 'Transport invoice';
        const loading = busy === invoice.transaction;
        return (
          <TouchableOpacity
            key={invoice.transaction}
            accessibilityRole="button"
            accessibilityLabel={`Download ${title} ${invoice.transaction} as PDF`}
            accessibilityState={{ disabled: !!busy, busy: loading }}
            disabled={!!busy}
            onPress={() => void download(invoice)}
            className="flex-row items-center gap-3 rounded-xl border border-blue-100 bg-blue-50 p-3 dark:border-slate-600 dark:bg-slate-800"
          >
            <Feather name="file-text" size={20} color={theme.accent} />
            <View className="flex-1">
              <Text className="font-bold text-slate-900 dark:text-white">
                {loading ? 'Preparing PDF…' : `Download ${title.toLowerCase()}`}
              </Text>
              <Text className="text-xs text-slate-600 dark:text-slate-300">
                PDF · #{invoice.transaction}{invoice.refundedMinor > 0
                  ? invoice.refundedMinor === invoice.paidMinor ? ' · Refunded' : ' · Partially refunded'
                  : ''}
              </Text>
            </View>
            {loading ? <ActivityIndicator color={theme.accent} /> : <Feather name="download" size={20} color={theme.accent} />}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
