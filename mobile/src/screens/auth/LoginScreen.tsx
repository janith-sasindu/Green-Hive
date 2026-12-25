import React, { useState } from "react";
import {
    View,
    Text,
    TextInput,
    TouchableOpacity,
    Image,
    StatusBar,
    ScrollView,
    KeyboardAvoidingView,
    Platform,
    Alert,
    Modal,
    useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { setSession } from "../../api/client";
import { authApi, extractAuthErrorMessage, getHomeRouteForRole } from "../../api/authApi";
import { showAuthAlert, useGoogleAuth } from "../../hooks/useGoogleAuth";
import { EMAIL_VALIDATION_MESSAGE, isValidEmail } from "../../utils/validation";

interface LoginScreenProps {
    navigation: any;
}


const LoginScreen = ({ navigation }: LoginScreenProps) => {
    const { height: screenHeight, width: screenWidth } = useWindowDimensions();
    const isSmallDevice = screenHeight < 700 || screenWidth < 380;

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);

    // Forgot Password modal state
    const [forgotVisible, setForgotVisible] = useState(false);
    const [resetStep, setResetStep] = useState<"request" | "confirm">("request");
    const [resetEmail, setResetEmail] = useState("");
    const [resetCode, setResetCode] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [resetLoading, setResetLoading] = useState(false);
    const [resetMessage, setResetMessage] = useState("");
    const [googleLoading, setGoogleLoading] = useState(false);

    const { promptGoogleAuth } = useGoogleAuth({
        onSuccess: async ({ idToken, accessToken }) => {
            setGoogleLoading(true);
            try {
                const res = await authApi.googleAuth({ idToken, accessToken });
                if (res.needsRoleSelection) {
                    navigation.navigate("RoleSelection", {
                        googleIdToken: idToken,
                        googleAccessToken: accessToken,
                        googleProfile: res.googleProfile,
                    });
                    return;
                }
                if (res.user && res.token) {
                    setSession(res.user, res.token);
                    navigation.reset({
                        index: 0,
                        routes: [{ name: getHomeRouteForRole(res.user.role) }],
                    });
                }
            } catch (err) {
                showAuthAlert(
                    "Google Sign-In Failed",
                    extractAuthErrorMessage(err, "Unable to sign in with Google.")
                );
            } finally {
                setGoogleLoading(false);
            }
        },
        onError: (message) => {
            showAuthAlert("Google Sign-In Failed", message);
        },
    });

    // Sign in with email and password
    const handleSignIn = async () => {
        if (!email.trim() || !password) {
            showAuthAlert(
                "Missing information",
                "Please enter your email and password."
            );
            return;
        }

        if (!isValidEmail(email)) {
            showAuthAlert("Invalid email", EMAIL_VALIDATION_MESSAGE);
            return;
        }

        setLoading(true);

        try {
            const data = await authApi.login(email, password);
            setSession(data.user, data.token);
            const destination = getHomeRouteForRole(data.user.role);
            navigation.reset({ index: 0, routes: [{ name: destination }] });
        } catch (err) {
            showAuthAlert(
                "Login failed",
                extractAuthErrorMessage(err, "Unable to sign in. Please try again.")
            );
        } finally {
            setLoading(false);
        }
    };

    // Forgot password
    const handleForgotPassword = () => {
        setResetEmail(email.trim());
        setResetCode("");
        setNewPassword("");
        setResetMessage("");
        setResetStep("request");
        setForgotVisible(true);
    };

    const handleRequestResetCode = async () => {
        if (!resetEmail.trim()) {
            setResetMessage("Please enter your registered email address.");
            return;
        }
        if (!isValidEmail(resetEmail)) {
            setResetMessage(EMAIL_VALIDATION_MESSAGE);
            return;
        }
        setResetLoading(true);
        setResetMessage("");
        try {
            const res = await authApi.forgotPassword(resetEmail);
            setResetStep("confirm");
            setResetMessage(
                res.devResetCode
                    ? `Reset code (dev): ${res.devResetCode}`
                    : res.message
            );
        } catch (err) {
            setResetMessage(
                extractAuthErrorMessage(err, "Unable to send reset code.")
            );
        } finally {
            setResetLoading(false);
        }
    };

    const handleConfirmPasswordReset = async () => {
        if (!isValidEmail(resetEmail)) {
            setResetMessage(EMAIL_VALIDATION_MESSAGE);
            return;
        }
        if (!resetCode.trim() || newPassword.length < 8) {
            setResetMessage("Enter the 6-digit code and a password of at least 8 characters.");
            return;
        }
        setResetLoading(true);
        setResetMessage("");
        try {
            const res = await authApi.resetPassword({
                email: resetEmail,
                code: resetCode,
                newPassword,
            });
            setForgotVisible(false);
            Alert.alert("Password Updated", res.message);
        } catch (err) {
            setResetMessage(
                extractAuthErrorMessage(err, "Unable to reset password.")
            );
        } finally {
            setResetLoading(false);
        }
    };

    // Google sign in
    const handleGoogleSignIn = () => {
        void promptGoogleAuth();
    };

    return (
        <View className="flex-1 bg-[#176B2C]">
            <StatusBar barStyle="light-content" />

            {/* Top SafeArea ensures notch / status bar area matches header */}
            <SafeAreaView edges={["top"]} className="bg-[#176B2C]" />

            {/* Main content area with bottom safe area */}
            <SafeAreaView
                edges={["bottom", "left", "right"]}
                className="flex-1 bg-[#F4F8F5]"
            >
                <KeyboardAvoidingView
                    className="flex-1"
                    behavior={Platform.OS === "ios" ? "padding" : undefined}
                >
                    <ScrollView
                        className="flex-1"
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        bounces={true}
                        scrollEventThrottle={16}
                        decelerationRate="normal"
                        overScrollMode="never"
                        nestedScrollEnabled={true}
                        contentContainerStyle={{
                            flexGrow: 1,
                            paddingBottom: isSmallDevice ? 20 : 32,
                        }}
                    >
                        {/* ================= HEADER ================= */}
                        <View
                            className={`bg-[#176B2C] px-5 ${
                                isSmallDevice ? "pt-2 pb-7" : "pt-3 pb-8"
                            }`}
                        >
                            {/* Back */}
                            <TouchableOpacity
                                onPress={() => navigation.goBack()}
                                activeOpacity={0.7}
                                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                                className="mb-2.5 flex-row items-center self-start"
                            >
                                <Ionicons
                                    name="arrow-back"
                                    size={20}
                                    color="#FFFFFF"
                                />
                                <Text className="ml-1.5 text-base text-white">
                                    Back
                                </Text>
                            </TouchableOpacity>

                            {/* Green Hive Logo */}
                            <Image
                                source={require("../../assets/logo.png")}
                                style={{
                                    width: isSmallDevice ? 56 : 68,
                                    height: isSmallDevice ? 40 : 50,
                                }}
                                className="mb-1"
                                resizeMode="contain"
                            />

                            {/* Brand tagline */}
                            <Text
                                className={`mb-2 font-extrabold text-[#D5E8D7] ${
                                    isSmallDevice
                                        ? "text-[11px] tracking-[0.8px]"
                                        : "text-[13px] tracking-[1.4px]"
                                }`}
                                numberOfLines={1}
                                adjustsFontSizeToFit
                                minimumFontScale={isSmallDevice ? 1 : 0.85}
                            >
                                CONNECT · TRADE · TRANSPORT · GROW
                            </Text>

                            {/* Header title */}
                            <Text
                                className={`font-bold text-white ${
                                    isSmallDevice ? "text-[24px]" : "text-[27px]"
                                }`}
                            >
                                Welcome back
                            </Text>

                            <Text className="mt-0.5 text-base text-[#D9EEDC]">
                                Sign in to your account
                            </Text>
                        </View>

                        {/* ================= LOGIN CARD ================= */}
                        <View className="px-4">
                            <View
                                className={`-mt-5 w-full self-center rounded-[20px] border border-[#E5E9E6] bg-white shadow-lg ${
                                    isSmallDevice ? "p-4" : "p-5"
                                }`}
                                style={{ maxWidth: 440 }}
                            >
                                {/* Email label */}
                                <Text className="mb-1.5 text-[15px] font-bold text-[#344054]">
                                    Email
                                </Text>

                                {/* Email input */}
                                <View
                                    className={`mb-3.5 flex-row items-center rounded-[11px] border border-[#E0E5EB] px-3 bg-white ${
                                        isSmallDevice ? "h-[44px]" : "h-[48px]"
                                    }`}
                                >
                                    <Ionicons
                                        name="mail-outline"
                                        size={18}
                                        color="#94A3B8"
                                    />

                                    <TextInput
                                        className="ml-2.5 flex-1 h-full text-[15px] text-[#344054]"
                                        style={{ height: "100%" }}
                                        placeholder="your@email.com"
                                        placeholderTextColor="#9AA39D"
                                        value={email}
                                        onChangeText={setEmail}
                                        keyboardType="email-address"
                                        autoCapitalize="none"
                                        autoCorrect={false}
                                        autoComplete="username"
                                        returnKeyType="next"
                                    />
                                </View>

                                {/* Password label */}
                                <Text className="mb-1.5 text-[15px] font-bold text-[#344054]">
                                    Password
                                </Text>

                                {/* Password input */}
                                <View
                                    className={`flex-row items-center rounded-[11px] border border-[#E0E5EB] px-3 bg-white ${
                                        isSmallDevice ? "h-[44px]" : "h-[48px]"
                                    }`}
                                >
                                    <Ionicons
                                        name="lock-closed-outline"
                                        size={18}
                                        color="#94A3B8"
                                    />

                                    <TextInput
                                        className="ml-2.5 flex-1 h-full text-[15px] text-[#344054]"
                                        style={{ height: "100%" }}
                                        placeholder="Enter your password"
                                        placeholderTextColor="#9AA39D"
                                        value={password}
                                        onChangeText={setPassword}
                                        secureTextEntry={!showPassword}
                                        autoCapitalize="none"
                                        autoComplete="current-password"
                                        returnKeyType="done"
                                        onSubmitEditing={handleSignIn}
                                    />

                                    <TouchableOpacity
                                        onPress={() => setShowPassword(!showPassword)}
                                        activeOpacity={0.7}
                                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                        className="p-1"
                                    >
                                        <Ionicons
                                            name={
                                                showPassword
                                                    ? "eye-off-outline"
                                                    : "eye-outline"
                                            }
                                            size={18}
                                            color="#94A3B8"
                                        />
                                    </TouchableOpacity>
                                </View>

                                {/* Forgot password */}
                                <TouchableOpacity
                                    onPress={handleForgotPassword}
                                    activeOpacity={0.7}
                                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                    className="mb-3.5 mt-2.5 self-end"
                                >
                                    <Text className="text-[15px] font-bold text-[#237D32]">
                                        Forgot Password?
                                    </Text>
                                </TouchableOpacity>

                                {/* Sign in button */}
                                <TouchableOpacity
                                    onPress={handleSignIn}
                                    disabled={loading}
                                    activeOpacity={0.85}
                                    className={`items-center justify-center rounded-[13px] ${
                                        isSmallDevice ? "h-[46px]" : "h-[52px]"
                                    } ${
                                        loading ? "bg-[#78A981]" : "bg-[#176B2C]"
                                    }`}
                                    style={{
                                        elevation: 4,
                                        shadowColor: "#000000",
                                        shadowOffset: { width: 0, height: 2 },
                                        shadowOpacity: 0.15,
                                        shadowRadius: 3,
                                    }}
                                >
                                    <Text className="text-[18px] font-bold text-white">
                                        {loading ? "Signing In..." : "Sign In"}
                                    </Text>
                                </TouchableOpacity>

                                {/* OR divider */}
                                <View className="my-3 flex-row items-center justify-center">
                                    <View className="h-[1px] flex-1 bg-gray-200" />
                                    <Text className="mx-3 text-[14px] uppercase font-semibold text-[#98A2B3]">
                                        or
                                    </Text>
                                    <View className="h-[1px] flex-1 bg-gray-200" />
                                </View>

                                {/* Google sign in */}
                                <TouchableOpacity
                                    onPress={handleGoogleSignIn}
                                    disabled={googleLoading || loading}
                                    activeOpacity={0.7}
                                    className={`flex-row items-center justify-center rounded-[12px] border border-[#E0E5EB] bg-white ${
                                        isSmallDevice ? "h-[44px]" : "h-[48px]"
                                    }`}
                                >
                                    <Image
                                        source={require("../../../google-logo.png")}
                                        style={{ width: 20, height: 20, marginRight: 10 }}
                                        resizeMode="contain"
                                    />

                                    <Text className="text-[15px] font-medium text-[#475467]">
                                        {googleLoading ? "Connecting Google..." : "Continue with Google"}
                                    </Text>
                                </TouchableOpacity>
                            </View>
                        </View>

                        {/* ================= SIGN UP ================= */}
                        <View className="mt-4 mb-2 flex-row items-center justify-center">
                            <Text className="text-[15px] text-[#667085]">
                                Don't have an account?{" "}
                            </Text>

                            <TouchableOpacity
                                onPress={() => navigation.navigate("RoleSelection")}
                                activeOpacity={0.7}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            >
                                <Text className="text-[15px] font-bold text-[#237D32]">
                                    Sign Up
                                </Text>
                            </TouchableOpacity>
                        </View>
                    </ScrollView>
                </KeyboardAvoidingView>
            </SafeAreaView>

            {/* ================= FORGOT PASSWORD MODAL ================= */}
            <Modal
                visible={forgotVisible}
                transparent={true}
                animationType="fade"
                onRequestClose={() => setForgotVisible(false)}
            >
                <View className="flex-1 items-center justify-center bg-black/50 px-5">
                    <View className="w-full max-w-[400px] rounded-2xl bg-white p-5">
                        <View className="mb-3 flex-row items-center justify-between">
                            <Text className="text-lg font-bold text-[#1F2937]">
                                {resetStep === "request" ? "Reset Password" : "Enter Reset Code"}
                            </Text>
                            <TouchableOpacity
                                onPress={() => setForgotVisible(false)}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            >
                                <Ionicons name="close" size={22} color="#6B7280" />
                            </TouchableOpacity>
                        </View>

                        <Text className="mb-2 text-xs text-[#6B7280]">
                            {resetStep === "request"
                                ? "Enter your account email to generate a 6-digit password reset code."
                                : "Enter the 6-digit code and your new password (min 8 characters)."}
                        </Text>

                        <TextInput
                            className="mb-3 h-[44px] rounded-xl border border-[#E0E5EB] px-3 text-sm text-[#1F2937]"
                            placeholder="your@email.com"
                            placeholderTextColor="#9AA39D"
                            value={resetEmail}
                            onChangeText={setResetEmail}
                            keyboardType="email-address"
                            autoCapitalize="none"
                            editable={resetStep === "request"}
                        />

                        {resetStep === "confirm" ? (
                            <>
                                <TextInput
                                    className="mb-3 h-[44px] rounded-xl border border-[#E0E5EB] px-3 text-sm text-[#1F2937]"
                                    placeholder="6-digit code"
                                    placeholderTextColor="#9AA39D"
                                    value={resetCode}
                                    onChangeText={setResetCode}
                                    keyboardType="number-pad"
                                    maxLength={6}
                                />
                                <TextInput
                                    className="mb-3 h-[44px] rounded-xl border border-[#E0E5EB] px-3 text-sm text-[#1F2937]"
                                    placeholder="New password (min 8 chars)"
                                    placeholderTextColor="#9AA39D"
                                    value={newPassword}
                                    onChangeText={setNewPassword}
                                    secureTextEntry={true}
                                    autoCapitalize="none"
                                />
                            </>
                        ) : null}

                        {resetMessage ? (
                            <Text className="mb-3 text-xs font-medium text-[#176B2C]">
                                {resetMessage}
                            </Text>
                        ) : null}

                        <TouchableOpacity
                            onPress={
                                resetStep === "request"
                                    ? handleRequestResetCode
                                    : handleConfirmPasswordReset
                            }
                            disabled={resetLoading}
                            className="h-[46px] items-center justify-center rounded-xl bg-[#176B2C]"
                        >
                            <Text className="text-sm font-bold text-white">
                                {resetLoading
                                    ? "Please wait..."
                                    : resetStep === "request"
                                    ? "Send Reset Code"
                                    : "Update Password"}
                            </Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>
        </View>
    );
};

export default LoginScreen;
