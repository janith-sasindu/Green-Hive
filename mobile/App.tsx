import "./global.css";
import React from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { NavigationContainer } from "@react-navigation/native";
import RootNavigator from "./src/navigation/RootNavigator";
import { ChatProvider } from "./src/context/ChatContext";
import { TransporterThemeProvider } from "./src/context/TransporterThemeContext";

export default function App() {
  return (
    <SafeAreaProvider>
      <TransporterThemeProvider>
        <ChatProvider>
          <NavigationContainer>
            <RootNavigator />
          </NavigationContainer>
        </ChatProvider>
      </TransporterThemeProvider>
    </SafeAreaProvider>
  );
}


