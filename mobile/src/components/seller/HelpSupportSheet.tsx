// Bottom sheet with Help & Support FAQs for the seller.
import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { BottomSheet } from './BottomSheet';
import { useSellerTheme } from './theme';
import { PrimaryButton, ink } from './ui';

const FAQS = [
  {
    question: 'How do Green Hive order payments work?',
    answer:
      'Green Hive records your order total and tracks delivery milestones in the app. Payments are settled directly between buyer, farmer, and transporter once pickup or delivery is confirmed.',
  },
  {
    question: 'When is the farmer settled?',
    answer:
      'With transportation, the product payment milestone is marked settled when the transporter confirms pickup. With self pickup, it is marked settled when you confirm that you received the goods.',
  },
  {
    question: 'When is the transporter settled?',
    answer:
      'The transportation fee is agreed when you approve a transporter offer and marked settled after delivery is confirmed.',
  },
  {
    question: 'How do I arrange transportation?',
    answer:
      'Choose “Transportation Required” at checkout. A transport job is created, transporters submit their costs, and you approve the offer that suits you from the Transport tab.',
  },
  {
    question: 'What if I cannot find the product I need?',
    answer:
      'Post a requirement with the product, quantity and your maximum price. Farmers who can supply it send fulfillment requests that you can accept or reject.',
  },
];

interface HelpSupportSheetProps {
  visible: boolean;
  onClose: () => void;
}

export const HelpSupportSheet = ({ visible, onClose }: HelpSupportSheetProps) => {
  const theme = useSellerTheme();
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Help & Support"
      icon="help-circle"
      footer={<PrimaryButton label="Got it" onPress={onClose} />}
    >
      {FAQS.map((faq, index) => {
        const open = openIndex === index;
        return (
          <TouchableOpacity
            key={faq.question}
            onPress={() => setOpenIndex(open ? null : index)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            className="border-b border-gray-100 px-5 py-3.5 dark:border-slate-700"
          >
            <View className="flex-row items-center">
              <Text className={`flex-1 pr-3 text-sm font-semibold ${ink.strong}`}>{faq.question}</Text>
              <Feather name={open ? 'chevron-up' : 'chevron-down'} size={18} color={theme.iconMuted} />
            </View>
            {open && <Text className={`mt-2 text-sm leading-5 ${ink.body}`}>{faq.answer}</Text>}
          </TouchableOpacity>
        );
      })}
      <Text className={`px-5 py-4 text-xs leading-5 ${ink.muted}`}>
        Problems with an order, a payment or another user are reviewed by the Green Hive admin team. Keep your
        order number ready when you report an issue.
      </Text>
    </BottomSheet>
  );
};
