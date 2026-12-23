import { TransporterMarketplaceScreen } from '../screens/transporter/TransporterMarketplaceScreen';
import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import WelcomeScreen from '../screens/auth/WelcomeScreen';
import RoleSelectionScreen from '../screens/auth/RoleSelectionScreen';
import CreateAccountScreen from '../screens/auth/CreateAccountScreen';
import AccountDetailsScreen from '../screens/auth/AccountDetailsScreen';
import LoginScreen from '../screens/auth/LoginScreen';
import { FarmerHomeScreen } from '../screens/farmer/FarmerHomeScreen';
import SellerNavigator from './SellerNavigator';
import { MessagesScreen } from '../screens/chat/MessagesScreen';
import { ChatScreen, type ChatScreenParams } from '../screens/chat/ChatScreen';
import {
  TransporterHomeScreen,
  TransporterAvailableJobsScreen,
  TransporterNotificationsScreen,
  TransporterSubmitOfferScreen,
  TransporterOfferSubmittedScreen,
  TransporterActiveJobScreen,
  TransporterProfileScreen,
  TransporterEditProfileScreen,
  TransporterBankDetailsScreen,
  TransporterNotificationSettingsScreen,
  TransporterMyOffersScreen,
  TransporterConfirmPickupScreen,
  TransporterConfirmDeliveryScreen,
  TransporterVehicleLicenseScreen,
  TransporterHelpSupportScreen,
} from '../screens/transporter';

export type RootStackParamList = {
  Welcome: undefined;
  Login: undefined;
  LoginScreen: undefined;
  RoleSelection: {
    googleIdToken?: string;
    googleAccessToken?: string;
    googleProfile?: { name?: string; email?: string; avatarUrl?: string | null };
  } | undefined;
  RoleSelectionScreen: {
    googleIdToken?: string;
    googleAccessToken?: string;
    googleProfile?: { name?: string; email?: string; avatarUrl?: string | null };
  } | undefined;
  CreateAccount: { role?: string; googleIdToken?: string; googleAccessToken?: string } | undefined;
  CreateAccountScreen: { role?: string; googleIdToken?: string; googleAccessToken?: string } | undefined;
  AccountDetailsScreen: {
    role: string;
    isGoogleSignup?: boolean;
    googleIdToken?: string;
    googleAccessToken?: string;
    googleProfile?: { name?: string; email?: string; avatarUrl?: string | null };
  };
  AccountDetails: {
    role: string;
    isGoogleSignup?: boolean;
    googleIdToken?: string;
    googleAccessToken?: string;
    googleProfile?: { name?: string; email?: string; avatarUrl?: string | null };
  };
  IdentityVerificationScreen: { role?: string } | undefined;
  IdentityVerification: { role?: string } | undefined;
  FarmerHome: { user?: any; userName?: string } | undefined;
  SellerHome: undefined;
  Messages: undefined;
  Chat: ChatScreenParams;
  TransporterHome: undefined;
  TransporterMarketplace: undefined;
  TransporterAvailableJobs: undefined;
  TransporterNotifications: undefined;
  TransporterSubmitOffer: { job?: any } | undefined;
  TransporterOfferSubmitted: { job?: any; offerData?: any } | undefined;
  TransporterActiveJob: { job?: any } | undefined;
  TransporterProfile: undefined;
  TransporterEditProfile: undefined;
  TransporterBankDetails: undefined;
  TransporterNotificationSettings: undefined;
  TransporterMyOffers: undefined;
  TransporterConfirmPickup: { job?: any } | undefined;
  TransporterConfirmDelivery: { job?: any } | undefined;
  TransporterVehicleLicense: undefined;
  TransporterHelpSupport: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

export default function RootNavigator() {
  return (
    <Stack.Navigator
      initialRouteName="Welcome"
      screenOptions={{ headerShown: false }}
    >
      <Stack.Screen name="Welcome" component={WelcomeScreen} />
      <Stack.Screen name="Login" component={LoginScreen} />
      <Stack.Screen name="LoginScreen" component={LoginScreen} />

      <Stack.Screen name="RoleSelection" component={RoleSelectionScreen} />
      <Stack.Screen name="RoleSelectionScreen" component={RoleSelectionScreen} />

      <Stack.Screen name="CreateAccount" component={CreateAccountScreen} />
      <Stack.Screen name="CreateAccountScreen" component={CreateAccountScreen} />

      <Stack.Screen name="AccountDetailsScreen" component={AccountDetailsScreen} />
      <Stack.Screen name="AccountDetails" component={AccountDetailsScreen} />
      <Stack.Screen
        name="IdentityVerificationScreen"
        component={AccountDetailsScreen}
      />
      <Stack.Screen
        name="IdentityVerification"
        component={AccountDetailsScreen}
      />
      <Stack.Screen
        name="FarmerHome"
        component={FarmerHomeScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen name="SellerHome" component={SellerNavigator} />
      <Stack.Screen
        name="Messages"
        component={MessagesScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="Chat"
        component={ChatScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="TransporterHome"
        component={TransporterHomeScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen name="TransporterMarketplace" component={TransporterMarketplaceScreen} />
      <Stack.Screen
        name="TransporterAvailableJobs"
        component={TransporterAvailableJobsScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="TransporterNotifications"
        component={TransporterNotificationsScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="TransporterSubmitOffer"
        component={TransporterSubmitOfferScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="TransporterOfferSubmitted"
        component={TransporterOfferSubmittedScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="TransporterActiveJob"
        component={TransporterActiveJobScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="TransporterProfile"
        component={TransporterProfileScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="TransporterEditProfile"
        component={TransporterEditProfileScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="TransporterBankDetails"
        component={TransporterBankDetailsScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="TransporterNotificationSettings"
        component={TransporterNotificationSettingsScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="TransporterMyOffers"
        component={TransporterMyOffersScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="TransporterConfirmPickup"
        component={TransporterConfirmPickupScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="TransporterConfirmDelivery"
        component={TransporterConfirmDeliveryScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="TransporterVehicleLicense"
        component={TransporterVehicleLicenseScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="TransporterHelpSupport"
        component={TransporterHelpSupportScreen}
        options={{ headerShown: false }}
      />
    </Stack.Navigator>
  );
}
