import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { authenticatedFetch as fetch } from "../../api/client";
import { confirmAction, performSignOut } from "../../utils/platformAlert";
import React, { useState, useCallback, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  Image,
  TouchableOpacity,
  StatusBar,
  Modal,
  Alert,
  ActivityIndicator,
  useWindowDimensions,
  Platform,
  ScrollView,
  Switch,
  RefreshControl,
} from "react-native";
import * as Location from "expo-location";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { SmoothScrollView } from "../../components/common/SmoothScrollView";
import { useTransporterTheme } from "../../context/TransporterThemeContext";
import { formatDrivingDuration, getFastestDrivingDistances } from "../../utils/sriLankaLocation";

// Mock Data imported from dedicated transporter data folder
import {
  MOCK_TRANSPORTER_PROFILE,
  MOCK_AVAILABLE_JOBS,
  EMPTY_AVAILABLE_JOB,
  MOCK_NOTIFICATIONS,
  AvailableTransportJob,
  TransporterProfile,
  TransporterNotificationItem,
  TRANSPORTER_API_ENDPOINTS,
  AVAILABLE_JOBS_HEADER,
  AVAILABLE_JOBS_CARD,
  AVAILABLE_JOBS_ROUTE_MODAL,
  AVAILABLE_JOBS_ALERTS,
  AVAILABLE_JOBS_NAV_TABS,
  AVAILABLE_JOBS_MODALS,
} from "./data";
import { TransporterNotificationsScreen } from "./TransporterNotificationsScreen";
import { TransporterSubmitOfferScreen } from "./TransporterSubmitOfferScreen";
import { TransporterEmptyJobState } from "./TransporterEmptyJobState";

export interface TransporterAvailableJobsScreenProps {
  navigation?: any;
  onSelectTab?: (tab: "home" | "jobs" | "active" | "profile") => void;
  activeTab?: "home" | "jobs" | "active" | "profile";
  onPressSeeMoreNotifications?: () => void;
}

export const TransporterAvailableJobsScreen = ({
  navigation,
  onSelectTab,
  activeTab = "jobs",
  onPressSeeMoreNotifications,
}: TransporterAvailableJobsScreenProps) => {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const { isDark, setDarkMode, toggleDarkMode, colors } = useTransporterTheme();

  // Responsive Breakpoints
  const isExtraSmall = screenWidth < 360;
  const isSmallDevice = screenWidth < 380 || screenHeight < 700;
  const isTablet = screenWidth >= 600;

  // State
  const [profile] = useState<TransporterProfile>(MOCK_TRANSPORTER_PROFILE);
  const avatarUri = MOCK_TRANSPORTER_PROFILE.avatarUri || profile.avatarUri;
  const [availableJobs, setAvailableJobs] =
    useState<AvailableTransportJob[]>(MOCK_AVAILABLE_JOBS);
  const [outsideRadiusJobs, setOutsideRadiusJobs] =
    useState<AvailableTransportJob[]>([]);
  const [notifications] =
    useState<TransporterNotificationItem[]>(MOCK_NOTIFICATIONS);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState("");

  // Live location, area search, and custom radius (km) filter state
  const [areaSearch, setAreaSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [radiusInput, setRadiusInput] = useState("");
  const [appliedRadiusKm, setAppliedRadiusKm] = useState<number | null>(null);
  const [liveCoords, setLiveCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [detectedArea, setDetectedArea] = useState<string>("");
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");

  // Centralized API Endpoint from data folder
  const BACKEND_URL = TRANSPORTER_API_ENDPOINTS.availableJobs;

  const fetchAvailableJobs = useCallback(async () => {
    setFetchError("");
    try {
      const params = new URLSearchParams();
      if (appliedSearch.trim()) {
        params.set("search", appliedSearch.trim());
      }
      if (liveCoords) {
        params.set("lat", String(liveCoords.lat));
        params.set("lng", String(liveCoords.lng));
        params.set("sortBy", "nearest");
        if (appliedRadiusKm !== null && appliedRadiusKm > 0) {
          params.set("radiusKm", String(appliedRadiusKm));
        }
      }
      const queryString = params.toString();
      const requestUrl = queryString ? `${BACKEND_URL}?${queryString}` : BACKEND_URL;

      const response = await fetch(requestUrl);
      const json = await response.json();
      if (json.success && Array.isArray(json.data)) {
        const compareByDistance = (a: AvailableTransportJob, b: AvailableTransportJob) => {
          if (a.distanceKm == null && b.distanceKm == null) return 0;
          if (a.distanceKm == null) return 1;
          if (b.distanceKm == null) return -1;
          return a.distanceKm - b.distanceKm;
        };

        const rawInRadius: AvailableTransportJob[] = json.data;
        const rawOutside: AvailableTransportJob[] = Array.isArray(json.outsideRadiusJobs)
          ? json.outsideRadiusJobs
          : [];
        let combined: AvailableTransportJob[] = [...rawInRadius, ...rawOutside];

        if (liveCoords && combined.length > 0) {
          const needsRouteLookup = combined.some(
            (job) => job.distanceType !== "route" || job.distanceKm == null
          );

          if (needsRouteLookup) {
            const clientRoutes = await getFastestDrivingDistances(
              liveCoords.lat,
              liveCoords.lng,
              combined.map((job) => job.pickupLocationDetail || job.pickup)
            );
            combined = combined.map((job, idx) => {
              if (job.distanceType === "route" && job.distanceKm != null) {
                return job;
              }
              const route = clientRoutes[idx];
              if (!route) return job;
              const durText = formatDrivingDuration(route.durationMinutes);
              return {
                ...job,
                distanceKm: route.distanceKm,
                durationMinutes: route.durationMinutes,
                distanceType: route.source,
                distance: `${route.distanceKm} km${route.source === "route" ? " route" : ""}${
                  durText ? ` (~${durText})` : ""
                }`,
              };
            });
          }
        }

        if (liveCoords && appliedRadiusKm !== null && appliedRadiusKm > 0) {
          const strictlyInRadius = combined
            .filter((job) => job.distanceKm != null && job.distanceKm <= appliedRadiusKm)
            .sort(compareByDistance);
          const strictlyOutside = combined
            .filter((job) => job.distanceKm == null || job.distanceKm > appliedRadiusKm)
            .sort(compareByDistance);

          setAvailableJobs(strictlyInRadius);
          setOutsideRadiusJobs(strictlyOutside);
        } else {
          if (liveCoords) {
            combined.sort(compareByDistance);
          }
          setAvailableJobs(combined);
          setOutsideRadiusJobs([]);
        }
      } else if (!response.ok) {
        setFetchError(json.message || "Unable to load available transport jobs.");
      }
    } catch (error) {
      console.log("Error loading available jobs:", error);
      setFetchError("Unable to reach the server. Pull down or tap Refresh to try again.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [BACKEND_URL, appliedSearch, liveCoords, appliedRadiusKm]);

  useLiveRefresh(fetchAvailableJobs);

  useEffect(() => {
    void fetchAvailableJobs();
  }, [fetchAvailableJobs]);

  const requestLiveLocation = async (): Promise<{ lat: number; lng: number } | null> => {
    setLocationError("");
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setLocationError("Location permission denied. Enable location access to filter by live radius.");
        return null;
      }

      let position: Location.LocationObject | null = null;
      try {
        position = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
      } catch {
        position = await Location.getLastKnownPositionAsync({});
      }

      if (!position) {
        setLocationError("Unable to detect your GPS location right now. Check GPS and try again.");
        return null;
      }

      const coords = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      };
      setLiveCoords(coords);

      const typedRadius = parseRadiusKm(radiusInput);
      if (typedRadius !== null && appliedRadiusKm === null) {
        setAppliedRadiusKm(typedRadius);
      }

      try {
        const places = await Location.reverseGeocodeAsync({
          latitude: coords.lat,
          longitude: coords.lng,
        });
        if (places && places.length > 0) {
          const place = places[0];
          const label = [place.city || place.subregion || place.district, place.region]
            .filter(Boolean)
            .slice(0, 2)
            .join(", ");
          setDetectedArea(label || "Current GPS Location");
        } else {
          setDetectedArea("Current GPS Location");
        }
      } catch {
        setDetectedArea("Current GPS Location");
      }

      return coords;
    } catch {
      setLocationError("Unable to detect your GPS location right now. Check GPS and try again.");
      return null;
    } finally {
      setLocating(false);
    }
  };

  const parseRadiusKm = (raw: string): number | null => {
    const cleaned = raw.trim();
    if (!cleaned) return null;
    const value = Number(cleaned);
    if (!Number.isFinite(value) || value <= 0) return null;
    return value;
  };

  const handleApplyLocationFilter = async (overrideRadius?: number | null) => {
    setLocationError("");
    const nextSearch = areaSearch.trim();
    setAppliedSearch(nextSearch);

    const parsedRadius =
      overrideRadius !== undefined ? overrideRadius : parseRadiusKm(radiusInput);
    if (overrideRadius === undefined && radiusInput.trim() !== "" && parsedRadius === null) {
      setLocationError("Enter a valid positive radius in km (e.g. 15 or 25).");
      return;
    }

    if (parsedRadius !== null && !liveCoords) {
      const coords = await requestLiveLocation();
      if (!coords) return;
    }

    setAppliedRadiusKm(parsedRadius);
  };

  const handleClearLocationFilter = () => {
    setAreaSearch("");
    setAppliedSearch("");
    setRadiusInput("");
    setAppliedRadiusKm(null);
    setLiveCoords(null);
    setDetectedArea("");
    setOutsideRadiusJobs([]);
    setLocationError("");
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchAvailableJobs();
  };

  // Modals
  const [selectedJob, setSelectedJob] = useState<AvailableTransportJob | null>(
    null
  );
  const [showNotificationsModal, setShowNotificationsModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showNotificationsPage, setShowNotificationsPage] = useState(false);
  const [submittingOfferJob, setSubmittingOfferJob] =
    useState<AvailableTransportJob | null>(null);

  // Tab change handler
  const handleTabPress = (tab: "home" | "jobs" | "active" | "profile") => {
    if (tab === "jobs") {
      return;
    }
    if (onSelectTab) {
      onSelectTab(tab);
    } else if (tab === "home") {
      navigation?.navigate?.("TransporterHome");
    } else if (tab === "active") {
      navigation?.navigate?.("TransporterActiveJob");
    } else if (tab === "profile") {
      navigation?.navigate?.("TransporterProfile");
    }
  };

  const handleSeeMoreNotifications = () => {
    setShowNotificationsModal(false);
    if (onPressSeeMoreNotifications) {
      onPressSeeMoreNotifications();
    } else if (navigation?.navigate) {
      navigation.navigate("TransporterNotifications");
    } else {
      setShowNotificationsPage(true);
    }
  };

  const handleSubmitOffer = (job: AvailableTransportJob) => {
    setSelectedJob(null);
    if (navigation?.navigate) {
      navigation.navigate("TransporterSubmitOffer", { job });
    } else {
      setSubmittingOfferJob(job);
    }
  };

  const handleMakeOffer = (job: AvailableTransportJob) => {
    handleSubmitOffer(job);
  };

  const defaultFallbackJob = EMPTY_AVAILABLE_JOB;

  const getJobIdDisplay = (id?: string) => {
    if (!id) return `JOB ${defaultFallbackJob.id}`;
    const trimmed = id.trim();
    if (trimmed.toUpperCase().startsWith("JOB")) return trimmed;
    return `JOB ${trimmed}`;
  };

  const getJobDate = (job?: AvailableTransportJob | null) => {
    if (!job) return defaultFallbackJob.pickupDate || "";
    if (job.pickupDate) return job.pickupDate;
    if (job.pickupTime && job.pickupTime.includes("·")) {
      return job.pickupTime.split("·")[0].trim();
    }
    return defaultFallbackJob.pickupDate || "";
  };

  const getJobTime = (job?: AvailableTransportJob | null) => {
    if (!job) return defaultFallbackJob.pickupRequiredTime || "";
    if (job.pickupRequiredTime) return job.pickupRequiredTime;
    if (job.pickupTime && job.pickupTime.includes("·")) {
      return job.pickupTime.split("·")[1].trim();
    }
    return defaultFallbackJob.pickupRequiredTime || "";
  };

  const getSpecialInstructions = (job?: AvailableTransportJob | null) => {
  return (

      job?.specialInstructions ||
      defaultFallbackJob.specialInstructions ||
      ""
    );
  };

  const getPickupAddress = (job?: AvailableTransportJob | null) => {
  return (

      job?.pickupLocationDetail ||
      job?.pickup ||
      defaultFallbackJob.pickup
    );
  };

  const getDeliveryAddress = (job?: AvailableTransportJob | null) => {
  return (

      job?.dropoffLocationDetail ||
      job?.dropoff ||
      defaultFallbackJob.dropoff
    );
  };

  const handleCallFarmer = (job: AvailableTransportJob) => {
    const alert = AVAILABLE_JOBS_ALERTS.contactFarmer(
      job.farmerName || defaultFallbackJob.farmerName,
      job.farmerPhone || defaultFallbackJob.farmerPhone
    );
    Alert.alert(alert.title, alert.message, [
      { text: alert.cancelButton, style: "cancel" },
      { text: alert.callButton, onPress: () => {} },
    ]);
  };

  const handleSignOut = () => {
    setShowProfileModal(false);
    confirmAction({
      title: AVAILABLE_JOBS_ALERTS.signOut.title,
      message: AVAILABLE_JOBS_ALERTS.signOut.message,
      confirmText: AVAILABLE_JOBS_ALERTS.signOut.confirmButton,
      cancelText: AVAILABLE_JOBS_ALERTS.signOut.cancelButton,
      destructive: true,
      onConfirm: () => {
        performSignOut(navigation, "Welcome");
      },
    });
  };

  if (submittingOfferJob) {
  return (

      <TransporterSubmitOfferScreen
        job={submittingOfferJob}
        navigation={navigation}
        onBack={() => setSubmittingOfferJob(null)}
        onSelectTab={onSelectTab}
      />
    );
  }

  if (showNotificationsPage) {
  return (

      <TransporterNotificationsScreen
        navigation={navigation}
        onBack={() => setShowNotificationsPage(false)}
        onSelectTab={onSelectTab}
      />
    );
  }

  const renderJobCard = (job: AvailableTransportJob, isOutsideRadius = false) => (
    <TouchableOpacity
      key={job.id}
      activeOpacity={0.88}
      onPress={() => setSelectedJob(job)}
      className={`rounded-3xl bg-white dark:bg-slate-800 border shadow-xs ${
        isOutsideRadius
          ? "border-amber-200/80 dark:border-amber-800/60"
          : "border-gray-100 dark:border-slate-700"
      } ${isExtraSmall ? "p-3.5" : isSmallDevice ? "p-4" : "p-5"}`}
      style={{
        elevation: 2,
        shadowColor: "#000",
        shadowOpacity: 0.04,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 2 },
      }}
    >
      {/* Header row: Job ID, Distance Badge & Open Pill Badge */}
      <View className="flex-row items-center justify-between mb-1.5 flex-wrap gap-1.5">
        <Text
          className={`font-semibold text-gray-400 dark:text-slate-400 ${
            isSmallDevice ? "text-[11px]" : "text-xs"
          }`}
          numberOfLines={1}
        >
          {job.id}
        </Text>
        <View className="flex-row items-center gap-1.5 flex-wrap">
          {isOutsideRadius ? (
            <View className="rounded-full bg-slate-100 dark:bg-slate-700 px-2 py-0.5">
              <Text className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Outside Radius
              </Text>
            </View>
          ) : null}
          {job.distanceKm != null ? (
            <View
              className={`flex-row items-center rounded-full border px-2 py-0.5 ${
                isOutsideRadius
                  ? "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800"
                  : "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800"
              }`}
            >
              <Ionicons
                name="navigate"
                size={11}
                color={isOutsideRadius ? "#D97706" : "#16A34A"}
              />
              <Text
                className={`ml-1 text-[11px] font-bold ${
                  isOutsideRadius
                    ? "text-amber-700 dark:text-amber-300"
                    : "text-emerald-700 dark:text-emerald-300"
                }`}
              >
                {job.distanceKm} km {job.distanceType === "route" ? "route" : "pickup"}
                {formatDrivingDuration(job.durationMinutes)
                  ? ` · ${formatDrivingDuration(job.durationMinutes)}`
                  : ""}
              </Text>
            </View>
          ) : null}
          <View className="rounded-full bg-amber-100/70 dark:bg-amber-500/20 px-2.5 py-0.5">
            <Text className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
              {job.status}
            </Text>
          </View>
        </View>
      </View>

      {/* Crop Name */}
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.85}
        className={`font-extrabold text-gray-900 dark:text-white mb-2 sm:mb-2.5 ${
          isExtraSmall
            ? "text-[15px]"
            : isSmallDevice
            ? "text-[16px]"
            : "text-[18px]"
        }`}
      >
        {job.cropName}
      </Text>

      {/* Details List */}
      <View className="space-y-1.5 sm:space-y-2 gap-1.5 sm:gap-2">
        {/* Weight row */}
        <View className="flex-row items-center">
          <View className="w-5 items-center justify-center mr-2">
            <Ionicons
              name="cube-outline"
              size={isSmallDevice ? 15 : 16}
              color={colors.iconMuted}
            />
          </View>
          <Text
            className={`font-medium text-gray-600 dark:text-slate-300 ${
              isSmallDevice ? "text-[11.5px]" : "text-xs"
            }`}
          >
            {job.weight}
          </Text>
        </View>

        {/* Pickup location row (green dot) */}
        <View className="flex-row items-center">
          <View className="w-5 items-center justify-center mr-2">
            <View className="h-2 w-2 rounded-full bg-[#16A34A]" />
          </View>
          <Text
            numberOfLines={1}
            ellipsizeMode="tail"
            className={`font-medium text-gray-600 dark:text-slate-300 flex-1 ${
              isSmallDevice ? "text-[11.5px]" : "text-xs"
            }`}
          >
            Start: {job.pickup}
            {job.distanceKm != null
              ? ` (${job.distanceKm} km ${job.distanceType === "route" ? "by road" : "away"}${
                  formatDrivingDuration(job.durationMinutes)
                    ? `, ~${formatDrivingDuration(job.durationMinutes)}`
                    : ""
                })`
              : ""}
          </Text>
        </View>

        {/* Dropoff location row (red dot) */}
        <View className="flex-row items-start">
          <View className="w-5 items-center justify-center mr-2 mt-1">
            <View className="h-2 w-2 rounded-full bg-[#EF4444]" />
          </View>
          <Text
            className={`font-medium text-gray-600 dark:text-slate-300 flex-1 ${
              isSmallDevice ? "text-[11.5px]" : "text-xs"
            }`}
          >
            {job.dropoff}
          </Text>
        </View>
      </View>

      {/* Footer row: Date/Time and "View Job >" button */}
      <View className="flex-row items-center justify-between pt-2.5 sm:pt-3 mt-1 border-t border-gray-100/80 dark:border-slate-700">
        <View className="flex-row items-center flex-1 pr-2">
          <Ionicons
            name="time-outline"
            size={isSmallDevice ? 13 : 14}
            color={colors.iconMuted}
          />
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            className={`font-medium text-gray-400 dark:text-slate-400 ml-1.5 flex-1 ${
              isSmallDevice ? "text-[11px]" : "text-[11.5px]"
            }`}
          >
            {job.pickupTime}
          </Text>
        </View>

        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => setSelectedJob(job)}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          className="flex-row items-center py-1 pl-2"
        >
          <Text
            className={`font-bold text-[#D97706] dark:text-amber-400 ${
              isSmallDevice ? "text-[11.5px]" : "text-xs"
            }`}
          >
            {AVAILABLE_JOBS_CARD.viewJobButton}
          </Text>
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );

  return (
    <View className="flex-1 bg-[#F5F8F6] dark:bg-slate-900">
      <StatusBar barStyle={colors.statusBar} />

      {/* ================= TOP HEADER ================= */}
      <SafeAreaView edges={["top"]} className="bg-[#F5F8F6] dark:bg-slate-900">
        <View
          style={{ maxWidth: 640, width: "100%", alignSelf: "center" }}
          className={`px-4 sm:px-5 flex-row items-center justify-between ${
            isSmallDevice ? "pt-1 pb-2" : "pt-2 pb-2.5"
          }`}
        >
          {/* Logo & Title */}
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
              className={`font-black text-gray-900 dark:text-white tracking-tight flex-1 ${
                isExtraSmall
                  ? "text-[16px]"
                  : isSmallDevice
                  ? "text-[18px]"
                  : "text-[20px]"
              }`}
            >
              {AVAILABLE_JOBS_HEADER.title}
            </Text>
          </View>

          {/* Right Action Icons */}
          <View className="flex-row items-center space-x-2 sm:space-x-2.5 gap-2 sm:gap-2.5">
            {/* Notification Bell */}
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => setShowNotificationsModal(true)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              className="relative p-1.5 rounded-full"
            >
              <Ionicons
                name="notifications-outline"
                size={isExtraSmall ? 18 : isSmallDevice ? 20 : 23}
                color={colors.icon}
              />
              <View className="absolute top-1 right-1 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white dark:ring-slate-800" />
            </TouchableOpacity>

            {/* Profile Avatar Pill */}
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => handleTabPress("profile")}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              className={`rounded-full bg-[#E68A00] items-center justify-center shadow-xs overflow-hidden ${
                isExtraSmall ? "h-8 w-8" : isSmallDevice ? "h-8.5 w-8.5" : "h-9 w-9"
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
                  className={`font-extrabold text-white ${
                    isExtraSmall ? "text-xs" : isSmallDevice ? "text-xs" : "text-sm"
                  }`}
                >
                  {profile.avatarLetter}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>

      {/* ================= MAIN SCROLLABLE BODY ================= */}
      <SmoothScrollView
        className="flex-1"
        contentContainerStyle={{
          paddingBottom: isSmallDevice ? 32 : 44,
          flexGrow: 1,
        }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#E68A00"
            colors={["#E68A00"]}
          />
        }
      >
        <View style={{ maxWidth: 640, width: "100%", alignSelf: "center" }}>
          {/* Search Area & Live Location Radius Filter Card */}
          <View className="mx-4 sm:mx-5 mt-2 mb-2 rounded-3xl bg-white dark:bg-slate-800 border border-gray-100 dark:border-slate-700 p-3.5 sm:p-4 shadow-xs">
            {/* Area / Crop search row */}
            <View className="flex-row items-center rounded-2xl border border-gray-200 dark:border-slate-600 bg-gray-50 dark:bg-slate-900 px-3 py-2">
              <Ionicons name="search-outline" size={18} color={colors.iconMuted} />
              <TextInput
                value={areaSearch}
                onChangeText={setAreaSearch}
                onSubmitEditing={() => { void handleApplyLocationFilter(); }}
                returnKeyType="search"
                placeholder="Search area, city, or crop (e.g. Kandy, Cabbage)..."
                placeholderTextColor="#9CA3AF"
                className="flex-1 ml-2 text-xs sm:text-sm font-medium text-gray-900 dark:text-white p-0"
              />
              {areaSearch.length > 0 && (
                <TouchableOpacity
                  onPress={() => {
                    setAreaSearch("");
                    setAppliedSearch("");
                  }}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close-circle" size={17} color={colors.iconMuted} />
                </TouchableOpacity>
              )}
            </View>

            {/* Live GPS Location row */}
            <View className="mt-2.5 flex-row items-center justify-between gap-2">
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => { void requestLiveLocation(); }}
                disabled={locating}
                className={`flex-1 flex-row items-center rounded-xl border px-3 py-2 ${
                  liveCoords
                    ? "border-emerald-300 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950/40"
                    : "border-amber-200 bg-amber-50 dark:border-amber-800/60 dark:bg-amber-950/30"
                }`}
              >
                {locating ? (
                  <ActivityIndicator size="small" color="#E68A00" />
                ) : (
                  <Ionicons
                    name={liveCoords ? "navigate" : "locate-outline"}
                    size={16}
                    color={liveCoords ? "#16A34A" : "#D97706"}
                  />
                )}
                <Text
                  numberOfLines={1}
                  className={`ml-2 flex-1 text-xs font-bold ${
                    liveCoords
                      ? "text-emerald-800 dark:text-emerald-300"
                      : "text-amber-800 dark:text-amber-300"
                  }`}
                >
                  {locating
                    ? "Getting live location..."
                    : liveCoords
                      ? `Live: ${detectedArea || "GPS Active"}`
                      : "Use My Live Location"}
                </Text>
              </TouchableOpacity>

              {(liveCoords || appliedSearch || appliedRadiusKm !== null) && (
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={handleClearLocationFilter}
                  className="rounded-xl border border-gray-200 dark:border-slate-600 bg-gray-50 dark:bg-slate-700 px-3 py-2"
                >
                  <Text className="text-xs font-semibold text-gray-600 dark:text-slate-300">
                    Reset
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Custom typed Radius (km) + Quick Presets */}
            <View className="mt-2.5 flex-row items-center gap-2">
              <View className="flex-1 flex-row items-center rounded-xl border border-gray-200 dark:border-slate-600 bg-gray-50 dark:bg-slate-900 px-3 py-2">
                <Ionicons name="radio-outline" size={16} color={colors.iconMuted} />
                <TextInput
                  value={radiusInput}
                  onChangeText={(text) => {
                    const sanitized = text.replace(/[^0-9.]/g, "");
                    setRadiusInput(sanitized);
                    if (locationError) setLocationError("");
                  }}
                  onSubmitEditing={() => { void handleApplyLocationFilter(); }}
                  keyboardType="decimal-pad"
                  placeholder="Type radius (e.g. 25)"
                  placeholderTextColor="#9CA3AF"
                  className="flex-1 ml-2 text-xs sm:text-sm font-semibold text-gray-900 dark:text-white p-0"
                />
                <Text className="text-xs font-bold text-gray-500 dark:text-slate-400 ml-1">
                  km
                </Text>
              </View>

              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => { void handleApplyLocationFilter(); }}
                className="rounded-xl bg-[#E68A00] px-4 py-2.5"
              >
                <Text className="text-xs font-bold text-white">Filter</Text>
              </TouchableOpacity>
            </View>

            {/* Quick radius chips */}
            <View className="mt-2 flex-row flex-wrap items-center gap-1.5">
              {[
                { label: "All", value: null },
                { label: "10 km", value: 10 },
                { label: "25 km", value: 25 },
                { label: "50 km", value: 50 },
                { label: "100 km", value: 100 },
              ].map((preset) => {
                const active = appliedRadiusKm === preset.value;
              return (

                  <TouchableOpacity
                    key={preset.label}
                    activeOpacity={0.75}
                    onPress={() => {
                      setRadiusInput(preset.value ? String(preset.value) : "");
                      void handleApplyLocationFilter(preset.value);
                    }}
                    className={`rounded-full border px-2.5 py-1 ${
                      active
                        ? "border-[#E68A00] bg-amber-50 dark:bg-amber-950/40"
                        : "border-gray-200 dark:border-slate-600 bg-gray-50 dark:bg-slate-700/50"
                    }`}
                  >
                    <Text
                      className={`text-[11px] font-semibold ${
                        active
                          ? "text-[#D97706] dark:text-amber-300"
                          : "text-gray-600 dark:text-slate-300"
                      }`}
                    >
                      {preset.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {locationError ? (
              <Text className="mt-2 text-xs font-medium text-red-500">{locationError}</Text>
            ) : null}
          </View>

          {/* Subtitle count banner */}
        <View className="px-4 sm:px-5 pt-1 pb-2">
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
            className={`font-medium text-gray-500 dark:text-slate-400 ${
              isSmallDevice ? "text-[12px]" : "text-[13.5px]"
            }`}
          >
            {liveCoords && appliedRadiusKm
              ? `${availableJobs.length} ${availableJobs.length === 1 ? "job" : "jobs"} within ${appliedRadiusKm} km${
                  detectedArea ? ` near ${detectedArea}` : ""
                }${outsideRadiusJobs.length > 0 ? ` · ${outsideRadiusJobs.length} outside radius` : ""}`
              : AVAILABLE_JOBS_HEADER.countSubtitle(availableJobs.length)}
          </Text>
        </View>

        {/* Job Cards List or Empty State */}
        <View className="px-4 sm:px-5 space-y-3 sm:space-y-3.5 gap-3 sm:gap-3.5">
          {loading && availableJobs.length === 0 && outsideRadiusJobs.length === 0 ? (
            <View className="mt-10 items-center justify-center rounded-3xl bg-white dark:bg-slate-800 border border-gray-100 dark:border-slate-700 p-8">
              <ActivityIndicator size="large" color="#E68A00" />
              <Text className="mt-3 text-sm font-medium text-gray-500 dark:text-slate-400">
                Loading available transport jobs...
              </Text>
            </View>
          ) : availableJobs.length === 0 && outsideRadiusJobs.length === 0 ? (
            <TransporterEmptyJobState
              icon={fetchError ? "cloud-offline-outline" : "car-outline"}
              title={
                fetchError
                  ? "Couldn't Load Jobs"
                  : liveCoords && appliedRadiusKm
                    ? `No Jobs Found Within ${appliedRadiusKm} km`
                    : "No Available Transport Jobs"
              }
              message={
                fetchError ||
                (liveCoords && appliedRadiusKm
                  ? `No open transport jobs were found within ${appliedRadiusKm} km of your area${
                      detectedArea ? ` (${detectedArea})` : ""
                    }, and there are no open jobs nearby right now.`
                  : "There are no open delivery requests right now. New transport jobs from farmers and retail sellers will appear here.")
              }
              primaryLabel={liveCoords && appliedRadiusKm ? "Clear Radius" : "Refresh Jobs"}
              onPrimaryPress={liveCoords && appliedRadiusKm ? handleClearLocationFilter : onRefresh}
            />
          ) : (
            <>
              {liveCoords && appliedRadiusKm && availableJobs.length === 0 ? (
                <View className="rounded-3xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/90 dark:bg-amber-950/30 p-4">
                  <View className="flex-row items-start">
                    <View className="h-9 w-9 rounded-full bg-amber-100 dark:bg-amber-900/60 items-center justify-center mr-3">
                      <Ionicons name="location-outline" size={18} color="#D97706" />
                    </View>
                    <View className="flex-1">
                      <Text className="text-sm font-extrabold text-amber-900 dark:text-amber-200">
                        No jobs near your area within {appliedRadiusKm} km
                      </Text>
                      <Text className="mt-1 text-xs font-medium text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
                        {`There are no open jobs starting within ${appliedRadiusKm} km${
                          detectedArea ? ` of ${detectedArea}` : ""
                        }. Showing available jobs outside your selected radius below, ordered by distance to the job starting area.`}
                      </Text>
                    </View>
                  </View>
                </View>
              ) : null}

              {availableJobs.map((job) => renderJobCard(job, false))}

              {liveCoords && appliedRadiusKm && outsideRadiusJobs.length > 0 ? (
                <View className="mt-2 pt-2">
                  <View className="mb-2.5 flex-row items-center justify-between px-1">
                    <View className="flex-1 pr-2">
                      <Text className="text-sm font-extrabold text-gray-800 dark:text-slate-100">
                        Available Jobs Outside {appliedRadiusKm} km
                      </Text>
                      <Text className="text-xs font-medium text-gray-500 dark:text-slate-400 mt-0.5">
                        Nearest pickup locations beyond your selected radius
                      </Text>
                    </View>
                    <View className="rounded-full bg-gray-100 dark:bg-slate-700 px-2.5 py-1">
                      <Text className="text-[11px] font-bold text-gray-600 dark:text-slate-300">
                        {outsideRadiusJobs.length} {outsideRadiusJobs.length === 1 ? "job" : "jobs"}
                      </Text>
                    </View>
                  </View>

                  <View className="space-y-3 sm:space-y-3.5 gap-3 sm:gap-3.5">
                    {outsideRadiusJobs.map((job) => renderJobCard(job, true))}
                  </View>
                </View>
              ) : null}
            </>
          )}
        </View>
        </View>
      </SmoothScrollView>

      {/* ================= BOTTOM NAVIGATION BAR ================= */}
      <SafeAreaView
        edges={["bottom"]}
        className="bg-white dark:bg-slate-800 border-t border-gray-200/60 dark:border-slate-700"
      >
        <View
          style={{ maxWidth: 640, width: "100%", alignSelf: "center" }}
          className={`flex-row items-center justify-around ${
            isSmallDevice ? "pt-1.5 pb-0.5" : "pt-2 pb-1"
          }`}
        >
          {/* Home Tab */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => handleTabPress("home")}
            className="items-center px-2.5 sm:px-4 min-w-[50px] sm:min-w-[54px]"
          >
            <Ionicons
              name={activeTab === "home" ? "home" : "home-outline"}
              size={isSmallDevice ? 20 : 22}
              color={activeTab === "home" ? "#E68A00" : colors.iconMuted}
            />
            <Text
              className={`mt-0.5 ${
                isSmallDevice ? "text-[11px]" : "text-[11px]"
              } ${
                activeTab === "home"
                  ? "font-bold text-[#E68A00]"
                  : "font-medium text-[#9CA3AF] dark:text-slate-400"
              }`}
            >
              {AVAILABLE_JOBS_NAV_TABS.home}
            </Text>
            {activeTab === "home" && (
              <View
                className={`rounded-full bg-[#E68A00] mt-1 ${
                  isSmallDevice ? "h-[2px] w-5" : "h-[2px] w-6"
                }`}
              />
            )}
          </TouchableOpacity>

          {/* Jobs Tab (Active in screenshot) */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => handleTabPress("jobs")}
            className="items-center px-2.5 sm:px-4 min-w-[50px] sm:min-w-[54px]"
          >
            <Ionicons
              name={activeTab === "jobs" ? "location" : "location-outline"}
              size={isSmallDevice ? 20 : 22}
              color={activeTab === "jobs" ? "#E68A00" : colors.iconMuted}
            />
            <Text
              className={`mt-0.5 ${
                isSmallDevice ? "text-[11px]" : "text-[11px]"
              } ${
                activeTab === "jobs"
                  ? "font-bold text-[#E68A00]"
                  : "font-medium text-[#9CA3AF] dark:text-slate-400"
              }`}
            >
              {AVAILABLE_JOBS_NAV_TABS.jobs}
            </Text>
            {activeTab === "jobs" && (
              <View
                className={`rounded-full bg-[#E68A00] mt-1 ${
                  isSmallDevice ? "h-[2px] w-5" : "h-[2px] w-6"
                }`}
              />
            )}
          </TouchableOpacity>

          {/* Active Tab */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => handleTabPress("active")}
            className="items-center px-2.5 sm:px-4 min-w-[50px] sm:min-w-[54px]"
          >
            <Ionicons
              name={activeTab === "active" ? "bus" : "bus-outline"}
              size={isSmallDevice ? 20 : 22}
              color={activeTab === "active" ? "#E68A00" : colors.iconMuted}
            />
            <Text
              className={`mt-0.5 ${
                isSmallDevice ? "text-[11px]" : "text-[11px]"
              } ${
                activeTab === "active"
                  ? "font-bold text-[#E68A00]"
                  : "font-medium text-[#9CA3AF] dark:text-slate-400"
              }`}
            >
              {AVAILABLE_JOBS_NAV_TABS.active}
            </Text>
            {activeTab === "active" && (
              <View
                className={`rounded-full bg-[#E68A00] mt-1 ${
                  isSmallDevice ? "h-[2px] w-5" : "h-[2px] w-6"
                }`}
              />
            )}
          </TouchableOpacity>

          {/* Profile Tab */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => handleTabPress("profile")}
            className="items-center px-2.5 sm:px-4 min-w-[50px] sm:min-w-[54px]"
          >
            <Ionicons
              name={activeTab === "profile" ? "person" : "person-outline"}
              size={isSmallDevice ? 20 : 22}
              color={activeTab === "profile" ? "#E68A00" : colors.iconMuted}
            />
            <Text
              className={`mt-0.5 ${
                isSmallDevice ? "text-[11px]" : "text-[11px]"
              } ${
                activeTab === "profile"
                  ? "font-bold text-[#E68A00]"
                  : "font-medium text-[#9CA3AF] dark:text-slate-400"
              }`}
            >
              {AVAILABLE_JOBS_NAV_TABS.profile}
            </Text>
            {activeTab === "profile" && (
              <View
                className={`rounded-full bg-[#E68A00] mt-1 ${
                  isSmallDevice ? "h-[2px] w-5" : "h-[2px] w-6"
                }`}
              />
            )}
          </TouchableOpacity>
        </View>
      </SafeAreaView>

      {/* ================= MODAL: AVAILABLE JOB DETAILS POPUP ================= */}
      <Modal
        visible={!!selectedJob}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setSelectedJob(null)}
      >
        <View className="flex-1 bg-black/45 justify-center items-center px-4 sm:px-5">
          {/* Backdrop Dismiss Area */}
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => setSelectedJob(null)}
            className="absolute inset-0"
          />

          {selectedJob && (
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
                  {/* Main White Details Card */}
                  <View
                    className={`bg-white dark:bg-slate-800 rounded-3xl border border-gray-100 dark:border-slate-700 shadow-xl ${
                      isExtraSmall ? "p-3.5" : isSmallDevice ? "p-4 sm:p-5" : "p-5 sm:p-6"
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
                        {getJobIdDisplay(selectedJob.id)}
                      </Text>
                      <View className="flex-row items-center bg-[#FEF3C7] dark:bg-amber-950/60 px-2.5 py-1 rounded-full shrink-0">
                        <View className="h-2 w-2 rounded-full bg-[#E68A00] mr-1.5" />
                        <Text className="text-[11px] sm:text-xs font-bold text-[#B45309] dark:text-amber-300">
                          {selectedJob.status || AVAILABLE_JOBS_CARD.defaultStatus}
                        </Text>
                      </View>
                    </View>

                    {/* Title & Weight */}
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                      className={`font-black text-[#0F172A] dark:text-white tracking-tight mt-2 sm:mt-2.5 ${
                        isExtraSmall
                          ? "text-[18px]"
                          : isSmallDevice
                          ? "text-[20px]"
                          : "text-[24px]"
                      }`}
                    >
                      {selectedJob.cropName}
                    </Text>
                    <Text className="text-xs sm:text-sm font-medium text-gray-500 dark:text-slate-400 mt-0.5">
                      {selectedJob.weight}
                    </Text>

                    {/* ROUTE Section */}
                    <Text className="text-[11px] sm:text-xs font-bold text-gray-400 dark:text-slate-400 uppercase tracking-wider mt-4 sm:mt-5 mb-2 sm:mb-2.5">
                      {AVAILABLE_JOBS_ROUTE_MODAL.routeTitle}
                    </Text>

                    {/* Pickup Card */}
                    <View className="rounded-2xl bg-[#F0FDF4] dark:bg-emerald-950/30 border border-transparent dark:border-emerald-800/40 p-3 sm:p-4">
                      <View className="flex-row items-center justify-between">
                        <View className="flex-row items-center">
                          <View className="h-2.5 w-2.5 rounded-full bg-[#16A34A] mr-2" />
                          <Text className="text-xs sm:text-[13px] font-bold text-[#16A34A] dark:text-emerald-400">
                            {AVAILABLE_JOBS_ROUTE_MODAL.pickupTitle}
                          </Text>
                        </View>
                        {selectedJob.distanceKm != null ? (
                          <Text className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                            {selectedJob.distanceKm} km {selectedJob.distanceType === "route" ? "fastest route" : "from you"}
                            {formatDrivingDuration(selectedJob.durationMinutes)
                              ? ` (~${formatDrivingDuration(selectedJob.durationMinutes)})`
                              : ""}
                          </Text>
                        ) : null}
                      </View>
                      <Text
                        numberOfLines={2}
                        className="text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-100 mt-1 sm:mt-1.5 leading-snug"
                      >
                        {getPickupAddress(selectedJob)}
                      </Text>
                      <Text className="text-xs text-gray-500 dark:text-slate-400 font-medium mt-0.5" numberOfLines={1}>
                        {AVAILABLE_JOBS_ROUTE_MODAL.farmerPrefix} {selectedJob.farmerName || defaultFallbackJob.farmerName}
                      </Text>
                    </View>

                    {/* Delivery Card */}
                    <View className="rounded-2xl bg-[#FEF2F2] dark:bg-rose-950/30 border border-transparent dark:border-rose-800/40 p-3 sm:p-4 mt-2 sm:mt-2.5">
                      <View className="flex-row items-center">
                        <View className="h-2.5 w-2.5 rounded-full bg-[#EF4444] mr-2" />
                        <Text className="text-xs sm:text-[13px] font-bold text-[#DC2626] dark:text-rose-400">
                          {AVAILABLE_JOBS_ROUTE_MODAL.deliveryTitle}
                        </Text>
                      </View>
                      <Text
                        className="text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-100 mt-1 sm:mt-1.5 leading-snug"
                      >
                        {getDeliveryAddress(selectedJob)}
                      </Text>
                      <Text className="text-xs text-gray-500 dark:text-slate-400 font-medium mt-0.5" numberOfLines={1}>
                        {AVAILABLE_JOBS_ROUTE_MODAL.sellerPrefix} {selectedJob.sellerName || defaultFallbackJob.sellerName}
                      </Text>
                    </View>

                    {/* Required Date & Required Time (Two Columns) */}
                    <View className="flex-row items-center gap-2 sm:gap-3 mt-2.5 sm:mt-3">
                      <View className="flex-1 rounded-2xl bg-[#F8FAFC] dark:bg-slate-700/60 p-2.5 sm:p-3.5 border border-slate-100 dark:border-slate-600">
                        <Text className="text-[11px] sm:text-xs font-medium text-gray-400 dark:text-slate-400">
                          {AVAILABLE_JOBS_ROUTE_MODAL.requiredDateLabel}
                        </Text>
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.75}
                          className="text-xs sm:text-[15px] font-bold text-[#0F172A] dark:text-slate-100 mt-0.5 sm:mt-1"
                        >
                          {getJobDate(selectedJob)}
                        </Text>
                      </View>

                      <View className="flex-1 rounded-2xl bg-[#F8FAFC] dark:bg-slate-700/60 p-2.5 sm:p-3.5 border border-slate-100 dark:border-slate-600">
                        <Text className="text-[11px] sm:text-xs font-medium text-gray-400 dark:text-slate-400">
                          {AVAILABLE_JOBS_ROUTE_MODAL.requiredTimeLabel}
                        </Text>
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.75}
                          className="text-xs sm:text-[15px] font-bold text-[#0F172A] dark:text-slate-100 mt-0.5 sm:mt-1"
                        >
                          {getJobTime(selectedJob)}
                        </Text>
                      </View>
                    </View>

                    {/* Special Instructions Card */}
                    <View className="rounded-2xl bg-[#FFFDF0] dark:bg-amber-950/30 p-2.5 sm:p-3.5 mt-2.5 sm:mt-3 border border-[#FDE68A] dark:border-amber-700/50">
                      <Text className="text-[11.5px] sm:text-[12.5px] font-bold text-[#D97706] dark:text-amber-400">
                        {AVAILABLE_JOBS_ROUTE_MODAL.instructionsTitle}
                      </Text>
                      <Text className="text-[11px] sm:text-[12.5px] text-[#92400E] dark:text-amber-200 font-medium mt-1 leading-relaxed">
                        {getSpecialInstructions(selectedJob)}
                      </Text>
                    </View>

                    {/* Payment Protected Card */}
                    <View className="rounded-2xl bg-[#F0FDF4] dark:bg-emerald-950/30 p-2.5 sm:p-3.5 mt-2.5 sm:mt-3 border border-[#BBF7D0] dark:border-emerald-700/50">
                      <View className="flex-row items-center">
                        <Text className="text-xs mr-1.5">🔒</Text>
                        <Text className="text-[11.5px] sm:text-[12.5px] font-bold text-[#16A34A] dark:text-emerald-400">
                          {AVAILABLE_JOBS_ROUTE_MODAL.paymentProtectedTitle}
                        </Text>
                      </View>
                      <Text className="text-[11px] sm:text-xs text-[#16A34A] dark:text-emerald-300 font-medium mt-1 leading-relaxed">
                        {AVAILABLE_JOBS_ROUTE_MODAL.paymentProtectedDesc}
                      </Text>
                    </View>
                  </View>

                  {/* Bottom Action Buttons Row */}
                  <View className="flex-row items-center gap-2.5 sm:gap-3 mt-3 sm:mt-3.5 w-full">
                    <TouchableOpacity
                      activeOpacity={0.7}
                      onPress={() => setSelectedJob(null)}
                      className="flex-[0.4] py-3 sm:py-3.5 rounded-2xl bg-white dark:bg-slate-700 border border-gray-200/90 dark:border-slate-600 items-center justify-center shadow-2xs"
                    >
                      <Text className="text-xs sm:text-base font-bold text-gray-800 dark:text-slate-200">
                        {AVAILABLE_JOBS_ROUTE_MODAL.backButton}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => handleSubmitOffer(selectedJob)}
                      className="flex-[0.6] py-3 sm:py-3.5 rounded-2xl bg-[#FF8C00] items-center justify-center shadow-xs"
                    >
                      <Text className="text-xs sm:text-base font-bold text-white">
                        {AVAILABLE_JOBS_ROUTE_MODAL.submitOfferButton}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </TouchableOpacity>
              </SmoothScrollView>
            </View>
          )}
        </View>
      </Modal>

      {/* ================= MODAL: NOTIFICATIONS ================= */}
      <Modal
        visible={showNotificationsModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowNotificationsModal(false)}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setShowNotificationsModal(false)}
          className="flex-1 bg-black/40 justify-center px-4 sm:px-5"
        >
          <View
            style={{ maxWidth: 480, width: "100%", alignSelf: "center", maxHeight: "85%" }}
            className={`bg-white dark:bg-slate-800 rounded-3xl border border-transparent dark:border-slate-700 shadow-xl ${
              isSmallDevice ? "p-4" : "p-5"
            }`}
          >
            <View className="flex-row items-center justify-between pb-3 border-b border-gray-100 dark:border-slate-700">
              <View className="flex-row items-center">
                <Text
                  className={`font-bold text-gray-900 dark:text-white ${
                    isSmallDevice ? "text-base" : "text-lg"
                  }`}
                >
                  {AVAILABLE_JOBS_MODALS.notificationsTitle}
                </Text>
                <View className="ml-2 bg-[#FEF3C7] dark:bg-amber-950/60 px-2 py-0.5 rounded-full">
                  <Text className="text-[11px] sm:text-xs font-bold text-amber-800 dark:text-amber-300">
                    {AVAILABLE_JOBS_MODALS.newCountBadge(notifications.length)}
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setShowNotificationsModal(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                className="h-8 w-8 rounded-full bg-gray-100 dark:bg-slate-700 items-center justify-center"
              >
                <Ionicons name="close" size={18} color={colors.iconMuted} />
              </TouchableOpacity>
            </View>

            <SmoothScrollView
              showsVerticalScrollIndicator={false}
              style={{ maxHeight: screenHeight * 0.42 }}
              contentContainerStyle={{ paddingVertical: 6 }}
              nestedScrollEnabled={true}
            >
              <View className="space-y-2.5 sm:space-y-3 gap-2.5 sm:gap-3">
                {notifications.map((notif) => (
                  <View
                    key={notif.id}
                    className="p-3 bg-gray-50 dark:bg-slate-700/60 rounded-2xl border border-gray-100 dark:border-slate-600"
                  >
                    <Text className="text-xs font-bold text-gray-800 dark:text-slate-100">
                      {notif.title}
                    </Text>
                    <Text className="text-xs text-gray-600 dark:text-slate-300 mt-0.5 leading-snug">
                      {notif.message}
                    </Text>
                  </View>
                ))}
              </View>
            </SmoothScrollView>

            {/* See More Button */}
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={handleSeeMoreNotifications}
              className="mt-2.5 py-2.5 rounded-xl border border-amber-200 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/40 items-center justify-center flex-row"
            >
              <Text className="text-xs font-bold text-[#D97706] dark:text-amber-400">
                {AVAILABLE_JOBS_MODALS.seeMoreButton}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={14}
                color="#D97706"
                style={{ marginLeft: 4 }}
              />
            </TouchableOpacity>

            {/* Dismiss Button */}
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setShowNotificationsModal(false)}
              className="mt-2 py-3 rounded-xl bg-[#E68A00] items-center justify-center shadow-xs"
            >
              <Text className="text-xs font-bold text-white">
                {AVAILABLE_JOBS_MODALS.dismissButton}
              </Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ================= MODAL: DRIVER PROFILE ================= */}
      <Modal
        visible={showProfileModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowProfileModal(false)}
      >
        <SafeAreaView edges={["top", "bottom"]} className="flex-1 bg-[#F9FAFB] dark:bg-slate-900">
          <View
            style={{ maxWidth: 640, width: "100%", alignSelf: "center" }}
            className="px-4 sm:px-5 py-3 sm:py-3.5 flex-row items-center justify-between border-b border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-800"
          >
            <Text className="text-base sm:text-lg font-bold text-gray-900 dark:text-white">
              {AVAILABLE_JOBS_MODALS.profileTitle}
            </Text>
            <TouchableOpacity
              onPress={() => setShowProfileModal(false)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              className="p-1 rounded-full bg-gray-100 dark:bg-slate-700"
            >
              <Ionicons name="close" size={22} color={colors.iconMuted} />
            </TouchableOpacity>
          </View>

          <SmoothScrollView
            className="p-3.5 sm:p-4 flex-1"
            contentContainerStyle={{
              paddingBottom: 40,
              flexGrow: 1,
            }}
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled={true}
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
                <Text className="text-xs text-amber-700 dark:text-amber-400 font-bold mt-1">
                  {AVAILABLE_JOBS_MODALS.tripsSummary(profile.rating, profile.completedJobs)}
                </Text>
              </View>

              {/* Vehicle details */}
              <View className="rounded-2xl bg-white dark:bg-slate-800 p-3.5 sm:p-4 border border-gray-100 dark:border-slate-700 shadow-2xs mb-4">
                <Text className="text-xs font-bold text-gray-500 dark:text-slate-400 uppercase mb-2">
                  {AVAILABLE_JOBS_MODALS.vehicleSectionTitle}
                </Text>
                <View className="space-y-1.5 gap-1.5">
                  <Text className="text-xs text-gray-700 dark:text-slate-300">
                    🚚 <Text className="font-semibold">{AVAILABLE_JOBS_MODALS.typeLabel}</Text>{" "}
                    {profile.vehicleType}
                  </Text>
                  <Text className="text-xs text-gray-700 dark:text-slate-300">
                    🔢 <Text className="font-semibold">{AVAILABLE_JOBS_MODALS.plateLabel}</Text>{" "}
                    {profile.vehiclePlate}
                  </Text>
                  <Text className="text-xs text-gray-700 dark:text-slate-300">
                    🛡️ <Text className="font-semibold">{AVAILABLE_JOBS_MODALS.statusLabel}</Text>{" "}
                    {AVAILABLE_JOBS_MODALS.verifiedStatus}
                  </Text>
                </View>
              </View>

              {/* Dark Mode Toggle Card */}
              <View className="rounded-2xl bg-white dark:bg-slate-800 p-3.5 sm:p-4 border border-gray-100 dark:border-slate-700 shadow-2xs mb-4">
                <View className="flex-row items-center justify-between">
                  <View className="flex-row items-center">
                    <View className="h-8 w-8 rounded-full bg-amber-50 dark:bg-slate-700 items-center justify-center mr-3">
                      <Ionicons
                        name={isDark ? "moon" : "sunny"}
                        size={18}
                        color={isDark ? "#F59E0B" : "#D97706"}
                      />
                    </View>
                    <View>
                      <Text className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white">
                        {AVAILABLE_JOBS_MODALS.darkModeTitle}
                      </Text>
                      <Text className="text-[11px] text-gray-500 dark:text-slate-400">
                        {isDark ? AVAILABLE_JOBS_MODALS.darkModeActive : AVAILABLE_JOBS_MODALS.lightModeActive}
                      </Text>
                    </View>
                  </View>
                  <Switch
                    value={isDark}
                    onValueChange={toggleDarkMode}
                    trackColor={{ false: "#D1D5DB", true: "#E68A00" }}
                    thumbColor={isDark ? "#FFFFFF" : "#FFFFFF"}
                  />
                </View>
              </View>

              {/* Sign Out Button */}
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={handleSignOut}
                className="rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800/60 py-3.5 items-center justify-center mt-2"
              >
                <Text className="text-sm font-bold text-red-600 dark:text-red-400">
                  {AVAILABLE_JOBS_MODALS.logOutButton}
                </Text>
              </TouchableOpacity>
            </View>
          </SmoothScrollView>
        </SafeAreaView>
      </Modal>
    </View>
  );
};

export default TransporterAvailableJobsScreen;
