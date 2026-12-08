import { callPlugin, isNativeApp } from './native-bridge';

export interface NativePhotoResult {
  /** Data URL (base64) or file path depending on the resultType requested. */
  dataUrl?: string;
  path?: string;
  webPath?: string;
  format: 'jpeg' | 'png';
}

export interface CameraOptions {
  /** 'camera' | 'photos' - default camera */
  source?: 'camera' | 'photos';
  /** Whether to let the user edit/crop the photo. */
  allowEditing?: boolean;
  /** 'base64' | 'uri' | 'dataUrl' */
  resultType?: 'base64' | 'uri' | 'dataUrl';
  /** JPEG quality 0-100. */
  quality?: number;
}

/**
 * Capture or select a photo using the native iOS camera/photo library.
 * Falls back to a standard file input in a browser.
 */
export async function captureNativePhoto(
  options: CameraOptions = {}
): Promise<NativePhotoResult | undefined> {
  if (!isNativeApp()) {
    console.warn('[FrogOS Native] captureNativePhoto called outside native app.');
    return undefined;
  }

  return callPlugin<NativePhotoResult>('Camera', 'getPhoto', {
    quality: options.quality ?? 90,
    allowEditing: options.allowEditing ?? false,
    resultType: options.resultType ?? 'dataUrl',
    source: options.source === 'photos' ? 'PHOTOS' : 'CAMERA',
    saveToGallery: false,
  });
}

/**
 * Request camera permission. Call this before the first capture so the user
 * sees a clear in-app rationale before the iOS system prompt.
 */
export async function requestCameraPermissions(): Promise<void> {
  if (!isNativeApp()) return;
  await callPlugin<unknown>('Camera', 'requestPermissions');
}
