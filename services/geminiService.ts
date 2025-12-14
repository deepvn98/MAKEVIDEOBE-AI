
import { GoogleGenAI, HarmCategory, HarmBlockThreshold } from "@google/genai";
import { Character, VeoScenePrompt, UserProfile } from "../types";

//Point to the local Node.js automation proxy
const BACKEND_URL = 'http://localhost:3001/api/generate-video';
const BACKEND_CANCEL_URL = 'http://localhost:3001/api/cancel-video';
const BACKEND_CLOSE_SESSION_URL = 'http://localhost:3001/api/close-session';

// --- API Key Logic ---
let manualApiKey: string | null = localStorage.getItem('GEMINI_API_KEY');

export const setManualApiKey = (key: string | null) => {
  manualApiKey = key;
  if (key) localStorage.setItem('GEMINI_API_KEY', key);
  else localStorage.removeItem('GEMINI_API_KEY');
};

export const getManualApiKey = (): string | null => {
    return manualApiKey;
};

// --- Profile / Cookie Logic ---
// Load profiles from LocalStorage
const loadProfiles = (): UserProfile[] => {
    try {
        const stored = localStorage.getItem('USER_PROFILES');
        return stored ? JSON.parse(stored) : [];
    } catch { return []; }
};

let userProfiles: UserProfile[] = loadProfiles();

export const getUserProfiles = (): UserProfile[] => {
    return userProfiles;
};

export const addUserProfile = (name: string, cookie: string): UserProfile => {
    const newProfile: UserProfile = {
        id: `profile-${Date.now()}`,
        name: name || `Account ${userProfiles.length + 1}`,
        cookie: cookie,
        createdAt: Date.now(),
        avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${name}` 
    };
    userProfiles = [...userProfiles, newProfile];
    localStorage.setItem('USER_PROFILES', JSON.stringify(userProfiles));
    return newProfile;
};

export const removeUserProfile = (id: string) => {
    userProfiles = userProfiles.filter(p => p.id !== id);
    localStorage.setItem('USER_PROFILES', JSON.stringify(userProfiles));
};

export const getProfileById = (id: string): UserProfile | undefined => {
    return userProfiles.find(p => p.id === id);
};

// --- Helpers ---
const getAIClient = (overrideKey?: string) => {
  const key = overrideKey || manualApiKey;
  if (!key) {
      throw new Error("Vui lòng nhập Gemini API Key trong phần Cài đặt để sử dụng tính năng này.");
  }
  return new GoogleGenAI({ apiKey: key });
};

// Normalize Gemini Errors
const normalizeGeminiError = (error: any): Error => {
    const msg = error?.message || String(error);
    
    // 1. PRIORITY: Check for Labs specific errors FIRST
    if (msg.includes("LABS_QUOTA_EXCEEDED")) {
        return new Error("LABS_QUOTA_EXCEEDED");
    }

    if (msg.includes("AUTH_FAILED")) {
        return new Error("Cookie hết hạn hoặc không đúng. Vui lòng cập nhật Cookie mới.");
    }
    
    if (msg.includes("UI_TIMEOUT")) {
        return new Error("Không thể tải giao diện Google Labs. Vui lòng kiểm tra mạng hoặc Cookie.");
    }

    if (msg.includes("BUTTON_DISABLED")) {
        return new Error("Nút tạo video bị khóa. Có thể tài khoản đã hết hạn mức ngày.");
    }

    // 2. Gemini Quota Exceeded (Generic)
    if (msg.includes("429") || msg.includes("Quota") || msg.includes("RESOURCE_EXHAUSTED")) {
        if (!msg.includes("Proxy") && !msg.includes("Labs")) {
             return new Error("GEMINI_QUOTA_EXCEEDED");
        }
        return new Error("LABS_QUOTA_EXCEEDED");
    }
    
    // Network/CORS
    if (msg.includes("Failed to fetch") || msg.includes("NetworkError") || msg.includes("ECONNREFUSED")) {
        return new Error("NETWORK_ERROR");
    }

    return error instanceof Error ? error : new Error(msg);
};

export const checkApiKey = async (): Promise<boolean> => {
  return !!manualApiKey;
};

// --- API Functions ---
export const generateCharacterDescription = async (imagesBase64: string[], characterName: string): Promise<string> => {
    try {
        const ai = getAIClient();
        const imageParts = imagesBase64.map(base64Data => ({
            inlineData: { mimeType: 'image/jpeg', data: base64Data }
        }));

        const safetySettings = [
            { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
            { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
            { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
            { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
        ];

        const promptText = `AI, tôi gửi cho bạn một bức ảnh. Hãy phân tích và mô tả thật chi tiết nhân vật... (Prompt shortened)`; 

        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: { parts: [...imageParts, { text: promptText }] }, 
            config: { responseMimeType: 'application/json', safetySettings: safetySettings }
        });
        
        const text = response.text || "{}";
        let cleanText = text.replace(/```json\s*|\s*```/g, "").trim();
        const firstBrace = cleanText.indexOf('{');
        const lastBrace = cleanText.lastIndexOf('}');
        if (firstBrace !== -1 && lastBrace !== -1) cleanText = cleanText.substring(firstBrace, lastBrace + 1);
        
        try {
            const json = JSON.parse(cleanText);
            if (json.characters?.[0]?.description) return json.characters[0].description;
            return cleanText;
        } catch { return cleanText; }

    } catch (error: any) {
        console.error("Character analysis failed:", error);
        throw normalizeGeminiError(error);
    }
};

export const breakScriptIntoScenes = async (
    script: string, 
    knownCharacters: Character[] = [],
    options: { duration: string; style: string; aspectRatio: string } = { duration: '8s', style: 'Cinematic', aspectRatio: '16:9' }
): Promise<any> => {
    try {
        const ai = getAIClient();
        const knownCharsSimple = knownCharacters.map(c => c.name);

        const promptText = `You are an expert cinematic scene-analysis AI.
Your task is to analyze the user’s script and do two things:
1. Extract all characters appearing in the script.
2. Break the script into structured scenes.

--- GLOBAL CONSTRAINTS ---
1. Target Duration per scene: ${options.duration}
2. Visual Style: ${options.style}
3. Aspect Ratio: ${options.aspectRatio}

--- EXISTING CHARACTERS LIST ---
${JSON.stringify(knownCharsSimple)}

--- INSTRUCTIONS FOR CHARACTERS ---
- Identify all characters in the script.
- If a character's name is in the "EXISTING CHARACTERS LIST", use that exact Name as the "id".
- If a character is NEW (not in the list), you MUST create a HIGHLY DETAILED visual description for them in English. 
  * The description must cover: Face, Hair, Body, Clothing, Accessories, Age, and Style.
  * It should be detailed enough for an image generation model to reconstruct the character.
- If a character is EXISTING, you can leave the description empty or brief, I will fill it in later.

--- INSTRUCTIONS FOR SCENES ---
- **SEGMENTATION RULE**: Break the script into scenes suitable for a ${options.duration} video clip.
- "has_character": true if characters are present.
- "characters_in_scene": list the names/ids of characters in that scene.
- "style": MUST be "${options.style}", "duration": "${options.duration}".
- "technical": MUST specify "${options.aspectRatio}" ratio.
- IMPORTANT: All values in the output JSON MUST be in ENGLISH.

--- OUTPUT FORMAT ---
Return a single JSON object with this exact structure:
{
  "characters": [
    { "id": "Name_in_script", "description": "Highly detailed visual description (if new)" }
  ],
  "scenes": [
    {
      "id": "scene_1",
      "title": "Scene Title",
      "description": "Scene description...",
      "has_character": true,
      "characters_in_scene": ["Name_in_script"],
      "environment": "...",
      "key_objects": [],
      "main_action": "...",
      "visual_keywords": [],
      "style": "${options.style}",
      "duration": "${options.duration}"
    }
  ]
}

SCRIPT TO ANALYZE:
${script}`;

        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: promptText,
            config: { responseMimeType: 'application/json' }
        });
        
        let text = response.text || "{}";
        text = text.replace(/```json\s*|\s*```/g, "").trim();
        const firstBrace = text.indexOf('{');
        const lastBrace = text.lastIndexOf('}');
        if (firstBrace !== -1 && lastBrace !== -1) text = text.substring(firstBrace, lastBrace + 1);
        const json = JSON.parse(text);

        if (json.characters && Array.isArray(json.characters)) {
            json.characters = json.characters.map((aiChar: any) => {
                const existingChar = knownCharacters.find(
                    kc => kc.name.trim().toLowerCase() === aiChar.id.trim().toLowerCase()
                );
                if (existingChar) {
                    return { id: existingChar.name, description: existingChar.description || "" };
                }
                return { id: aiChar.id, description: aiChar.description || "" };
            });
        }
        return json;
    } catch (error) {
        console.error("Script splitting failed:", error);
        throw normalizeGeminiError(error);
    }
};

export const generateVeoPromptsForBatch = async (scenesData: any[], allCharacters: any[]): Promise<VeoScenePrompt[]> => {
    try {
        const ai = getAIClient();
        if (!scenesData || scenesData.length === 0) return [];

        const promptText = `
You are a batch processing AI for cinematic prompts.
I will give you a list of SCENES (` + scenesData.length + ` scenes) and a list of CHARACTER PROFILES.

YOUR TASK:
For EACH scene in the input list, generate a detailed Veo3 JSON prompt.
Return the results as a single JSON object containing an array called "scenes".

--- RULES FOR EACH SCENE ---
1. Check "has_character". If true, look up names in "characters_in_scene" against "all_characters".
   - Include found character descriptions in the output "characters" array for that scene.
   - If a character is in the scene but not in the profile list, infer a description.
2. If "has_character" is false, "characters" array should be empty.
3. Fill all fields (environment, visuals, physics_realism, storyboard, etc.) creatively based on the scene description.
4. IMPORTANT: Ensure the "style", "duration" matches what is provided in the input SCENE data if available.

--- INPUT DATA ---
SCENES_BATCH: ${JSON.stringify(scenesData)}
ALL_CHARACTERS: ${JSON.stringify(allCharacters)}

--- REQUIRED OUTPUT FORMAT (JSON) ---
{
  "scenes": [
    {
       "title": "...",
       "duration": "...",
       "style": "...",
       "environment": "...",
       "visuals": "...",
       "characters": [...],
       "physics_realism": { ... },
       "actions": "...",
       "camera_motion": "...",
       "mood": "...",
       "audio": "...",
       "technical": "...",
       "storyboard": { "0-2s": "...", ... }
    },
    ... (one object for each input scene)
  ]
}
`;
        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash', 
            contents: promptText,
            config: { responseMimeType: 'application/json' }
        });

        let text = response.text || "{}";
        text = text.replace(/```json\s*|\s*```/g, "").trim();
        const firstBrace = text.indexOf('{');
        const lastBrace = text.lastIndexOf('}');
        if (firstBrace !== -1 && lastBrace !== -1) text = text.substring(firstBrace, lastBrace + 1);
        const json = JSON.parse(text);
        
        if (json.scenes && Array.isArray(json.scenes)) return json.scenes;
        if (Array.isArray(json)) return json;
        return [];
    } catch (error) {
        console.error("Batch scene generation failed:", error);
        throw normalizeGeminiError(error);
    }
};

// --- VIDEO GENERATION ---

export const cancelVideoGeneration = async (requestId: string): Promise<void> => {
    try {
        await fetch(BACKEND_CANCEL_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ requestId })
        });
    } catch (e) {
        console.error("Failed to call cancel endpoint", e);
    }
};

export const closeSession = async (projectId: string): Promise<void> => {
     try {
        await fetch(BACKEND_CLOSE_SESSION_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ projectId })
        });
    } catch (e) {
        console.error("Failed to close session", e);
    }
}

export const generateVideo = async (
    prompt: string, 
    aspectRatio: string = '16:9', 
    profileId: string,
    model: string = 'veo-3.1-fast',
    outputCount: string = '1',
    requestId?: string,
    projectId?: string
): Promise<string | null> => {
  const profile = getProfileById(profileId);
  if (!profile || !profile.cookie) throw new Error("Profile không hợp lệ hoặc chưa được chọn.");
  
  const safeCookies = profile.cookie.trim();
  const currentRequestId = requestId || `req-${Date.now()}`;

  try {
      console.log(`Generating Video via Automation Backend with Profile: ${profile.name} [ID: ${currentRequestId}] [Project: ${projectId || 'NONE'}]...`);
      
      const bodyPayload = {
          prompt: prompt,
          aspect_ratio: aspectRatio,
          num_outputs: outputCount,
          model: model,
          cookies: safeCookies,
          requestId: currentRequestId,
          // IMPORTANT: Convert undefined/null to actual null to ensure JSON key is preserved if needed,
          // OR filter it. But here we force string if exists to be safe.
          projectId: projectId ? String(projectId) : undefined 
      };

      const response = await fetch(BACKEND_URL, { 
          method: 'POST',
          headers: {
              'Content-Type': 'application/json'
          },
          body: JSON.stringify(bodyPayload)
      });

      // Handle Errors
      if (!response.ok) {
          const errData = await response.json().catch(() => ({ error: response.statusText }));
          const errMsg = errData.error || errData.detail || "Unknown Backend Error";
          
          if (response.status === 429 || errMsg.includes("Quota")) {
              throw new Error("LABS_QUOTA_EXCEEDED");
          }
          if (errMsg.includes("AUTH_FAILED")) {
              throw new Error("AUTH_FAILED: Cookie của Profile này hết hạn. Hãy cập nhật lại.");
          }
          if (errMsg.includes("UI_TIMEOUT")) {
               throw new Error("UI_TIMEOUT: Google Labs không phản hồi.");
          }
          if (errMsg.includes("CANCELLED")) {
               throw new Error("CANCELLED");
          }
          
          throw new Error(errMsg);
      }

      const data = await response.json();
      
      if (data && data.videoUrl) return data.videoUrl;
      
      console.warn("Unexpected Automation Response:", data);
      throw new Error("Automation thành công nhưng không tìm thấy video URL.");

  } catch (error: any) {
    console.error("Video Automation failed:", error);
    if (error.message === "CANCELLED") {
        throw error;
    }
    throw normalizeGeminiError(error);
  }
};