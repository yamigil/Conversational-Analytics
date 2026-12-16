export interface BrandConfig {
  name: string;
  primaryColor: string;
  secondaryColor: string;
  backgroundColorStart: string;
  backgroundColorEnd: string;
  welcomeMessage: string;
  logoUrl: string;
  logoText: string;
  logoSvg?: string;
  gcpProjectId?: string;
  gcpLocation?: string;
}

export interface BrandingData {
  activeBrand: string;
  brands: Record<string, BrandConfig>;
}

export interface Agent {
  name: string;
  displayName?: string;
  description?: string;
  createTime?: string;
  welcomeSubtitle?: string;
  suggestions?: string[];
  isGraphAgent?: boolean;
  graphData?: any;
  schemaLoaded?: boolean;
}

export interface Conversation {
  name: string;
  createTime?: string;
  lastUsedTime?: string;
}

export interface ChatMessage {
  userMessage?: { text: string };
  systemMessage?: any;
  isStreaming?: boolean;
}

export interface ConfirmModalState {
  isOpen: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
  confirmText?: string;
  cancelText?: string;
  isDanger?: boolean;
}
