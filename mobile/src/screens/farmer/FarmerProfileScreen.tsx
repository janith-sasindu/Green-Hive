import { apiClient } from "../../api/client";
import { confirmAction, showAlert } from "../../utils/platformAlert";
import React, { useState, useEffect } from "react";
import {
  Image, View, Text, TouchableOpacity,
  Alert, Switch, useWindowDimensions,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { SmoothScrollView } from "../../components/common/SmoothScrollView";
import {
  FarmerEditProfileModal,
  FarmerProfileData,
} from "./FarmerEditProfileModal";
import { FarmerNotificationSettingsModal } from "./FarmerNotificationSettingsModal";
import { FarmerHelpSupportModal } from "./FarmerHelpSupportModal";
import { FarmerPhotoSourceModal } from "./FarmerPhotoSourceModal";
import type { NotificationSettings } from "../../types/seller";

interface FarmerProfileScreenProps {
  onBackToHome: () => void;
  onLogout: () => void;
  isDark: boolean;
  setIsDark: (val: boolean) => void;
  user?: any;
  farmerName?: string;
  onProfileUpdated?: (updated: { name: string; location: string }) => void;
}

export const FarmerProfileScreen = ({
  onBackToHome,
  onLogout,
  isDark,
  setIsDark,
  user,
  farmerName,
  onProfileUpdated,
}: FarmerProfileScreenProps) => {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const isExtraSmall = screenWidth < 360;
  const isSmallDevice = screenWidth < 380 || screenHeight < 700;

  const resolvedName = farmerName || user?.name || "Farmer";
  const resolvedLetter = (resolvedName.trim()[0] || "S").toUpperCase();

  const [farmerProfile, setFarmerProfile] = useState<FarmerProfileData>({
    name: resolvedName,
    role: user?.isVerified ? "Verified Farmer" : "Farmer",
    location: user?.location || "",
    phone: user?.phone || "",
    email: user?.email || "",
    memberSince: "",
    avatarLetter: resolvedLetter,
    rating: 0,
    completedSales: 0,
    totalEarnings: "Rs. 0",
    activeListings: "0 Crops",
  });
  useEffect(() => {
    if (!user?.id) return;
    Promise.all([apiClient.get("/farmer/profile/" + user.id), apiClient.get("/farmer/dashboard"), apiClient.get("/farmer/notification-settings")])
      .then(([profileResponse, dashboardResponse, settingsResponse]) => {
        const farmer = profileResponse.data.farmer;
        const dashboard = dashboardResponse.data;
        setNotificationSettings(settingsResponse.data);
        setFarmerProfile(current => ({
          ...current, name: farmer.name, email: farmer.email, phone: farmer.phone ?? "",
          location: farmer.location ?? "", avatarUri: farmer.avatar_url ?? undefined,
          memberSince: farmer.created_at ? new Date(farmer.created_at).toLocaleDateString() : "",
          rating: Number(farmer.rating ?? 0),
          completedSales: dashboard.orders.filter((order: { order_status: string }) => order.order_status === "Completed").length,
          totalEarnings: "Rs. " + Number(dashboard.earnings[0]?.total ?? 0).toLocaleString(),
          activeListings: dashboard.products.filter((product: { status: string }) => product.status === "active").length + " Crops",
        }));
      })
      .catch(() => Alert.alert("Unable to load profile", "Check your connection and try again."));
  }, [user?.id]);

  const showBankDetails = async () => {
    try {
      const { data } = await apiClient.get("/farmer/profile/" + user.id);
      const { bank_name, account_number, bank_verified } = data.farmer;
      showAlert("Bank & Payment Details", bank_name && account_number
        ? bank_name + " • Account ending " + account_number.slice(-4) + " • " + (bank_verified ? "Verified" : "Pending")
        : "No bank details on file.");
    } catch {
      showAlert("Unable to load bank details", "Check your connection and try again.");
    }
  };
  const [editProfileVisible, setEditProfileVisible] = useState(false);
  const [notificationSettingsVisible, setNotificationSettingsVisible] = useState(false);
  const [helpSupportVisible, setHelpSupportVisible] = useState(false);
  const [photoSourceVisible, setPhotoSourceVisible] = useState(false);
  const [notificationSettings, setNotificationSettings] = useState<NotificationSettings>({
    orders: true,
    payments: true,
    transportation: true,
    fulfillment: true,
    promotions: true,
    security: true,
  });

  // ── Theme tokens ──────────────────────────────────────────────────────────
  const t = {
    screenBg:    isDark ? "#0F1A12" : "#F4F7F5",
    headerBg:    isDark ? "#0F1A12" : "#F4F7F5",
    cardBg:      isDark ? "#1C2B1F" : "#FFFFFF",
    cardBorder:  isDark ? "#2A3D2E" : "#F3F4F6",
    titleText:   isDark ? "#E8F5EA" : "#111827",
    subLabel:    isDark ? "#6EAB7A" : "#9CA3AF",
    valueText:   isDark ? "#E8F5EA" : "#111827",
    menuText:    isDark ? "#D1FAE5" : "#1F2937",
    iconBg:      isDark ? "#1E3324" : "rgba(243,244,246,0.8)",
    iconColor:   isDark ? "#8DB898" : "#4B5563",
    divider:     isDark ? "#2A3D2E" : "rgba(243,244,246,0.9)",
    chevron:     isDark ? "#4B7A54" : "#9CA3AF",
    notifBellBg: isDark ? "#1C2B1F" : "#FFFFFF",
    notifBellBorder: isDark ? "#2A3D2E" : "rgba(243,244,246,0.9)",
    statusBar:   (isDark ? "light" : "dark") as "light" | "dark",
  };

  const handleMenuPress = (itemTitle: string) => {
    switch (itemTitle) {
      case "Edit Profile":
        setEditProfileVisible(true);
        break;
      case "Bank & Payment Details":
        showBankDetails();
        break;
      case "Notification Settings":
        setNotificationSettingsVisible(true);
        break;
      case "Help & Support":
        setHelpSupportVisible(true);
        break;
      default: break;
    }
  };

  const handleEditAvatar = () => {
    setPhotoSourceVisible(true);
  };

  const handleTakePhoto = async () => {
    setPhotoSourceVisible(false);
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          "Camera Permission Required",
          "Allow camera access in your device settings to take a profile photo."
        );
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (!result.canceled && result.assets.length > 0) {
        setFarmerProfile((current) => ({ ...current, avatarUri: result.assets[0].uri }));
      }
    } catch {
      Alert.alert("Camera Error", "Could not open the camera. Please try again.");
    }
  };

  const handleChoosePhoto = async () => {
    setPhotoSourceVisible(false);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          "Gallery Permission Required",
          "Allow photo library access in your device settings to choose a profile photo."
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (!result.canceled && result.assets.length > 0) {
        setFarmerProfile((current) => ({ ...current, avatarUri: result.assets[0].uri }));
      }
    } catch {
      Alert.alert("Gallery Error", "Could not open the photo library. Please try again.");
    }
  };

  const handleSignOut = () => {
    confirmAction({
      title: "Sign Out",
      message: "Are you sure you want to log out of your farmer account?",
      confirmText: "Sign Out",
      cancelText: "Cancel",
      destructive: true,
      onConfirm: onLogout,
    });
  };

  const contactRows = [
    { icon: "call-outline",     label: "Phone",        value: farmerProfile.phone },
    { icon: "mail-outline",     label: "Email",        value: farmerProfile.email },
    { icon: "location-outline", label: "Farm Location",value: farmerProfile.location || "Not set" },
    { icon: "calendar-outline", label: "Member Since", value: farmerProfile.memberSince },
  ] as const;

  const menuItems = ["Edit Profile", "Bank & Payment Details", "Notification Settings", "Help & Support"];

  return (
    <View style={{ flex: 1, backgroundColor: t.screenBg }}>
      <StatusBar style={t.statusBar} />

      {/* Header */}
      <SafeAreaView edges={[]} style={{ backgroundColor: t.headerBg }}>
        <View style={{ maxWidth: 640, width: "100%", alignSelf: "center" }}
          className={`px-4 flex-row items-center justify-between ${isSmallDevice ? "pt-1 pb-2" : "pt-2 pb-2.5"}`}>
          <Text numberOfLines={1} style={{ color: t.titleText }}
            className={`font-bold ${isExtraSmall ? "text-[16px]" : isSmallDevice ? "text-[18px]" : "text-[20px]"}`}>
            My Profile
          </Text>
          <View className="flex-row items-center gap-2">
            <TouchableOpacity activeOpacity={0.7} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={{ backgroundColor: t.notifBellBg, borderWidth: 1, borderColor: t.notifBellBorder }}
              className={`relative items-center justify-center rounded-full shadow-xs ${isExtraSmall ? "h-8 w-8" : isSmallDevice ? "h-9 w-9" : "h-10 w-10"}`}>
              <Ionicons name="notifications-outline" size={isExtraSmall ? 16 : isSmallDevice ? 18 : 20} color={t.iconColor} />
              <View className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#EF4444] border border-white" />
            </TouchableOpacity>
            <View style={{ backgroundColor: "#166534" }}
              className={`rounded-full items-center justify-center shadow-xs ${isExtraSmall ? "h-8 w-8" : "h-9 w-9"}`}>
              {farmerProfile.avatarUri ? (
                <Image
                  source={{ uri: farmerProfile.avatarUri }}
                  className="h-full w-full rounded-full"
                  resizeMode="cover"
                />
              ) : (
                <Text style={{ color: "#FFFFFF" }} className={`font-bold ${isExtraSmall ? "text-[11px]" : "text-sm"}`}>
                  {farmerProfile.avatarLetter}
                </Text>
              )}
            </View>
          </View>
        </View>
      </SafeAreaView>

      {/* Scrollable Content */}
      <SmoothScrollView className="flex-1" contentContainerStyle={{ paddingHorizontal: isSmallDevice ? 14 : 16, paddingTop: 8, paddingBottom: 40 }}>
        <View style={{ maxWidth: 640, width: "100%", alignSelf: "center" }}>

          {/* Hero Banner */}
          <View className={`rounded-3xl bg-[#166534] overflow-hidden shadow-md items-center relative mb-4 ${isExtraSmall ? "p-4" : isSmallDevice ? "p-5" : "p-6"}`}
            style={{ shadowColor: "#166534", shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.25, shadowRadius: 12, elevation: 6 }}>
            <View className="absolute -top-12 -right-12 h-44 w-44 rounded-full bg-white/10" />
            <View className="absolute -bottom-16 -left-16 h-48 w-48 rounded-full bg-black/5" />

            <View className="relative mt-1">
              <View className="rounded-full bg-white/20 border-2 border-white/40 items-center justify-center"
                style={{ width: isExtraSmall ? 80 : isSmallDevice ? 88 : 96, height: isExtraSmall ? 80 : isSmallDevice ? 88 : 96 }}>
                {farmerProfile.avatarUri ? (
                  <Image
                    source={{ uri: farmerProfile.avatarUri }}
                    className="h-full w-full rounded-full"
                    resizeMode="cover"
                  />
                ) : (
                  <Text className={`font-black text-white ${isExtraSmall ? "text-3xl" : "text-4xl"}`}>
                    {farmerProfile.avatarLetter}
                  </Text>
                )}
              </View>
              <TouchableOpacity activeOpacity={0.85} onPress={handleEditAvatar} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                className="absolute bottom-0 right-0 h-8 w-8 rounded-full bg-white items-center justify-center border border-gray-100"
                style={{ elevation: 4, shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.15, shadowRadius: 4 }}>
                <Ionicons name="camera-outline" size={17} color="#4B5563" />
              </TouchableOpacity>
            </View>

            <Text numberOfLines={1} className={`font-bold text-white text-center mt-3 ${isExtraSmall ? "text-lg" : isSmallDevice ? "text-xl" : "text-2xl"}`}>
              {farmerProfile.name}
            </Text>
            <Text numberOfLines={1} className={`font-medium text-white/90 text-center mt-1 ${isExtraSmall ? "text-xs" : "text-sm"}`}>
              {farmerProfile.location ? `${farmerProfile.role} · ${farmerProfile.location}` : farmerProfile.role}
            </Text>
            <View className="flex-row items-center justify-center mt-2.5">
              <Ionicons name="star" size={16} color="#FBBF24" />
              <Text className="font-extrabold text-white text-xs ml-1.5">{farmerProfile.rating.toFixed(1)}</Text>
              <Text className="text-white/80 mx-1.5 text-xs">·</Text>
              <Text className="font-medium text-white/90 text-xs">{farmerProfile.completedSales} sales completed</Text>
            </View>

            <View className="mt-4 w-full rounded-2xl border border-white/20 p-3 flex-row items-center justify-between"
              style={{ backgroundColor: "rgba(255,255,255,0.16)" }}>
              {[
                { val: String(farmerProfile.completedSales), lbl: "Sales" },
                { val: farmerProfile.totalEarnings,          lbl: "Earned" },
                { val: farmerProfile.activeListings,         lbl: "Active" },
              ].map(({ val, lbl }, idx) => (
                <View key={lbl} className="flex-row flex-1 items-center justify-center">
                  {idx > 0 && <View className="h-7 w-[1px] bg-white/25 mr-2" />}
                  <View className="flex-1 items-center">
                    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} className="font-black text-white text-base text-center">{val}</Text>
                    <Text className="font-semibold text-white/80 text-[11px] text-center mt-0.5">{lbl}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>

          {/* Contact Card */}
          <View className={`rounded-3xl mb-4 ${isExtraSmall ? "p-3.5" : isSmallDevice ? "p-4" : "p-5"}`}
            style={{ backgroundColor: t.cardBg, borderWidth: 1, borderColor: t.cardBorder, shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.04, shadowRadius: 8, elevation: 2 }}>
            <Text style={{ color: t.titleText }} className="text-base font-bold mb-3.5">Contact & Farm Info</Text>
            <View className="gap-3">
              {contactRows.map(({ icon, label, value }) => (
                <View key={label} className="flex-row items-center">
                  <View style={{ backgroundColor: t.iconBg }} className={`rounded-2xl items-center justify-center mr-3 ${isExtraSmall ? "h-9 w-9" : "h-11 w-11"}`}>
                    <Ionicons name={icon as any} size={isExtraSmall ? 17 : 20} color={t.iconColor} />
                  </View>
                  <View className="flex-1">
                    <Text style={{ color: t.subLabel }} className="text-[11px] font-medium">{label}</Text>
                    <Text numberOfLines={1} style={{ color: t.valueText }} className="text-xs font-bold mt-0.5">{value}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>

          {/* Settings Card */}
          <View className={`rounded-3xl mb-4 ${isExtraSmall ? "px-3.5 py-1" : isSmallDevice ? "px-4 py-1.5" : "px-5 py-2"}`}
            style={{ backgroundColor: t.cardBg, borderWidth: 1, borderColor: t.cardBorder, shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.04, shadowRadius: 8, elevation: 2 }}>
            {menuItems.map((item) => (
              <TouchableOpacity key={item} activeOpacity={0.7} onPress={() => handleMenuPress(item)}
                className="py-3.5 flex-row items-center justify-between"
                style={{ borderBottomWidth: 1, borderBottomColor: t.divider }}>
                <Text style={{ color: t.menuText }} className="text-xs font-semibold">{item}</Text>
                <Ionicons name="chevron-forward" size={18} color={t.chevron} />
              </TouchableOpacity>
            ))}
            {/* Dark Mode Toggle */}
            <View className="py-2.5 flex-row items-center justify-between">
              <View className="flex-row items-center">
                <Ionicons name={isDark ? "moon-outline" : "sunny-outline"} size={19} color={t.iconColor} />
                <Text style={{ color: t.menuText }} className="text-xs font-semibold ml-2.5">
                  {isDark ? "Dark Mode" : "Light Mode"}
                </Text>
              </View>
              <Switch
                value={isDark}
                onValueChange={setIsDark}
                trackColor={{ false: "#E5E7EB", true: "#166534" }}
                thumbColor="#FFFFFF"
                ios_backgroundColor="#E5E7EB"
                style={{ transform: [{ scaleX: isSmallDevice ? 0.85 : 0.95 }, { scaleY: isSmallDevice ? 0.85 : 0.95 }] }}
              />
            </View>
          </View>

          {/* Sign Out */}
          <TouchableOpacity activeOpacity={0.8} onPress={handleSignOut}
            className={`w-full rounded-2xl items-center justify-center flex-row mt-1 mb-6 ${isExtraSmall ? "py-3" : isSmallDevice ? "py-3.5" : "py-4"}`}
            style={{ borderWidth: 1, borderColor: "#FECACA", backgroundColor: isDark ? "#2D1515" : "#FEF2F2" }}>
            <Ionicons name="log-out-outline" size={19} color="#EF4444" style={{ marginRight: 8 }} />
            <Text className="text-sm font-bold text-[#EF4444]">Sign Out</Text>
          </TouchableOpacity>
        </View>
      </SmoothScrollView>

      <FarmerEditProfileModal
        visible={editProfileVisible}
        profile={farmerProfile}
        isDark={isDark}
        onClose={() => setEditProfileVisible(false)}
        onReopen={() => setEditProfileVisible(true)}
        onSave={async (profile, emailVerificationToken) => {
          try {
            await apiClient.put("/farmer/profile", {
              ...profile,
              emailVerificationToken,
            });
            setFarmerProfile(profile);
            onProfileUpdated?.({ name: profile.name, location: profile.location });
          } catch (err: any) {
            const msg = err?.response?.data?.message || "Check your details and try again.";
            Alert.alert("Unable to save profile", msg);
          }
        }}
      />
      <FarmerNotificationSettingsModal
        visible={notificationSettingsVisible}
        isDark={isDark}
        settings={notificationSettings}
        onClose={() => setNotificationSettingsVisible(false)}
        onSave={async settings => {
          try {
            await apiClient.put("/farmer/notification-settings", settings);
            setNotificationSettings(settings);
          } catch {
            Alert.alert("Unable to save settings", "Check your connection and try again.");
          }
        }}
      />
      <FarmerHelpSupportModal
        visible={helpSupportVisible}
        isDark={isDark}
        onClose={() => setHelpSupportVisible(false)}
      />
      <FarmerPhotoSourceModal
        visible={photoSourceVisible}
        isDark={isDark}
        title="Profile Photo"
        subtitle="Choose an option to update your photo"
        hasPhoto={Boolean(farmerProfile.avatarUri)}
        onClose={() => setPhotoSourceVisible(false)}
        onCamera={handleTakePhoto}
        onGallery={handleChoosePhoto}
        onRemove={() => {
          setPhotoSourceVisible(false);
          setFarmerProfile((current) => ({ ...current, avatarUri: undefined }));
        }}
      />
    </View>
  );
};
