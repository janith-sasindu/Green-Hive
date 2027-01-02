import React, { useState } from 'react';
import { Keyboard, Modal, Platform, Text, TouchableOpacity, View } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { useTransporterTheme } from '../../context/TransporterThemeContext';
import { earliestDelivery, type DeliveryPickerProps } from '../../utils/deliveryEstimate';
import { formatDateTime } from '../../utils/format';

export function DeliveryPicker({ value, pickup, onChange, disabled }: DeliveryPickerProps) {
  const { isDark, colors } = useTransporterTheme();
  const [draft, setDraft] = useState<Date | null>(null);

  const open = () => {
    Keyboard.dismiss();
    const minimumDate = earliestDelivery(pickup);
    const initial = value && value >= minimumDate ? value : minimumDate;
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        mode: 'date',
        value: initial,
        minimumDate,
        onValueChange: (_, day) => {
          day.setHours(initial.getHours(), initial.getMinutes(), 0, 0);
          DateTimePickerAndroid.open({
            mode: 'time',
            value: day,
            onValueChange: (_, time) => {
              const estimate = new Date(day);
              estimate.setHours(time.getHours(), time.getMinutes(), 0, 0);
              onChange(estimate);
            },
          });
        },
      });
    } else {
      setDraft(initial);
    }
  };

  const label = value ? formatDateTime(value.toISOString()) : 'Select date and time';
  return (
    <View className="flex-row items-center rounded-2xl border border-gray-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`Estimated delivery, ${label}`}
        disabled={disabled}
        onPress={open}
        className="min-h-12 flex-1 flex-row items-center gap-2 px-3.5 py-3"
      >
        <Ionicons name="calendar-outline" size={19} color={isDark ? '#fbbf24' : '#b45309'} />
        <Text className="flex-1 text-sm font-medium text-gray-900 dark:text-white" style={value ? undefined : { color: colors.textFaint }}>
          {label}
        </Text>
        {!value && <Ionicons name="time-outline" size={19} color={colors.textFaint} />}
      </TouchableOpacity>
      {value && (
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear delivery estimate" disabled={disabled}
          onPress={() => onChange(null)} className="h-12 w-12 items-center justify-center">
          <Ionicons name="close-circle" size={20} color={colors.textFaint} />
        </TouchableOpacity>
      )}
      {draft && (
        <Modal transparent animationType="fade" onRequestClose={() => setDraft(null)}>
          <View className="flex-1 justify-center bg-black/50 px-3">
            <View className="rounded-3xl bg-white p-3 dark:bg-slate-900">
              <View className="flex-row items-center justify-between px-2 py-2">
                <TouchableOpacity onPress={() => setDraft(null)} accessibilityRole="button" hitSlop={10}>
                  <Text className="text-base text-gray-600 dark:text-gray-300">Cancel</Text>
                </TouchableOpacity>
                <Text className="font-bold text-gray-900 dark:text-white">Estimated delivery</Text>
                <TouchableOpacity onPress={() => { onChange(draft); setDraft(null); }} accessibilityRole="button" hitSlop={10}>
                  <Text className="text-base font-bold text-amber-700 dark:text-amber-400">Done</Text>
                </TouchableOpacity>
              </View>
              <DateTimePicker mode="datetime" display="spinner" value={draft} minimumDate={earliestDelivery(pickup)}
                themeVariant={isDark ? 'dark' : 'light'} onValueChange={(_, date) => setDraft(date)} />
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}
