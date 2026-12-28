import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.purple4reina.ptp',
  appName: 'Practice to Perfection',
  webDir: 'dist',
  // Keep the page clear of the status bar and Dynamic Island.
  ios: { contentInset: 'always' },
  backgroundColor: '#a55dfc', // same as the page, to fill the space around it
};

export default config;
