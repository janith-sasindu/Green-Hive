import React from "react";
import { Modal, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

interface AlreadyRegisteredModalProps {
    visible: boolean;
    message?: string;
    onGoToSignIn: () => void;
    onClose: () => void;
}

/**
 * Cross-platform pop-up displayed when a user attempts to sign up with an already-registered email/Google account.
 */
export const AlreadyRegisteredModal = ({
    visible,
    message,
    onGoToSignIn,
    onClose,
}: AlreadyRegisteredModalProps) => {
    return (
        <Modal
            visible={visible}
            transparent
            animationType="fade"
            onRequestClose={onClose}
        >
            <View className="flex-1 items-center justify-center bg-black/50 px-6">
                <View
                    className="w-full max-w-[380px] rounded-3xl bg-white p-6 shadow-xl"
                    style={{ elevation: 8 }}
                >
                    <View className="mb-4 h-12 w-12 items-center justify-center self-center rounded-full bg-[#E8F5E9]">
                        <Ionicons name="person-circle-outline" size={28} color="#176B2C" />
                    </View>

                    <Text className="mb-2 text-center text-lg font-bold text-[#1F2937]">
                        Already Registered
                    </Text>

                    <Text className="mb-6 text-center text-sm leading-5 text-[#6B7280]">
                        {message ||
                            "You have already registered an account with this email. Please go to the Sign In page to log in."}
                    </Text>

                    <TouchableOpacity
                        activeOpacity={0.85}
                        onPress={onGoToSignIn}
                        className="mb-2.5 h-12 items-center justify-center rounded-2xl bg-[#176B2C]"
                    >
                        <Text className="text-sm font-bold text-white">
                            Go to Sign In
                        </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={onClose}
                        className="h-11 items-center justify-center rounded-2xl border border-[#E5E7EB] bg-white"
                    >
                        <Text className="text-sm font-semibold text-[#4B5563]">
                            Cancel
                        </Text>
                    </TouchableOpacity>
                </View>
            </View>
        </Modal>
    );
};
