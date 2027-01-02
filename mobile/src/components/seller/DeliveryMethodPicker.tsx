import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { DeliveryMethod } from '../../types/seller';
import { FeatherIconName, useSellerTheme } from './theme';
import { ink } from './ui';

interface MethodOptionProps {
  icon: FeatherIconName;
  title: string;
  description: string;
  selected: boolean;
  onPress: () => void;
}

const MethodOption = ({ icon, title, description, selected, onPress }: MethodOptionProps) => {
  const theme = useSellerTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      className={`flex-row items-center rounded-2xl border-2 p-4 ${
        selected
          ? 'border-blue-600 bg-blue-50 dark:bg-blue-500/10'
          : 'border-gray-100 bg-white dark:border-slate-700 dark:bg-slate-800'
      }`}
    >
      <View className="mr-3 h-10 w-10 items-center justify-center rounded-xl bg-gray-100 dark:bg-slate-700">
        <Feather name={icon} size={18} color={selected ? theme.accent : theme.iconMuted} />
      </View>
      <View className="flex-1 pr-3">
        <Text className={`text-sm font-bold ${ink.strong}`}>{title}</Text>
        <Text className={`mt-0.5 text-xs leading-4 ${ink.muted}`}>{description}</Text>
      </View>
      <View
        className={`h-5 w-5 items-center justify-center rounded-full border-2 ${
          selected ? 'border-blue-600' : 'border-gray-300 dark:border-slate-500'
        }`}
      >
        {selected && <View className="h-2.5 w-2.5 rounded-full bg-blue-600" />}
      </View>
    </TouchableOpacity>
  );
};

interface Props {
  value: DeliveryMethod | null;
  onChange: (method: DeliveryMethod) => void;
}

export function DeliveryMethodPicker({ value, onChange }: Props) {
  return (
    <View className="gap-3">
      <MethodOption
        icon="map-pin"
        title="Self pickup"
        description="Collect the goods directly from the farmer."
        selected={value === 'SELF_PICKUP'}
        onPress={() => onChange('SELF_PICKUP')}
      />
      <MethodOption
        icon="truck"
        title="I need a transporter"
        description="Transporters can send quotes once you pay for the goods. You choose and pay for delivery separately."
        selected={value === 'TRANSPORTATION'}
        onPress={() => onChange('TRANSPORTATION')}
      />
    </View>
  );
}
