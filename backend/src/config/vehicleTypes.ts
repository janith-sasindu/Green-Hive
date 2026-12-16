export const vehicleTypes = ["Pickup Truck", "Small Lorry", "Large Lorry", "Refrigerated Truck", "Three-Wheeler"] as const;

const legacyTypes: Record<string, string> = {
  'Lorry - 3 Ton': 'Large Lorry',
  'Mini Lorry - 1.5 Ton': 'Small Lorry',
  'Heavy Lorry - 5 Ton': 'Large Lorry',
};

export function normalizeVehicleType(type: unknown) {
  if (typeof type !== 'string') return undefined;
  const value = type.trim();
  if (vehicleTypes.some(option => option === value)) return value;
  return Object.prototype.hasOwnProperty.call(legacyTypes, value) ? legacyTypes[value] : undefined;
}
