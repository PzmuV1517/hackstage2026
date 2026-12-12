import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import { nativeMetadata, recording, type Recording } from './recording';

export type Selection = {
  uri: string;
  name: string;
  bytes?: number;
  metadata: Recording;
  file: File | { uri: string; name: string; type: string };
};

function videoType(name: string, mimeType?: string | null) {
  if (mimeType?.startsWith('video/')) return mimeType;
  if (/\.mov$/i.test(name)) return 'video/quicktime';
  if (/\.(mp4|m4v)$/i.test(name)) return 'video/mp4';
  if (/\.webm$/i.test(name)) return 'video/webm';
  throw new Error('Choose a video file.');
}

export async function selectFile(selected: File): Promise<Selection> {
  if (!selected.size) throw new Error('This file is empty. Choose another video.');
  const type = videoType(selected.name, selected.type);
  const file = type === selected.type ? selected : new File([selected], selected.name, { type });
  const metadata = await recording(file).catch(() => ({}));
  return { uri: URL.createObjectURL(file), name: file.name, file, bytes: file.size, metadata };
}

export async function pickVideo(): Promise<Selection | null> {
  if (Platform.OS === 'web') {
    // Keep the original File. Reading a concert recording as base64 can exhaust browser memory.
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'video/*,.mov,.mp4';
    const selected = await new Promise<File | null>(resolve => {
      input.onchange = () => resolve(input.files?.[0] ?? null);
      input.oncancel = () => resolve(null);
      input.click();
    });
    if (!selected) return null;
    return selectFile(selected);
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['videos'],
    exif: true,
    shouldDownloadFromNetwork: true,
    videoExportPreset: ImagePicker.VideoExportPreset.Passthrough,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  const name = asset.fileName || asset.uri.split('/').pop() || 'video.mp4';
  const type = videoType(name, asset.mimeType);
  return { uri: asset.uri, name, file: { uri: asset.uri, name, type }, bytes: asset.fileSize,
    metadata: { ...nativeMetadata(asset.exif), seconds: asset.duration ? asset.duration / 1000 : undefined } };
}
