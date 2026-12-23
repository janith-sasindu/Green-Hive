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
    Modal,
    useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { vehicleTypes } from "../../constants/vehicleTypes";
import { DISTRICTS } from "../../constants/districts";
import {
    authApi,
    extractAuthErrorMessage,
    getHomeRouteForRole,
    isAlreadyRegisteredError,
} from "../../api/authApi";
import { AlreadyRegisteredModal } from "../../components/auth/AlreadyRegisteredModal";
import { EmailOtpModal } from "../../components/auth/EmailOtpModal";
import { showAlert } from "../../utils/platformAlert";
import { EMAIL_VALIDATION_MESSAGE, isValidEmail } from "../../utils/validation";
import { setSession } from "../../api/client";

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
    const [vehicleType, setVehicleType] = useState("");
    const [vehiclePlate, setVehiclePlate] = useState("");
    const isTransporter = role.toLowerCase().includes("transporter");
    const [uploading, setUploading] = useState(false);
    const [alreadyRegisteredVisible, setAlreadyRegisteredVisible] = useState(false);
    const [alreadyRegisteredMessage, setAlreadyRegisteredMessage] = useState("");
    const [emailVerified, setEmailVerified] = useState(isGoogleSignup);
    const [emailVerificationToken, setEmailVerificationToken] = useState<string | null>(null);
    const [otpSending, setOtpSending] = useState(false);
    const [otpVerifying, setOtpVerifying] = useState(false);
    const [otpModalVisible, setOtpModalVisible] = useState(false);
    const [wrongOtpVisible, setWrongOtpVisible] = useState(false);
    const [wrongOtpMessage, setWrongOtpMessage] = useState("");

    const canClickVerifyEmail =
        !isGoogleSignup &&
        !emailVerified &&
        isValidEmail(email) &&
        email.trim().length <= 150 &&
        !otpSending;

    const handleSendOtp = async (): Promise<boolean> => {
        if (!isValidEmail(email) || email.trim().length > 150) {
            setError(EMAIL_VALIDATION_MESSAGE);
            return false;
        }
        setError("");
        setOtpSending(true);
        try {
            await authApi.sendOtp(email);
            setOtpModalVisible(true);
            return true;
        } catch (err) {
            const msg = extractAuthErrorMessage(err, "Unable to send OTP to this email.");
            if (isAlreadyRegisteredError(err)) {
                setOtpModalVisible(false);
                setAlreadyRegisteredMessage(msg);
                setAlreadyRegisteredVisible(true);
                return false;
            }
            setError(msg);
            return false;
        } finally {
            setOtpSending(false);
        }
    };

    const handleVerifyOtp = async (code: string) => {
        setOtpVerifying(true);
        try {
            const result = await authApi.verifyOtp(email, code);
            setEmailVerificationToken(result.emailVerificationToken);
            setEmailVerified(true);
            setOtpModalVisible(false);
            setError("");
        } catch (err) {
            const msg = extractAuthErrorMessage(err, "Wrong OTP. Please verify your email again.");
            setOtpModalVisible(false);
            setWrongOtpMessage(msg);
            setWrongOtpVisible(true);
        } finally {
            setOtpVerifying(false);
        }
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

        if (!isGoogleSignup && (!emailVerified || !emailVerificationToken)) {
            setError("Please verify your email address using the Verify button before registering.");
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
                emailVerificationToken: emailVerificationToken ?? undefined,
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
                                            Google account verified. No password is needed—just complete your details to finish signing up.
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

                                {/* Email + Verify OTP Button */}
                                <View className={isSmallDevice ? "mb-3" : "mb-3.5"}>
                                    <FormField
                                        label="Email Address"
                                        icon="mail-outline"
                                        placeholder="your@email.com"
                                        value={email}
                                        onChangeText={(value) => {
                                            if (emailVerified || isGoogleSignup) return;
                                            setEmail(value);
                                        }}
                                        keyboardType="email-address"
                                        autoCapitalize="none"
                                        autoComplete="email"
                                        editable={!isGoogleSignup && !emailVerified}
                                        verified={emailVerified}
                                        noBottomMargin={!isGoogleSignup}
                                        isSmallDevice={isSmallDevice}
                                    />

                                    {!isGoogleSignup && (
                                        emailVerified ? (
                                            <View className="mt-2 flex-row items-center">
                                                <Ionicons name="checkmark-circle" size={15} color="#16A34A" />
                                                <Text className="ml-1.5 text-xs font-semibold text-[#16A34A]">
                                                    Email verified
                                                </Text>
                                            </View>
                                        ) : (
                                            <TouchableOpacity
                                                onPress={() => { void handleSendOtp(); }}
                                                disabled={!canClickVerifyEmail}
                                                activeOpacity={0.8}
                                                className={`mt-2 h-10 flex-row items-center justify-center rounded-xl ${
                                                    canClickVerifyEmail ? "bg-[#176B2C]" : "bg-[#CBD5E1]"
                                                }`}
                                            >
                                                {otpSending ? (
                                                    <>
                                                        <ActivityIndicator size="small" color="#FFFFFF" />
                                                        <Text className="ml-2 text-xs font-bold text-white">
                                                            Sending OTP...
                                                        </Text>
                                                    </>
                                                ) : (
                                                    <>
                                                        <Ionicons
                                                            name="shield-checkmark-outline"
                                                            size={15}
                                                            color={canClickVerifyEmail ? "#FFFFFF" : "#64748B"}
                                                        />
                                                        <Text
                                                            className={`ml-1.5 text-xs font-bold ${
                                                                canClickVerifyEmail ? "text-white" : "text-[#64748B]"
                                                            }`}
                                                        >
                                                            Verify Email
                                                        </Text>
                                                    </>
                                                )}
                                            </TouchableOpacity>
                                        )
                                    )}
                                </View>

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

            <EmailOtpModal
                visible={otpModalVisible}
                email={email.trim().toLowerCase()}
                verifying={otpVerifying}
                resending={otpSending}
                onConfirm={(code) => { void handleVerifyOtp(code); }}
                onResend={handleSendOtp}
                onCancel={() => setOtpModalVisible(false)}
            />

            <Modal
                visible={wrongOtpVisible}
                transparent
                animationType="fade"
                onRequestClose={() => setWrongOtpVisible(false)}
            >
                <View className="flex-1 items-center justify-center bg-black/50 px-6">
                    <View
                        className="w-full max-w-[380px] rounded-3xl bg-white p-6 shadow-xl"
                        style={{ elevation: 8 }}
                    >
                        <View className="mb-4 h-12 w-12 items-center justify-center self-center rounded-full bg-red-50">
                            <Ionicons name="close-circle-outline" size={28} color="#DC2626" />
                        </View>
                        <Text className="mb-2 text-center text-lg font-bold text-[#1F2937]">
                            Wrong OTP
                        </Text>
                        <Text className="mb-6 text-center text-sm leading-5 text-[#6B7280]">
                            {wrongOtpMessage || "The OTP you entered is wrong or expired. Please verify your email again."}
                        </Text>
                        <TouchableOpacity
                            activeOpacity={0.85}
                            onPress={() => setWrongOtpVisible(false)}
                            className="h-12 items-center justify-center rounded-2xl bg-[#176B2C]"
                        >
                            <Text className="text-sm font-bold text-white">OK</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>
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
    verified?: boolean;
    noBottomMargin?: boolean;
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
    verified = false,
    noBottomMargin = false,
    isSmallDevice = false,
}: FormFieldProps) => {
    const [hidden, setHidden] = useState(true);

    return (
        <View className={noBottomMargin ? "" : isSmallDevice ? "mb-3" : "mb-3.5"}>
            <Text className="mb-1.5 text-[13px] font-semibold text-[#344054]">
                {label}
            </Text>

            <View
                className={`${
                    isSmallDevice ? "h-[42px]" : "h-[46px]"
                } flex-row items-center rounded-[11px] border px-2.5 ${
                    verified
                        ? "border-[#16A34A] bg-[#F0FDF4]"
                        : editable
                          ? "border-[#E0E5EB] bg-white"
                          : "border-[#E0E5EB] bg-[#F3F4F6]"
                }`}
            >
                <Ionicons name={icon} size={isSmallDevice ? 16 : 18} color={verified ? "#16A34A" : "#94A3B8"} />

                <TextInput
                    className={`ml-2 flex-1 h-full text-[14px] ${
                        editable ? "text-[#344054]" : "text-[#4B5563]"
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

                {verified && !isPassword && (
                    <Ionicons
                        name="checkmark-circle"
                        size={isSmallDevice ? 18 : 20}
                        color="#16A34A"
                    />
                )}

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

export default AccountDetailsScreen;
