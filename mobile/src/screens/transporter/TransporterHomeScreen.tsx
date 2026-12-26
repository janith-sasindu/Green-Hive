import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { authenticatedFetch as fetch } from "../../api/client";
import { confirmAction, performSignOut } from "../../utils/platformAlert";
import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  Image,
  Linking,
  TouchableOpacity,
  StatusBar,
  Modal,
  Alert,
  useWindowDimensions,
  ScrollView,
  Platform,
  Switch,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { SmoothScrollView } from "../../components/common/SmoothScrollView";

// Mock Data imported from dedicated transporter data folder
import {
  MOCK_TRANSPORTER_PROFILE,
  MOCK_TRANSPORTER_STATS,
  MOCK_ACTIVE_JOB,
  MOCK_AVAILABLE_JOBS,
  EMPTY_AVAILABLE_JOB,
  MOCK_MY_OFFERS,
  MOCK_PAYMENT_SUMMARY,
  MOCK_NOTIFICATIONS,
  AvailableTransportJob,
  ActiveTransportJob,
  TransportOffer,
  TransporterProfile,
  TransporterStats,
  PaymentSummaryData,
  TransporterNotificationItem,
  TRANSPORTER_API_ENDPOINTS,
  HOME_HEADER,
  HOME_BANNER,
  HOME_STATS_LABELS,
  HOME_QUICK_ACTIONS,
  HOME_ACTIVE_JOB_SECTION,
  HOME_AVAILABLE_JOBS_SECTION,
  HOME_PAYMENT_SUMMARY_SECTION,
  HOME_NAV_TABS,
  HOME_ALERTS,
  HOME_OFFERS_MODAL,
  HOME_NOTIFICATIONS_MODAL,
  HOME_AVAILABLE_JOB_MODAL,
  HOME_ACTIVE_JOB_MODAL,
  HOME_PROFILE_MODAL,
} from "./data";
import { TransporterAvailableJobsScreen } from "./TransporterAvailableJobsScreen";
import { TransporterActiveJobScreen } from "./TransporterActiveJobScreen";
import { TransporterProfileScreen } from "./TransporterProfileScreen";
import { TransporterMyOffersScreen } from "./TransporterMyOffersScreen";
import { TransporterBankDetailsScreen } from "./TransporterBankDetailsScreen";
import { useTransporterTheme } from "../../context/TransporterThemeContext";
import { CommonActions } from "@react-navigation/native";

interface TransporterHomeScreenProps {
  navigation?: any;
}

export const TransporterHomeScreen = ({ navigation }: TransporterHomeScreenProps) => {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const { isDark, setDarkMode, toggleDarkMode, colors } = useTransporterTheme();

  // Responsive Breakpoints
  const isExtraSmall = screenWidth < 360;
  const isSmallDevice = screenWidth < 380 || screenHeight < 700;
  const isTablet = screenWidth >= 600;

  // Active bottom navigation tab
  const [activeTab, setActiveTab] = useState<"home" | "jobs" | "active" | "profile" | "offers">("home");

  // Interactive Modals
  const [showNotifications, setShowNotifications] = useState(false);
  const [showOffersModal, setShowOffersModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showBankDetailsModal, setShowBankDetailsModal] = useState(false);
  const [showJobDetailsModal, setShowJobDetailsModal] = useState(false);
  const [selectedAvailableJob, setSelectedAvailableJob] = useState<AvailableTransportJob | null>(null);

  // Dynamic state loaded from mock data
  const [profile, setProfile] = useState<TransporterProfile>(MOCK_TRANSPORTER_PROFILE);
  const avatarUri = profile.avatarUri;
  const [stats, setStats] = useState<TransporterStats>(MOCK_TRANSPORTER_STATS);
  const [activeJob, setActiveJob] = useState<ActiveTransportJob>(MOCK_ACTIVE_JOB);
  const [availableJobsList, setAvailableJobsList] = useState<AvailableTransportJob[]>(MOCK_AVAILABLE_JOBS);
  const [myOffersList, setMyOffersList] = useState<TransportOffer[]>(MOCK_MY_OFFERS);
  const [paymentSummary, setPaymentSummary] = useState<PaymentSummaryData>(MOCK_PAYMENT_SUMMARY);
  const [notificationsList, setNotificationsList] = useState<TransporterNotificationItem[]>(MOCK_NOTIFICATIONS);

  // Centralized API Endpoint from data folder
  const BACKEND_URL = TRANSPORTER_API_ENDPOINTS.home;

  const fetchDashboardData = useCallback(async () => {
    try {
      const [homeRes, offersRes, notifRes] = await Promise.allSettled([
        fetch(BACKEND_URL),
        fetch(TRANSPORTER_API_ENDPOINTS.offers),
        fetch(TRANSPORTER_API_ENDPOINTS.notifications),
      ]);

      if (homeRes.status === "fulfilled" && homeRes.value.ok) {
        const json = await homeRes.value.json();
        if (json.success && json.data) {
          if (json.data.profile) setProfile(json.data.profile);
          if (json.data.stats) setStats(json.data.stats);
          setActiveJob(json.data.activeJob ?? MOCK_ACTIVE_JOB);
          if (json.data.availableJobs) setAvailableJobsList(json.data.availableJobs);
          if (json.data.paymentSummary) setPaymentSummary(json.data.paymentSummary);
        }
      }

      if (offersRes.status === "fulfilled" && offersRes.value.ok) {
        const offersJson = await offersRes.value.json();
        if (offersJson.success && Array.isArray(offersJson.data)) {
          setMyOffersList(offersJson.data);
        }
      }

      if (notifRes.status === "fulfilled" && notifRes.value.ok) {
        const notifJson = await notifRes.value.json();
        if (notifJson.success && Array.isArray(notifJson.data)) {
          setNotificationsList(notifJson.data);
        }
      }
    } catch (error) {
      console.log("Error loading dashboard data, falling back to cached/mock data:", error);
    }
  }, [BACKEND_URL]);

  useLiveRefresh(fetchDashboardData);

  const handleConfirmPickup = () => {
    if (activeJob.status === "In Transit" || activeJob.status === "Delivered") {
      const alertData = HOME_ALERTS.pickupAlreadyConfirmed(
        activeJob.cropName,
        activeJob.weight,
        activeJob.status
      );
      Alert.alert(
        alertData.title,
        alertData.message,
        [
          { text: alertData.viewTripButton, onPress: () => navigation?.navigate?.("TransporterActiveJob") },
          { text: alertData.okButton, style: "cancel" },
        ]
      );
      return;
    }
    if (navigation?.navigate) {
      navigation.navigate("TransporterConfirmPickup", { job: activeJob });
    }
  };

  const handleConfirmDelivery = () => {
    if (showJobDetailsModal) {
      setShowJobDetailsModal(false);
    }
    if (activeJob.status === "Delivered") {
      const alertData = HOME_ALERTS.deliveryAlreadyConfirmed(activeJob.price);
      Alert.alert(
        alertData.title,
        alertData.message,
        [
          {
            text: alertData.viewDetailsButton,
            onPress: () =>
              navigation?.navigate?.("TransporterConfirmDelivery", {
                job: activeJob,
              }),
          },
          { text: alertData.okButton, style: "cancel" },
        ]
      );
      return;
    }
    if (navigation?.navigate) {
      navigation.navigate("TransporterConfirmDelivery", { job: activeJob });
    }
  };

  const handleMakeOffer = (jobId: string, cropInfo: string) => {
    const defaultJob = EMPTY_AVAILABLE_JOB;
    const targetJob = availableJobsList.find((j) => j.id === jobId) || {
      ...defaultJob,
      id: jobId,
      cropName: cropInfo.split("·")[0]?.trim() || defaultJob.cropName,
      weight: cropInfo.split("·")[1]?.trim() || defaultJob.weight,
    };

    if (navigation?.navigate) {
      navigation.navigate("TransporterSubmitOffer", { job: targetJob });
    } else {
      const confirmData = HOME_ALERTS.makeOfferConfirm(cropInfo, jobId);
      Alert.alert(
        confirmData.title,
        confirmData.message,
        [
          { text: confirmData.cancelButton, style: "cancel" },
          {
            text: confirmData.submitButton,
            onPress: () => {
              const successData = HOME_ALERTS.offerSentSuccess(jobId);
              Alert.alert(
                successData.title,
                successData.message
              );
            },
          },
        ]
      );
    }
  };

  const handleSubmitOfferFromModal = (job: AvailableTransportJob) => {
    setSelectedAvailableJob(null);
    if (navigation?.navigate) {
      navigation.navigate("TransporterSubmitOffer", { job });
    } else {
      handleMakeOffer(job.id, `${job.cropName} · ${job.weight}`);
    }
  };

  const defaultAvailableFallback = EMPTY_AVAILABLE_JOB;

  const getJobIdDisplay = (id?: string) => {
    if (!id) return `JOB ${defaultAvailableFallback.id}`;
    const trimmed = id.trim();
    if (trimmed.toUpperCase().startsWith("JOB")) return trimmed;
    return `JOB ${trimmed}`;
  };

  const getJobDate = (job?: AvailableTransportJob | null) => {
    if (!job) return defaultAvailableFallback.pickupDate || "";
    if (job.pickupDate) return job.pickupDate;
    if (job.pickupTime && job.pickupTime.includes("·")) {
      return job.pickupTime.split("·")[0].trim();
    }
    return defaultAvailableFallback.pickupDate || "";
  };

  const getJobTime = (job?: AvailableTransportJob | null) => {
    if (!job) return defaultAvailableFallback.pickupRequiredTime || "";
    if (job.pickupRequiredTime) return job.pickupRequiredTime;
    if (job.pickupTime && job.pickupTime.includes("·")) {
      return job.pickupTime.split("·")[1].trim();
    }
    return defaultAvailableFallback.pickupRequiredTime || "";
  };

  const getSpecialInstructions = (job?: AvailableTransportJob | null) => {
    return (
      job?.specialInstructions ||
      defaultAvailableFallback.specialInstructions ||
      ""
    );
  };

  const getPickupAddress = (job?: AvailableTransportJob | null) => {
    return (
      job?.pickupLocationDetail ||
      job?.pickup ||
      defaultAvailableFallback.pickup
    );
  };

  const getDeliveryAddress = (job?: AvailableTransportJob | null) => {
    return (
      job?.dropoffLocationDetail ||
      job?.dropoff ||
      defaultAvailableFallback.dropoff
    );
  };

  const handleSignOut = () => {
    confirmAction({
      title: HOME_ALERTS.signOut.title,
      message: HOME_ALERTS.signOut.message,
      confirmText: HOME_ALERTS.signOut.signOutButton,
      cancelText: HOME_ALERTS.signOut.cancelButton,
      destructive: true,
      onConfirm: () => {
        setShowProfileModal(false);
        performSignOut(navigation, "Welcome");
      },
    });
  };

  if (activeTab === "jobs") {
    return (
      <TransporterAvailableJobsScreen
        navigation={navigation}
        onSelectTab={setActiveTab}
        activeTab={activeTab}
      />
    );
  }

  if (activeTab === "active") {
    return (
      <TransporterActiveJobScreen
        navigation={navigation}
        onSelectTab={setActiveTab}
        activeTab={activeTab}
      />
    );
  }

  if (activeTab === "profile") {
    return (
      <TransporterProfileScreen
        navigation={navigation}
        onSelectTab={setActiveTab}
        activeTab={activeTab}
      />
    );
  }

  if (activeTab === "offers") {
    return (
      <TransporterMyOffersScreen
        navigation={navigation}
        onSelectTab={setActiveTab}
        activeTab="home"
        onBack={() => setActiveTab("home")}
      />
    );
  }

  return (
    <View className="flex-1 bg-[#F4F7F5] dark:bg-slate-900">
      <StatusBar barStyle={colors.statusBar} />

      {/* Top SafeArea Header */}
      <SafeAreaView edges={["top"]} className="bg-[#F4F7F5] dark:bg-slate-900">
        <View
          style={{ maxWidth: 640, width: "100%", alignSelf: "center" }}
          className={`px-4 sm:px-5 flex-row items-center justify-between ${isSmallDevice ? "pt-1 pb-2" : "pt-2 pb-2.5"
            }`}
        >
          {/* Left: App Logo & Dashboard Title */}
          <View className="flex-row items-center flex-1 pr-2">
            <View
              className="mr-2 sm:mr-2.5 items-center justify-center"
              style={{
                width: isExtraSmall ? 33 : isSmallDevice ? 38 : 43,
                height: isExtraSmall ? 28 : isSmallDevice ? 32 : 36,
              }}
            >
              <Image
                source={require("../../assets/logo-icon.png")}
                resizeMode="contain"
                style={{
                  width: isExtraSmall ? 33 : isSmallDevice ? 38 : 43,
                  height: isExtraSmall ? 28 : isSmallDevice ? 32 : 36,
                }}
              />
            </View>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              className={`font-bold text-[#111827] dark:text-white flex-1 ${isExtraSmall
                  ? "text-[16px]"
                  : isSmallDevice
                    ? "text-[18px]"
                    : "text-[20px]"
                }`}
            >
              {HOME_HEADER.title}
            </Text>
          </View>

          {/* Right: Notifications & Profile Avatar */}
          <View className="flex-row items-center space-x-2 sm:space-x-2.5 gap-2 sm:gap-2.5">
            {/* Notification Bell */}
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => setShowNotifications(true)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              className={`relative items-center justify-center rounded-full bg-white dark:bg-slate-800 border border-gray-100/90 dark:border-slate-700 shadow-xs ${isExtraSmall ? "h-8 w-8" : isSmallDevice ? "h-9 w-9" : "h-10 w-10"
                }`}
            >
              <Ionicons
                name="notifications-outline"
                size={isExtraSmall ? 16 : isSmallDevice ? 18 : 20}
                color={colors.icon}
              />
              {/* Unread Alert Dot */}
              {notificationsList.some((n) => n.isRead !== true) && (
                <View className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#EF4444] border border-white dark:border-slate-800" />
              )}
            </TouchableOpacity>

            {/* User Avatar Circle */}
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setActiveTab("profile")}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              className={`rounded-full bg-[#E68A00] items-center justify-center shadow-xs overflow-hidden ${isExtraSmall ? "h-8 w-8" : isSmallDevice ? "h-8.5 w-8.5" : "h-9 w-9"
                }`}
            >
              {avatarUri ? (
                <Image
                  source={{ uri: avatarUri }}
                  className="w-full h-full"
                  resizeMode="cover"
                />
              ) : (
                <Text
                  className={`font-bold text-white ${isExtraSmall
                      ? "text-xs"
                      : isSmallDevice
                        ? "text-sm"
                        : "text-base"
                    }`}
                >
                  {profile.avatarLetter}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>

      {/* Scrollable Dashboard Body with Smooth Scrolling Physics */}
      <SmoothScrollView
        className="flex-1"
        contentContainerStyle={{
          paddingBottom: isSmallDevice ? 32 : 44,
          flexGrow: 1,
        }}
        showsVerticalScrollIndicator={false}
        bounces={Platform.OS === "ios"}
        overScrollMode={Platform.OS === "android" ? "always" : "never"}
      >
        <View style={{ maxWidth: 640, width: "100%", alignSelf: "center" }}>
          {/* ================= 1. DRIVER PROFILE BANNER CARD ================= */}
          <View className="px-4 sm:px-5 mt-2">
            <TouchableOpacity
              activeOpacity={0.9}
              onPress={() => setActiveTab("profile")}
              className={`relative overflow-hidden rounded-[24px] sm:rounded-[26px] bg-[#E68A00] shadow-sm ${isExtraSmall ? "p-3.5" : isSmallDevice ? "p-4" : "p-5"
                }`}
              style={{
                elevation: 4,
                shadowColor: "#E68A00",
                shadowOpacity: 0.25,
                shadowRadius: 10,
                shadowOffset: { width: 0, height: 4 },
              }}
            >
              {/* Decorative Background Circles */}
              <View className="absolute -right-10 -bottom-10 h-44 w-44 rounded-full bg-white/10 pointer-events-none" />
              <View className="absolute right-16 -top-12 h-28 w-28 rounded-full bg-white/5 pointer-events-none" />

              {/* Driver Profile Row */}
              <View className="flex-row items-center">
                {/* Avatar Square */}
                <View
                  className={`items-center justify-center rounded-2xl bg-white/25 shadow-xs overflow-hidden ${isExtraSmall
                      ? "h-11 w-11"
                      : isSmallDevice
                        ? "h-12 w-12"
                        : "h-14 w-14"
                    }`}
                >
                  {avatarUri ? (
                    <Image
                      source={{ uri: avatarUri }}
                      className="w-full h-full"
                      resizeMode="cover"
                    />
                  ) : (
                    <Text
                      className={`font-black text-white ${isExtraSmall
                          ? "text-lg"
                          : isSmallDevice
                            ? "text-xl"
                            : "text-2xl"
                        }`}
                    >
                      {profile.avatarLetter}
                    </Text>
                  )}
                </View>

                {/* Driver Info */}
                <View className="ml-3 flex-1 pr-1">
                  <Text className="text-[11.5px] sm:text-[12px] font-medium text-[#FEF3C7]">
                    {profile.greeting}
                  </Text>
                  <Text
                    className={`font-extrabold text-white leading-tight mt-0.5 ${isExtraSmall
                        ? "text-[16px]"
                        : isSmallDevice
                          ? "text-[18px]"
                          : "text-[21px]"
                      }`}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                  >
                    {profile.name}
                  </Text>
                  <Text
                    className="text-[11.5px] sm:text-[12px] font-medium text-[#FEF3C7] mt-0.5"
                    numberOfLines={1}
                  >
                    {profile.baseLocation ? `${profile.vehicleType} · ${profile.baseLocation}` : profile.vehicleType}
                  </Text>
                  {profile.isVerified && (
                    <View className="flex-row items-center mt-0.5">
                      <Ionicons name="checkmark-circle-outline" size={13} color="#FEF3C7" />
                      <Text className="ml-1 text-[11px] sm:text-[11.5px] font-medium text-[#FEF3C7]">
                        {HOME_BANNER.verifiedDriver}
                      </Text>
                    </View>
                  )}
                </View>
              </View>

              {/* Centered Rating Pill */}
              <View
                className={`flex-row items-center justify-center self-center rounded-full bg-white/20 ${isExtraSmall
                    ? "mt-2.5 px-2.5 py-0.5"
                    : isSmallDevice
                      ? "mt-3 px-3 py-1"
                      : "mt-4 px-4 py-1.5"
                  }`}
              >
                <Text className="text-xs sm:text-sm">⭐</Text>
                <Text className="ml-1 text-[11.5px] sm:text-[12.5px] font-extrabold text-white">
                  {profile.rating.toFixed(1)}
                </Text>
                <Text
                  className="ml-1 text-[11px] sm:text-[11.5px] font-medium text-white/90"
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {HOME_BANNER.completedJobsSubtitle(profile.completedJobs)}
                </Text>
              </View>
            </TouchableOpacity>
          </View>

          {/* ================= 2. STATS GRID (2x2) ================= */}
          <View className="px-4 sm:px-5 mt-3">
            {/* Row 1 */}
            <View className="flex-row gap-2 sm:gap-2.5">
              {/* Open Jobs */}
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => setActiveTab("jobs")}
                className={`flex-1 rounded-2xl bg-white dark:bg-slate-800 border border-gray-100/90 dark:border-slate-700 shadow-2xs flex-row items-center justify-between ${isExtraSmall ? "p-2.5" : isSmallDevice ? "p-3" : "p-3.5"
                  }`}
              >
                <View className="flex-1 pr-1">
                  <Text className="text-[11px] sm:text-[11.5px] font-semibold text-[#6B7280] dark:text-slate-400">
                    {HOME_STATS_LABELS.openJobs}
                  </Text>
                  <Text
                    className={`font-black text-[#111827] dark:text-white mt-0.5 ${isExtraSmall
                        ? "text-[18px]"
                        : isSmallDevice
                          ? "text-[20px]"
                          : "text-[24px]"
                      }`}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.7}
                  >
                    {stats.openJobsCount}
                  </Text>
                </View>
                <View
                  className={`items-center justify-center rounded-xl bg-[#FFFBEB] dark:bg-amber-500/20 ${isExtraSmall
                      ? "h-8 w-8"
                      : isSmallDevice
                        ? "h-9 w-9"
                        : "h-11 w-11"
                    }`}
                >
                  <Ionicons
                    name="location-outline"
                    size={isExtraSmall ? 16 : isSmallDevice ? 18 : 20}
                    color="#D97706"
                  />
                </View>
              </TouchableOpacity>

              {/* My Offers */}
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => {
                  if (navigation?.navigate) {
                    navigation.navigate("TransporterMyOffers");
                  } else {
                    setActiveTab("offers");
                  }
                }}
                className={`flex-1 rounded-2xl bg-white dark:bg-slate-800 border border-gray-100/90 dark:border-slate-700 shadow-2xs flex-row items-center justify-between ${isExtraSmall ? "p-2.5" : isSmallDevice ? "p-3" : "p-3.5"
                  }`}
              >
                <View className="flex-1 pr-1">
                  <Text className="text-[11px] sm:text-[11.5px] font-semibold text-[#6B7280] dark:text-slate-400">
                    {HOME_STATS_LABELS.myOffers}
                  </Text>
                  <Text
                    className={`font-black text-[#111827] dark:text-white mt-0.5 ${isExtraSmall
                        ? "text-[18px]"
                        : isSmallDevice
                          ? "text-[20px]"
                          : "text-[24px]"
                      }`}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.7}
                  >
                    {stats.myOffersCount}
                  </Text>
                </View>
                <View
                  className={`items-center justify-center rounded-xl bg-[#EFF6FF] dark:bg-blue-500/20 ${isExtraSmall
                      ? "h-8 w-8"
                      : isSmallDevice
                        ? "h-9 w-9"
                        : "h-11 w-11"
                    }`}
                >
                  <Ionicons
                    name="time-outline"
                    size={isExtraSmall ? 16 : isSmallDevice ? 18 : 20}
                    color="#2563EB"
                  />
                </View>
              </TouchableOpacity>
            </View>

            {/* Row 2 */}
            <View className="flex-row gap-2 sm:gap-2.5 mt-2 sm:mt-2.5">
              {/* Active Jobs */}
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => setActiveTab("active")}
                className={`flex-1 rounded-2xl bg-white dark:bg-slate-800 border border-gray-100/90 dark:border-slate-700 shadow-2xs flex-row items-center justify-between ${isExtraSmall ? "p-2.5" : isSmallDevice ? "p-3" : "p-3.5"
                  }`}
              >
                <View className="flex-1 pr-1">
                  <Text className="text-[11px] sm:text-[11.5px] font-semibold text-[#6B7280] dark:text-slate-400">
                    {HOME_STATS_LABELS.activeJobs}
                  </Text>
                  <Text
                    className={`font-black text-[#111827] dark:text-white mt-0.5 ${isExtraSmall
                        ? "text-[18px]"
                        : isSmallDevice
                          ? "text-[20px]"
                          : "text-[24px]"
                      }`}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.7}
                  >
                    {stats.activeJobsCount}
                  </Text>
                </View>
                <View
                  className={`items-center justify-center rounded-xl bg-[#ECFDF5] dark:bg-emerald-500/20 ${isExtraSmall
                      ? "h-8 w-8"
                      : isSmallDevice
                        ? "h-9 w-9"
                        : "h-11 w-11"
                    }`}
                >
                  <Ionicons
                    name="bus-outline"
                    size={isExtraSmall ? 16 : isSmallDevice ? 18 : 20}
                    color="#059669"
                  />
                </View>
              </TouchableOpacity>

              {/* This Month */}
              <View
                className={`flex-1 rounded-2xl bg-white dark:bg-slate-800 border border-gray-100/90 dark:border-slate-700 shadow-2xs flex-row items-center justify-between ${isExtraSmall ? "p-2.5" : isSmallDevice ? "p-3" : "p-3.5"
                  }`}
              >
                <View className="flex-1 pr-1">
                  <Text className="text-[11px] sm:text-[11.5px] font-semibold text-[#6B7280] dark:text-slate-400">
                    {HOME_STATS_LABELS.thisMonth}
                  </Text>
                  <Text
                    className={`font-black text-[#111827] dark:text-white mt-0.5 ${isExtraSmall
                        ? "text-[15.5px]"
                        : isSmallDevice
                          ? "text-[17px]"
                          : "text-[21px]"
                      }`}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.71}
                  >
                    {stats.thisMonthEarnings}
                  </Text>
                </View>
                <View
                  className={`items-center justify-center rounded-xl bg-[#FAF5FF] dark:bg-purple-500/20 ${isExtraSmall
                      ? "h-8 w-8"
                      : isSmallDevice
                        ? "h-9 w-9"
                        : "h-11 w-11"
                    }`}
                >
                  <Ionicons
                    name="trending-up"
                    size={isExtraSmall ? 16 : isSmallDevice ? 18 : 20}
                    color="#9333EA"
                  />
                </View>
              </View>
            </View>
          </View>

          {/* ================= 3. QUICK ACTIONS GRID (2x2) ================= */}
          <View className="px-4 sm:px-5 mt-3 sm:mt-3.5">
            {/* Action Row 1 */}
            <View className="flex-row gap-2 sm:gap-2.5">
              {/* Available Jobs */}
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => setActiveTab("jobs")}
                className={`flex-1 items-center justify-center rounded-2xl bg-[#E68A00] shadow-sm px-2 ${isExtraSmall
                    ? "h-[68px]"
                    : isSmallDevice
                      ? "h-[74px]"
                      : "h-[88px]"
                  }`}
                style={{
                  elevation: 3,
                  shadowColor: "#E68A00",
                  shadowOpacity: 0.2,
                  shadowRadius: 6,
                  shadowOffset: { width: 0, height: 2 },
                }}
              >
                <Text className={isSmallDevice ? "text-lg mb-0" : "text-2xl mb-0.5"}>🗺️</Text>
                <Text
                  className={`font-bold text-white ${isExtraSmall
                      ? "text-[11px]"
                      : isSmallDevice
                        ? "text-[11.5px]"
                        : "text-[13px]"
                    }`}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {HOME_QUICK_ACTIONS.availableJobs}
                </Text>
              </TouchableOpacity>

              {/* Active Jobs */}
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => setActiveTab("active")}
                className={`flex-1 items-center justify-center rounded-2xl bg-white dark:bg-slate-800 border border-gray-100/80 dark:border-slate-700 shadow-2xs px-2 ${isExtraSmall
                    ? "h-[68px]"
                    : isSmallDevice
                      ? "h-[74px]"
                      : "h-[88px]"
                  }`}
              >
                <Text className={isSmallDevice ? "text-lg mb-0" : "text-2xl mb-0.5"}>🚚</Text>
                <Text
                  className={`font-bold text-[#1F2937] dark:text-white ${isExtraSmall
                      ? "text-[11px]"
                      : isSmallDevice
                        ? "text-[11.5px]"
                        : "text-[13px]"
                    }`}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {HOME_QUICK_ACTIONS.activeJobs}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Action Row 2 */}
            <View className="flex-row gap-2 sm:gap-2.5 mt-2 sm:mt-2.5">
              {/* My Offers */}
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => {
                  if (navigation?.navigate) {
                    navigation.navigate("TransporterMyOffers");
                  } else {
                    setActiveTab("offers");
                  }
                }}
                className={`flex-1 items-center justify-center rounded-2xl bg-white dark:bg-slate-800 border border-gray-100/80 dark:border-slate-700 shadow-2xs px-2 ${isExtraSmall
                    ? "h-[68px]"
                    : isSmallDevice
                      ? "h-[74px]"
                      : "h-[88px]"
                  }`}
              >
                <Text className={isSmallDevice ? "text-lg mb-0" : "text-2xl mb-0.5"}>📋</Text>
                <Text
                  className={`font-bold text-[#1F2937] dark:text-white ${isExtraSmall
                      ? "text-[11px]"
                      : isSmallDevice
                        ? "text-[11.5px]"
                        : "text-[13px]"
                    }`}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {HOME_QUICK_ACTIONS.myOffers}
                </Text>
              </TouchableOpacity>

              {/* Profile */}
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => setActiveTab("profile")}
                className={`flex-1 items-center justify-center rounded-2xl bg-white dark:bg-slate-800 border border-gray-100/80 dark:border-slate-700 shadow-2xs px-2 ${isExtraSmall
                    ? "h-[68px]"
                    : isSmallDevice
                      ? "h-[74px]"
                      : "h-[88px]"
                  }`}
              >
                <Text className={isSmallDevice ? "text-lg mb-0" : "text-2xl mb-0.5"}>👤</Text>
                <Text
                  className={`font-bold text-[#1F2937] dark:text-white ${isExtraSmall
                      ? "text-[11px]"
                      : isSmallDevice
                        ? "text-[11.5px]"
                        : "text-[13px]"
                    }`}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {HOME_QUICK_ACTIONS.profile}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Action Row 3: Bank Details */}
            <View className="mt-2 sm:mt-2.5">
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => {
                  if (navigation?.navigate) {
                    navigation.navigate("TransporterBankDetails");
                  } else {
                    setShowBankDetailsModal(true);
                  }
                }}
                className={`w-full items-center justify-center rounded-2xl bg-white dark:bg-slate-800 border border-gray-100/80 dark:border-slate-700 shadow-2xs px-3 ${isExtraSmall
                    ? "h-[68px]"
                    : isSmallDevice
                      ? "h-[74px]"
                      : "h-[88px]"
                  }`}
              >
                <Text className={isSmallDevice ? "text-lg mb-0" : "text-2xl mb-0.5"}>🏦</Text>
                <Text
                  className={`font-bold text-[#1F2937] dark:text-white ${isExtraSmall
                      ? "text-[11px]"
                      : isSmallDevice
                        ? "text-[11.5px]"
                        : "text-[13px]"
                    }`}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {HOME_QUICK_ACTIONS.bankDetails}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {activeJob.id ? (

          <View className="mt-4 px-4 sm:px-5">
            <View className="flex-row items-center justify-between mb-2 sm:mb-2.5">
              <Text className="text-[11.5px] sm:text-[12px] font-bold uppercase tracking-wider text-[#6B7280] dark:text-slate-400">
                {HOME_ACTIVE_JOB_SECTION.sectionTitle}
              </Text>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => setActiveTab("active")}
              >
                <Text className="text-xs font-bold text-[#E68A00]">
                  {HOME_ACTIVE_JOB_SECTION.viewLiveTrip}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Active Job Card */}
            <View
              className={`rounded-2xl bg-white dark:bg-slate-800 border border-gray-100/90 dark:border-slate-700 shadow-2xs ${isExtraSmall ? "p-3" : "p-3.5 sm:p-4"
                }`}
            >
              {/* Top row: Status pill & Ref code */}
              <View className="flex-row items-center justify-between">
                <View className="flex-row items-center rounded-full bg-[#FEF3C7] dark:bg-amber-500/20 px-2.5 py-1">
                  <View className="h-2 w-2 rounded-full bg-[#D97706] mr-1.5" />
                  <Text className="text-[11px] font-bold text-[#B45309] dark:text-amber-300">
                    {activeJob.status}
                  </Text>
                </View>
                <Text className="text-[11px] sm:text-[12px] font-semibold text-[#9CA3AF] dark:text-slate-400">
                  {activeJob.id}
                </Text>
              </View>

              {/* Title: Fresh Cabbage · 100 kg */}
              <Text
                className={`font-extrabold text-[#111827] dark:text-white mt-2 ${isExtraSmall
                    ? "text-[14px]"
                    : isSmallDevice
                      ? "text-[15px]"
                      : "text-[17px]"
                  }`}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.85}
              >
                {activeJob.cropName} · {activeJob.weight}
              </Text>

              {/* Route Waypoints */}
              <View className="mt-2.5 space-y-1.5 gap-1.5">
                {/* Pickup */}
                <View className="flex-row items-center">
                  <View className="h-2 w-2 rounded-full bg-[#16A34A] mr-2" />
                  <Text
                    className={`font-medium text-[#4B5563] dark:text-slate-300 flex-1 ${isSmallDevice ? "text-[11.5px]" : "text-[12.5px]"
                      }`}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                  >
                    {activeJob.pickup}
                  </Text>
                </View>
                {/* Dropoff */}
                <View className="flex-row items-center">
                  <View className="h-2 w-2 rounded-full bg-[#EF4444] mr-2" />
                  <Text
                    className={`font-medium text-[#4B5563] dark:text-slate-300 flex-1 ${isSmallDevice ? "text-[11.5px]" : "text-[12.5px]"
                      }`}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                  >
                    {activeJob.dropoff}
                  </Text>
                </View>
                {activeJob.sellerPhone ? (
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => void Linking.openURL(`tel:${activeJob.sellerPhone!.replace(/\s+/g, "")}`)}
                    className="flex-row items-center self-start rounded-xl bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1 mt-0.5"
                  >
                    <Ionicons name="call-outline" size={13} color="#2563EB" />
                    <Text className="ml-1.5 text-xs font-semibold text-[#1D4ED8] dark:text-blue-300">
                      Seller: {activeJob.sellerName ? `${activeJob.sellerName} · ` : ""}
                      {activeJob.sellerPhone}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              {/* Action Buttons Row */}
              <View className="mt-3.5 flex-row gap-2 sm:gap-2.5">
                {/* Confirm Pickup Button */}
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={handleConfirmPickup}
                  className={`flex-1 items-center justify-center rounded-xl bg-[#059669] shadow-xs px-2 ${isExtraSmall ? "h-9" : isSmallDevice ? "h-10" : "h-11"
                    }`}
                >
                  <Text
                    className={`font-bold text-white ${isExtraSmall
                        ? "text-[11px]"
                        : isSmallDevice
                          ? "text-[12px]"
                          : "text-[13px]"
                      }`}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                  >
                    {HOME_ACTIVE_JOB_SECTION.confirmPickupButton}
                  </Text>
                </TouchableOpacity>

                {/* Confirm Delivery Button */}
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={handleConfirmDelivery}
                  className={`flex-1 items-center justify-center rounded-xl bg-[#FF8C00] shadow-xs px-2 ${isExtraSmall ? "h-9" : isSmallDevice ? "h-10" : "h-11"
                    }`}
                >
                  <Text
                    className={`font-bold text-white ${isExtraSmall
                        ? "text-[11px]"
                        : isSmallDevice
                          ? "text-[12px]"
                          : "text-[13px]"
                      }`}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                  >
                    {HOME_ACTIVE_JOB_SECTION.confirmDeliveryButton}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>

          ) : <Text className="mx-4 mt-4 text-gray-500">No active transport job.</Text>}

          <TouchableOpacity className="mx-4 mt-4 rounded-xl bg-green-800 p-3" onPress={() => navigation?.navigate("TransporterMarketplace")}>
            <Text className="text-center font-bold text-white">Browse farm listings</Text>
          </TouchableOpacity>

          {/* ================= 5. AVAILABLE JOBS SECTION ================= */}
          <View className="mt-4 sm:mt-5 px-4 sm:px-5">
            {/* Section Header */}
            <View className="flex-row items-center justify-between mb-2.5">
              <Text className="text-[11.5px] sm:text-[12px] font-bold uppercase tracking-wider text-[#6B7280] dark:text-slate-400">
                {HOME_AVAILABLE_JOBS_SECTION.sectionTitle}
              </Text>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => setActiveTab("jobs")}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text className="text-[12px] sm:text-[12.5px] font-bold text-[#E68A00]">
                  {HOME_AVAILABLE_JOBS_SECTION.viewAll}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Render Available Jobs from Mock Data */}
            {availableJobsList.slice(0, 2).map((job) => (
              <TouchableOpacity
                key={job.id}
                activeOpacity={0.88}
                onPress={() => setSelectedAvailableJob(job)}
                className={`mb-3 rounded-2xl bg-white dark:bg-slate-800 border border-gray-100/90 dark:border-slate-700 shadow-2xs ${isExtraSmall ? "p-3" : "p-3.5 sm:p-4"
                  }`}
              >
                <View className="flex-row items-center justify-between">
                  <Text className="text-[11px] sm:text-[12px] font-semibold text-[#9CA3AF] dark:text-slate-400">
                    {job.id}
                  </Text>
                  <View className="rounded-full bg-[#FEF3C7] dark:bg-amber-500/20 px-2.5 py-0.5">
                    <Text className="text-[11px] font-bold text-[#B45309] dark:text-amber-300">
                      {job.status}
                    </Text>
                  </View>
                </View>

                <Text
                  className={`font-extrabold text-[#111827] dark:text-white mt-1.5 ${isExtraSmall
                      ? "text-[14px]"
                      : isSmallDevice
                        ? "text-[15px]"
                        : "text-[16px]"
                    }`}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                >
                  {job.cropName} · {job.weight}
                </Text>

                <View className="mt-2 space-y-1.5 gap-1.5">
                  <View className="flex-row items-center">
                    <View className="h-2 w-2 rounded-full bg-[#16A34A] mr-2" />
                    <Text
                      className={`font-medium text-[#4B5563] dark:text-slate-300 flex-1 ${isSmallDevice ? "text-[11.5px]" : "text-[12.5px]"
                        }`}
                      numberOfLines={1}
                      ellipsizeMode="tail"
                    >
                      {job.pickup}
                    </Text>
                  </View>
                  <View className="flex-row items-center">
                    <View className="h-2 w-2 rounded-full bg-[#EF4444] mr-2" />
                    <Text
                      className={`font-medium text-[#4B5563] dark:text-slate-300 flex-1 ${isSmallDevice ? "text-[11.5px]" : "text-[12.5px]"
                        }`}
                      numberOfLines={1}
                      ellipsizeMode="tail"
                    >
                      {job.dropoff}
                    </Text>
                  </View>
                </View>

                <View className="mt-3 flex-row items-center justify-between pt-2 border-t border-gray-100 dark:border-slate-700">
                  <View className="flex-row items-center flex-1 pr-2">
                    <Ionicons name="time-outline" size={14} color={colors.iconMuted} />
                    <Text
                      className={`ml-1 font-medium text-[#6B7280] dark:text-slate-400 ${isSmallDevice ? "text-[11px]" : "text-[11.5px]"
                        }`}
                      numberOfLines={1}
                    >
                      {job.pickupTime}
                    </Text>
                  </View>
                  <View className="flex-row items-center gap-2">
                    <TouchableOpacity
                      activeOpacity={0.7}
                      onPress={() => setSelectedAvailableJob(job)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Text
                        className={`font-bold text-[#D97706] dark:text-amber-400 ${isSmallDevice ? "text-[11.5px]" : "text-[12.5px]"
                          }`}
                      >
                        {HOME_AVAILABLE_JOBS_SECTION.viewDetails}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      activeOpacity={0.7}
                      onPress={() => handleMakeOffer(job.id, `${job.cropName} · ${job.weight}`)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Text
                        className={`font-bold text-[#E68A00] ml-2 ${isSmallDevice ? "text-[11.5px]" : "text-[12.5px]"
                          }`}
                      >
                        {HOME_AVAILABLE_JOBS_SECTION.submitOffer}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </TouchableOpacity>
            ))}
          </View>

          {/* ================= 6. PAYMENT SUMMARY CARD ================= */}
          <View className="mt-2 mb-4 px-4 sm:px-5">
            <View
              className={`rounded-2xl bg-[#F0FDF4] dark:bg-emerald-950/40 border border-[#A7F3D0] dark:border-emerald-800/40 ${isExtraSmall ? "p-3" : "p-3.5 sm:p-4"
                }`}
            >
              <Text className="text-[12.5px] sm:text-[13px] font-bold text-[#14532D] dark:text-emerald-300 mb-2 sm:mb-2.5">
                {HOME_PAYMENT_SUMMARY_SECTION.sectionTitle}
              </Text>

              <View className="flex-row items-center justify-between">
                {/* Pending Release */}
                <View className="flex-1 pr-2">
                  <Text className="text-[11px] sm:text-[11.5px] font-semibold text-[#059669] dark:text-emerald-400">
                    {HOME_PAYMENT_SUMMARY_SECTION.pendingRelease}
                  </Text>
                  <Text
                    className={`font-black text-[#065F46] dark:text-emerald-200 mt-0.5 ${isExtraSmall
                        ? "text-[17px]"
                        : isSmallDevice
                          ? "text-[19px]"
                          : "text-[22px]"
                      }`}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {paymentSummary.pendingRelease}
                  </Text>
                </View>

                {/* Vertical Divider */}
                <View className="h-9 w-[1px] bg-[#A7F3D0] dark:bg-emerald-800/40" />

                {/* This Month */}
                <View className="flex-1 pl-3">
                  <Text className="text-[11px] sm:text-[11.5px] font-semibold text-[#059669] dark:text-emerald-400">
                    {HOME_PAYMENT_SUMMARY_SECTION.thisMonth}
                  </Text>
                  <Text
                    className={`font-black text-[#065F46] dark:text-emerald-200 mt-0.5 ${isExtraSmall
                        ? "text-[17px]"
                        : isSmallDevice
                          ? "text-[19px]"
                          : "text-[22px]"
                      }`}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {paymentSummary.thisMonth}
                  </Text>
                </View>
              </View>
            </View>
          </View>
        </View>
      </SmoothScrollView>

      {/* ================= 7. BOTTOM TAB BAR ================= */}
      <SafeAreaView
        edges={["bottom"]}
        className="bg-white dark:bg-slate-800 border-t border-gray-200/80 dark:border-slate-700"
      >
        <View
          style={{ maxWidth: 640, width: "100%", alignSelf: "center" }}
          className={`flex-row items-center justify-around ${isSmallDevice ? "pt-1.5 pb-0.5" : "pt-2 pb-1"
            }`}
        >
          {/* Home Tab */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => setActiveTab("home")}
            className="items-center px-2.5 sm:px-4 min-w-[50px] sm:min-w-[54px]"
          >
            <Ionicons
              name={activeTab === "home" ? "home" : "home-outline"}
              size={isSmallDevice ? 20 : 22}
              color={activeTab === "home" ? "#E68A00" : colors.iconMuted}
            />
            <Text
              className={`mt-0.5 ${isSmallDevice ? "text-[11px]" : "text-[11px]"
                } ${activeTab === "home"
                  ? "font-bold text-[#E68A00]"
                  : "font-medium text-[#9CA3AF] dark:text-slate-400"
                }`}
            >
              {HOME_NAV_TABS.home}
            </Text>
            {activeTab === "home" && (
              <View
                className={`rounded-full bg-[#E68A00] mt-1 ${isSmallDevice ? "h-[2px] w-5" : "h-[2px] w-6"
                  }`}
              />
            )}
          </TouchableOpacity>

          {/* Jobs Tab */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => {
              setActiveTab("jobs");
            }}
            className="items-center px-2.5 sm:px-4 min-w-[50px] sm:min-w-[54px]"
          >
            <Ionicons
              name="location-outline"
              size={isSmallDevice ? 20 : 22}
              color={colors.iconMuted}
            />
            <Text
              className={`mt-0.5 ${isSmallDevice ? "text-[11px]" : "text-[11px]"
                } font-medium text-[#9CA3AF] dark:text-slate-400`}
            >
              {HOME_NAV_TABS.jobs}
            </Text>
          </TouchableOpacity>

          {/* Active Tab */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => {
              setActiveTab("active");
            }}
            className="items-center px-2.5 sm:px-4 min-w-[50px] sm:min-w-[54px]"
          >
            <Ionicons
              name="bus-outline"
              size={isSmallDevice ? 20 : 22}
              color={colors.iconMuted}
            />
            <Text
              className={`mt-0.5 ${isSmallDevice ? "text-[11px]" : "text-[11px]"
                } font-medium text-[#9CA3AF] dark:text-slate-400`}
            >
              {HOME_NAV_TABS.active}
            </Text>
          </TouchableOpacity>

          {/* Profile Tab */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => {
              setActiveTab("profile");
            }}
            className="items-center px-2.5 sm:px-4 min-w-[50px] sm:min-w-[54px]"
          >
            <Ionicons
              name="person-outline"
              size={isSmallDevice ? 20 : 22}
              color={colors.iconMuted}
            />
            <Text
              className={`mt-0.5 ${isSmallDevice ? "text-[11px]" : "text-[11px]"
                } font-medium text-[#9CA3AF] dark:text-slate-400`}
            >
              {HOME_NAV_TABS.profile}
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>

      {/* ================= MODAL: MY OFFERS ================= */}
      <Modal
        visible={showOffersModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowOffersModal(false)}
      >
        <SafeAreaView edges={["top", "bottom"]} className="flex-1 bg-[#F9FAFB] dark:bg-slate-900">
          <View
            style={{ maxWidth: 640, width: "100%", alignSelf: "center" }}
            className="px-4 sm:px-5 py-3 sm:py-3.5 flex-row items-center justify-between border-b border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <View className="flex-1 pr-2">
              <Text className="text-base sm:text-lg font-bold text-gray-900 dark:text-white" numberOfLines={1}>
                {HOME_OFFERS_MODAL.headerTitle}
              </Text>
              <Text className="text-xs text-gray-500 dark:text-slate-400">
                {HOME_OFFERS_MODAL.subtitle(myOffersList.length)}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setShowOffersModal(false)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              className="p-1 rounded-full bg-gray-100 dark:bg-slate-700"
            >
              <Ionicons name="close" size={22} color={colors.icon} />
            </TouchableOpacity>
          </View>

          <SmoothScrollView
            className="flex-1 p-3.5 sm:p-4"
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled={true}
            contentContainerStyle={{
              paddingBottom: 40,
              flexGrow: 1,
            }}
          >
            <View style={{ maxWidth: 640, width: "100%", alignSelf: "center" }}>
              {myOffersList.map((offer) => (
                <View
                  key={offer.id}
                  className="mb-3 rounded-2xl bg-white dark:bg-slate-800 p-3.5 sm:p-4 border border-gray-200/80 dark:border-slate-700 shadow-2xs"
                >
                  <View className="flex-row justify-between items-center">
                    <Text className="text-xs font-semibold text-gray-500 dark:text-slate-400">
                      {offer.id}
                    </Text>
                    <View className="rounded-md bg-amber-50 dark:bg-amber-500/20 px-2 py-0.5">
                      <Text className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                        {offer.status}
                      </Text>
                    </View>
                  </View>

                  <Text className="text-sm sm:text-base font-bold text-gray-900 dark:text-white mt-2">
                    {offer.cropName} · {offer.weight}
                  </Text>
                  <Text className="text-xs text-gray-600 dark:text-slate-300 mt-1" numberOfLines={2}>
                    {offer.route}
                  </Text>

                  <View className="mt-3 flex-row justify-between items-center pt-2.5 border-t border-gray-100 dark:border-slate-700">
                    <Text className="text-xs text-gray-500 dark:text-slate-400">{HOME_OFFERS_MODAL.yourQuoteLabel}</Text>
                    <Text className="text-sm font-extrabold text-[#16A34A] dark:text-emerald-400">
                      {offer.quotePrice}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </SmoothScrollView>
        </SafeAreaView>
      </Modal>

      {/* ================= MODAL: NOTIFICATIONS ================= */}
      <Modal
        visible={showNotifications}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setShowNotifications(false)}
      >
        <View className="flex-1 bg-black/40 justify-center px-4">
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => setShowNotifications(false)}
            className="absolute inset-0"
          />
          <View
            className={`bg-white dark:bg-slate-800 rounded-3xl shadow-lg border border-gray-100 dark:border-slate-700 ${isSmallDevice ? "p-4" : "p-5"
              }`}
            style={{ maxWidth: 480, width: "100%", alignSelf: "center", maxHeight: "85%" }}
          >
            <View className="flex-row justify-between items-center pb-3 border-b border-gray-100 dark:border-slate-700">
              <Text className="text-base font-bold text-gray-900 dark:text-white">
                {HOME_NOTIFICATIONS_MODAL.headerTitle}
              </Text>
              <TouchableOpacity
                onPress={() => setShowNotifications(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={20} color={colors.icon} />
              </TouchableOpacity>
            </View>

            <SmoothScrollView
              showsVerticalScrollIndicator={false}
              style={{ maxHeight: screenHeight * 0.42 }}
              contentContainerStyle={{ paddingVertical: 8 }}
              nestedScrollEnabled={true}
            >
              <View className="space-y-2.5 sm:space-y-3 gap-2.5 sm:gap-3">
                {notificationsList.map((notif) => (
                  <View
                    key={notif.id}
                    className={`p-3 rounded-xl ${notif.type === "pickup"
                        ? "bg-green-50 dark:bg-green-950/40"
                        : notif.type === "request"
                          ? "bg-amber-50 dark:bg-amber-950/40"
                          : "bg-blue-50 dark:bg-blue-950/40"
                      }`}
                  >
                    <Text
                      className={`text-xs font-bold ${notif.type === "pickup"
                          ? "text-green-800 dark:text-green-300"
                          : notif.type === "request"
                            ? "text-amber-800 dark:text-amber-300"
                            : "text-blue-800 dark:text-blue-300"
                        }`}
                    >
                      {notif.title}
                    </Text>
                    <Text
                      className={`text-[12px] mt-0.5 leading-snug ${notif.type === "pickup"
                          ? "text-green-700 dark:text-green-400"
                          : notif.type === "request"
                            ? "text-amber-700 dark:text-amber-400"
                            : "text-blue-700 dark:text-blue-400"
                        }`}
                    >
                      {notif.message}
                    </Text>
                  </View>
                ))}
              </View>
            </SmoothScrollView>

            {/* See More Button */}
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => {
                setShowNotifications(false);
                if (navigation?.navigate) {
                  navigation.navigate("TransporterNotifications");
                }
              }}
              className="mt-2.5 py-2.5 rounded-xl border border-amber-200 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-500/20 items-center justify-center flex-row"
            >
              <Text className="text-xs font-bold text-[#D97706] dark:text-amber-400">{HOME_NOTIFICATIONS_MODAL.seeMoreButton}</Text>
              <Ionicons
                name="chevron-forward"
                size={14}
                color={isDark ? "#FBBF24" : "#D97706"}
                style={{ marginLeft: 4 }}
              />
            </TouchableOpacity>

            {/* Dismiss Button */}
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setShowNotifications(false)}
              className="mt-2 py-3 rounded-xl bg-[#E68A00] items-center justify-center shadow-xs"
            >
              <Text className="text-xs font-bold text-white">{HOME_NOTIFICATIONS_MODAL.dismissButton}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ================= MODAL: AVAILABLE JOB DETAILS POPUP ================= */}
      <Modal
        visible={!!selectedAvailableJob}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setSelectedAvailableJob(null)}
      >
        <View className="flex-1 bg-black/45 justify-center items-center px-4 sm:px-5">
          {/* Backdrop Dismiss Area */}
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => setSelectedAvailableJob(null)}
            className="absolute inset-0"
          />

          {selectedAvailableJob && (
            <View
              style={{
                maxWidth: 440,
                width: "100%",
                maxHeight: isSmallDevice ? "95%" : "90%",
              }}
            >
              <SmoothScrollView
                showsVerticalScrollIndicator={false}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingVertical: 10 }}
                bounces={false}
              >
                <TouchableOpacity activeOpacity={1}>
                  {/* Main Details Card */}
                  <View
                    className={`bg-white dark:bg-slate-800 rounded-3xl border border-gray-100 dark:border-slate-700 shadow-xl ${isExtraSmall ? "p-3.5" : isSmallDevice ? "p-4 sm:p-5" : "p-5 sm:p-6"
                      }`}
                    style={{
                      elevation: 8,
                      shadowColor: "#000",
                      shadowOpacity: 0.1,
                      shadowRadius: 18,
                      shadowOffset: { width: 0, height: 6 },
                    }}
                  >
                    {/* Header Row: JOB #GH-T1025 & Open badge */}
                    <View className="flex-row items-center justify-between">
                      <Text
                        className="text-xs sm:text-[13px] font-bold text-gray-400 dark:text-slate-400 tracking-wider flex-1 pr-2"
                        numberOfLines={1}
                      >
                        {getJobIdDisplay(selectedAvailableJob.id)}
                      </Text>
                      <View className="flex-row items-center bg-[#FEF3C7] dark:bg-amber-500/20 px-2.5 py-1 rounded-full shrink-0">
                        <View className="h-2 w-2 rounded-full bg-[#E68A00] mr-1.5" />
                        <Text className="text-[11px] sm:text-xs font-bold text-[#B45309] dark:text-amber-300">
                          {selectedAvailableJob.status || "Open"}
                        </Text>
                      </View>
                    </View>

                    {/* Title & Weight */}
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                      className={`font-black text-[#0F172A] dark:text-white tracking-tight mt-2 sm:mt-2.5 ${isExtraSmall
                          ? "text-[18px]"
                          : isSmallDevice
                            ? "text-[20px]"
                            : "text-[24px]"
                        }`}
                    >
                      {selectedAvailableJob.cropName}
                    </Text>
                    <Text className="text-xs sm:text-sm font-medium text-gray-500 dark:text-slate-400 mt-0.5">
                      {selectedAvailableJob.weight}
                    </Text>

                    {/* ROUTE Section */}
                    <Text className="text-[11px] sm:text-xs font-bold text-gray-400 dark:text-slate-400 uppercase tracking-wider mt-4 sm:mt-5 mb-2 sm:mb-2.5">
                      {HOME_AVAILABLE_JOB_MODAL.routeTitle}
                    </Text>

                    {/* Pickup Card */}
                    <View className="rounded-2xl bg-[#F0FDF4] dark:bg-emerald-950/40 p-3 sm:p-4">
                      <View className="flex-row items-center">
                        <View className="h-2.5 w-2.5 rounded-full bg-[#16A34A] mr-2" />
                        <Text className="text-xs sm:text-[13px] font-bold text-[#16A34A] dark:text-emerald-400">
                          {HOME_AVAILABLE_JOB_MODAL.pickupTitle}
                        </Text>
                      </View>
                      <Text
                        numberOfLines={2}
                        className="text-xs sm:text-sm font-bold text-[#0F172A] dark:text-white mt-1 sm:mt-1.5 leading-snug"
                      >
                        {getPickupAddress(selectedAvailableJob)}
                      </Text>
                      <Text className="text-xs text-gray-500 dark:text-slate-400 font-medium mt-0.5" numberOfLines={1}>
                        {HOME_AVAILABLE_JOB_MODAL.farmerPrefix}{selectedAvailableJob.farmerName || defaultAvailableFallback.farmerName}
                      </Text>
                    </View>

                    {/* Delivery Card */}
                    <View className="rounded-2xl bg-[#FEF2F2] dark:bg-red-950/40 p-3 sm:p-4 mt-2 sm:mt-2.5">
                      <View className="flex-row items-center">
                        <View className="h-2.5 w-2.5 rounded-full bg-[#EF4444] mr-2" />
                        <Text className="text-xs sm:text-[13px] font-bold text-[#DC2626] dark:text-red-400">
                          {HOME_AVAILABLE_JOB_MODAL.deliveryTitle}
                        </Text>
                      </View>
                      <Text
                        numberOfLines={2}
                        className="text-xs sm:text-sm font-bold text-[#0F172A] dark:text-white mt-1 sm:mt-1.5 leading-snug"
                      >
                        {getDeliveryAddress(selectedAvailableJob)}
                      </Text>
                      <Text className="text-xs text-gray-500 dark:text-slate-400 font-medium mt-0.5" numberOfLines={1}>
                        {HOME_AVAILABLE_JOB_MODAL.sellerPrefix}{selectedAvailableJob.sellerName || defaultAvailableFallback.sellerName}
                      </Text>
                    </View>

                    {/* Required Date & Required Time (Two Columns) */}
                    <View className="flex-row items-center gap-2 sm:gap-3 mt-2.5 sm:mt-3">
                      <View className="flex-1 rounded-2xl bg-[#F8FAFC] dark:bg-slate-700 p-2.5 sm:p-3.5 border border-slate-100 dark:border-slate-600">
                        <Text className="text-[11px] sm:text-xs font-medium text-gray-400 dark:text-slate-400">
                          {HOME_AVAILABLE_JOB_MODAL.requiredDateLabel}
                        </Text>
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.75}
                          className="text-xs sm:text-[15px] font-bold text-[#0F172A] dark:text-white mt-0.5 sm:mt-1"
                        >
                          {getJobDate(selectedAvailableJob)}
                        </Text>
                      </View>

                      <View className="flex-1 rounded-2xl bg-[#F8FAFC] dark:bg-slate-700 p-2.5 sm:p-3.5 border border-slate-100 dark:border-slate-600">
                        <Text className="text-[11px] sm:text-xs font-medium text-gray-400 dark:text-slate-400">
                          {HOME_AVAILABLE_JOB_MODAL.requiredTimeLabel}
                        </Text>
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.75}
                          className="text-xs sm:text-[15px] font-bold text-[#0F172A] dark:text-white mt-0.5 sm:mt-1"
                        >
                          {getJobTime(selectedAvailableJob)}
                        </Text>
                      </View>
                    </View>

                    {/* Special Instructions Card */}
                    <View className="rounded-2xl bg-[#FFFDF0] dark:bg-amber-950/40 p-2.5 sm:p-3.5 mt-2.5 sm:mt-3 border border-[#FDE68A] dark:border-amber-700/50">
                      <Text className="text-[11.5px] sm:text-[12.5px] font-bold text-[#D97706] dark:text-amber-400">
                        {HOME_AVAILABLE_JOB_MODAL.specialInstructionsTitle}
                      </Text>
                      <Text className="text-[11px] sm:text-[12.5px] text-[#92400E] dark:text-amber-200 font-medium mt-1 leading-relaxed">
                        {getSpecialInstructions(selectedAvailableJob)}
                      </Text>
                    </View>

                    {/* Payment Protected Card */}
                    <View className="rounded-2xl bg-[#F0FDF4] dark:bg-emerald-950/40 p-2.5 sm:p-3.5 mt-2.5 sm:mt-3 border border-[#BBF7D0] dark:border-emerald-800/40">
                      <View className="flex-row items-center">
                        <Text className="text-xs mr-1.5">🔒</Text>
                        <Text className="text-[11.5px] sm:text-[12.5px] font-bold text-[#16A34A] dark:text-emerald-400">
                          {HOME_AVAILABLE_JOB_MODAL.paymentProtectedTitle}
                        </Text>
                      </View>
                      <Text className="text-[11px] sm:text-xs text-[#16A34A] dark:text-emerald-300 font-medium mt-1 leading-relaxed">
                        {HOME_AVAILABLE_JOB_MODAL.paymentProtectedDesc}
                      </Text>
                    </View>
                  </View>

                  {/* Bottom Action Buttons Row */}
                  <View className="flex-row items-center gap-2.5 sm:gap-3 mt-3 sm:mt-3.5 w-full">
                    <TouchableOpacity
                      activeOpacity={0.7}
                      onPress={() => setSelectedAvailableJob(null)}
                      className="flex-[0.4] py-3 sm:py-3.5 rounded-2xl bg-white dark:bg-slate-700 border border-gray-200/90 dark:border-slate-600 items-center justify-center shadow-2xs"
                    >
                      <Text className="text-xs sm:text-base font-bold text-gray-800 dark:text-slate-200">
                        {HOME_AVAILABLE_JOB_MODAL.backButton}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => handleSubmitOfferFromModal(selectedAvailableJob)}
                      className="flex-[0.6] py-3 sm:py-3.5 rounded-2xl bg-[#FF8C00] items-center justify-center shadow-xs"
                    >
                      <Text className="text-xs sm:text-base font-bold text-white">
                        {HOME_AVAILABLE_JOB_MODAL.submitOfferButton}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </TouchableOpacity>
              </SmoothScrollView>
            </View>
          )}
        </View>
      </Modal>

      {/* ================= MODAL: JOB DETAILS ================= */}
      <Modal
        visible={showJobDetailsModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => {
          setShowJobDetailsModal(false);
          setActiveTab("home");
        }}
      >
        <SafeAreaView edges={["top", "bottom"]} className="flex-1 bg-[#F9FAFB] dark:bg-slate-900">
          <View
            style={{ maxWidth: 640, width: "100%", alignSelf: "center" }}
            className="px-4 sm:px-5 py-3 sm:py-3.5 flex-row items-center justify-between border-b border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <View className="flex-1 pr-2">
              <Text className="text-base sm:text-lg font-bold text-gray-900 dark:text-white" numberOfLines={1}>
                {HOME_ACTIVE_JOB_MODAL.headerTitle}
              </Text>
              <Text className="text-xs text-gray-500 dark:text-slate-400" numberOfLines={1}>
                {activeJob.id} · {activeJob.cropName}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                setShowJobDetailsModal(false);
                setActiveTab("home");
              }}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              className="p-1 rounded-full bg-gray-100 dark:bg-slate-700"
            >
              <Ionicons name="close" size={22} color={colors.icon} />
            </TouchableOpacity>
          </View>

          <SmoothScrollView
            className="p-3.5 sm:p-4 flex-1"
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled={true}
            contentContainerStyle={{
              paddingBottom: 40,
              flexGrow: 1,
            }}
          >
            <View style={{ maxWidth: 640, width: "100%", alignSelf: "center" }}>
              <View className="rounded-2xl bg-white dark:bg-slate-800 p-4 border border-gray-100 dark:border-slate-700 shadow-2xs mb-4">
                <Text className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase">
                  {HOME_ACTIVE_JOB_MODAL.cargoSummaryTitle}
                </Text>
                <Text className="text-lg sm:text-xl font-extrabold text-gray-900 dark:text-white mt-1">
                  {activeJob.cropName} · {activeJob.weight}
                </Text>
                <Text className="text-xs text-green-700 dark:text-emerald-400 font-bold mt-1">
                  {HOME_ACTIVE_JOB_MODAL.statusPrefix}{activeJob.status}
                </Text>

                <View className="mt-4 pt-3 border-t border-gray-100 dark:border-slate-700 space-y-2 gap-2">
                  <Text className="text-xs text-gray-600 dark:text-slate-300">
                    📍 <Text className="font-bold text-gray-800 dark:text-white">{HOME_ACTIVE_JOB_MODAL.pickupPrefix}</Text> {activeJob.pickup}
                  </Text>
                  <Text className="text-xs text-gray-600 dark:text-slate-300">
                    🏁 <Text className="font-bold text-gray-800 dark:text-white">{HOME_ACTIVE_JOB_MODAL.dropoffPrefix}</Text> {activeJob.dropoff}
                  </Text>
                  <Text className="text-xs text-gray-600 dark:text-slate-300">
                    💰 <Text className="font-bold text-gray-800 dark:text-white">{HOME_ACTIVE_JOB_MODAL.farePrefix}</Text> {activeJob.price}
                  </Text>
                  <Text className="text-xs text-gray-600 dark:text-slate-300">
                    🛣️ <Text className="font-bold text-gray-800 dark:text-white">{HOME_ACTIVE_JOB_MODAL.distancePrefix}</Text> {activeJob.distance}
                  </Text>
                  {activeJob.sellerPhone ? (
                    <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() => void Linking.openURL(`tel:${activeJob.sellerPhone!.replace(/\s+/g, "")}`)}
                      className="flex-row items-center self-start rounded-xl bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1.5 mt-1"
                    >
                      <Ionicons name="call-outline" size={13} color="#2563EB" />
                      <Text className="ml-1.5 text-xs font-semibold text-[#1D4ED8] dark:text-blue-300">
                        Seller{activeJob.sellerName ? ` (${activeJob.sellerName})` : ""}: {activeJob.sellerPhone}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>

              {/* Status update buttons */}
              <View className="gap-2.5 sm:gap-3">
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={handleConfirmPickup}
                  className="rounded-2xl bg-[#059669] py-3 sm:py-3.5 items-center justify-center shadow-xs"
                >
                  <Text className="text-sm font-bold text-white">
                    {HOME_ACTIVE_JOB_MODAL.confirmPickupButton}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={handleConfirmDelivery}
                  className="rounded-2xl bg-[#FF8C00] py-3 sm:py-3.5 items-center justify-center shadow-xs"
                >
                  <Text className="text-sm font-bold text-white">
                    {HOME_ACTIVE_JOB_MODAL.confirmDeliveryButton}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </SmoothScrollView>
        </SafeAreaView>
      </Modal>

      {/* ================= MODAL: DRIVER PROFILE ================= */}
      <Modal
        visible={showProfileModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => {
          setShowProfileModal(false);
          setActiveTab("home");
        }}
      >
        <SafeAreaView edges={["top", "bottom"]} className="flex-1 bg-[#F9FAFB] dark:bg-slate-900">
          <View
            style={{ maxWidth: 640, width: "100%", alignSelf: "center" }}
            className="px-4 sm:px-5 py-3 sm:py-3.5 flex-row items-center justify-between border-b border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <Text className="text-base sm:text-lg font-bold text-gray-900 dark:text-white">
              {HOME_PROFILE_MODAL.headerTitle}
            </Text>
            <TouchableOpacity
              onPress={() => {
                setShowProfileModal(false);
                setActiveTab("home");
              }}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              className="p-1 rounded-full bg-gray-100 dark:bg-slate-700"
            >
              <Ionicons name="close" size={22} color={colors.icon} />
            </TouchableOpacity>
          </View>

          <SmoothScrollView
            className="p-3.5 sm:p-4 flex-1"
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled={true}
            contentContainerStyle={{
              paddingBottom: 40,
              flexGrow: 1,
            }}
          >
            <View style={{ maxWidth: 640, width: "100%", alignSelf: "center" }}>
              {/* Driver Card */}
              <View className="rounded-2xl bg-white dark:bg-slate-800 p-4 sm:p-5 border border-gray-100 dark:border-slate-700 shadow-2xs items-center mb-4">
                <View className="h-14 w-14 sm:h-16 sm:w-16 rounded-full bg-[#E68A00] items-center justify-center mb-2 overflow-hidden">
                  {avatarUri ? (
                    <Image
                      source={{ uri: avatarUri }}
                      className="w-full h-full"
                      resizeMode="cover"
                    />
                  ) : (
                    <Text className="text-xl sm:text-2xl font-black text-white">
                      {profile.avatarLetter}
                    </Text>
                  )}
                </View>
                <Text className="text-base sm:text-lg font-extrabold text-gray-900 dark:text-white">
                  {profile.name}
                </Text>
                <Text className="text-xs font-semibold text-gray-500 dark:text-slate-400">
                  {profile.email}
                </Text>
                {profile.baseLocation ? (
                  <Text className="text-xs font-medium text-gray-500 dark:text-slate-400 mt-0.5">
                    📍 {profile.baseLocation}
                  </Text>
                ) : null}
                <Text className="text-xs text-amber-700 dark:text-amber-300 font-bold mt-1">
                  {HOME_PROFILE_MODAL.ratingSubtitle(profile.rating, profile.completedJobs)}
                </Text>
              </View>

              {/* Quick Dark Mode Setting in Profile Modal */}
              <View className="rounded-2xl bg-white dark:bg-slate-800 p-3.5 sm:p-4 border border-gray-100 dark:border-slate-700 shadow-2xs mb-4 flex-row items-center justify-between">
                <View className="flex-row items-center">
                  <Ionicons
                    name={isDark ? "moon" : "sunny-outline"}
                    size={20}
                    color={isDark ? "#FBBF24" : "#6B7280"}
                  />
                  <Text className="text-xs sm:text-sm font-semibold text-gray-800 dark:text-white ml-2.5">
                    {HOME_PROFILE_MODAL.darkMode}
                  </Text>
                </View>
                <Switch
                  value={isDark}
                  onValueChange={(val) => setDarkMode(val)}
                  trackColor={colors.switchTrack}
                  thumbColor="#FFFFFF"
                  ios_backgroundColor={isDark ? "#334155" : "#E5E7EB"}
                />
              </View>

              {/* Vehicle details */}
              <View className="rounded-2xl bg-white dark:bg-slate-800 p-3.5 sm:p-4 border border-gray-100 dark:border-slate-700 shadow-2xs mb-4">
                <Text className="text-xs font-bold text-gray-500 dark:text-slate-400 uppercase mb-2">
                  {HOME_PROFILE_MODAL.registeredVehicleTitle}
                </Text>
                <View className="space-y-1.5 gap-1.5">
                  <Text className="text-xs text-gray-700 dark:text-slate-300">
                    🚚 <Text className="font-semibold text-gray-900 dark:text-white">{HOME_PROFILE_MODAL.typeLabel}</Text> {profile.vehicleType}
                  </Text>
                  <Text className="text-xs text-gray-700 dark:text-slate-300">
                    🔢 <Text className="font-semibold text-gray-900 dark:text-white">{HOME_PROFILE_MODAL.plateLabel}</Text> {profile.vehiclePlate}
                  </Text>
                  <Text className="text-xs text-gray-700 dark:text-slate-300">
                    🛡️ <Text className="font-semibold text-gray-900 dark:text-white">{HOME_PROFILE_MODAL.statusLabel}</Text> {HOME_PROFILE_MODAL.statusVerified}
                  </Text>
                </View>
              </View>

              {/* Sign Out Button */}
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={handleSignOut}
                className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/40 py-3 sm:py-3.5 items-center justify-center mt-2"
              >
                <Text className="text-sm font-bold text-red-600 dark:text-red-400">
                  {HOME_PROFILE_MODAL.signOutButton}
                </Text>
              </TouchableOpacity>
            </View>
          </SmoothScrollView>
        </SafeAreaView>
      </Modal>

      {/* ================= MODAL: BANK DETAILS ================= */}
      <Modal
        visible={showBankDetailsModal}
        animationType="slide"
        onRequestClose={() => setShowBankDetailsModal(false)}
      >
        <TransporterBankDetailsScreen
          onBack={() => setShowBankDetailsModal(false)}
          navigation={navigation}
        />
      </Modal>
    </View>
  );
};

export default TransporterHomeScreen;

