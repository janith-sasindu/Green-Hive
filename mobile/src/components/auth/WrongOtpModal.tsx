import React from "react";
import { Modal, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

interface WrongOtpModalProps {
    visible: boolean;
    message?: string;
    inlineOverlay?: boolean;
    onClose: () => void;
}

/**
 * Popup notification displayed when an email OTP verification attempt fails or expires.
 */
export const WrongOtpModal = ({
    visible,
    message,
    inlineOverlay = false,
    onClose,
}: WrongOtpModalProps) => {
    if (!visible) return null;

    const card = (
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
                    {message || "The OTP you entered is wrong or expired. Please verify your email again."}
                </Text>

                <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={onClose}
                    className="h-12 items-center justify-center rounded-2xl bg-[#176B2C]"
                >
                    <Text className="text-sm font-bold text-white">OK</Text>
                </TouchableOpacity>
            </View>
        </View>
    );

    if (inlineOverlay) {
        return <View className="absolute inset-0 z-50">{card}</View>;
    }

    return (
        <Modal
            visible={visible}
            transparent
            animationType="fade"
            onRequestClose={onClose}
        >
            {card}
        </Modal>
    );
};
