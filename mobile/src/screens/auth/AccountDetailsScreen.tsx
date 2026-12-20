import React, { useState } from "react";
import {
    View,
    Text,
    TextInput,
    TouchableOpacity,
    StatusBar,
    ScrollView,
    KeyboardAvoidingView,
    Platform,
    Alert,
    ActivityIndicator,
    useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { vehicleTypes } from "../../constants/vehicleTypes";
import { DISTRICTS } from "../../constants/districts";
import {
    authApi,
    extractAuthErrorMessage,
    getHomeRouteForRole,
    isAlreadyRegisteredError,
} from "../../api/authApi";
import { AlreadyRegisteredModal } from "../../components/auth/AlreadyRegisteredModal";
import { showAlert } from "../../utils/platformAlert";
import { EMAIL_VALIDATION_MESSAGE, isValidEmail } from "../../utils/validation";
import { setSession } from "../../api/client";


const MAX_FILE_SIZE = 10 * 1024 * 1024;

interface AccountDetailsScreenProps {
    navigation: any;
    route: any;
}

const AccountDetailsScreen = ({
    navigation,
    route,
}: AccountDetailsScreenProps) => {
    const { height: screenHeight, width: screenWidth } = useWindowDimensions();
    const isSmallDevice = screenHeight < 700 || screenWidth < 380;

    const role = route?.params?.role ?? "Farmer";
    const isGoogleSignup = Boolean(route?.params?.isGoogleSignup);
    const googleIdToken = route?.params?.googleIdToken as string | undefined;
    const googleAccessToken = route?.params?.googleAccessToken as string | undefined;
    const googleProfile = route?.params?.googleProfile as
        | { name?: string; email?: string; avatarUrl?: string | null }
        | undefined;

    const [fullName, setFullName] = useState(googleProfile?.name ?? "");
    const [email, setEmail] = useState(googleProfile?.email ?? "");
    const [phone, setPhone] = useState("");
    const [location, setLocation] = useState("");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [error, setError] = useState("");
    const [documentFront, setDocumentFront] =
        useState<ImagePicker.ImagePickerAsset | null>(null);
    const [documentBack, setDocumentBack] =
        useState<ImagePicker.ImagePickerAsset | null>(null);
    const [vehicleType, setVehicleType] = useState("");
    const [vehiclePlate, setVehiclePlate] = useState("");
    const isTransporter = role.toLowerCase().includes("transporter");
    const docLabel = isTransporter ? "Driving License" : "National ID Card";
    const [uploading, setUploading] = useState(false);
    const [alreadyRegisteredVisible, setAlreadyRegisteredVisible] = useState(false);
    const [alreadyRegisteredMessage, setAlreadyRegisteredMessage] = useState("");

    const pickPhoto = async (side: "front" | "back", camera: boolean) => {
        try {
            if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
                Alert.alert("Camera access required", "Allow camera access or choose a photo from your library.");
                return;
            }
            const options = { base64: true, quality: 0.85, mediaTypes: ["images"] as ImagePicker.MediaType[] };
            const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
            if (result.canceled) return;
            const photo = result.assets[0];
            if (!photo.base64 || photo.base64.length > Math.ceil(MAX_FILE_SIZE / 3) * 4) {
                Alert.alert("Photo unavailable", "Choose a JPG or PNG photo up to 10 MB.");
                return;
            }
            if (side === "front") {
                setDocumentFront(photo);
            } else {
                setDocumentBack(photo);
            }
        } catch {
            Alert.alert("Upload error", "Unable to select your photo. Please try again.");
        }
    };

    const handleUploadDocument = (side: "front" | "back") => {
        if (Platform.OS === "web") {
            void pickPhoto(side, false);
            return;
        }
        Alert.alert(
            `${docLabel} (${side === "front" ? "Front Side" : "Back Side"})`,
            "Choose a photo source.",
            [
                { text: "Camera", onPress: () => void pickPhoto(side, true) },
                { text: "Photo library", onPress: () => void pickPhoto(side, false) },
                { text: "Cancel", style: "cancel" },
            ]
        );
    };

    const handleContinue = async () => {
        setError("");

        if (!fullName.trim()) {
            setError("Please enter your full name.");
            return;
        }

        if (!email.trim()) {
            setError("Please enter your email address.");
            return;
        }

        if (!isValidEmail(email) || email.trim().length > 150) {
            setError(EMAIL_VALIDATION_MESSAGE);
            return;
        }

        if (!phone.trim()) {
            setError("Please enter your phone number.");
            return;
        }

        if (location.trim().length < 2 || location.trim().length > 150) {
            setError("Please enter your location (city or district).");
            return;
        }

        if (!isGoogleSignup) {
            if (!password) {
                setError("Please enter a password.");
                return;
            }

            if (password.length < 8) {
                setError("Password must contain at least 8 characters.");
                return;
            }

            if (!confirmPassword) {
                setError("Please re-enter your password.");
                return;
            }

            if (password !== confirmPassword) {
                setError("Passwords do not match.");
                return;
            }
        }

        if (!documentFront || !documentBack) {
            const sidePrompt = !documentFront && !documentBack
                ? "front and back photos"
                : !documentFront
                  ? "the front side photo"
                  : "the back side photo";
            setError(`Please upload ${sidePrompt} of your ${docLabel} to continue.`);
            if (Platform.OS !== "web") {
                Alert.alert(
                    `${docLabel} required`,
                    `Please upload clear photos of both front and back sides of your ${docLabel}.`
                );
            }
            return;
        }

        if (
            isTransporter &&
            (!/^[A-Za-z0-9 &()/-]{2,60}$/.test(vehicleType.trim()) || !/^[A-Z0-9 -]{3,20}$/i.test(vehiclePlate.trim()))
        ) {
            setError("Enter your vehicle type (e.g. Lorry, Van, Three-Wheeler) and a valid vehicle number.");
            return;
        }

        setUploading(true);
        try {
            const roleKey = isTransporter ? "transporter" : role.toLowerCase().includes("seller") ? "seller" : "farmer";
            const toDataUri = (asset: ImagePicker.ImagePickerAsset) => {
                const format = asset.base64?.startsWith("iVBOR") ? "png" : "jpeg";
                return `data:image/${format};base64,${asset.base64}`;
            };
            const documentFrontUri = toDataUri(documentFront);
            const documentBackUri = toDataUri(documentBack);

            if (isGoogleSignup) {
                const result = await authApi.googleAuth({
                    idToken: googleIdToken,
                    accessToken: googleAccessToken,
                    role: roleKey,
                    intent: "signup",
                    fullName: fullName.trim(),
                    phone: phone.trim(),
                    location: location.trim(),
                    vehicleType: vehicleType.trim(),
                    vehiclePlate: vehiclePlate.trim().toUpperCase(),
                    documentFront: documentFrontUri,
                    documentBack: documentBackUri,
                });
                if (result.user && result.token) {
                    setSession(result.user, result.token);
                    navigation.reset({
                        index: 0,
                        routes: [{ name: getHomeRouteForRole(result.user.role) }],
                    });
                    return;
                }
                setError("Unable to complete Google registration. Please try again.");
                return;
            }

            const result = await authApi.register({
                fullName: fullName.trim(),
                email: email.trim(),
                phone: phone.trim(),
                location: location.trim(),
                password,
                role: roleKey,
                vehicleType: vehicleType.trim(),
                vehiclePlate: vehiclePlate.trim().toUpperCase(),
                documentFront: documentFrontUri,
                documentBack: documentBackUri,
            });
            if (result.user && result.token) {
                setSession(result.user, result.token);
            }
            if (Platform.OS === "web") {
                showAlert("Account created", "You can now sign in.");
                navigation.navigate("Login");
            } else {
                Alert.alert("Account created", "You can now sign in.", [
                    { text: "Sign in", onPress: () => navigation.navigate("Login") },
                ]);
            }
        } catch (err) {
            const msg = extractAuthErrorMessage(err, "Unable to create your account.");
            if (isAlreadyRegisteredError(err)) {
                setAlreadyRegisteredMessage(msg);
                setAlreadyRegisteredVisible(true);
                return;
            }
            setError(msg);
        } finally {
            setUploading(false);
        }
    };

    return (
        <View className="flex-1 bg-[#176B2C]">
            <StatusBar barStyle="light-content" />

            {/* Top SafeArea ensures status bar / notch area is solid green */}
            <SafeAreaView edges={["top"]} className="bg-[#176B2C]" />

            {/* Main content area */}
            <SafeAreaView
                edges={["bottom", "left", "right"]}
                className="flex-1 bg-[#F5F8F6]"
            >
                <KeyboardAvoidingView
                    behavior={Platform.OS === "ios" ? "padding" : undefined}
                    keyboardVerticalOffset={Platform.OS === "ios" ? 20 : 0}
                    className="flex-1"
                >
                    <ScrollView
                        className="flex-1"
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                        bounces={true}
                        scrollEventThrottle={16}
                        decelerationRate="normal"
                        overScrollMode="never"
                        nestedScrollEnabled={true}
                        contentContainerStyle={{
                            flexGrow: 1,
                            paddingBottom: isSmallDevice ? 32 : 48,
                        }}
                    >
                        {/* Green header banner */}
                        <View
                            className={`bg-[#176B2C] px-5 ${
                                isSmallDevice ? "pt-2 pb-7" : "pt-3 pb-9"
                            }`}
                        >
                            <TouchableOpacity
                                onPress={() => navigation.goBack()}
                                activeOpacity={0.7}
                                className="mb-2.5 flex-row items-center self-start"
                                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                            >
                                <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
                                <Text className="ml-1.5 text-base text-white">Back</Text>
                            </TouchableOpacity>

                            <Text className={`mb-1 font-semibold text-[#B9E2C1] ${isSmallDevice ? "text-base" : "text-lg"}`}>
                                Step 3 of 4
                            </Text>

                            <Text
                                className={`font-bold text-white mb-1 ${
                                    isSmallDevice ? "text-2xl" : "text-3xl"
                                }`}
                            >
                                Create Account
                            </Text>

                            <Text className={`text-[#D9EEDC] ${isSmallDevice ? "text-base" : "text-lg"}`}>
                                Registering as a {role.toLowerCase()}
                            </Text>
                        </View>

                        {/* Form card overlapping the header */}
                        <View className="px-4">
                            <View
                                className={`-mt-5 w-full self-center rounded-[20px] border border-[#E7EBE8] bg-white shadow-sm ${
                                    isSmallDevice ? "p-4" : "p-5"
                                }`}
                                style={{ maxWidth: 440 }}
                            >
                                {isGoogleSignup && (
                                    <View className="mb-4 flex-row items-start rounded-[12px] border border-[#BBF7D0] bg-[#F0FDF4] p-3">
                                        <Ionicons name="logo-google" size={16} color="#166534" style={{ marginTop: 2 }} />
                                        <Text className="ml-2 flex-1 text-[12px] leading-[17px] text-[#166534]">
                                            Google account verified. No password is needed—just complete your details and upload your National ID.
                                        </Text>
                                    </View>
                                )}

                                {/* Full Name */}
                                <FormField
                                    label="Full Name"
                                    icon="person-outline"
                                    placeholder="Your full name"
                                    value={fullName}
                                    onChangeText={setFullName}
                                    autoCapitalize="words"
                                    autoComplete="name"
                                    isSmallDevice={isSmallDevice}
                                />

                                {/* Email */}
                                <FormField
                                    label="Email Address"
                                    icon="mail-outline"
                                    placeholder="your@email.com"
                                    value={email}
                                    onChangeText={setEmail}
                                    keyboardType="email-address"
                                    autoCapitalize="none"
                                    autoComplete="email"
                                    editable={!isGoogleSignup}
                                    isSmallDevice={isSmallDevice}
                                />

                                {/* Phone */}
                                <FormField
                                    label="Phone Number"
                                    icon="call-outline"
                                    placeholder="+94 77 000 0000"
                                    value={phone}
                                    onChangeText={setPhone}
                                    keyboardType="phone-pad"
                                    autoComplete="tel"
                                    isSmallDevice={isSmallDevice}
                                />

                                {/* Location */}
                                <FormField
                                    label="Location / District"
                                    icon="location-outline"
                                    placeholder="e.g. Kandy, Nuwara Eliya, Colombo"
                                    value={location}
                                    onChangeText={setLocation}
                                    autoCapitalize="words"
                                    isSmallDevice={isSmallDevice}
                                />
                                <ScrollView
                                    horizontal
                                    showsHorizontalScrollIndicator={false}
                                    className="mb-3.5"
                                    contentContainerStyle={{ gap: 6 }}
                                >
                                    {DISTRICTS.map((district) => {
                                        const active = location.trim().toLowerCase() === district.toLowerCase();
                                        return (
                                            <TouchableOpacity
                                                key={district}
                                                onPress={() => setLocation(district)}
                                                activeOpacity={0.75}
                                                className={`rounded-full border px-2.5 py-1 ${
                                                    active
                                                        ? "border-[#176B2C] bg-[#E8F5E9]"
                                                        : "border-[#E0E5EB] bg-[#F8FAFC]"
                                                }`}
                                            >
                                                <Text
                                                    className={`text-[11px] font-medium ${
                                                        active ? "text-[#176B2C]" : "text-[#475569]"
                                                    }`}
                                                >
                                                    {district}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </ScrollView>

                                {/* Password & Re-enter Password (not required for Google Sign-Up) */}
                                {!isGoogleSignup && (
                                    <>
                                        <FormField
                                            label="Password"
                                            icon="lock-closed-outline"
                                            placeholder="Create password (min 8 characters)"
                                            value={password}
                                            onChangeText={setPassword}
                                            autoCapitalize="none"
                                            autoComplete="new-password"
                                            isPassword
                                            isSmallDevice={isSmallDevice}
                                        />

                                        <FormField
                                            label="Re-enter Password"
                                            icon="lock-closed-outline"
                                            placeholder="Re-enter your password"
                                            value={confirmPassword}
                                            onChangeText={setConfirmPassword}
                                            autoCapitalize="none"
                                            autoComplete="new-password"
                                            isPassword
                                            isSmallDevice={isSmallDevice}
                                        />
                                    </>
                                )}

                                {/* Verification Document Required Info Box */}
                                <View className="mb-4 rounded-[12px] border border-[#BFDBFE] bg-[#EFF6FF] p-3.5">
                                    <Text className="mb-1 text-[13px] font-bold text-[#1D4ED8]">
                                        {docLabel} Required
                                    </Text>
                                    <Text className="text-[11px] leading-[16px] text-[#2563EB]">
                                        Upload clear photos of both the front and back sides of your {docLabel.toLowerCase()}.
                                    </Text>
                                </View>

                                {isTransporter && (
                                    <View className="mb-4">
                                        <FormField
                                            label="Vehicle Type"
                                            icon="car-outline"
                                            placeholder="e.g. Lorry, Van, Three-Wheeler"
                                            value={vehicleType}
                                            onChangeText={setVehicleType}
                                            autoCapitalize="words"
                                            isSmallDevice={isSmallDevice}
                                        />
                                        <View className="mb-3.5 flex-row flex-wrap gap-1.5">
                                            {["Lorry", "Van", "Three-Wheeler", ...vehicleTypes.filter((t) => t !== "Three-Wheeler")].map((type) => {
                                                const active = vehicleType.trim().toLowerCase() === type.toLowerCase();
                                                return (
                                                    <TouchableOpacity
                                                        key={type}
                                                        onPress={() => setVehicleType(type)}
                                                        activeOpacity={0.75}
                                                        className={`rounded-full border px-2.5 py-1 ${
                                                            active
                                                                ? "border-[#176B2C] bg-[#E8F5E9]"
                                                                : "border-[#E0E5EB] bg-[#F8FAFC]"
                                                        }`}
                                                    >
                                                        <Text
                                                            className={`text-[11px] font-medium ${
                                                                active ? "text-[#176B2C]" : "text-[#475569]"
                                                            }`}
                                                        >
                                                            {type}
                                                        </Text>
                                                    </TouchableOpacity>
                                                );
                                            })}
                                        </View>

                                        <FormField
                                            label="Vehicle Number"
                                            icon="pricetag-outline"
                                            placeholder="WP AB-1234"
                                            value={vehiclePlate}
                                            onChangeText={setVehiclePlate}
                                            autoCapitalize="characters"
                                            isSmallDevice={isSmallDevice}
                                        />
                                    </View>
                                )}

                                <DocumentUploadBox
                                    label={`Upload ${docLabel} (Front Side)`}
                                    prompt={`Tap to upload ${docLabel} Front Side`}
                                    fallbackFileName={`${docLabel} (Front)`}
                                    asset={documentFront}
                                    onPress={() => handleUploadDocument("front")}
                                    isSmallDevice={isSmallDevice}
                                />

                                <DocumentUploadBox
                                    label={`Upload ${docLabel} (Back Side)`}
                                    prompt={`Tap to upload ${docLabel} Back Side`}
                                    fallbackFileName={`${docLabel} (Back)`}
                                    asset={documentBack}
                                    onPress={() => handleUploadDocument("back")}
                                    isSmallDevice={isSmallDevice}
                                />

                                {/* Validation message */}
                                {error ? (
                                    <View className="mb-3.5 flex-row items-center rounded-lg border border-red-200 bg-red-50 p-2.5">
                                        <Ionicons
                                            name="alert-circle-outline"
                                            size={16}
                                            color="#DC2626"
                                        />
                                        <Text className="ml-2 flex-1 text-[12px] font-medium text-red-600">
                                            {error}
                                        </Text>
                                    </View>
                                ) : null}

                                {/* Continue Button */}
                                <TouchableOpacity
                                    onPress={handleContinue}
                                    disabled={uploading}
                                    activeOpacity={0.8}
                                    className={`${
                                        isSmallDevice ? "h-[46px]" : "h-[50px]"
                                    } flex-row items-center justify-center rounded-[14px] bg-[#176B2C] shadow-sm ${
                                        uploading ? "opacity-75" : ""
                                    }`}
                                >
                                    {uploading ? (
                                        <>
                                            <ActivityIndicator size="small" color="#FFFFFF" />
                                            <Text className="ml-2 text-[15px] font-bold text-white">
                                                Please wait...
                                            </Text>
                                        </>
                                    ) : (
                                        <Text className="text-[16px] font-bold text-white">
                                            Continue
                                        </Text>
                                    )}
                                </TouchableOpacity>
                            </View>
                        </View>
                    </ScrollView>
                </KeyboardAvoidingView>
            </SafeAreaView>

            <AlreadyRegisteredModal
                visible={alreadyRegisteredVisible}
                message={alreadyRegisteredMessage}
                onGoToSignIn={() => {
                    setAlreadyRegisteredVisible(false);
                    navigation.navigate("Login");
                }}
                onClose={() => setAlreadyRegisteredVisible(false)}
            />
        </View>
    );
};

interface FormFieldProps {
    label: string;
    icon: React.ComponentProps<typeof Ionicons>["name"];
    placeholder: string;
    value: string;
    onChangeText: (value: string) => void;
    keyboardType?: "default" | "email-address" | "phone-pad";
    autoCapitalize?: "none" | "sentences" | "words" | "characters";
    autoComplete?: "name" | "email" | "tel" | "new-password";
    editable?: boolean;
    isPassword?: boolean;
    isSmallDevice?: boolean;
}

const FormField = ({
    label,
    icon,
    placeholder,
    value,
    onChangeText,
    keyboardType = "default",
    autoCapitalize = "sentences",
    autoComplete,
    editable = true,
    isPassword = false,
    isSmallDevice = false,
}: FormFieldProps) => {
    const [hidden, setHidden] = useState(true);

    return (
        <View className={isSmallDevice ? "mb-3" : "mb-3.5"}>
            <Text className="mb-1.5 text-[13px] font-semibold text-[#344054]">
                {label}
            </Text>

            <View
                className={`${
                    isSmallDevice ? "h-[42px]" : "h-[46px]"
                } flex-row items-center rounded-[11px] border border-[#E0E5EB] px-2.5 ${
                    editable ? "bg-white" : "bg-[#F3F4F6]"
                }`}
            >
                <Ionicons name={icon} size={isSmallDevice ? 16 : 18} color="#94A3B8" />

                <TextInput
                    className={`ml-2 flex-1 h-full text-[14px] ${
                        editable ? "text-[#344054]" : "text-[#6B7280]"
                    }`}
                    style={{ height: "100%" }}
                    placeholder={placeholder}
                    placeholderTextColor="#9AA39D"
                    value={value}
                    onChangeText={onChangeText}
                    keyboardType={keyboardType}
                    autoCapitalize={autoCapitalize}
                    autoComplete={autoComplete}
                    editable={editable}
                    secureTextEntry={isPassword ? hidden : false}
                />

                {isPassword && (
                    <TouchableOpacity
                        onPress={() => setHidden((prev) => !prev)}
                        className="p-1"
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                        <Ionicons
                            name={hidden ? "eye-outline" : "eye-off-outline"}
                            size={isSmallDevice ? 16 : 18}
                            color="#94A3B8"
                        />
                    </TouchableOpacity>
                )}
            </View>
        </View>
    );
};

interface DocumentUploadBoxProps {
    label: string;
    prompt: string;
    fallbackFileName: string;
    asset: ImagePicker.ImagePickerAsset | null;
    onPress: () => void;
    isSmallDevice?: boolean;
}

const DocumentUploadBox = ({
    label,
    prompt,
    fallbackFileName,
    asset,
    onPress,
    isSmallDevice = false,
}: DocumentUploadBoxProps) => (
    <>
        <Text className="mb-2 text-[13px] font-semibold text-[#344054]">
            {label}
        </Text>

        <TouchableOpacity
            onPress={onPress}
            activeOpacity={0.7}
            className={`mb-4 items-center justify-center rounded-[14px] border border-dashed px-3 ${
                isSmallDevice ? "min-h-[120px] py-3" : "min-h-[135px] py-3.5"
            } ${
                asset
                    ? "border-[#86C99A] bg-[#F4FBF5]"
                    : "border-[#DCE2E8] bg-white"
            }`}
        >
            {asset ? (
                <>
                    <View className="mb-2 h-10 w-10 items-center justify-center rounded-full bg-[#E1F4E5]">
                        <Ionicons name="document-text-outline" size={21} color="#16853A" />
                    </View>
                    <Text className="mb-1 max-w-full text-center text-[12px] font-semibold text-[#334155]" numberOfLines={2}>
                        {asset.fileName || fallbackFileName}
                    </Text>
                    <Text className="mb-1.5 text-[10px] text-[#8A96A5]">
                        {asset.fileSize != null
                            ? `${(asset.fileSize / (1024 * 1024)).toFixed(2)} MB`
                            : "File selected"}
                    </Text>
                    <View className="flex-row items-center">
                        <Ionicons name="checkmark-circle" size={14} color="#16853A" />
                        <Text className="ml-1 text-[11px] font-medium text-[#16853A]">
                            Document selected
                        </Text>
                    </View>
                    <Text className="mt-1 text-[10px] text-[#64748B]">
                        Tap to choose another file
                    </Text>
                </>
            ) : (
                <>
                    <View className="mb-2 h-[40px] w-[40px] items-center justify-center rounded-full bg-[#F3F4F6]">
                        <Ionicons name="document-attach-outline" size={20} color="#94A3B8" />
                    </View>
                    <Text className="mb-1 text-center text-[12px] font-medium text-[#475569]">
                        {prompt}
                    </Text>
                    <Text className="text-center text-[10px] text-[#94A3B8]">
                        JPG or PNG up to 10 MB
                    </Text>
                </>
            )}
        </TouchableOpacity>
    </>
);

export default AccountDetailsScreen;
