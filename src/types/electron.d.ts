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
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

