import React, { useEffect, useState } from "react";
import {
    ActivityIndicator,
    Modal,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

interface EmailOtpModalProps {
    visible: boolean;
    email: string;
    verifying: boolean;
    resending: boolean;
    onConfirm: (code: string) => void;
    onResend: () => Promise<boolean>;
    onCancel: () => void;
}

const RESEND_COUNTDOWN_SECONDS = 60;

/**
 * Popup modal for entering the 6-digit registration email OTP with a 60-second resend timer.
 */
export const EmailOtpModal = ({
    visible,
    email,
    verifying,
    resending,
    onConfirm,
    onResend,
    onCancel,
}: EmailOtpModalProps) => {
    const [code, setCode] = useState("");
    const [secondsLeft, setSecondsLeft] = useState(RESEND_COUNTDOWN_SECONDS);
    const [localError, setLocalError] = useState("");

    useEffect(() => {
        if (!visible) return;
        setCode("");
        setLocalError("");
        setSecondsLeft(RESEND_COUNTDOWN_SECONDS);
    }, [visible]);

    useEffect(() => {
        if (!visible || secondsLeft <= 0) return;
        const timer = setInterval(() => {
            setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
        }, 1000);
        return () => clearInterval(timer);
    }, [visible, secondsLeft]);

    const handleOk = () => {
        const cleaned = code.replace(/\D/g, "");
        if (cleaned.length !== 6) {
            setLocalError("Please enter the 6-digit OTP code.");
            return;
        }
        setLocalError("");
        onConfirm(cleaned);
    };

    const handleResendPress = async () => {
        if (secondsLeft > 0 || resending || verifying) return;
        setLocalError("");
        const sent = await onResend();
        if (sent) {
            setCode("");
            setSecondsLeft(RESEND_COUNTDOWN_SECONDS);
        }
    };

    const busy = verifying || resending;

    return (
        <Modal
            visible={visible}
            transparent
            animationType="fade"
            onRequestClose={busy ? undefined : onCancel}
        >
            <View className="flex-1 items-center justify-center bg-black/50 px-5">
                <View
                    className="w-full max-w-[390px] rounded-3xl bg-white p-6 shadow-xl"
                    style={{ elevation: 8 }}
                >
                    <View className="mb-3.5 h-12 w-12 items-center justify-center self-center rounded-full bg-[#E8F5E9]">
                        <Ionicons name="mail-open-outline" size={26} color="#176B2C" />
                    </View>

                    <Text className="mb-1.5 text-center text-lg font-bold text-[#1F2937]">
                        Verify Your Email
                    </Text>

                    <Text className="mb-4 text-center text-xs leading-5 text-[#4B5563]">
                        An OTP has been sent to{" "}
                        <Text className="font-bold text-[#176B2C]">{email}</Text>.
                        {"\n"}Check your inbox and enter the 6-digit code below.
                    </Text>

                    <View className="mb-3">
                        <TextInput
                            value={code}
                            onChangeText={(text) => {
                                setCode(text.replace(/\D/g, "").slice(0, 6));
                                if (localError) setLocalError("");
                            }}
                            keyboardType="number-pad"
                            maxLength={6}
                            placeholder="000000"
                            placeholderTextColor="#9CA3AF"
                            editable={!busy}
                            autoFocus
                            className="h-12 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-4 text-center text-xl font-bold tracking-[6px] text-[#111827]"
                        />
                    </View>

                    {localError ? (
                        <Text className="mb-3 text-center text-xs font-medium text-red-600">
                            {localError}
                        </Text>
                    ) : null}

                    {/* 60-second countdown or Resend OTP button */}
                    <View className="mb-5 items-center">
                        {secondsLeft > 0 ? (
                            <Text className="text-xs font-medium text-[#6B7280]">
                                Didn&apos;t receive the code? Resend OTP in{" "}
                                <Text className="font-bold text-[#176B2C]">{secondsLeft}s</Text>
                            </Text>
                        ) : (
                            <TouchableOpacity
                                onPress={handleResendPress}
                                disabled={busy}
                                activeOpacity={0.75}
                                className="flex-row items-center rounded-xl border border-[#176B2C] bg-[#F0FDF4] px-4 py-2"
                            >
                                {resending ? (
                                    <ActivityIndicator size="small" color="#176B2C" />
                                ) : (
                                    <Ionicons name="refresh-outline" size={15} color="#176B2C" />
                                )}
                                <Text className="ml-1.5 text-xs font-bold text-[#176B2C]">
                                    {resending ? "Sending OTP..." : "Resend OTP"}
                                </Text>
                            </TouchableOpacity>
                        )}
                    </View>

                    <View className="flex-row gap-3">
                        <TouchableOpacity
                            activeOpacity={0.75}
                            disabled={busy}
                            onPress={onCancel}
                            className="h-11 flex-1 items-center justify-center rounded-2xl border border-[#E5E7EB] bg-white"
                        >
                            <Text className="text-sm font-semibold text-[#4B5563]">
                                Cancel
                            </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            activeOpacity={0.85}
                            disabled={busy}
                            onPress={handleOk}
                            className={`h-11 flex-1 flex-row items-center justify-center rounded-2xl bg-[#176B2C] ${
                                busy ? "opacity-75" : ""
                            }`}
                        >
                            {verifying ? (
                                <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : (
                                <Text className="text-sm font-bold text-white">OK</Text>
                            )}
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
};
