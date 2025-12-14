
export interface Project {
  id: string;
  title: string;
  lastMessage: string;
  timestamp: string;
  unreadCount: number;
  avatarUrl: string;
  type: 'video' | 'notification' | 'group';
  status?: 'generating' | 'completed' | 'failed';
  videoUrl?: string;
  selectedProfileId?: string; // ID of the Chrome Profile/Cookie set used for this project
  
  // Persisted Creative Data
  scriptContent?: string;
  generatedPrompt?: string;
  characters?: Character[];
  scenes?: SceneGenerationState[];
  
  // Config Persistence
  aspectRatio?: string;
}

export interface UserProfile {
  id: string;
  name: string;
  cookie: string;
  avatar?: string;
  createdAt: number;
}

export interface Character {
  id: string;
  name: string;
  images: string[]; // Array of base64 strings
  description: string;
  isAnalyzing: boolean;
}

export enum ViewState {
  WELCOME = 'WELCOME',
  CREATE = 'CREATE',
  HISTORY = 'HISTORY',
  SETTINGS = 'SETTINGS'
}

export interface GeneratedVideo {
  uri: string;
  mimeType: string;
}

// Veo3 Specific Structures
export interface VeoPhysics {
  body_motion: string;
  object_motion: string;  
  weapon_recoil: string;
  environment_interaction: string;
}

export interface VeoStoryboard {
  "0-2s": string;
  "2-4s": string;
  "4-6s": string;
  "6-8s": string;
}

export interface VeoScenePrompt {
  title: string;
  duration: string;
  style: string;
  environment: string;
  visuals: string;
  characters: { id: string; name: string; description: string }[];
  physics_realism: VeoPhysics;
  actions: string;
  camera_motion: string;
  mood: string;
  audio: string;
  technical: string;
  storyboard: VeoStoryboard;
}

// State for handling a list of generated scenes in the UI
export interface SceneGenerationState {
  id: string; // unique temp id
  data: VeoScenePrompt;
  rawJson: string; // for editing
  isGenerating: boolean;
  videoUrl: string | null;
  error: string | null;
}

// Window augmentation for the AI Studio key picker
declare global {
  interface AIStudio {
    hasSelectedApiKey: () => Promise<boolean>;
    openSelectKey: () => Promise<void>;
  }
}