import { NativeModule, requireOptionalNativeModule } from 'expo';

import { ICloudKvModuleEvents } from './ICloudKv.types';

declare class ICloudKvModule extends NativeModule<ICloudKvModuleEvents> {
  isSignedIn(): boolean;
  getString(key: string): string | null;
  setString(key: string, value: string): void;
  synchronize(): boolean;
}

// iOS only. On Android (and in Expo Go) this is null and the app keeps progress on the device only.
export default requireOptionalNativeModule<ICloudKvModule>('ICloudKv');
