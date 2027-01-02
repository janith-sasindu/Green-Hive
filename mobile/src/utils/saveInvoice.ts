import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { printToFileAsync } from 'expo-print';
import { shareAsync } from 'expo-sharing';

export async function saveInvoice({ filename, html }: { filename: string; html: string }) {
  if (Platform.OS === 'web') {
    const preview = window.open('', '_blank');
    if (!preview) throw new Error('Preview blocked');
    preview.opener = null;
    preview.document.write(html);
    preview.document.close();
    preview.print();
    return;
  }

  const saf = FileSystem.StorageAccessFramework;
  const folder = Platform.OS === 'android' ? await saf.requestDirectoryPermissionsAsync() : null;
  if (folder && !folder.granted) return;

  const pdf = await printToFileAsync({ html, width: 595, height: 842, base64: !!folder });
  let temporary = pdf.uri;
  try {
    if (folder) {
      if (!pdf.base64) throw new Error('Empty PDF');
      const target = await saf.createFileAsync(folder.directoryUri, filename, 'application/pdf');
      try {
        await FileSystem.writeAsStringAsync(target, pdf.base64, { encoding: FileSystem.EncodingType.Base64 });
      } catch (error) {
        // The folder picker creates a new document before any bytes are written.
        await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {});
        throw error;
      }
      return 'saved';
    }
    const named = pdf.uri.slice(0, pdf.uri.lastIndexOf('/') + 1) + filename + '.pdf';
    await FileSystem.moveAsync({ from: pdf.uri, to: named });
    temporary = named;
    await shareAsync(named, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
  } finally {
    await FileSystem.deleteAsync(temporary, { idempotent: true }).catch(() => {});
  }
}
