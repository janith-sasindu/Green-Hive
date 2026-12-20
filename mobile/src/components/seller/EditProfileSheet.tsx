// Bottom sheet for editing the seller's contact details and location, with validation.
import React, { useEffect, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { DISTRICTS } from '../../constants/districts';
import { useSeller } from '../../context/SellerContext';
import { EMAIL_VALIDATION_MESSAGE, isValidEmail, isValidPhone } from '../../utils/validation';
import { BottomSheet } from './BottomSheet';
import { useSellerTheme } from './theme';
import { FormField, PrimaryButton, SecondaryButton, ink } from './ui';

interface EditProfileSheetProps {
  visible: boolean;
  onClose: () => void;
}

export const EditProfileSheet = ({ visible, onClose }: EditProfileSheetProps) => {
  const theme = useSellerTheme();
  const { profile, updateProfile } = useSeller();
  const [phone, setPhone] = useState(profile.phone);
  const [email, setEmail] = useState(profile.email);
  const [location, setLocation] = useState(profile.location);
  const [districtListOpen, setDistrictListOpen] = useState(false);
  const [showErrors, setShowErrors] = useState(false);

  // Start from the saved profile every time the sheet is opened
  useEffect(() => {
    if (!visible) return;
    setPhone(profile.phone);
    setEmail(profile.email);
    setLocation(profile.location || '');
    setDistrictListOpen(false);
    setShowErrors(false);
  }, [visible, profile]);

  const phoneError = isValidPhone(phone) ? undefined : 'Enter a valid phone number, e.g. +94 71 234 5678.';
  const emailError = isValidEmail(email) ? undefined : EMAIL_VALIDATION_MESSAGE;
  const locationError = location.trim().length >= 2 ? undefined : 'Enter your location (city or district).';

  const handleSave = () => {
    if (phoneError || emailError || locationError) {
      setShowErrors(true);
      return;
    }
    updateProfile({ phone: phone.trim(), email: email.trim(), location: location.trim() });
    onClose();
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Edit Profile"
      footer={
        <View className="flex-row gap-3">
          <View className="flex-1">
            <SecondaryButton label="Cancel" onPress={onClose} />
          </View>
          <View className="flex-1">
            <PrimaryButton label="Save Changes" onPress={handleSave} />
          </View>
        </View>
      }
    >
      <View className="px-5 pt-4">
        <FormField
          label="Phone Number"
          icon="phone"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          placeholder="+94 71 234 5678"
          error={showErrors ? phoneError : undefined}
        />
        <FormField
          label="Email Address"
          icon="mail"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="name@example.com"
          error={showErrors ? emailError : undefined}
        />

        <FormField
          label="Location"
          icon="map-pin"
          value={location}
          onChangeText={setLocation}
          placeholder="e.g. Colombo 07, Kandy"
          error={showErrors ? locationError : undefined}
        />

        <TouchableOpacity
          onPress={() => setDistrictListOpen((open) => !open)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Select district"
          className="flex-row items-center rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 dark:border-slate-600 dark:bg-slate-900"
        >
          <Feather name="list" size={16} color={theme.iconMuted} style={{ marginRight: 8 }} />
          <Text className={`flex-1 text-xs font-medium ${ink.body}`}>
            Quick select a district
          </Text>
          <Feather name={districtListOpen ? 'chevron-up' : 'chevron-down'} size={16} color={theme.iconMuted} />
        </TouchableOpacity>
        {districtListOpen && (
          <ScrollView
            nestedScrollEnabled
            style={{ maxHeight: 200 }}
            className="mt-2 rounded-xl border border-gray-200 dark:border-slate-600"
          >
            {DISTRICTS.map((item) => {
              const selected = item.toLowerCase() === location.trim().toLowerCase();
              return (
                <TouchableOpacity
                  key={item}
                  onPress={() => {
                    setLocation(item);
                    setDistrictListOpen(false);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  className={`flex-row items-center justify-between px-4 py-2.5 ${
                    selected ? 'bg-blue-50 dark:bg-blue-500/10' : ''
                  }`}
                >
                  <Text className={`text-sm ${selected ? `font-bold ${ink.accent}` : ink.body}`}>{item}</Text>
                  {selected && <Feather name="check" size={16} color={theme.accent} />}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}
        <View className="h-4" />
      </View>
    </BottomSheet>
  );
};
