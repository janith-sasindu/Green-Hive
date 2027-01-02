import React from 'react';
import { useTransporterTheme } from '../../context/TransporterThemeContext';
import { earliestDelivery, type DeliveryPickerProps } from '../../utils/deliveryEstimate';
import { toDateString } from '../../utils/format';

const localValue = (date: Date) => `${toDateString(date)}T${date.toTimeString().slice(0, 5)}`;

export function DeliveryPicker({ value, pickup, onChange, disabled }: DeliveryPickerProps) {
  const { isDark } = useTransporterTheme();
  return (
    <input
      type="datetime-local"
      aria-label="Estimated delivery date and time"
      disabled={disabled}
      min={localValue(earliestDelivery(pickup))}
      value={value ? localValue(value) : ''}
      onChange={event => onChange(event.target.value ? new Date(event.target.value) : null)}
      style={{ colorScheme: isDark ? 'dark' : 'light', padding: 12, borderRadius: 16, border: '1px solid #94a3b8' }}
    />
  );
}
