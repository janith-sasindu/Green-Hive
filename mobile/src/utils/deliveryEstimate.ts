import { parseDateString } from './format';

// The jobs API sends local calendar dates and 12-hour times, not ISO timestamps.
export function earliestDelivery(pickup: string, now = new Date()): Date {
  const parts = /^(\d{4}-\d{2}-\d{2})\s+(?:at|·)\s+(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(pickup.trim());
  let lowerBound = now.getTime();
  if (parts) {
    const [, day, hour, minute, period] = parts;
    const scheduled = parseDateString(day);
    scheduled.setHours(Number(hour) % 12 + (period.toUpperCase() === 'PM' ? 12 : 0), Number(minute), 0, 0);
    lowerBound = Math.max(lowerBound, scheduled.getTime());
  }
  // The clock picker has minute precision. Delivery must follow pickup.
  return new Date((Math.floor(lowerBound / 60000) + 1) * 60000);
}

export interface DeliveryPickerProps {
  value: Date | null;
  onChange: (value: Date | null) => void;
  pickup: string;
  disabled: boolean;
}
