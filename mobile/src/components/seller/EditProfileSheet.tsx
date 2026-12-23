// Bottom sheet for editing the seller's contact details and location, with validation.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Feather, Ionicons } from '@expo/vector-icons';
import { DISTRICTS } from '../../constants/districts';
import { useSeller } from '../../context/SellerContext';
import { useEmailChangeVerification } from '../../hooks/useEmailChangeVerification';
import { EMAIL_VALIDATION_MESSAGE, isValidEmail, isValidPhone } from '../../utils/validation';
import { EmailOtpModal } from '../auth/EmailOtpModal';
import { WrongOtpModal } from '../auth/WrongOtpModal';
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

  const {
    emailChanged,
    newEmailVerified,
    isEmailReadyToSave,
    canClickVerify,
    emailVerificationToken,
    otpSending,
    otpVerifying,
    otpModalVisible,
    wrongOtpVisible,
    wrongOtpMessage,
    sendOtpError,
    setSendOtpError,
    sendOtp,
    verifyOtp,
    resetVerification,
    closeOtpModal,
    closeWrongOtp,
  } = useEmailChangeVerification(email, profile.email);

  // Start from the saved profile every time the sheet is opened
  useEffect(() => {
    if (!visible) return;
    setPhone(profile.phone);
    setEmail(profile.email);
    setLocation(profile.location || '');
    setDistrictListOpen(false);
    setShowErrors(false);
    resetVerification();
  }, [visible, profile, resetVerification]);

  const phoneError = isValidPhone(phone) ? undefined : 'Enter a valid phone number, e.g. +94 71 234 5678.';
  const emailFormatError = isValidEmail(email) ? undefined : EMAIL_VALIDATION_MESSAGE;
  const emailVerifyError =
    !emailFormatError && !isEmailReadyToSave
      ? 'Please verify your new email address with the OTP before saving changes.'
      : undefined;
  const displayedEmailError = sendOtpError || (showErrors ? emailFormatError || emailVerifyError : undefined);
  const locationError = location.trim().length >= 2 ? undefined : 'Enter your location (city or district).';

  const handleSave = () => {
    if (phoneError || emailFormatError || emailVerifyError || locationError) {
      setShowErrors(true);
      return;
    }
    updateProfile({
      phone: phone.trim(),
      email: email.trim(),
      location: location.trim(),
      emailVerificationToken: emailVerificationToken ?? undefined,
    });
    onClose();
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Edit Profile"
      overlay={
        <>
          <EmailOtpModal
            visible={otpModalVisible}
            email={email.trim().toLowerCase()}
            verifying={otpVerifying}
            resending={otpSending}
            inlineOverlay
            onConfirm={(code) => { void verifyOtp(code); }}
            onResend={sendOtp}
            onCancel={closeOtpModal}
          />
          <WrongOtpModal
            visible={wrongOtpVisible}
            message={wrongOtpMessage}
            inlineOverlay
            onClose={closeWrongOtp}
          />
        </>
      }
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
        <View className="mb-4">
          <FormField
            label="Email Address"
            icon="mail"
            value={email}
            onChangeText={(value) => {
              if (newEmailVerified) return;
              setEmail(value);
              if (sendOtpError) setSendOtpError('');
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!newEmailVerified}
            placeholder="name@example.com"
            rightIcon={
              newEmailVerified ? <Ionicons name="checkmark-circle" size={20} color="#16A34A" /> : undefined
            }
            error={displayedEmailError}
          />
          {emailChanged && (
            newEmailVerified ? (
              <View className="-mt-2 flex-row items-center">
                <Ionicons name="checkmark-circle" size={15} color="#16A34A" />
                <Text className="ml-1.5 text-xs font-semibold text-[#16A34A]">
                  New email verified
                </Text>
              </View>
            ) : (
              <TouchableOpacity
                onPress={() => { void sendOtp(); }}
                disabled={!canClickVerify}
                activeOpacity={0.8}
                className={`-mt-2 h-10 flex-row items-center justify-center rounded-xl ${
                  canClickVerify ? 'bg-[#176B2C]' : 'bg-[#CBD5E1] dark:bg-slate-700'
                }`}
              >
                {otpSending ? (
                  <>
                    <ActivityIndicator size="small" color="#FFFFFF" />
                    <Text className="ml-2 text-xs font-bold text-white">Sending OTP...</Text>
                  </>
                ) : (
                  <>
                    <Ionicons
                      name="shield-checkmark-outline"
                      size={15}
                      color={canClickVerify ? '#FFFFFF' : '#64748B'}
                    />
                    <Text
                      className={`ml-1.5 text-xs font-bold ${
                        canClickVerify ? 'text-white' : 'text-[#64748B] dark:text-slate-400'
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
