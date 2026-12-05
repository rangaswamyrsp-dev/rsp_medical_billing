export interface LiveOrderBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LiveOrderViewState {
  status: "idle" | "loading" | "ready" | "error";
  url: string;
  title: string;
  canGoBack: boolean;
  canGoForward: boolean;
  errorCode?: number;
  errorDescription?: string;
}

export interface ElectronAPI {
  platform: string;
  isElectron: boolean;
  appVersion: string;
  saveSession: (data: any) => Promise<{ success: boolean; error?: string }>;
  getSession: () => Promise<any>;
  clearSession: () => Promise<{ success: boolean; error?: string }>;
  minimizeWindow: () => void;
  maximizeWindow: () => void;
  closeWindow: () => void;
  isMaximized: () => Promise<boolean>;
  onMaximizeChange: (cb: (isMax: boolean) => void) => void;
  openExternal: (url: string) => void;
  openLogFolder: () => void;
  print: () => void;
  reload: () => void;
  toggleDevTools: () => void;
  exit: () => void;
  retryStartup: () => void;
  liveOrder?: {
    open: (bounds?: LiveOrderBounds) => Promise<LiveOrderViewState>;
    setBounds: (bounds: LiveOrderBounds) => Promise<boolean>;
    hide: () => Promise<boolean>;
    goBack: () => Promise<LiveOrderViewState>;
    goForward: () => Promise<LiveOrderViewState>;
    reload: () => Promise<LiveOrderViewState>;
    getState: () => Promise<LiveOrderViewState>;
    onStateChange: (cb: (state: LiveOrderViewState) => void) => () => void;
  };
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

