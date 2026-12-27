// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: [
      'node_modules/*',
      '.expo/*',
      '.tmp/*',
      '.chrome-preview/*',
      'artifacts/*',
      'dist/*',
      'dist-preview*/*',
      'dist-production-p0/*',
      'dist-web*/*',
    ],
  },
]);
