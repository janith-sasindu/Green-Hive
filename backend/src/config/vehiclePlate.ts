import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

function key() {
  const value = process.env.VEHICLE_PLATE_ENCRYPTION_KEY;
  if (!value || !/^[a-f0-9]{64}$/i.test(value)) {
    throw new Error('VEHICLE_PLATE_ENCRYPTION_KEY must contain 64 hexadecimal characters.');
  }
  return Buffer.from(value, 'hex');
}

export function encryptVehiclePlate(plate: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(plate, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('hex'), cipher.getAuthTag().toString('hex'), encrypted.toString('hex')].join(':');
}

export function decryptVehiclePlate(value: string | null | undefined) {
  if (!value?.startsWith('v1:')) return value ?? '';
  const [, iv, tag, encrypted] = value.split(':');
  if (!iv || !tag || !encrypted) return '';
  try {
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'hex'));
    decipher.setAuthTag(Buffer.from(tag, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(encrypted, 'hex')), decipher.final()]).toString('utf8');
  } catch (error) {
    console.warn('Unable to decrypt vehicle plate:', (error as Error).message);
    return '';
  }
}
