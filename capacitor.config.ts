import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.routeledger.app',
  appName: 'RouteLedger',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
