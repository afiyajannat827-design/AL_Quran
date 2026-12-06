import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.alfurqan.islamicapp',
  appName: 'Al-Furqan',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  }
};

export default config;
