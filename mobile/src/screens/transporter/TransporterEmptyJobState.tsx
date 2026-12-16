import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";

interface TransporterEmptyJobStateProps {
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  message: string;
  primaryLabel: string;
  onPrimaryPress: () => void;
  secondaryLabel?: string;
  onSecondaryPress?: () => void;
}

export const TransporterEmptyJobState: React.FC<TransporterEmptyJobStateProps> = ({
  icon = "car-outline",
  title,
  message,
  primaryLabel,
  onPrimaryPress,
  secondaryLabel,
  onSecondaryPress,
}) => {
  return (
    <View
      className="mt-6 w-full items-center justify-center rounded-3xl border border-gray-100 bg-white px-6 py-10 dark:border-slate-700 dark:bg-slate-800"
      style={{
        maxWidth: 460,
        alignSelf: "center",
        elevation: 2,
        shadowColor: "#000",
        shadowOpacity: 0.04,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 2 },
      }}
    >
      <View className="mb-4 h-16 w-16 items-center justify-center rounded-full bg-amber-50 dark:bg-amber-500/15">
        <Ionicons name={icon} size={30} color="#D97706" />
      </View>

      <Text className="text-center text-base font-extrabold text-gray-900 dark:text-white">
        {title}
      </Text>

      <Text className="mt-1.5 text-center text-xs leading-5 text-gray-500 dark:text-slate-400">
        {message}
      </Text>

      <View className="mt-5 flex-row flex-wrap items-center justify-center gap-2.5">
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={onPrimaryPress}
          className="flex-row items-center rounded-xl bg-[#FF8C00] px-5 py-2.5"
        >
          <Text className="text-xs font-bold text-white">{primaryLabel}</Text>
        </TouchableOpacity>

        {secondaryLabel && onSecondaryPress ? (
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={onSecondaryPress}
            className="flex-row items-center rounded-xl border border-gray-200 bg-gray-50 px-4 py-2.5 dark:border-slate-600 dark:bg-slate-700"
          >
            <Text className="text-xs font-bold text-gray-700 dark:text-slate-200">
              {secondaryLabel}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
};
