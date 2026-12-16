import { Alert, Image } from "react-native";
import React, { useState } from "react";
import {
  Modal, View, Text, TextInput, TouchableOpacity,
  KeyboardAvoidingView, Platform, ScrollView,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";

export interface NewProduct {
  name: string;
  quantity: string;
  unitPrice: string;
  category: string;
  location: string;
  image?: string | null;
}

export type ListingDraft = Omit<NewProduct, "image"> & { imageUri?: string };

interface AddProductModalProps {
  visible: boolean;
  initial?: ListingDraft;
  onClose: () => void;
  isDark: boolean;
  onAdd: (product: NewProduct) => Promise<boolean>;
}

export const AddProductModal = ({ visible, initial, onClose, onAdd, isDark }: AddProductModalProps) => {
  const [name, setName]           = useState(initial?.name ?? "");
  const [quantity, setQuantity]   = useState(initial?.quantity ?? "");
  const [unitPrice, setUnitPrice] = useState(initial?.unitPrice ?? "");
  const [location, setLocation] = useState(initial?.location ?? "");
  const [category, setCategory]   = useState(initial?.category ?? "Vegetables");
  const [photo, setPhoto] = useState<{ uri: string; data?: string } | null>(initial?.imageUri ? { uri: initial.imageUri } : null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const pickPhoto = async (camera: boolean) => {
    try {
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        Alert.alert("Camera access required", "Choose a photo from your library or allow camera access.");
        return;
      }
      const options = { mediaTypes: ["images"] as ImagePicker.MediaType[], quality: 0.5, base64: true };
      const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset.base64 || asset.base64.length > 2_796_204) {
        Alert.alert("Photo too large", "Choose a JPG or PNG photo up to 2 MB.");
        return;
      }
      const mime = asset.base64.startsWith("iVBOR") ? "image/png" : "image/jpeg";
      setPhoto({ uri: asset.uri, data: "data:" + mime + ";base64," + asset.base64 });
    } catch {
      Alert.alert("Unable to open photos", "Please try again.");
    }
  };
  const categories = ["Vegetables", "Fruits", "Grains", "Spices"];

  const t = {
    sheetBg:      isDark ? "#1C2B1F" : "#FFFFFF",
    divider:      isDark ? "#2A3D2E" : "#F3F4F6",
    titleText:    isDark ? "#E8F5EA" : "#111827",
    subText:      isDark ? "#8DB898" : "#6B7280",
    label:        isDark ? "#A7D9B0" : "#4B5563",
    inputBg:      isDark ? "#172116" : "#F9FAFB",
    inputBorder:  isDark ? "#2A3D2E" : "#E5E7EB",
    inputText:    isDark ? "#E8F5EA" : "#111827",
    placeholder:  isDark ? "#4B7A54" : "#9CA3AF",
    closeBtnBg:   isDark ? "#2A3D2E" : "#F3F4F6",
    catInactiveBg:    isDark ? "#172116" : "#F9FAFB",
    catInactiveBorder:isDark ? "#2A3D2E" : "#E5E7EB",
    catInactiveText:  isDark ? "#8DB898" : "#4B5563",
    cancelBg:     isDark ? "#172116" : "#F9FAFB",
    cancelBorder: isDark ? "#2A3D2E" : "#E5E7EB",
    cancelText:   isDark ? "#A7D9B0" : "#374151",
  };

  const handleSave = async () => {
    if (saving) return;
    const amount = (value: string, minimum: number) =>
      /^\d+(\.\d{1,2})?$/.test(value.trim()) && Number(value) >= minimum && Number(value) <= 99999999.99;
    if (!name.trim()) return setFormError("Enter a product name.");
    if (!location.trim()) return setFormError("Enter the pickup location.");
    if (!amount(quantity, initial ? 0 : 0.01)) return setFormError("Enter a valid quantity with up to two decimal places.");
    if (!amount(unitPrice, 0.01)) return setFormError("Enter a positive price with up to two decimal places.");
    setFormError("");
    setSaving(true);
    try {
      await onAdd({ name: name.trim(), quantity: quantity.trim(), unitPrice: unitPrice.trim(), category, location: location.trim(),
        image: photo === null && initial ? null : photo?.data });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={() => { if (!saving) onClose(); }}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} className="flex-1 justify-end bg-black/50">
        <View style={{ backgroundColor: t.sheetBg }} className="rounded-t-[32px] p-6 max-h-[90%]">
          {/* Header */}
          <View className="flex-row items-center justify-between pb-4" style={{ borderBottomWidth: 1, borderBottomColor: t.divider }}>
            <View>
              <Text style={{ color: t.titleText }} className="text-xl font-bold">{initial ? "Edit Listing" : "Add New Product"}</Text>
              <Text style={{ color: t.subText }} className="text-xs mt-0.5">{initial ? "Update your marketplace listing" : "List your farm harvest on Green Hive"}</Text>
            </View>
            <TouchableOpacity onPress={onClose} disabled={saving} style={{ backgroundColor: t.closeBtnBg }} className="h-8 w-8 rounded-full items-center justify-center">
              <Ionicons name="close" size={20} color={isDark ? "#A7D9B0" : "#6B7280"} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} className="pt-4">
            {/* Category */}
            <Text style={{ color: t.label }} className="text-xs font-semibold mb-2">Category</Text>
            <View className="flex-row flex-wrap gap-2 mb-4">
              {categories.map((cat) => (
                <TouchableOpacity key={cat} onPress={() => setCategory(cat)}
                  style={category === cat
                    ? { backgroundColor: "#166534", borderColor: "#166534", borderWidth: 1 }
                    : { backgroundColor: t.catInactiveBg, borderColor: t.catInactiveBorder, borderWidth: 1 }}
                  className="px-3 py-1.5 rounded-full">
                  <Text style={{ color: category === cat ? "#FFFFFF" : t.catInactiveText }} className="text-xs font-medium">{cat}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Product Name */}
            <Text style={{ color: t.label }} className="text-xs font-semibold mb-1">Product Name *</Text>
            <TextInput
              placeholder="e.g. Fresh Cabbage, Red Potatoes"
              placeholderTextColor={t.placeholder}
              value={name} onChangeText={setName} maxLength={150}
              style={{ backgroundColor: t.inputBg, borderColor: t.inputBorder, borderWidth: 1, color: t.inputText }}
              className="rounded-xl px-4 py-3 text-sm mb-4"
            />
            <TextInput value={location} onChangeText={setLocation} maxLength={150} placeholder="Pickup location"
              className="mt-3 rounded-xl border border-gray-300 p-3" />


            {/* Quantity */}
            <Text style={{ color: t.label }} className="text-xs font-semibold mb-1">Available Quantity (kg) *</Text>
            <TextInput
              placeholder="e.g. 250"
              placeholderTextColor={t.placeholder}
              keyboardType="numeric" value={quantity} onChangeText={setQuantity}
              style={{ backgroundColor: t.inputBg, borderColor: t.inputBorder, borderWidth: 1, color: t.inputText }}
              className="rounded-xl px-4 py-3 text-sm mb-4"
            />

            {/* Price */}
            <Text style={{ color: t.label }} className="text-xs font-semibold mb-1">Unit Price (Rs. / kg) *</Text>
            <TextInput
              placeholder="e.g. 150"
              placeholderTextColor={t.placeholder}
              keyboardType="numeric" value={unitPrice} onChangeText={setUnitPrice}
              style={{ backgroundColor: t.inputBg, borderColor: t.inputBorder, borderWidth: 1, color: t.inputText }}
              className="rounded-xl px-4 py-3 text-sm mb-6"
            />

            <Text style={{ color: t.label }} className="text-xs font-semibold mb-2">Product photo (optional)</Text>
            {photo && <Image source={{ uri: photo.uri }} className="h-32 w-full rounded-xl mb-2" resizeMode="cover" />}
            <View className="flex-row gap-4 mb-5">
              <TouchableOpacity disabled={saving} onPress={() => Alert.alert("Product photo", "Choose a photo source.", [
                { text: "Camera", onPress: () => void pickPhoto(true) },
                { text: "Photo library", onPress: () => void pickPhoto(false) },
                { text: "Cancel", style: "cancel" },
              ])}>
                <Text style={{ color: t.titleText }} className="font-semibold">{photo ? "Change photo" : "Add photo"}</Text>
              </TouchableOpacity>
              {photo && <TouchableOpacity disabled={saving} onPress={() => setPhoto(null)}>
                <Text className="font-semibold text-red-600">Remove photo</Text>
              </TouchableOpacity>}
            </View>

            {formError ? <Text accessibilityRole="alert" className="mb-3 text-red-600">{formError}</Text> : null}

            {/* Actions */}
            <View className="flex-row gap-3 pb-6">
              <TouchableOpacity onPress={onClose} disabled={saving}
                style={{ backgroundColor: t.cancelBg, borderColor: t.cancelBorder, borderWidth: 1 }}
                className="flex-1 py-3.5 rounded-xl items-center justify-center">
                <Text style={{ color: t.cancelText }} className="text-sm font-semibold">Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleSave} disabled={saving} className="flex-1 py-3.5 rounded-xl bg-[#166534] items-center justify-center shadow-sm">
                <Text className="text-sm font-bold text-white">{saving ? "Saving..." : initial ? "Save Changes" : "Add Product"}</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};
