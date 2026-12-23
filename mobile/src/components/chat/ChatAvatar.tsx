import React from 'react';
import { Image, Text, View } from 'react-native';
import { getInitial } from '../../utils/format';

interface ChatAvatarProps {
  name: string;
  avatarUrl?: string | null;
  isOnline?: boolean;
  size?: number;
  accentColor?: string;
}

export const ChatAvatar = ({
  name,
  avatarUrl,
  isOnline = false,
  size = 48,
  accentColor = '#166534',
}: ChatAvatarProps) => {
  const dotSize = Math.max(10, Math.round(size * 0.27));

  return (
    <View style={{ width: size, height: size }} className="relative">
      <View
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: accentColor }}
        className="items-center justify-center overflow-hidden border border-gray-200 dark:border-slate-700"
      >
        {avatarUrl ? (
          <Image
            source={{ uri: avatarUrl }}
            style={{ width: size, height: size }}
            resizeMode="cover"
          />
        ) : (
          <Text
            style={{ fontSize: Math.round(size * 0.38) }}
            className="font-bold text-white"
          >
            {getInitial(name)}
          </Text>
        )}
      </View>

      {isOnline && (
        <View
          style={{
            width: dotSize,
            height: dotSize,
            borderRadius: dotSize / 2,
          }}
          className="absolute bottom-0 right-0 border-2 border-white bg-emerald-500 dark:border-slate-800"
        />
      )}
    </View>
  );
};
