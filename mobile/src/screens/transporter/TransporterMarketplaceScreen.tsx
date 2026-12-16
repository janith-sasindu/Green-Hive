import React, { useCallback, useState } from "react";
import { Image, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { apiClient, resolveProductImage, apiErrorMessage } from "../../api/client";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";

interface Listing {
  id: number;
  title: string;
  category: string;
  location: string;
  quantity_available: string;
  unit: string;
  farmer: string;
  image_url: string | null;
}

export function TransporterMarketplaceScreen({ navigation }: { navigation: { goBack: () => void } }) {
  const [products, setProducts] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState("");
  const refresh = useCallback(async () => {
    try {
      const { data } = await apiClient.get<{ products: Listing[] }>("/transporter/marketplace");
      setProducts(data.products);
      setFailure("");
    } catch (error) {
      setFailure(apiErrorMessage(error, "Unable to refresh listings."));
    } finally {
      setLoading(false);
    }
  }, []);
  useLiveRefresh(refresh);

  return (
    <SafeAreaView className="flex-1 bg-slate-50">
      <View className="flex-row items-center gap-4 px-5 py-3">
        <TouchableOpacity onPress={navigation.goBack}><Text className="font-semibold text-green-800">Back</Text></TouchableOpacity>
        <Text className="text-xl font-bold text-slate-900">Farm listings</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        <Text className="text-sm text-slate-600">To submit a delivery quote, open Available Jobs after a seller requests transport.</Text>
        {loading && <Text>Loading listings...</Text>}
        {failure ? <TouchableOpacity onPress={() => void refresh()}><Text accessibilityRole="alert">{failure} Tap to retry.</Text></TouchableOpacity> : null}
        {!loading && !failure && !products.length && <Text>No farm listings are available.</Text>}
        {products.map(product => {
          const uri = resolveProductImage(product.image_url);
          return (
            <View key={product.id} className="rounded-xl bg-white p-4">
              {uri && <Image source={{ uri }} className="mb-3 h-32 w-full rounded-lg" resizeMode="cover" />}
              <Text className="font-bold text-slate-900">{product.title}</Text>
              <Text className="text-slate-600">{product.category} · {product.quantity_available} {product.unit}</Text>
              <Text className="text-slate-600">{product.farmer} · {product.location}</Text>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}
