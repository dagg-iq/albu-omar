// بصمة النسخة (runtimeVersion) تحدد أي تحديث OTA يناسب أي APK.
// رقم البناء (version/versionCode) يتغير مع كل APK ولا يغيّر الكود الأصلي، فلا يدخل في البصمة،
// وقسم extra (رقم البناء ومعرّف Expo) كذلك؛ وإلا لما وصل أي تحديث OTA لأي هاتف.
const { SourceSkips } = require('@expo/fingerprint');

/** @type {import('@expo/fingerprint').Config} */
module.exports = {
  sourceSkips: SourceSkips.ExpoConfigVersions | SourceSkips.ExpoConfigExtraSection,
};
