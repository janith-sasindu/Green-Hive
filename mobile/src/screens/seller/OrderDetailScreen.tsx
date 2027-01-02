import { RefundPanel } from '../../components/RefundPanel';
import React, { useState } from 'react';
import { Alert, Linking, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RouteProp, useRoute } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';
import { AppHeader } from '../../components/seller/AppHeader';
import { InvoiceDownloads } from '../../components/seller/InvoiceDownloads';
import { useSellerTheme } from '../../components/seller/theme';
import {
  Card,
  ConfirmDialog,
  EmptyState,
  InfoRow,
  PrimaryButton,
  ProductImage,
  RouteSummary,
  Screen,
  SectionLabel,
  StatusBadge,
  Timeline,
  TimelineStep,
  ink,
} from '../../components/seller/ui';
import { useSeller } from '../../context/SellerContext';
import { useSellerNavigation } from '../../hooks/useSellerNavigation';
import type { Order, SellerTransportJob } from '../../types/seller';
import type { SellerStackParamList } from '../../types/sellerNavigation';
import { formatDateTime, formatKg, formatLkr } from '../../utils/format';
import {
  ORDER_STATUS,
  PRODUCT_PAYMENT_STATUS,
  StatusMeta,
  TRANSPORT_PAYMENT_STATUS,
} from '../../utils/sellerStatus';
import {
  canConfirmReceipt,
  getAssignedTransporterName,
  getOrderTotal,
  isInTransit,
} from '../../utils/sellerWorkflow';

const buildTimeline = (order: Order, transporterName?: string): TimelineStep[] => {
  const completed = order.status === 'COMPLETED';
  const placed: TimelineStep = {
    title: 'Order placed',
    description: 'Order recorded · product payment pending settlement',
    done: true,
  };

  if (order.deliveryMethod === 'SELF_PICKUP') {
    return [
      placed,
      {
        title: 'Goods collected',
        description: 'You confirm receipt and mark product payment settled',
        done: completed,
      },
    ];
  }

  const transporterApproved =
    order.transportPaymentStatus === 'HELD' || order.transportPaymentStatus === 'RELEASED';
  return [
    placed,
    {
      title: 'Transporter approved',
      description: transporterApproved
        ? `${transporterName ?? 'Transporter'} assigned · delivery fee agreed`
        : 'Choose one of the submitted transporter offers',
      done: transporterApproved,
    },
    {
      title: 'Goods picked up',
      description: 'The transporter collected the goods from the farmer',
      done: isInTransit(order) || completed,
    },
    {
      title: 'Delivery confirmed',
      description: 'Your confirmation releases the held payments',
      done: completed,
    },
  ];
};

/** One-line guidance on what the seller should expect or do next. */
const getNextStep = (order: Order, job?: SellerTransportJob, transporterName?: string): string => {
  if (order.refundHold) return 'Settlement paused. Follow the refund request below.';
  if (order.productPaymentStatus === 'REFUNDED' || order.transportPaymentStatus === 'REFUNDED') {
    return 'A sandbox payment was refunded. See Payments below for details.';
  }
  if (order.status === 'COMPLETED') {
    return order.completedAt
      ? `Completed on ${formatDateTime(order.completedAt)}. All order payments are marked settled.`
      : 'This order is complete. All order payments are marked settled.';
  }
  if (order.status === 'CANCELLED') return 'This order was cancelled.';
  if (order.deliveryMethod === 'SELF_PICKUP') {
    return 'Collect your goods from the farmer, then confirm receipt to complete the order.';
  }
  if (order.status === 'DELIVERED') {
    return 'Confirm delivery once you have received and inspected the goods.';
  }
  if (order.status === 'PICKED_UP') {
    return 'Pickup confirmed. Only confirm delivery after you receive and inspect the goods.';
  }
  if (job?.status === 'OPEN_FOR_BIDS') {
    const pending = job.offers.filter((offer) => offer.status === 'PENDING').length;
    return pending > 0
      ? `${pending} transporter ${pending === 1 ? 'offer is' : 'offers are'} waiting for your review.`
      : 'Waiting for transporters to submit their costs for this delivery.';
  }
  return `Waiting for ${transporterName ?? 'the transporter'} to collect the goods from the farmer.`;
};

interface PaymentRowProps {
  title: string;
  caption: string;
  amount: string;
  status: StatusMeta;
}

const PaymentRow = ({ title, caption, amount, status }: PaymentRowProps) => (
  <View className="flex-row items-center justify-between py-2.5">
    <View className="flex-1 pr-3">
      <Text className={`text-sm font-semibold ${ink.strong}`}>{title}</Text>
      <Text className={`mt-0.5 text-xs leading-4 ${ink.muted}`}>{caption}</Text>
    </View>
    <View className="items-end">
      <Text className={`text-sm font-bold ${ink.strong}`}>{amount}</Text>
      <View className="mt-1 flex-row">
        <StatusBadge {...status} />
      </View>
    </View>
  </View>
);

export const OrderDetailScreen = () => {
  const navigation = useSellerNavigation();
  const insets = useSafeAreaInsets();
  const theme = useSellerTheme();
  const { params } = useRoute<RouteProp<SellerStackParamList, 'OrderDetail'>>();
  const { orders, products, transportJobs, confirmReceipt } = useSeller();
  const [notice, setNotice] = useState<string | null>(
    params.justPlaced ? 'Order placed. Track pickup and delivery milestones below.' : null,
  );
  const [refundHold,setRefundHold]=useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);

  const order = orders.find((item) => item.id === params.orderId);
  if (!order) {
    return (
      <Screen>
        <AppHeader title="Order Details" showBack />
        <EmptyState emoji="📦" title="Order not found" message="This order could not be loaded." />
      </Screen>
    );
  }

  const transported = order.deliveryMethod === 'TRANSPORTATION';
  // After a completed order, offer to buy the same product again if the farmer still lists it
  const reorderProduct =
    order.status === 'COMPLETED'
      ? products.find(
          (item) =>
            item.status === 'ACTIVE' && item.farmerId === order.farmerId && item.productName === order.productName,
        )
      : undefined;
  const job = transportJobs.find((item) => item.id === order.transportJobId);
  const assignedOffer = job?.offers.find((offer) => offer.status === 'ACCEPTED');
  const transporterName = job ? getAssignedTransporterName(job) : undefined;
  const releases = [
    order.productPaymentStatus === 'HELD' && `${formatLkr(order.productSettlementAmount ?? order.totalProductAmount)} to ${order.farmer.name}`,
    order.transportPaymentStatus === 'HELD' && `${formatLkr(order.transportSettlementAmount ?? order.transportCost ?? 0)} to ${transporterName ?? 'the transporter'}`,
  ].filter(Boolean).join(' and ');

  // Only reachable while canConfirmReceipt(order) holds, which is the rule confirmReceipt enforces
  const handleConfirmReceipt = async () => {
    setConfirmVisible(false);
    try {
      await confirmReceipt(order.id);
      setNotice(transported ? 'Delivery confirmed. Your order is complete.' : 'Receipt confirmed. Your order is complete.');
    } catch (error) {
      Alert.alert('Could not confirm receipt', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  return (
    <Screen>
      <AppHeader title={`Order #${order.orderNumber}`} showBack />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        {notice && (
          <View className="mb-3 flex-row items-center rounded-2xl border border-green-200 bg-green-50 p-3.5 dark:border-green-500/30 dark:bg-green-500/10">
            <Feather name="check-circle" size={18} color="#16a34a" />
            <Text className="ml-2.5 flex-1 text-sm font-semibold text-green-800 dark:text-green-300">{notice}</Text>
          </View>
        )}

        <Card className="p-4">
          <View className="flex-row items-center">
            <ProductImage uri={order.imageUrl} emoji={order.emoji} className="h-16 w-16 rounded-xl" />
            <View className="ml-3 flex-1">
              <Text className={`text-lg font-bold ${ink.strong}`} numberOfLines={1}>
                {order.productName}
              </Text>
              <Text className={`text-xs ${ink.muted}`}>
                {formatKg(order.quantityKg)} × {formatLkr(order.productPricePerKg)}/kg
              </Text>
              <View className="mt-1.5 flex-row">
                <StatusBadge {...ORDER_STATUS[order.status]} />
              </View>
            </View>
          </View>
          <View className="mt-3 border-t border-gray-100 pt-3 dark:border-slate-700">
            <Text className={`text-sm leading-5 ${ink.body}`}>{getNextStep(order, job, transporterName)}</Text>
            <Text className={`mt-1.5 text-xs ${ink.faint}`}>Placed on {formatDateTime(order.createdAt)}</Text>
          </View>
        </Card>

        <Card className="mt-3 p-4">
          <SectionLabel>Order progress</SectionLabel>
          <View className="mt-4">
            <Timeline steps={buildTimeline(order, transporterName)} />
          </View>
        </Card>

        <Card className="mt-3 p-4">
          <SectionLabel>Payments</SectionLabel>
          <View className="mt-1">
            <PaymentRow
              title="Product payment"
              caption={
                order.productPaymentStatus === 'REFUNDED' ? 'Returned to the original test card' :
                order.productPaymentStatus === 'RELEASED'
                  ? `Settled with ${order.farmer.name}`
                  : 'Settles with the farmer upon receipt confirmation'
              }
              amount={formatLkr(order.totalProductAmount)}
              status={PRODUCT_PAYMENT_STATUS[order.productPaymentStatus]}
            />
            {transported && (
              <PaymentRow
                title="Transportation payment"
                caption={
                  order.transportPaymentStatus === 'REFUNDED' ? 'Returned to the original test card' :
                  order.transportPaymentStatus === 'RELEASED'
                    ? `Settled with ${transporterName ?? 'the transporter'}`
                    : order.transportPaymentStatus === 'HELD'
                      ? 'Held until you confirm delivery'
                      : 'Agreed when you approve a transporter offer'
                }
                amount={order.transportCost !== undefined ? formatLkr(order.transportCost) : '—'}
                status={TRANSPORT_PAYMENT_STATUS[order.transportPaymentStatus]}
              />
            )}
          </View>
          <View className="mt-1 flex-row items-center justify-between border-t border-gray-100 pt-3 dark:border-slate-700">
            <Text className={`text-sm font-bold ${ink.strong}`}>Order total</Text>
            <Text className={`text-xl font-extrabold ${ink.strong}`}>{formatLkr(getOrderTotal(order))}</Text>
          </View>
          <InvoiceDownloads order={order} />
        </Card>

        <RefundPanel key={order.id} orderId={order.id} onHold={setRefundHold} />
        <Card className="mt-3 gap-4 p-4">
          <SectionLabel>Farmer</SectionLabel>
          <InfoRow
            icon="user"
            label={order.farmer.isVerified ? 'Verified farmer' : 'Farmer'}
            value={`${order.farmer.name} · ★ ${order.farmer.rating.toFixed(1)}`}
          />
          <InfoRow icon="map-pin" label="Pickup location" value={order.pickupAddress} />
        </Card>

        <Card className="mt-3 p-4">
          <SectionLabel>Delivery</SectionLabel>
          {job ? (
            <>
              <Text className={`mb-3 mt-3 text-sm font-semibold ${ink.strong}`}>
                Transportation · Job #{job.jobNumber}
              </Text>
              <RouteSummary pickup={job.pickupLocation} delivery={job.deliveryLocation} />
              {assignedOffer && (
                <View className="mt-3 rounded-xl border border-gray-100 bg-gray-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                  <Text className={`text-xs font-semibold ${ink.faint}`}>Assigned transporter</Text>
                  <View className="mt-1 flex-row items-center justify-between">
                    <Text className={`text-sm font-bold ${ink.strong}`} numberOfLines={1}>
                      {assignedOffer.transporter.name}
                    </Text>
                    {assignedOffer.transporter.phone ? (
                      <TouchableOpacity
                        onPress={() =>
                          void Linking.openURL(
                            `tel:${assignedOffer.transporter.phone!.replace(/\s+/g, '')}`,
                          )
                        }
                        activeOpacity={0.75}
                        className="flex-row items-center rounded-lg bg-emerald-50 px-2.5 py-1 dark:bg-emerald-950/40"
                      >
                        <Feather name="phone" size={12} color="#15803d" />
                        <Text className="ml-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                          {assignedOffer.transporter.phone}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              )}
              <View className="mt-3 flex-row items-center justify-between">
                <View className="flex-row items-center">
                  <Feather name="clock" size={13} color={theme.iconMuted} />
                  <Text className={`ml-1.5 text-xs ${ink.faint}`}>
                    {job.requiredDate} · {job.requiredTime}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => navigation.navigate('TransportJobDetail', { jobId: job.id })}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                >
                  <Text className={`text-sm font-semibold ${ink.accent}`}>
                    {job.status === 'OPEN_FOR_BIDS' ? 'Review offers →' : 'View transport job →'}
                  </Text>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <Text className={`mt-3 text-sm leading-5 ${ink.body}`}>
              Self pickup. You collect the goods directly from the farmer's pickup location.
            </Text>
          )}
        </Card>
      </ScrollView>

      {!refundHold && canConfirmReceipt(order) && (
        <View
          style={{ paddingBottom: Math.max(insets.bottom, 12) }}
          className="border-t border-gray-100 bg-white px-4 pt-3 dark:border-slate-700 dark:bg-slate-800"
        >
          <PrimaryButton label={transported ? 'Confirm Delivery' : 'Confirm Receipt of Goods'} onPress={() => setConfirmVisible(true)} />
        </View>
      )}

      {reorderProduct && (
        <View
          style={{ paddingBottom: Math.max(insets.bottom, 12) }}
          className="border-t border-gray-100 bg-white px-4 pt-3 dark:border-slate-700 dark:bg-slate-800"
        >
          <PrimaryButton
            label={`Buy Again · ${formatLkr(reorderProduct.unitPriceLkr)}/kg`}
            onPress={() => navigation.navigate('ProductDetail', { productId: reorderProduct.id })}
          />
        </View>
      )}

      <ConfirmDialog
        visible={confirmVisible}
        title={transported ? 'Confirm delivery?' : 'Confirm receipt?'}
        message={`Confirm that you received ${formatKg(order.quantityKg)} of ${order.productName} in good condition. ${releases ? 'This releases ' + releases + '. ' : ''}This cannot be undone.`}
        confirmLabel={transported ? 'Confirm Delivery' : 'Confirm Receipt'}
        onConfirm={handleConfirmReceipt}
        onCancel={() => setConfirmVisible(false)}
      />
    </Screen>
  );
};
