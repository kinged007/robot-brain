import { Camera as ExpoCamera, CameraView } from 'expo-camera';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Camera, Photo } from '../brain/types';
import { createStore } from '../ui/createStore';

const LONGEST_SIDE = 1024;
const TIMEOUT_MS = 10000;
// Lets the exposure settle after the preview starts.
const SETTLE_MS = 500;

type Request = { resolve: (photo: Photo) => void; reject: (error: Error) => void };

const request = createStore<Request | null>(null);
let hosts = 0;
let busy = false;
let asking = false;

/** Android reports the app as in the background while the permission dialog is open. */
export const isAskingForCamera = () => asking;

export const useTakingPhoto = () => useSyncExternalStore(request.subscribe, request.get) !== null;

function abortError(): Error {
  const error = new Error('Cancelled');
  error.name = 'AbortError';
  return error;
}

function remove(uri: string): void {
  const file = new File(uri);
  if (file.exists) file.delete();
}

async function capture(view: CameraView): Promise<Photo> {
  const picture = await view.takePictureAsync({ quality: 0.9, shutterSound: false });
  try {
    const context = ImageManipulator.manipulate(picture.uri);
    if (Math.max(picture.width, picture.height) > LONGEST_SIDE) {
      context.resize(
        picture.width > picture.height ? { width: LONGEST_SIDE } : { height: LONGEST_SIDE },
      );
    }
    const image = await context.renderAsync();
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
    context.release();
    image.release();
    remove(saved.uri);
    if (!saved.base64) throw new Error('The photo could not be read');
    return { base64: saved.base64, mediaType: 'image/jpeg' };
  } finally {
    remove(picture.uri);
  }
}

async function allowed(): Promise<boolean> {
  const current = await ExpoCamera.getCameraPermissionsAsync();
  if (current.granted || !current.canAskAgain) return current.granted;
  asking = true;
  try {
    return (await ExpoCamera.requestCameraPermissionsAsync()).granted;
  } finally {
    asking = false;
  }
}

export const camera: Camera = {
  async takePhoto(signal) {
    if (!hosts) throw new Error('The camera is only available in Bot mode and Chat');
    if (busy) throw new Error('The camera is busy');
    busy = true;
    try {
      if (!(await allowed())) {
        throw new Error('Camera permission denied. Allow it in the system settings.');
      }
      if (signal.aborted) throw abortError();
      return await new Promise<Photo>((resolve, reject) => {
        const finish = () => {
          clearTimeout(timer);
          signal.removeEventListener('abort', abort);
          // A late failure of an aborted photo must not remove the request that followed it.
          if (request.get() === own) request.set(null);
        };
        const fail = (error: Error) => {
          finish();
          reject(error);
        };
        const abort = () => fail(abortError());
        const timer = setTimeout(() => fail(new Error('The camera did not respond')), TIMEOUT_MS);
        signal.addEventListener('abort', abort);
        const own: Request = {
          resolve: (photo) => {
            finish();
            resolve(photo);
          },
          reject: fail,
        };
        request.set(own);
      });
    } finally {
      busy = false;
    }
  },
};

/** Shows a small preview while a photo is taken. The camera is off the rest of the time. */
export function CameraHost({ facing }: { facing: 'front' | 'back' }) {
  const current = useSyncExternalStore(request.subscribe, request.get);
  const view = useRef<CameraView>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    hosts++;
    return () => {
      hosts--;
      if (!hosts) request.get()?.reject(new Error('The camera was closed'));
    };
  }, []);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [current],
  );

  if (!current) return null;

  const onReady = () => {
    timer.current = setTimeout(() => {
      if (!view.current) return;
      capture(view.current).then(current.resolve, current.reject);
    }, SETTLE_MS);
  };

  return (
    <View style={styles.preview} pointerEvents="none">
      <CameraView
        ref={view}
        style={StyleSheet.absoluteFill}
        facing={facing}
        animateShutter={false}
        onCameraReady={onReady}
        onMountError={() => current.reject(new Error('The camera could not be started'))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { position: 'absolute', right: 12, bottom: 56, width: 72, height: 96, overflow: 'hidden' },
});
