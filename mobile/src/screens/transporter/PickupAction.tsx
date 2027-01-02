import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ActiveTransportJob } from './data';

export function PickupAction({ job, onPickup }: { job: ActiveTransportJob; onPickup: () => void }) {
  if (!job.id) return null;
  if (job.status === 'Assigned' || job.status === 'At Pickup') {
    return (
      <TouchableOpacity
        accessibilityRole="button"
        onPress={onPickup}
        className="mt-3 flex-row items-center justify-center gap-2 rounded-2xl bg-emerald-700 py-4"
      >
        <Ionicons name="cube-outline" size={19} color="white" />
        <Text className="font-bold text-white">Confirm Pickup</Text>
      </TouchableOpacity>
    );
  }

  return (
    <View className="mt-3 flex-row gap-3 rounded-2xl bg-emerald-50 p-4 dark:bg-emerald-950">
      <Ionicons name="checkmark-circle" size={22} color="#059669" />
      <View className="flex-1">
        <Text className="text-sm font-bold text-emerald-900 dark:text-emerald-100">
          {job.status === 'Delivered' ? 'Delivery complete' : 'Pickup confirmed'}
        </Text>
        {job.status !== 'Delivered' && (
          <Text className="mt-1 text-sm leading-5 text-emerald-800 dark:text-emerald-200">
            After handover, ask the seller to confirm delivery in My Orders. Your fee stays on hold until they confirm.
          </Text>
        )}
      </View>
    </View>
  );
}
