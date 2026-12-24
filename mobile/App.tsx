import "./global.css";
import React, { useEffect } from "react";
import { Linking } from "react-native";
import { StripeProvider, useStripe } from "@stripe/stripe-react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { NavigationContainer } from "@react-navigation/native";
import RootNavigator from "./src/navigation/RootNavigator";
import { ChatProvider } from "./src/context/ChatContext";
import { TransporterThemeProvider } from "./src/context/TransporterThemeContext";

function StripeRedirects() {
  const { handleURLCallback } = useStripe();
  useEffect(() => {
    const handle = (url: string | null | undefined) => {
      if (url?.startsWith("greenhive://stripe-redirect")) void handleURLCallback(url);
    };
    void Linking.getInitialURL().then(handle);
    const subscription = Linking.addEventListener("url", event => handle(event.url));
    return () => subscription.remove();
  }, [handleURLCallback]);
  return null;
}

export default function App() {
  return (
    <StripeProvider publishableKey={process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY || ""} urlScheme="greenhive">
      <StripeRedirects />
      <SafeAreaProvider>
        <TransporterThemeProvider>
          <ChatProvider>
            <NavigationContainer>
              <RootNavigator />
            </NavigationContainer>
          </ChatProvider>
        </TransporterThemeProvider>
      </SafeAreaProvider>
    </StripeProvider>
  );
}


