import { requireOptionalNativeModule } from 'expo';

/** iOS only; null on Android, which needs neither call. */
export default requireOptionalNativeModule<{ allow(): Promise<void>; chime(): void }>(
  'RecordingFeedback',
);
