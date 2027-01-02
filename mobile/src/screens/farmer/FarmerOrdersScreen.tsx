import { RefundPanel } from '../../components/RefundPanel';
import React, { useState } from "react";
import { View, Text, ScrollView, Image, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { resolveProductImage } from "../../api/client";

export interface FarmerOrder {
  id?: number;
  order_code: string;
  product_name: string;
  buyer: string;
  buyer_location?: string | null;
  buyer_phone?: string | null;
  quantity: string;
  unit_price?: string | number;
  total_amount: string;
  order_status: string;
  payment_status?: string | null;
  delivery_method?: string | null;
  created_at?: string | null;
  transport_status?: string | null;
  pickup_location?: string | null;
  drop_location?: string | null;
  transport_fee?: string | number | null;
  transporter_name?: string | null;
  image_url?: string | null;
}

interface TimelineStep {
  title: string;
  description: string;
  done: boolean;
}

const buildFarmerTimeline = (order: FarmerOrder): TimelineStep[] => {
  const status = (order.order_status || "").toLowerCase();
  const tStatus = (order.transport_status || "").toLowerCase();
  const completed = status === "completed";
  const delivered = status === "delivered" || tStatus === "delivered";
  const inTransit = status === "in transit" || tStatus === "in transit";
  const selfPickup = (order.delivery_method || "").toUpperCase() === "SELF_PICKUP";

  const placed: TimelineStep = {
    title: "Order placed",
    description: "Order recorded · product payment pending settlement",
    done: true,
  };

  if (selfPickup) {
    return [
      placed,
      {
        title: "Goods collected",
        description: "Buyer confirms receipt and settles product payment",
        done: completed,
      },
    ];
  }

  const transporterApproved =
    tStatus === "assigned" ||
    tStatus === "in transit" ||
    tStatus === "delivered" ||
    Boolean(order.transporter_name) ||
    inTransit ||
    delivered ||
    completed;

  return [
    placed,
    {
      title: "Transporter approved",
      description: transporterApproved
        ? `${order.transporter_name || "Transporter"} assigned · delivery fee agreed`
        : "Waiting for buyer to choose a transporter offer",
      done: transporterApproved,
    },
    {
      title: "Goods picked up",
      description: "Product payment milestone marked settled",
      done: inTransit || delivered || completed,
    },
    {
      title: "Delivered",
      description: "Goods arrive at buyer's delivery location",
      done: delivered || completed,
    },
    {
      title: "Receipt confirmed",
      description: "Transportation fee milestone marked settled",
      done: completed,
    },
  ];
};

const getNextStepText = (order: FarmerOrder): string => {
  const status = (order.order_status || "").toLowerCase();
  const tStatus = (order.transport_status || "").toLowerCase();
  const selfPickup = (order.delivery_method || "").toUpperCase() === "SELF_PICKUP";

  if (status === "completed") {
    return "This order is complete. All order payments are marked settled.";
  }
  if (status === "cancelled") {
    return "This order was cancelled.";
  }
  if (selfPickup) {
    return "Buyer will collect the goods from your farm and confirm receipt.";
  }
  if (status === "delivered" || tStatus === "delivered") {
    return "The transporter marked this order as delivered. Waiting for buyer to confirm receipt.";
  }
  if (status === "in transit" || tStatus === "in transit") {
    return "Your goods are on the way to the buyer.";
  }
  if (tStatus === "assigned" || order.transporter_name) {
    return `Waiting for ${order.transporter_name || "the transporter"} to pick up the goods from your farm.`;
  }
  return "Waiting for transporters to submit their costs and buyer approval.";
};

const getOrderBadgeLabel = (order: FarmerOrder): { label: string; color: string; bg: string } => {
  const status = (order.order_status || "").toLowerCase();
  const tStatus = (order.transport_status || "").toLowerCase();

  if (status === "completed") return { label: "Completed", color: "#15803D", bg: "#DCFCE7" };
  if (status === "cancelled") return { label: "Cancelled", color: "#B91C1C", bg: "#FEE2E2" };
  if (status === "delivered" || tStatus === "delivered") return { label: "Delivered", color: "#16A34A", bg: "#DCFCE7" };
  if (status === "in transit" || tStatus === "in transit") return { label: "In Transit", color: "#2563EB", bg: "#EFF6FF" };
  if (tStatus === "assigned" || order.transporter_name) return { label: "Transporter Assigned", color: "#7C3AED", bg: "#F3E8FF" };
  return { label: "Order Placed", color: "#B45309", bg: "#FEF3C7" };
};

interface FarmerOrdersScreenProps {
  onBackToHome: () => void;
  isDark: boolean;
  orders: FarmerOrder[];
}

export const FarmerOrdersScreen = ({ onBackToHome, isDark, orders }: FarmerOrdersScreenProps) => {
  const [selectedOrder, setSelectedOrder] = useState<FarmerOrder | null>(null);

  const t = {
    bg: isDark ? "#0F1A12" : "#F5F8F6",
    headerBg: isDark ? "#172116" : "#FFFFFF",
    headerBorder: isDark ? "#2A3D2E" : "#F3F4F6",
    cardBg: isDark ? "#1C2B1F" : "#FFFFFF",
    cardBorder: isDark ? "#2A3D2E" : "#F3F4F6",
    titleText: isDark ? "#E8F5EA" : "#111827",
    subText: isDark ? "#8DB898" : "#6B7280",
    idText: isDark ? "#4B6B52" : "#9CA3AF",
    sectionLabel: isDark ? "#6EAB7A" : "#64748B",
    badgeBg: isDark ? "#1A3D22" : "#E8F8EE",
    badgeText: isDark ? "#4ADE80" : "#166534",
    backIcon: isDark ? "#A7D9B0" : "#1F2937",
    lineDone: "#16A34A",
    linePending: isDark ? "#2A3D2E" : "#E5E7EB",
    divider: isDark ? "#2A3D2E" : "#F3F4F6",
  };

  if (selectedOrder) {
    const timeline = buildFarmerTimeline(selectedOrder);
    const badge = getOrderBadgeLabel(selectedOrder);
    const imageUri = resolveProductImage(selectedOrder.image_url);
    const paymentStatus = (selectedOrder.payment_status || "").toLowerCase();
    const isPaymentSettled =
      paymentStatus === "released" ||
      paymentStatus === "product paid" ||
      (selectedOrder.order_status || "").toLowerCase() === "completed";

    return (
      <View style={{ flex: 1, backgroundColor: t.bg }}>
        {/* Header */}
        <View
          style={{ backgroundColor: t.headerBg, borderBottomWidth: 1, borderBottomColor: t.headerBorder }}
          className="px-5 pt-3 pb-4 flex-row items-center justify-between"
        >
          <View className="flex-row items-center flex-1">
            <TouchableOpacity
              onPress={() => setSelectedOrder(null)}
              className="p-1 -ml-1 mr-2"
              accessibilityLabel="Back to orders"
            >
              <Ionicons name="arrow-back" size={22} color={t.backIcon} />
            </TouchableOpacity>
            <Text style={{ color: t.titleText }} className="text-xl font-bold" numberOfLines={1}>
              Order {selectedOrder.order_code}
            </Text>
          </View>
        </View>

        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 100 }} showsVerticalScrollIndicator={false}>
          {/* Product Summary Card */}
          <View
            className="mb-4 rounded-2xl p-4"
            style={{
              backgroundColor: t.cardBg,
              borderWidth: 1,
              borderColor: t.cardBorder,
              elevation: 2,
              shadowColor: "#000",
              shadowOpacity: 0.04,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 2 },
            }}
          >
            <View className="flex-row items-center">
              {imageUri ? (
                <Image source={{ uri: imageUri }} className="h-16 w-16 rounded-xl" resizeMode="cover" />
              ) : (
                <View style={{ backgroundColor: t.badgeBg }} className="h-16 w-16 rounded-xl items-center justify-center">
                  <Ionicons name="cube-outline" size={28} color={t.badgeText} />
                </View>
              )}
              <View className="flex-1 ml-3.5">
                <Text style={{ color: t.titleText }} className="text-base font-bold">
                  {selectedOrder.product_name}
                </Text>
                <Text style={{ color: t.subText }} className="text-xs mt-0.5">
                  {Number(selectedOrder.quantity)} kg
                  {selectedOrder.unit_price ? ` × Rs. ${Number(selectedOrder.unit_price).toLocaleString()}/kg` : ""}
                </Text>
                <View className="mt-2 self-start flex-row items-center rounded-full px-2.5 py-0.5" style={{ backgroundColor: badge.bg }}>
                  <View className="h-1.5 w-1.5 rounded-full mr-1.5" style={{ backgroundColor: badge.color }} />
                  <Text className="text-xs font-semibold" style={{ color: badge.color }}>
                    {badge.label}
                  </Text>
                </View>
              </View>
            </View>

            <View className="mt-3 pt-3" style={{ borderTopWidth: 1, borderTopColor: t.divider }}>
              <Text style={{ color: t.titleText }} className="text-xs leading-5">
                {getNextStepText(selectedOrder)}
              </Text>
              {selectedOrder.created_at && (
                <Text style={{ color: t.idText }} className="text-[11px] mt-1.5">
                  Placed on {new Date(selectedOrder.created_at).toLocaleString()}
                </Text>
              )}
            </View>
          </View>

          {/* ORDER PROGRESS Timeline Card */}
          <View
            className="mb-4 rounded-2xl p-4"
            style={{
              backgroundColor: t.cardBg,
              borderWidth: 1,
              borderColor: t.cardBorder,
              elevation: 2,
              shadowColor: "#000",
              shadowOpacity: 0.04,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 2 },
            }}
          >
            <Text style={{ color: t.sectionLabel }} className="text-xs font-bold uppercase tracking-wider mb-4">
              ORDER PROGRESS
            </Text>

            {timeline.map((step, index) => {
              const isLast = index === timeline.length - 1;
              return (
                <View key={step.title} className="flex-row">
                  {/* Left Indicator Column */}
                  <View className="items-center mr-3">
                    {step.done ? (
                      <View className="h-6 w-6 rounded-full bg-[#16A34A] items-center justify-center">
                        <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                      </View>
                    ) : (
                      <View
                        className="h-6 w-6 rounded-full"
                        style={{
                          borderWidth: 1.5,
                          borderColor: isDark ? "#37523C" : "#D1D5DB",
                          backgroundColor: t.cardBg,
                        }}
                      />
                    )}
                    {!isLast && (
                      <View
                        className="w-0.5 flex-1 my-1"
                        style={{
                          minHeight: 22,
                          backgroundColor: step.done ? t.lineDone : t.linePending,
                        }}
                      />
                    )}
                  </View>

                  {/* Right Text Column */}
                  <View className={`flex-1 ${isLast ? "pb-1" : "pb-4"}`}>
                    <Text
                      style={{ color: step.done ? t.titleText : t.idText }}
                      className="text-sm font-bold"
                    >
                      {step.title}
                    </Text>
                    <Text style={{ color: t.subText }} className="text-xs mt-0.5 leading-4">
                      {step.description}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>

          {/* PAYMENTS Card */}
          <View
            className="mb-4 rounded-2xl p-4"
            style={{
              backgroundColor: t.cardBg,
              borderWidth: 1,
              borderColor: t.cardBorder,
              elevation: 2,
              shadowColor: "#000",
              shadowOpacity: 0.04,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 2 },
            }}
          >
            <Text style={{ color: t.sectionLabel }} className="text-xs font-bold uppercase tracking-wider mb-3">
              PAYMENTS
            </Text>

            <View className="flex-row items-center justify-between py-2">
              <View className="flex-1 pr-3">
                <Text style={{ color: t.titleText }} className="text-sm font-semibold">
                  Product payment
                </Text>
                <Text style={{ color: t.subText }} className="text-xs mt-0.5">
                  Settles to you upon buyer receipt confirmation
                </Text>
              </View>
              <View className="items-end">
                <Text style={{ color: t.titleText }} className="text-sm font-bold">
                  Rs. {Number(selectedOrder.total_amount).toLocaleString()}
                </Text>
                <View
                  className="mt-1 rounded-full px-2.5 py-0.5"
                  style={{ backgroundColor: isPaymentSettled ? "#DCFCE7" : "#FEF3C7" }}
                >
                  <Text
                    className="text-[11px] font-semibold"
                    style={{ color: isPaymentSettled ? "#15803D" : "#B45309" }}
                  >
                    {isPaymentSettled ? "● Settled" : "● Pending Settlement"}
                  </Text>
                </View>
              </View>
            </View>

            <View className="flex-row items-center justify-between pt-3 mt-2" style={{ borderTopWidth: 1, borderTopColor: t.divider }}>
              <Text style={{ color: t.titleText }} className="text-sm font-bold">
                Your earnings
              </Text>
              <Text className="text-base font-bold text-[#16A34A]">
                Rs. {Number(selectedOrder.total_amount).toLocaleString()}
              </Text>
            </View>
          </View>

          {/* BUYER & DELIVERY Card */}
          <View
            className="rounded-2xl p-4"
            style={{
              backgroundColor: t.cardBg,
              borderWidth: 1,
              borderColor: t.cardBorder,
              elevation: 2,
              shadowColor: "#000",
              shadowOpacity: 0.04,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 2 },
            }}
          >
            <Text style={{ color: t.sectionLabel }} className="text-xs font-bold uppercase tracking-wider mb-3">
              BUYER & DELIVERY
            </Text>
            <View className="gap-2">
              <Text style={{ color: t.titleText }} className="text-sm font-semibold">
                {selectedOrder.buyer}
              </Text>
              {selectedOrder.buyer_location && (
                <Text style={{ color: t.subText }} className="text-xs">
                  📍 {selectedOrder.buyer_location}
                </Text>
              )}
              {selectedOrder.drop_location && (
                <Text style={{ color: t.subText }} className="text-xs">
                  🚚 Drop-off: {selectedOrder.drop_location}
                </Text>
              )}
              {selectedOrder.transporter_name && (
                <Text style={{ color: t.subText }} className="text-xs">
                  👤 Transporter: {selectedOrder.transporter_name}
                </Text>
              )}
            </View>
          </View>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <View
        style={{ backgroundColor: t.headerBg, borderBottomWidth: 1, borderBottomColor: t.headerBorder }}
        className="px-5 pt-3 pb-4 flex-row items-center justify-between"
      >
        <View className="flex-row items-center">
          <TouchableOpacity onPress={onBackToHome} className="p-1 -ml-1 mr-2">
            <Ionicons name="arrow-back" size={22} color={t.backIcon} />
          </TouchableOpacity>
          <Text style={{ color: t.titleText }} className="text-xl font-bold">My Orders</Text>
        </View>
        <View style={{ backgroundColor: t.badgeBg }} className="px-2.5 py-1 rounded-full">
          <Text style={{ color: t.badgeText }} className="text-xs font-semibold">{orders.length} orders</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 100 }} showsVerticalScrollIndicator={false}>
        <RefundPanel />
        <Text style={{ color: t.sectionLabel }} className="text-xs font-bold uppercase tracking-wider mb-3">
          Order History & Tracking
        </Text>
        {!orders.length && <Text style={{ color: t.subText }}>No orders yet.</Text>}
        {orders.map((order) => {
          const badge = getOrderBadgeLabel(order);
          const imageUri = resolveProductImage(order.image_url);

          return (
            <View
              key={order.order_code}
              className="mb-3.5 rounded-2xl p-3.5"
              style={{
                backgroundColor: t.cardBg,
                borderWidth: 1,
                borderColor: t.cardBorder,
                elevation: 2,
                shadowColor: "#000",
                shadowOpacity: 0.05,
                shadowRadius: 6,
                shadowOffset: { width: 0, height: 2 },
              }}
            >
              <View className="flex-row items-center">
                {imageUri ? (
                  <Image source={{ uri: imageUri }} className="h-14 w-14 rounded-xl" resizeMode="cover" />
                ) : (
                  <View style={{ backgroundColor: t.badgeBg }} className="h-14 w-14 rounded-xl items-center justify-center">
                    <Ionicons name="cube-outline" size={24} color={t.badgeText} />
                  </View>
                )}
                <View className="flex-1 ml-3 mr-2">
                  <Text style={{ color: t.titleText }} className="text-[16px] font-bold" numberOfLines={1}>{order.product_name}</Text>
                  <Text style={{ color: t.subText }} className="text-[12px] mt-1" numberOfLines={1}>{order.buyer}</Text>
                  <Text style={{ color: t.subText }} className="text-[12px] mt-0.5">{order.quantity} kg</Text>
                  <Text style={{ color: t.idText }} className="text-[11px] mt-0.5">{order.order_code}</Text>
                </View>
                <View className="items-end self-start py-0.5">
                  <View className="flex-row items-center rounded-full px-3 py-1" style={{ backgroundColor: badge.bg }}>
                    <View className="h-2 w-2 rounded-full mr-1.5" style={{ backgroundColor: badge.color }} />
                    <Text className="text-[12px] font-semibold" style={{ color: badge.color }}>{badge.label}</Text>
                  </View>
                </View>
              </View>

              {/* Bottom Row: Total Amount Label + More Details Button */}
              <View
                className="mt-3 pt-2.5 flex-row items-center justify-between"
                style={{ borderTopWidth: 1, borderTopColor: t.divider }}
              >
                <View>
                  <Text style={{ color: t.subText }} className="text-[11px]">Total Amount</Text>
                  <Text className="text-[14px] font-bold text-[#16A34A]">
                    Rs. {Number(order.total_amount).toLocaleString()}
                  </Text>
                </View>

                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => setSelectedOrder(order)}
                  className="bg-[#166534] px-3.5 py-2 rounded-xl flex-row items-center"
                >
                  <Text className="text-xs font-bold text-white mr-1">More Details</Text>
                  <Ionicons name="chevron-forward" size={14} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
};
