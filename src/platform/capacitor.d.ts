// The slice of the Capacitor bridge the game uses. Inside the Android app the native shell
// injects window.Capacitor; in a browser it is absent and every caller checks for it.

interface AppBridge {
  addListener(event: "backButton" | "pause" | "resume", fn: () => void): unknown;
  /** a link the app was opened with while running (toptop://add/<code>) */
  addListener(event: "appUrlOpen", fn: (e: { url: string }) => void): unknown;
  /** the link that started the app, if one did */
  getLaunchUrl?(): Promise<{ url: string } | undefined>;
  exitApp(): Promise<void>;
}

interface Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: { App?: AppBridge };
  };
  webkitAudioContext?: typeof AudioContext;
}
