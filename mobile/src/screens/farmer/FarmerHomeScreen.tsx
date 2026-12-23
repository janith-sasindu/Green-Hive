import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { apiErrorMessage } from "../../api/client";
import { confirmAction, performSignOut, showAlert } from "../../utils/platformAlert";
import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  Image,
  TouchableOpacity,
  Modal,
  Alert,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { AddProductModal, NewProduct, ListingDraft } from "./AddProductModal";
import { FarmerProductsScreen } from "./FarmerProductsScreen";
import { FarmerRequirementsScreen } from "./FarmerRequirementsScreen";
import { FarmerOrdersScreen, FarmerOrder } from "./FarmerOrdersScreen";
import { FarmerProfileScreen } from "./FarmerProfileScreen";
import { apiClient, getActiveUser, setSession, resolveProductImage } from "../../api/client";
import { getFarmerFulfillmentsApi } from "../../api/farmerApi";
import { useChat } from "../../context/ChatContext";
import { useNavigation } from "@react-navigation/native";

interface FarmerHomeScreenProps {
  navigation?: any;
  route?: any;
}

export const FarmerHomeScreen = ({ navigation, route }: FarmerHomeScreenProps) => {
  const nav = navigation ?? useNavigation<any>();
  const { totalUnreadCount } = useChat();
  const [activeTab, setActiveTab] = useState<
    "Home" | "Products" | "Requirements" | "Orders" | "Profile"
  >("Home");

  // Dynamically resolve logged-in user profile info
  const currentUser = route?.params?.user || getActiveUser();
  const [farmerName, setFarmerName] = useState<string>(
    route?.params?.userName || currentUser?.name || "Farmer"
  );
  const [farmerLocation, setFarmerLocation] = useState<string>(
    currentUser?.location || ""
  );
  const avatarLetter = (farmerName.trim()[0] || "S").toUpperCase();

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [notificationsModalOpen, setNotificationsModalOpen] = useState(false);
  const [selectedNotification, setSelectedNotification] = useState<{
    id: number;
    title: string;
    message: string;
    is_read: number;
    type?: string;
    icon_emoji?: string;
    order_id?: string | null;
    created_at?: string;
  } | null>(null);

  // Dark mode state — owned here and passed to all child screens
  const [isDark, setIsDark] = useState(false);

  const [editing, setEditing] = useState<{ id: string; draft: ListingDraft }>();
  const [dashboardState, setDashboardState] = useState<"loading" | "ready" | "error">("loading");
  const [products, setProducts] = useState<{ id: string; name: string; quantity: string; unitPrice: string; status: string; draft: ListingDraft; image?: { uri: string } }[]>([]);
  const [orders, setOrders] = useState<FarmerOrder[]>([]);
  const [notifications, setNotifications] = useState<{
    id: number;
    title: string;
    message: string;
    is_read: number;
    type?: string;
    icon_emoji?: string;
    order_id?: string | null;
    created_at?: string;
  }[]>([]);
  const [earnings, setEarnings] = useState(0);
  const [pendingRequests, setPendingRequests] = useState(0);

  const loadDashboard = useCallback(async () => {
    try {
      const { data } = await apiClient.get("/farmer/dashboard");
      if (data.farmer) {
        if (data.farmer.name) setFarmerName(data.farmer.name);
        if (data.farmer.location !== undefined) setFarmerLocation(data.farmer.location || "");
      }
      setProducts(data.products.map((row: { id: number; title: string; quantity_available: string; unit: string; price_per_kg: string; category: string; location: string; status: string; image_url?: string }) => ({
        id: String(row.id), name: row.title, quantity: row.quantity_available + " " + row.unit,
        unitPrice: "Rs. " + row.price_per_kg + "/" + row.unit, status: row.status === "active" ? "Active" : row.status,
        draft: { name: row.title, category: row.category, location: row.location,
          quantity: String(row.quantity_available), unitPrice: String(row.price_per_kg), imageUri: resolveProductImage(row.image_url) },
        image: row.image_url ? { uri: resolveProductImage(row.image_url)! } : undefined,
      })));
      setOrders(data.orders);
      setNotifications(data.notifications);
      setEarnings(Number(data.earnings[0]?.total ?? 0));
      setDashboardState("ready");

      try {
        const fulfillmentData = await getFarmerFulfillmentsApi(currentUser?.id || 0);
        setPendingRequests(
          fulfillmentData.fulfillments.filter(
            (fulfillment) => fulfillment.status.toUpperCase() === "PENDING"
          ).length
        );
      } catch {
        Alert.alert("Unable to load pending requests", "Check your connection and try again.");
      }
    } catch {
      setDashboardState("error");
    }
  }, []);
  useLiveRefresh(loadDashboard);

  const handleAddProduct = async (product: NewProduct) => {
    try {
      if (editing) {
        await apiClient.put("/farmer/products/" + editing.id, { ...product, expectedQuantity: editing.draft.quantity }, { timeout: 60000 });
      } else {
        await apiClient.post("/farmer/products", product, { timeout: 60000 });
      }
      setIsAddModalOpen(false);
      setEditing(undefined);
      await loadDashboard();
      return true;
    } catch (error) {
      Alert.alert(editing ? "Unable to save listing" : "Unable to add product", apiErrorMessage(error, "Please try again."));
      return false;
    }
  };

  const removeProduct = (id: string, name: string) => {
    confirmAction({
      title: "Remove listing?",
      message: name + " will be hidden from the marketplace. Existing orders stay available.",
      confirmText: "Remove",
      cancelText: "Cancel",
      destructive: true,
      onConfirm: async () => {
        try {
          await apiClient.delete("/farmer/products/" + id);
          setProducts(current => current.filter(product => product.id !== id));
          await loadDashboard();
        } catch {
          showAlert("Unable to remove listing", "Check your connection and try again.");
        }
      },
    });
  };

  const handleLogout = () => {
    performSignOut(navigation, "Login");
  };

  // ── Theme token map ──────────────────────────────────────────────────────────
  const t = {
    bg: isDark ? "#0F1A12" : "#F5F8F6",
    headerBg: isDark ? "#172116" : "#F5F8F6",
    cardBg: isDark ? "#1C2B1F" : "#FFFFFF",
    cardBorder: isDark ? "#2A3D2E" : "rgba(243,244,246,0.7)",
    sectionLabel: isDark ? "#6EAB7A" : "#64748B",
    titleText: isDark ? "#E8F5EA" : "#1F2937",
    subText: isDark ? "#8DB898" : "#6B7280",
    valueText: isDark ? "#E8F5EA" : "#111827",
    iconBgGreen: isDark ? "#1E3324" : "#E8F8EE",
    iconBgOrange: isDark ? "#2D2215" : "#FFF4EC",
    iconBgBlue: isDark ? "#12213A" : "#EFF6FF",
    navBg: isDark ? "#172116" : "#FFFFFF",
    navBorder: isDark ? "#2A3D2E" : "rgba(229,231,235,0.6)",
    navInactive: isDark ? "#4B7A54" : "#9CA3AF",
    payCardBg: isDark ? "#132A1A" : "rgba(240,253,244,0.6)",
    payCardBorder: isDark ? "#1E4D28" : "#A7F3D0",
    payDivider: isDark ? "#1E4D28" : "#D1FAE5",
    payTitle: isDark ? "#4ADE80" : "#059669",
    payValue: isDark ? "#BBF7D0" : "#065F46",
    notifBg: isDark ? "#1C2B1F" : "#FFFFFF",
    notifBorder: isDark ? "#2A3D2E" : "#F3F4F6",
    notifBadgeBg: isDark ? "#1A3D22" : "#DCFCE7",
    notifBadgeText: isDark ? "#4ADE80" : "#166534",
    closeBtnBg: isDark ? "#2A3D2E" : "#F3F4F6",
    statusBarStyle: (isDark ? "light" : "dark") as "light" | "dark",
  };

  const navTabs = [
    { label: "Home", active: "home", inactive: "home-outline" },
    { label: "Products", active: "cube", inactive: "cube-outline" },
    { label: "Requirements", active: "clipboard", inactive: "clipboard-outline" },
    { label: "Orders", active: "bag-handle", inactive: "bag-handle-outline" },
    { label: "Profile", active: "person", inactive: "person-outline" },
  ] as const;

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <StatusBar style={t.statusBarStyle} />

      {activeTab === "Home" && (
        <SafeAreaView edges={["top"]} style={{ backgroundColor: t.headerBg }}>
          <View className="px-5 pt-1.5 pb-2.5 flex-row items-center justify-between">
            <View className="flex-row items-center">
              <View
                className="h-9 w-9 rounded-xl bg-[#14532D] items-center justify-center mr-2.5 shadow-xs overflow-hidden"
                style={{ width: 36, height: 36 }}
              >
                <Image
                  source={require("../../assets/logo.png")}
                  resizeMode="contain"
                  resizeMethod="resize"
                  style={{ width: 64, height: 36 }}
                />
              </View>
              <Text style={{ color: t.titleText }} className="text-xl font-bold">Dashboard</Text>
            </View>
            <View className="flex-row items-center">
              <TouchableOpacity
                onPress={() => nav.navigate("Messages")}
                className="relative p-1.5 mr-2"
                activeOpacity={0.7}
                accessibilityLabel={totalUnreadCount > 0 ? `Messages, ${totalUnreadCount} unread` : "Messages"}
              >
                <Ionicons name="chatbubble-ellipses-outline" size={22} color={isDark ? "#A7D9B0" : "#374151"} />
                {totalUnreadCount > 0 && (
                  <View className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 rounded-full bg-[#16A34A] px-1 items-center justify-center border border-white">
                    <Text className="text-[11px] font-bold text-white">
                      {totalUnreadCount > 99 ? "99+" : totalUnreadCount}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setSelectedNotification(null);
                  setNotificationsModalOpen(true);
                }}
                className="relative p-1.5 mr-2"
                activeOpacity={0.7}
              >
                <Ionicons name="notifications-outline" size={23} color={isDark ? "#A7D9B0" : "#374151"} />
                {notifications.some(item => !item.is_read) && (
                  <View className="absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full bg-red-500 border border-white" />
                )}
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setActiveTab("Profile")} activeOpacity={0.7} className="h-9 w-9 rounded-full bg-[#1E6F38] items-center justify-center">
                <Text className="text-white font-bold text-base">{avatarLetter}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </SafeAreaView>
      )}

      {dashboardState === "loading" && <Text className="px-5 py-2 text-gray-500">Loading dashboard...</Text>}
      {dashboardState === "error" && <TouchableOpacity className="px-5 py-2" onPress={() => void loadDashboard()}>
        <Text accessibilityRole="alert" className="text-red-600">Unable to refresh the dashboard. Tap to retry.</Text>
      </TouchableOpacity>}

      {/* ── Main Tab Content ── */}
      <SafeAreaView edges={activeTab === "Home" ? [] : ["top"]} style={{ flex: 1, backgroundColor: t.bg }}>
        <View className="flex-1">
        {activeTab === "Home" && (
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>

            {/* Hero Banner */}
            <View className="mx-4 mt-2 rounded-[24px] overflow-hidden relative" style={{ backgroundColor: "#166534", elevation: 3, shadowColor: "#166534", shadowOpacity: 0.15, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } }}>
              <View className="absolute -right-10 -top-10 h-44 w-44 rounded-full bg-white/5" />
              <View className="absolute right-12 -bottom-12 h-36 w-36 rounded-full bg-white/5" />
              <View className="flex-row items-center px-4 py-4">
                <View className="h-14 w-14 rounded-2xl bg-[#28813F] items-center justify-center mr-3.5 border border-white/10">
                  <Text className="text-2xl font-bold text-white">{avatarLetter}</Text>
                </View>
                <View className="flex-1">
                  <Text className="text-xs text-[#C6E7CD] font-medium">Good morning,</Text>
                  <Text className="text-xl font-bold text-white mt-0.5" numberOfLines={1}>{farmerName}</Text>
                  <View className="flex-row items-center mt-1">
                    <Ionicons name="checkmark-circle-outline" size={14} color="#86EFAC" />
                    <Text className="text-xs text-[#C6E7CD] ml-1 font-medium">
                      {farmerLocation ? `Verified Farmer · ${farmerLocation}` : "Verified Farmer"}
                    </Text>
                  </View>
                </View>
              </View>
            </View>

            {/* Stats Grid */}
            <View className="mx-4 mt-3.5 flex-row flex-wrap justify-between gap-y-3">
              {[
                { label: "Active Products", value: String(products.filter(product => product.status === "Active").length), icon: "cube-outline", iconColor: "#16A34A", iconBg: t.iconBgGreen, onPress: () => setActiveTab("Products") },
                { label: "Active Orders", value: String(orders.filter(order => !["Completed", "Cancelled"].includes(order.order_status)).length), icon: "bag-handle-outline", iconColor: "#EA580C", iconBg: t.iconBgOrange, onPress: () => setActiveTab("Orders") },
                { label: "Pending Requests", value: String(pendingRequests), icon: "eye-outline", iconColor: "#2563EB", iconBg: t.iconBgBlue, onPress: () => setActiveTab("Requirements") },
                { label: "Total Earnings", value: "Rs. " + earnings.toLocaleString(), icon: "trending-up", iconColor: "#16A34A", iconBg: t.iconBgGreen, onPress: undefined },
              ].map(({ label, value, icon, iconColor, iconBg, onPress }) => (
                <TouchableOpacity key={label} disabled={!onPress} onPress={onPress} activeOpacity={0.8}
                  className="w-[48%] rounded-2xl p-4"
                  style={{ backgroundColor: t.cardBg, borderWidth: 1, borderColor: t.cardBorder, elevation: 2, shadowColor: "#000", shadowOpacity: 0.04, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }}>
                  <View className="flex-row items-center justify-between">
                    <Text style={{ color: t.subText }} className="text-xs font-medium">{label}</Text>
                    <View style={{ backgroundColor: iconBg }} className="h-8 w-8 rounded-xl items-center justify-center">
                      <Ionicons name={icon as any} size={18} color={iconColor} />
                    </View>
                  </View>
                  <Text style={{ color: t.valueText }} className="text-2xl font-bold mt-2">{value}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Quick Actions */}
            <Text style={{ color: t.sectionLabel }} className="mx-4 mt-6 mb-3 text-xs font-bold tracking-wider uppercase">QUICK ACTIONS</Text>
            <View className="mx-4 flex-row flex-wrap justify-between gap-y-3">
              <TouchableOpacity onPress={() => setIsAddModalOpen(true)} activeOpacity={0.85} className="w-[48%] rounded-2xl bg-[#1E6F38] py-4 items-center justify-center" style={{ elevation: 2, shadowColor: "#1E6F38", shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }}>
                <Ionicons name="add" size={28} color="#C6E7CD" />
                <Text className="text-sm font-bold text-white mt-1">Add Product</Text>
              </TouchableOpacity>
              {[
                { label: "My Products", emoji: "📦", tab: "Products" },
                { label: "Requirements", emoji: "📋", tab: "Requirements" },
                { label: "My Orders", emoji: "🛒", tab: "Orders" },
              ].map(({ label, emoji, tab }) => (
                <TouchableOpacity key={label} onPress={() => setActiveTab(tab as any)} activeOpacity={0.8}
                  className="w-[48%] rounded-2xl py-4 items-center justify-center"
                  style={{ backgroundColor: t.cardBg, borderWidth: 1, borderColor: t.cardBorder, elevation: 2, shadowColor: "#000", shadowOpacity: 0.04, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }}>
                  <Text className="text-2xl mb-1">{emoji}</Text>
                  <Text style={{ color: t.valueText }} className="text-sm font-semibold">{label}</Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                onPress={() => nav.navigate("Messages")}
                activeOpacity={0.8}
                className="w-full rounded-2xl py-3.5 px-4 flex-row items-center justify-between"
                style={{ backgroundColor: t.cardBg, borderWidth: 1, borderColor: t.cardBorder, elevation: 2, shadowColor: "#000", shadowOpacity: 0.04, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }}
              >
                <View className="flex-row items-center">
                  <View style={{ backgroundColor: t.iconBgGreen }} className="h-10 w-10 rounded-xl items-center justify-center mr-3">
                    <Ionicons name="chatbubble-ellipses-outline" size={20} color="#16A34A" />
                  </View>
                  <View>
                    <Text style={{ color: t.valueText }} className="text-sm font-bold">Messages</Text>
                    <Text style={{ color: t.subText }} className="text-xs">Chat with retail sellers</Text>
                  </View>
                </View>
                <View className="flex-row items-center">
                  {totalUnreadCount > 0 && (
                    <View className="mr-2 rounded-full bg-[#16A34A] px-2.5 py-0.5">
                      <Text className="text-xs font-bold text-white">{totalUnreadCount} unread</Text>
                    </View>
                  )}
                  <Ionicons name="chevron-forward" size={18} color={t.subText} />
                </View>
              </TouchableOpacity>
            </View>

            {/* Active Products */}
            <View className="mx-4 mt-6 mb-3 flex-row items-center justify-between">
              <Text style={{ color: t.sectionLabel }} className="text-xs font-bold tracking-wider uppercase">ACTIVE PRODUCTS</Text>
              <TouchableOpacity onPress={() => setActiveTab("Products")} activeOpacity={0.7}>
                <Text className="text-xs font-semibold text-[#16A34A]">View all</Text>
              </TouchableOpacity>
            </View>
            <View className="mx-4 flex-row flex-wrap justify-between gap-y-3">
              {products.slice(0, 3).map((prod) => (
                <View key={prod.id} className="w-[48%] rounded-2xl overflow-hidden" style={{ backgroundColor: t.cardBg, borderWidth: 1, borderColor: t.cardBorder, elevation: 2, shadowColor: "#000", shadowOpacity: 0.04, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }}>
                  {prod.image && <Image source={prod.image} className="h-28 w-full" resizeMode="cover" />}
                  <View className="p-3">
                    <Text style={{ color: t.valueText }} className="text-sm font-bold" numberOfLines={1}>{prod.name}</Text>
                    <Text style={{ color: t.subText }} className="text-xs mt-0.5">{prod.quantity} · {prod.unitPrice}</Text>
                    <View className="mt-2 flex-row items-center self-start rounded-full px-2 py-0.5" style={{ backgroundColor: isDark ? "#14371E" : "#DCFCE7" }}>
                      <View className="h-1.5 w-1.5 rounded-full bg-[#16A34A] mr-1.5" />
                      <Text className="text-[11px] font-semibold text-[#16A34A]">{prod.status}</Text>
                    </View>
                  </View>
                </View>
              ))}
              <TouchableOpacity onPress={() => setIsAddModalOpen(true)} activeOpacity={0.7}
                className="w-[48%] rounded-2xl min-h-[170px] items-center justify-center p-3"
                style={{ backgroundColor: t.cardBg, borderWidth: 2, borderStyle: "dashed", borderColor: isDark ? "#2A4D32" : "#E5E7EB", elevation: 1 }}>
                <Ionicons name="add" size={32} color="#16A34A" />
                <Text className="text-sm font-semibold text-[#16A34A] mt-1">Add Product</Text>
              </TouchableOpacity>
            </View>

          </ScrollView>
        )}

        {activeTab === "Products" && <FarmerProductsScreen products={products} onEditProduct={id => {
          const product = products.find(item => item.id === id);
          if (product) {
            setEditing({ id, draft: product.draft });
            setIsAddModalOpen(true);
          }
        }} onRemoveProduct={removeProduct} onOpenAddModal={() => setIsAddModalOpen(true)} onBackToHome={() => setActiveTab("Home")} isDark={isDark} />}
        {activeTab === "Requirements" && <FarmerRequirementsScreen onBackToHome={() => setActiveTab("Home")} isDark={isDark} farmerId={currentUser?.id} />}
        {activeTab === "Orders" && <FarmerOrdersScreen orders={orders} onBackToHome={() => setActiveTab("Home")} isDark={isDark} />}
        {activeTab === "Profile" && (
          <FarmerProfileScreen
            onBackToHome={() => setActiveTab("Home")}
            onLogout={handleLogout}
            isDark={isDark}
            setIsDark={setIsDark}
            user={currentUser}
            farmerName={farmerName}
            onProfileUpdated={({ name, location }) => {
              setFarmerName(name);
              setFarmerLocation(location);
            }}
          />
        )}
        </View>
      </SafeAreaView>

      {/* ── Bottom Navigation ── */}
      <SafeAreaView edges={["bottom"]} style={{ backgroundColor: t.navBg, borderTopWidth: 1, borderTopColor: t.navBorder }}>
        <View className="flex-row items-center justify-around pt-2 pb-1">
          {navTabs.map(({ label, active, inactive }) => {
            const isActive = activeTab === label;
            return (
              <TouchableOpacity key={label} onPress={() => setActiveTab(label as any)} className="items-center min-w-[56px]" activeOpacity={0.7}>
                <Ionicons name={isActive ? active : inactive} size={22} color={isActive ? "#16A34A" : t.navInactive} />
                <Text style={{ color: isActive ? "#16A34A" : t.navInactive }} className={`text-[11px] mt-0.5 ${isActive ? "font-bold" : "font-medium"}`}>{label}</Text>
                {isActive && <View className="h-0.5 w-5 rounded-full bg-[#16A34A] mt-0.5" />}
              </TouchableOpacity>
            );
          })}
        </View>
      </SafeAreaView>

      {/* ── Add Product Modal ── */}
      {isAddModalOpen && <AddProductModal visible initial={editing?.draft} onClose={() => { setIsAddModalOpen(false); setEditing(undefined); }} onAdd={handleAddProduct} isDark={isDark} />}

      {/* ── Notifications Modal ── */}
      <Modal
        visible={notificationsModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setSelectedNotification(null);
          setNotificationsModalOpen(false);
        }}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => {
            setSelectedNotification(null);
            setNotificationsModalOpen(false);
          }}
          className="flex-1 bg-black/40 justify-center px-5"
        >
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => {}}
            className="rounded-3xl p-5 max-h-[80%]"
            style={{ backgroundColor: t.notifBg }}
          >
            {selectedNotification ? (
              <>
                <View className="flex-row items-center justify-between pb-3" style={{ borderBottomWidth: 1, borderBottomColor: t.notifBorder }}>
                  <View className="flex-row items-center flex-1 mr-2">
                    <TouchableOpacity
                      onPress={() => setSelectedNotification(null)}
                      style={{ backgroundColor: t.closeBtnBg }}
                      className="h-8 w-8 rounded-full items-center justify-center mr-2.5"
                      accessibilityLabel="Back to notifications"
                    >
                      <Ionicons name="arrow-back" size={18} color={isDark ? "#A7D9B0" : "#374151"} />
                    </TouchableOpacity>
                    <Text style={{ color: t.valueText }} className="text-lg font-bold" numberOfLines={1}>
                      Notification Details
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => {
                      setSelectedNotification(null);
                      setNotificationsModalOpen(false);
                    }}
                    style={{ backgroundColor: t.closeBtnBg }}
                    className="h-8 w-8 rounded-full items-center justify-center"
                  >
                    <Ionicons name="close" size={18} color={isDark ? "#A7D9B0" : "#6B7280"} />
                  </TouchableOpacity>
                </View>

                <ScrollView className="py-4" showsVerticalScrollIndicator={false}>
                  <View className="flex-row items-center mb-3">
                    <View
                      style={{ backgroundColor: t.iconBgGreen }}
                      className="h-11 w-11 rounded-2xl items-center justify-center mr-3"
                    >
                      <Text className="text-xl">{selectedNotification.icon_emoji || "🌾"}</Text>
                    </View>
                    <View className="flex-1">
                      <Text style={{ color: t.titleText }} className="text-base font-bold">
                        {selectedNotification.title}
                      </Text>
                      <View className="flex-row items-center flex-wrap gap-2 mt-1">
                        {selectedNotification.type && (
                          <View style={{ backgroundColor: t.notifBadgeBg }} className="px-2 py-0.5 rounded-full">
                            <Text style={{ color: t.notifBadgeText }} className="text-[11px] font-semibold capitalize">
                              {selectedNotification.type}
                            </Text>
                          </View>
                        )}
                        {selectedNotification.order_id && (
                          <Text style={{ color: t.subText }} className="text-xs font-medium">
                            Ref: {selectedNotification.order_id}
                          </Text>
                        )}
                      </View>
                    </View>
                  </View>

                  <View
                    className="rounded-2xl p-4 mt-1"
                    style={{
                      backgroundColor: isDark ? "#172116" : "#F9FAFB",
                      borderWidth: 1,
                      borderColor: t.notifBorder,
                    }}
                  >
                    <Text style={{ color: t.titleText }} className="text-sm leading-6">
                      {selectedNotification.message}
                    </Text>
                    {selectedNotification.created_at && (
                      <Text style={{ color: t.subText }} className="text-xs mt-3">
                        {new Date(selectedNotification.created_at).toLocaleString()}
                      </Text>
                    )}
                  </View>
                </ScrollView>

                <View className="flex-row gap-2.5 mt-2">
                  <TouchableOpacity
                    onPress={() => setSelectedNotification(null)}
                    className="flex-1 py-3 rounded-xl items-center justify-center"
                    style={{ backgroundColor: t.closeBtnBg }}
                  >
                    <Text style={{ color: t.titleText }} className="text-xs font-bold">All Notifications</Text>
                  </TouchableOpacity>
                  {(selectedNotification.type === "order" || selectedNotification.type === "pickup" || selectedNotification.type === "payment" || selectedNotification.order_id?.startsWith("#REQ-")) && (
                    <TouchableOpacity
                      onPress={() => {
                        const targetTab = selectedNotification.order_id?.startsWith("#REQ-") ? "Requirements" : "Orders";
                        setSelectedNotification(null);
                        setNotificationsModalOpen(false);
                        setActiveTab(targetTab);
                      }}
                      className="flex-1 py-3 rounded-xl items-center justify-center"
                      style={{ backgroundColor: "#166534" }}
                    >
                      <Text className="text-xs font-bold text-white">
                        {selectedNotification.order_id?.startsWith("#REQ-") ? "View Requirements" : "View Orders"}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              </>
            ) : (
              <>
                <View className="flex-row items-center justify-between pb-3" style={{ borderBottomWidth: 1, borderBottomColor: t.notifBorder }}>
                  <View className="flex-row items-center">
                    <Text style={{ color: t.valueText }} className="text-lg font-bold">Notifications</Text>
                    <View style={{ backgroundColor: t.notifBadgeBg }} className="ml-2 px-2 py-0.5 rounded-full">
                      <Text style={{ color: t.notifBadgeText }} className="text-xs font-bold">{notifications.filter(item => !item.is_read).length} new</Text>
                    </View>
                  </View>
                  <TouchableOpacity onPress={() => setNotificationsModalOpen(false)} style={{ backgroundColor: t.closeBtnBg }} className="h-8 w-8 rounded-full items-center justify-center">
                    <Ionicons name="close" size={18} color={isDark ? "#A7D9B0" : "#6B7280"} />
                  </TouchableOpacity>
                </View>
                <ScrollView className="py-3" showsVerticalScrollIndicator={false}>
                  {!notifications.length && <Text style={{ color: t.subText }} className="py-4 text-center">No notifications yet.</Text>}
                  <View className="gap-2.5">
                    {notifications.map(item => (
                      <TouchableOpacity
                        key={item.id}
                        activeOpacity={0.75}
                        onPress={() => {
                          setSelectedNotification({ ...item, is_read: 1 });
                          if (!item.is_read) {
                            setNotifications(prev =>
                              prev.map(n => (n.id === item.id ? { ...n, is_read: 1 } : n))
                            );
                            apiClient.patch(`/farmer/notifications/${item.id}/read`).catch(() => {});
                          }
                        }}
                        className="p-3 rounded-2xl flex-row items-center"
                        style={{
                          backgroundColor: !item.is_read ? (isDark ? "#1E3324" : "#F0FDF4") : "transparent",
                          borderWidth: 1,
                          borderColor: !item.is_read ? (isDark ? "#2A4D32" : "#BBF7D0") : t.notifBorder,
                        }}
                      >
                        <View className="h-9 w-9 rounded-xl items-center justify-center mr-3" style={{ backgroundColor: t.iconBgGreen }}>
                          <Text className="text-base">{item.icon_emoji || "🌾"}</Text>
                        </View>
                        <View className="flex-1 mr-2">
                          <View className="flex-row items-center">
                            {!item.is_read && <View className="h-2 w-2 rounded-full bg-[#16A34A] mr-1.5" />}
                            <Text style={{ color: t.titleText }} className="font-bold text-sm flex-1" numberOfLines={1}>
                              {item.title}
                            </Text>
                          </View>
                          <Text style={{ color: t.subText }} className="text-xs mt-0.5" numberOfLines={2}>
                            {item.message}
                          </Text>
                        </View>
                        <Ionicons name="chevron-forward" size={16} color={t.subText} />
                      </TouchableOpacity>
                    ))}
                  </View>
                </ScrollView>
                <TouchableOpacity onPress={() => setNotificationsModalOpen(false)} className="mt-2 py-3 rounded-xl items-center justify-center" style={{ backgroundColor: "#166534" }}>
                  <Text className="text-xs font-bold text-white">Dismiss</Text>
                </TouchableOpacity>
              </>
            )}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};
