import { Platform } from 'react-native';
import * as fs from 'expo-file-system/legacy';
import { printToFileAsync } from 'expo-print';
import { shareAsync } from 'expo-sharing';
import { saveInvoice } from '../src/utils/saveInvoice';

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('expo-print', () => ({
  printToFileAsync: jest.fn().mockResolvedValue({ uri: 'file:///cache/temp.pdf', base64: 'JVBERg==' }),
}));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({
  StorageAccessFramework: {
    requestDirectoryPermissionsAsync: jest.fn().mockResolvedValue({ granted: true, directoryUri: 'content://folder' }),
    createFileAsync: jest.fn().mockResolvedValue('content://invoice'),
  },
  EncodingType: { Base64: 'base64' },
  writeAsStringAsync: jest.fn(),
  moveAsync: jest.fn(),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
}));

const input = { html: '<p>Invoice</p>', filename: 'GH-123-product-TX-500' };

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(Platform, { OS: 'android' });
});

it('saves the generated PDF to the chosen Android folder and cleans the cache', async () => {
  await expect(saveInvoice(input)).resolves.toBe('saved');
  expect(fs.StorageAccessFramework.createFileAsync).toHaveBeenCalledWith('content://folder', input.filename, 'application/pdf');
  expect(fs.writeAsStringAsync).toHaveBeenCalledWith('content://invoice', 'JVBERg==', { encoding: 'base64' });
  expect(fs.deleteAsync).toHaveBeenCalledWith('file:///cache/temp.pdf', { idempotent: true });
});

it('does nothing if the seller cancels the folder picker', async () => {
  jest.mocked(fs.StorageAccessFramework.requestDirectoryPermissionsAsync).mockResolvedValueOnce({ granted: false });
  await expect(saveInvoice(input)).resolves.toBeUndefined();
  expect(printToFileAsync).not.toHaveBeenCalled();
});

it('reports write errors and removes the failed document', async () => {
  jest.mocked(fs.writeAsStringAsync).mockRejectedValueOnce(new Error('Full'));
  await expect(saveInvoice(input)).rejects.toThrow('Full');
  expect(fs.deleteAsync).toHaveBeenCalledWith('content://invoice', { idempotent: true });
  expect(fs.deleteAsync).toHaveBeenCalledWith('file:///cache/temp.pdf', { idempotent: true });
});

it('offers a named PDF for Save to Files on iOS', async () => {
  Object.assign(Platform, { OS: 'ios' });
  await saveInvoice(input);
  const uri = 'file:///cache/' + input.filename + '.pdf';
  expect(shareAsync).toHaveBeenCalledWith(uri, expect.objectContaining({ mimeType: 'application/pdf' }));
  expect(fs.deleteAsync).toHaveBeenCalledWith(uri, { idempotent: true });
});
