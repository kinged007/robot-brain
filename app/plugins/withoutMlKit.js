const { AndroidConfig, withAndroidManifest, withGradleProperties } = require('expo/config-plugins');

// The app scans neither barcodes nor documents. ML Kit has to stay out of it for privacy.
const DEPENDENCIES = 'com.google.mlkit.vision.DEPENDENCIES';

module.exports = function withoutMlKit(config) {
  // expo-camera declares this metadata itself, which makes Google Play download the scanner module.
  config = withAndroidManifest(config, (mod) => {
    const { Manifest } = AndroidConfig;
    Manifest.ensureToolsAvailable(mod.modResults);
    const application = Manifest.getMainApplicationOrThrow(mod.modResults);
    Manifest.removeMetaDataItemFromMainApplication(application, DEPENDENCIES);
    application['meta-data'] = [
      ...(application['meta-data'] ?? []),
      { $: { 'android:name': DEPENDENCIES, 'tools:node': 'remove' } },
    ];
    return mod;
  });

  // The expo-camera config plugin has an option for the barcode scanner only.
  return withGradleProperties(config, (mod) => {
    AndroidConfig.BuildProperties.updateAndroidBuildProperty(
      mod.modResults,
      'expo.camera.document-scanner-enabled',
      'false',
    );
    return mod;
  });
};
