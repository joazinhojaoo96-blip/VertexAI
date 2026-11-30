import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.vertex.nexo',
  appName: 'Vertex',
  webDir: 'dist',
  ios: {
    contentInset: 'always',
    scheme: 'vertex',
  },
  plugins: {
    CapacitorHttp: { enabled: true },
  },
};

export default config;
