#!/usr/bin/env bash
# Builds a standalone arm64 release APK, signed with the template's debug keystore.
set -euo pipefail
cd "$(dirname "$0")/.."

export JAVA_HOME="${JAVA_HOME:-$HOME/Android/jdk}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"

die() {
  echo "build-android: $1" >&2
  exit 1
}

[ -x "$JAVA_HOME/bin/java" ] || die "no JDK in $JAVA_HOME (set JAVA_HOME)"
for package in platforms/android-37.0 build-tools/37.0.0 ndk/27.1.12297006 cmake/3.22.1; do
  [ -d "$ANDROID_HOME/$package" ] || die "missing SDK package ${package/\//;}"
done
[ -d node_modules ] || die "run npm ci first"
[ -f assets/models/silero_vad_v5.onnx ] || die "run npm run models first"

CI=1 npx expo prebuild --platform android --no-install

# The expo-camera config plugin has no option for the document scanner.
# Kotlin compiles inside the Gradle process so that one heap limit covers both.
(cd android && nice ./gradlew app:assembleRelease \
  --no-daemon --max-workers="${GRADLE_WORKERS:-4}" --build-cache \
  -Dorg.gradle.jvmargs="-Xmx4g -XX:MaxMetaspaceSize=1g" \
  -Pkotlin.compiler.execution.strategy=in-process \
  -PreactNativeArchitectures=arm64-v8a \
  -Pexpo.camera.document-scanner-enabled=false)

echo "APK: $PWD/android/app/build/outputs/apk/release/app-release.apk"
