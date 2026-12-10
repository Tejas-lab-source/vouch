// @ts-check
import * as ImagePicker from 'expo-image-picker';

/**
 * One image from the library, without its EXIF block (the server strips metadata as well).
 * Null when the person cancels.
 */
export async function pickImage() {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    exif: false,
    quality: 1,
  });
  return result.canceled ? null : (result.assets[0] ?? null);
}
