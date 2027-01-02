import React, { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppHeader } from '../../components/seller/AppHeader';
import { Card, Chip, FormField, PrimaryButton, Screen, ink } from '../../components/seller/ui';
import { PRODUCT_CATEGORIES } from '../../constants/productCategories';
import { useSeller } from '../../context/SellerContext';
import { useSellerNavigation } from '../../hooks/useSellerNavigation';
import { DeliveryMethodPicker } from '../../components/seller/DeliveryMethodPicker';
import type { DeliveryMethod, ProductCategory } from '../../types/seller';
import { addDays, formatDate, formatLkr, toDateString } from '../../utils/format';
import { parsePositiveNumber } from '../../utils/validation';

const DEADLINE_OPTIONS = [
  { days: 3, label: 'In 3 days' },
  { days: 7, label: 'In 1 week' },
  { days: 14, label: 'In 2 weeks' },
  { days: 30, label: 'In 1 month' },
];

const MIN_NAME_LENGTH = 2;
const MIN_LOCATION_LENGTH = 5;
const MAX_LOCATION_LENGTH = 150;
const MAX_QUANTITY_KG = 100000;
const MAX_PRICE_PER_KG = 100000;
const MAX_DESCRIPTION_LENGTH = 300;

type FieldErrors = Partial<
  Record<'productName' | 'quantity' | 'maxBudget' | 'deliveryMethod' | 'deliveryLocation' | 'description', string>
>;

export const CreateRequirementScreen = () => {
  const navigation = useSellerNavigation();
  const insets = useSafeAreaInsets();
  const { createRequirement } = useSeller();

  const [productName, setProductName] = useState('');
  const [category, setCategory] = useState<ProductCategory>(PRODUCT_CATEGORIES[0]);
  const [quantity, setQuantity] = useState('');
  const [maxBudget, setMaxBudget] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod | null>(null);
  const needsTransport = deliveryMethod === 'TRANSPORTATION';
  const [deliveryLocation, setDeliveryLocation] = useState('');
  const [deadlineDays, setDeadlineDays] = useState(DEADLINE_OPTIONS[1].days);
  const [description, setDescription] = useState('');
  // Errors appear after the first submit attempt, then update as the seller corrects each field
  const [showErrors, setShowErrors] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const quantityKg = parsePositiveNumber(quantity);
  const maxBudgetPerKg = parsePositiveNumber(maxBudget);
  const deadlineDate = toDateString(addDays(new Date(), deadlineDays));

  const errors: FieldErrors = {};
  if (productName.trim().length < MIN_NAME_LENGTH) errors.productName = 'Enter the product you need (at least 2 letters).';
  if (quantityKg === null) errors.quantity = 'Enter the quantity in kg.';
  else if (quantityKg > MAX_QUANTITY_KG) errors.quantity = `Quantity cannot be more than ${MAX_QUANTITY_KG} kg.`;
  if (maxBudgetPerKg === null) errors.maxBudget = 'Enter the most you will pay per kg.';
  else if (maxBudgetPerKg > MAX_PRICE_PER_KG) errors.maxBudget = `Price cannot be more than Rs. ${MAX_PRICE_PER_KG} per kg.`;
  if (!deliveryMethod) errors.deliveryMethod = 'Choose how you will receive the goods.';
  if (needsTransport && deliveryLocation.trim().length < MIN_LOCATION_LENGTH) {
    errors.deliveryLocation = 'Enter the exact delivery address (at least 5 characters).';
  } else if (needsTransport && deliveryLocation.trim().length > MAX_LOCATION_LENGTH) {
    errors.deliveryLocation = `Delivery address must be ${MAX_LOCATION_LENGTH} characters or fewer.`;
  }
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    errors.description = `Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer.`;
  }
  const visibleErrors: FieldErrors = showErrors ? errors : {};

  const handleSubmit = async () => {
    if (!deliveryMethod || Object.keys(errors).length > 0 || quantityKg === null || maxBudgetPerKg === null) {
      setShowErrors(true);
      return;
    }
    if (isSubmitting) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const requirement = await createRequirement({
        productName,
        category,
        quantityNeededKg: quantityKg,
        maxBudgetPerKg,
        deliveryMethod,
        deliveryLocation: needsTransport ? deliveryLocation.trim() : '',
        description,
        deadlineDate,
      });
      navigation.replace('RequirementDetail', { requirementId: requirement.id });
    } catch (error) {
      setIsSubmitting(false);
      setSubmitError(error instanceof Error ? error.message : 'The requirement could not be posted. Please try again.');
    }
  };

  return (
    <Screen>
      <AppHeader title="Create Requirement" showBack />
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 24 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
      >
        <Text className={`mb-4 text-sm leading-5 ${ink.muted}`}>
          Describe what you need. Farmers who can supply it will send you fulfillment requests to review.
        </Text>

        <Card className="p-4">
          <FormField
            label="Product"
            icon="shopping-bag"
            value={productName}
            onChangeText={setProductName}
            placeholder="e.g. Carrots"
            autoCapitalize="words"
            error={visibleErrors.productName}
          />

          <Text className={`mb-2 text-xs font-semibold ${ink.body}`}>Category</Text>
          <View className="mb-4 flex-row flex-wrap gap-2">
            {PRODUCT_CATEGORIES.map((item) => (
              <Chip key={item} label={item} active={category === item} onPress={() => setCategory(item)} />
            ))}
          </View>

          <View className="flex-row gap-3">
            <View className="flex-1">
              <FormField
                label="Quantity needed"
                value={quantity}
                onChangeText={setQuantity}
                placeholder="0"
                keyboardType="decimal-pad"
                suffix="kg"
                error={visibleErrors.quantity}
              />
            </View>
            <View className="flex-1">
              <FormField
                label="Max price per kg"
                value={maxBudget}
                onChangeText={setMaxBudget}
                placeholder="0"
                keyboardType="decimal-pad"
                suffix="Rs."
                error={visibleErrors.maxBudget}
              />
            </View>
          </View>
          {quantityKg !== null && maxBudgetPerKg !== null && (
            <Text className={`-mt-1 mb-4 text-xs ${ink.faint}`}>
              Maximum budget: {formatLkr(quantityKg * maxBudgetPerKg)}
            </Text>
          )}

          <Text className={`mb-2 text-xs font-semibold ${ink.body}`}>Delivery method *</Text>
          <View className="mb-4">
            <DeliveryMethodPicker value={deliveryMethod} onChange={setDeliveryMethod} />
            {visibleErrors.deliveryMethod && (
              <Text accessibilityRole="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">{visibleErrors.deliveryMethod}</Text>
            )}
          </View>
          {needsTransport && (
            <FormField
              label="Delivery address *"
              icon="map-pin"
              value={deliveryLocation}
              onChangeText={setDeliveryLocation}
              placeholder="Street address and town"
              maxLength={MAX_LOCATION_LENGTH}
              error={visibleErrors.deliveryLocation}
            />
          )}

          <Text className={`mb-2 text-xs font-semibold ${ink.body}`}>Needed by</Text>
          <View className="flex-row flex-wrap gap-2">
            {DEADLINE_OPTIONS.map((option) => (
              <Chip
                key={option.days}
                label={option.label}
                active={deadlineDays === option.days}
                onPress={() => setDeadlineDays(option.days)}
              />
            ))}
          </View>
          <Text className={`mb-4 mt-2 text-xs ${ink.faint}`}>
            Farmers can respond until {formatDate(deadlineDate)}.
          </Text>

          <FormField
            label="Description (optional)"
            value={description}
            onChangeText={setDescription}
            placeholder="Quality, grade, packing or any other details"
            multiline
            error={visibleErrors.description ?? (description.length > 240 ? `${description.length}/${MAX_DESCRIPTION_LENGTH}` : undefined)}
          />
        </Card>
      </ScrollView>

      <View
        style={{ paddingBottom: Math.max(insets.bottom, 12) }}
        className="border-t border-gray-100 bg-white px-4 pt-3 dark:border-slate-700 dark:bg-slate-800"
      >
        {submitError && <Text className="mb-2 text-center text-sm font-semibold text-red-600">{submitError}</Text>}
        <PrimaryButton label="Post Requirement" onPress={handleSubmit} loading={isSubmitting} disabled={isSubmitting} />
      </View>
    </Screen>
  );
};
