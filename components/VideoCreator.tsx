
import React, { useState, useEffect, useRef } from 'react';
import { Send, Loader2, AlertCircle, Video, Save, Folder, FileText, Wand2, Image as ImageIcon, ArrowRight, User, Plus, X, Upload, Sparkles, Trash2, Edit2, Check, Download, Layers, PlaySquare, Settings2, Ratio, UserCircle, Cpu, ListOrdered, Square } from 'lucide-react';
import { checkApiKey, generateVideo, breakScriptIntoScenes, generateVeoPromptsForBatch, generateCharacterDescription, getUserProfiles, getProfileById, cancelVideoGeneration } from '../services/geminiService';
import { Project, Character, SceneGenerationState, VeoScenePrompt } from '../types';
import ProfileSelectorModal from './ProfileSelectorModal';

interface VideoCreatorProps {
  project: Project;
  onUpdateProject: (id: string, updates: Partial<Project>) => void;
  onOpenSettings: () => void;
  usedProfileIds: string[];
}

type CreatorTab = 'SCRIPT_TO_PROMPT' | 'PROMPT_TO_VIDEO' | 'IMAGE_TO_VIDEO';

const VideoCreator: React.FC<VideoCreatorProps> = ({ project, onUpdateProject, onOpenSettings, usedProfileIds }) => {
  const [activeTab, setActiveTab] = useState<CreatorTab>('SCRIPT_TO_PROMPT');
  
  // Initialize State from Project Data (Persistence)
  const [scriptInput, setScriptInput] = useState(project.scriptContent || '');
  const [generatedPrompt, setGeneratedPrompt] = useState(project.generatedPrompt || '');
  const [characters, setCharacters] = useState<Character[]>(project.characters || []);
  const [sceneList, setSceneList] = useState<SceneGenerationState[]>(project.scenes || []);

  const [isOptimizingPrompt, setIsOptimizingPrompt] = useState(false);
  const [progressStep, setProgressStep] = useState<string>('');

  // Options State (Script Analysis)
  const [videoDuration, setVideoDuration] = useState('8s');
  const [videoStyle, setVideoStyle] = useState('Cinematic');
  
  // Options State (Generation Settings) - Shared & Persisted
  // Initialize from project or default to 16:9
  const [aspectRatio, setAspectRatio] = useState(project.aspectRatio || '16:9');
  
  // Options State (Generation Settings - Transient)
  const [veoModel, setVeoModel] = useState<string>('veo-3.1-fast');
  const [outputCount, setOutputCount] = useState<string>('1');
  
  // Completion Status Texts
  const [scriptStatusText, setScriptStatusText] = useState<string | null>(null);
  const [promptStatusText, setPromptStatusText] = useState<string | null>(null);

  // States for Prompt Creation Progress
  const [isCreatingVeoPrompts, setIsCreatingVeoPrompts] = useState(false);
  const [creationProgress, setCreationProgress] = useState<string>(''); 

  // Selection State (Batch Operations)
  const [selectedScenes, setSelectedScenes] = useState<Set<string>>(new Set<string>());
  const [isBatchProcessing, setIsBatchProcessing] = useState(false);

  // Profile Selection State
  const [showProfileSelector, setShowProfileSelector] = useState(false);
  const [pendingAction, setPendingAction] = useState<{ type: 'single' | 'batch', payload: string | null } | null>(null);

  // Legacy Single Video State
  const [simplePrompt, setSimplePrompt] = useState('');
  
  // Shared State
  const [error, setError] = useState<string | null>(null);
  const [hasKey, setHasKey] = useState(false);
  const [projectName, setProjectName] = useState(project.title);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [activeCharIdForUpload, setActiveCharIdForUpload] = useState<string | null>(null);
  
  // Track running requests to support Cancellation: Map<sceneId, requestId>
  const activeRequests = useRef<Map<string, string>>(new Map());
  // Ref to control batch loop
  const shouldContinueBatch = useRef(false);

  useEffect(() => {
    checkApiKey().then(setHasKey);
  }, []);

  useEffect(() => {
    // Sync local project name state if prop updates
    if (project) {
        setProjectName(project.title);
    }
  }, [project.title]);

  // --- AUTO-SAVE LOGIC ---
  useEffect(() => {
    const timeout = setTimeout(() => {
        if (project.scriptContent !== scriptInput) {
            onUpdateProject(project.id, { scriptContent: scriptInput });
        }
    }, 500);
    return () => clearTimeout(timeout);
  }, [scriptInput, project.id]);

  useEffect(() => {
     const timeout = setTimeout(() => {
        if (project.generatedPrompt !== generatedPrompt) {
            onUpdateProject(project.id, { generatedPrompt: generatedPrompt });
        }
    }, 500);
    return () => clearTimeout(timeout);
  }, [generatedPrompt, project.id]);

  useEffect(() => {
    onUpdateProject(project.id, { characters: characters });
  }, [characters, project.id]);

  useEffect(() => {
    onUpdateProject(project.id, { scenes: sceneList });
  }, [sceneList, project.id]);

  // Save Aspect Ratio when changed
  useEffect(() => {
    if (project.aspectRatio !== aspectRatio) {
        onUpdateProject(project.id, { aspectRatio: aspectRatio });
    }
  }, [aspectRatio, project.id]);

  // --- Helpers ---
  const formatError = (e: any): string => {
    try {
        const msg = e instanceof Error ? e.message : String(e);

        if (msg.includes("CANCELLED")) {
            return "Đã hủy bởi người dùng.";
        }
        if (msg.includes("LABS_QUOTA_EXCEEDED") || msg.includes("429")) {
            return "Hết hạn mức Labs (Quota)! Vui lòng đợi hoặc đổi tài khoản khác.";
        }

        if (msg.includes("Labs Session không hợp lệ") || msg.includes("401") || msg.includes("403") || msg.includes("AUTH_FAILED")) {
            return "Profile hết hạn hoặc sai. Vui lòng cập nhật Cookie trong cài đặt.";
        }

        if (msg === "GEMINI_QUOTA_EXCEEDED") {
            return "Hết hạn mức Gemini API Key (RPM Limit)!";
        }
        
        if (msg === "NETWORK_ERROR") {
            return "Lỗi kết nối Backend/Proxy.";
        }
        
        return msg;
    } catch {
        return "Đã xảy ra lỗi không xác định.";
    }
  };

  // --- Profile Selection Handlers ---
  const handleProfileIndicatorClick = () => {
      const profiles = getUserProfiles();
      if (profiles.length === 0) {
          onOpenSettings();
      } else {
          setShowProfileSelector(true);
      }
  };

  const handleProfileSelect = (profileId: string) => {
      onUpdateProject(project.id, { selectedProfileId: profileId });
      setShowProfileSelector(false);
      
      if (pendingAction) {
          if (pendingAction.type === 'single' && pendingAction.payload) {
              handleCreateVideoForScene(pendingAction.payload, profileId);
          } else if (pendingAction.type === 'batch') {
              handleBatchGenerate(profileId);
          }
          setPendingAction(null);
      }
  };

  // --- Selection Handlers ---
  const toggleSelectAll = () => {
    if (selectedScenes.size === sceneList.length && sceneList.length > 0) {
        setSelectedScenes(new Set<string>());
    } else {
        const allIds = new Set(sceneList.map(s => s.id));
        setSelectedScenes(allIds);
    }
  };

  const toggleSelectScene = (id: string) => {
      const newSet = new Set(selectedScenes);
      if (newSet.has(id)) {
          newSet.delete(id);
      } else {
          newSet.add(id);
      }
      setSelectedScenes(newSet);
  };

  const handleBatchGenerate = async (forcedProfileId?: string) => {
      const profileId = forcedProfileId || project.selectedProfileId;
      const profileExists = profileId ? getProfileById(profileId) : null;

      if (!profileId || !profileExists) {
          setPendingAction({ type: 'batch', payload: null });
          handleProfileIndicatorClick();
          return;
      }

      if (selectedScenes.size === 0) return;
      
      const idsToProcess = Array.from(selectedScenes);
      setIsBatchProcessing(true);
      setError(null);
      shouldContinueBatch.current = true; // Set flag to true

      for (const id of idsToProcess) {
          // Check flag before starting next scene
          if (!shouldContinueBatch.current) {
              break;
          }

          const scene = sceneList.find(s => s.id === id);
          if (scene && !scene.videoUrl && !scene.isGenerating) {
              await handleCreateVideoForScene(id, profileId);
          }
      }
      setIsBatchProcessing(false);
  };

  const handleStopBatch = async () => {
      // 1. Stop future iterations
      shouldContinueBatch.current = false;
      
      // 2. Stop currently running videos
      // We iterate through activeRequests to find requests belonging to selected scenes
      const activeSceneIds = Array.from(activeRequests.current.keys());
      for (const sceneId of activeSceneIds) {
          if (selectedScenes.has(sceneId)) {
              await handleCancelGeneration(sceneId);
          }
      }

      setIsBatchProcessing(false);
  };

  const handleCancelGeneration = async (sceneId: string) => {
      const requestId = activeRequests.current.get(sceneId);
      if (requestId) {
          try {
             // 1. Call Backend to kill browser
             await cancelVideoGeneration(requestId);
          } catch (e) {
             console.error("Cancel failed", e);
          } finally {
             // 2. Cleanup state locally immediately
             activeRequests.current.delete(sceneId);
             setSceneList(prev => prev.map(s => s.id === sceneId ? { ...s, isGenerating: false, error: "Đã hủy" } : s));
          }
      }
  };

  // --- Handlers ---
  const handleOptimizeScript = async () => {
    if (!scriptInput.trim()) return;
    setIsOptimizingPrompt(true);
    setError(null);
    setScriptStatusText(null);
    setPromptStatusText(null);
    setProgressStep('Đang phân tích kịch bản thành các phân cảnh...');

    try {
        const sceneData = await breakScriptIntoScenes(scriptInput, characters, {
            duration: videoDuration,
            style: videoStyle,
            aspectRatio: aspectRatio
        });
        
        const extractedCharacters = sceneData.characters || [];
        const scenes = sceneData.scenes || [];
        
        if (scenes.length === 0) {
            throw new Error("Không tìm thấy phân cảnh nào trong kịch bản.");
        }

        const formattedChars = extractedCharacters.length > 0 
            ? JSON.stringify(extractedCharacters, null, 2)
            : "[]";

        const formattedScenes = scenes.map((scene: any) => JSON.stringify(scene)).join(',\n    ');
        
        const formattedOutput = `{\n  "characters": ${formattedChars},\n  "scenes": [\n    ${formattedScenes}\n  ]\n}`;

        setGeneratedPrompt(formattedOutput);
        setScriptStatusText(`Đã tạo xong (${scenes.length} cảnh)`);
        setProgressStep('');

    } catch (e: any) {
        setError(formatError(e));
        setProgressStep('');
    } finally {
        setIsOptimizingPrompt(false);
    }
  };

  const handleTransferPrompt = async () => {
    if (!generatedPrompt) return;

    setIsCreatingVeoPrompts(true);
    setCreationProgress('Khởi tạo...');
    setPromptStatusText(null); 
    setError(null);
    setSceneList([]); 
    setSelectedScenes(new Set<string>()); 

    setActiveTab('PROMPT_TO_VIDEO');

    try {
        const json = JSON.parse(generatedPrompt);
        const scenes = json.scenes || [];
        const allChars = json.characters || [];

        if (scenes.length === 0) {
             throw new Error("Không tìm thấy dữ liệu phân cảnh.");
        }

        const BATCH_SIZE = 5; 
        const sceneChunks: any[][] = [];
        for (let i = 0; i < scenes.length; i += BATCH_SIZE) {
            sceneChunks.push(scenes.slice(i, i + BATCH_SIZE));
        }

        let totalProcessed = 0;

        for (let i = 0; i < sceneChunks.length; i++) {
            const currentBatch = sceneChunks[i];
            const startIdx = totalProcessed;
            
            setCreationProgress(`Đang xử lý nhóm ${i + 1}/${sceneChunks.length} (Scene ${startIdx + 1}-${startIdx + currentBatch.length})...`);
            
            try {
                const batchResults = await generateVeoPromptsForBatch(currentBatch, allChars);
                const newStates: SceneGenerationState[] = batchResults.map((veoPrompt, idx) => ({
                    id: `scene-${Date.now()}-${startIdx + idx}`,
                    data: veoPrompt,
                    rawJson: JSON.stringify(veoPrompt, null, 2),
                    isGenerating: false,
                    videoUrl: null,
                    error: null
                }));

                setSceneList(prev => [...prev, ...newStates]);
                totalProcessed += currentBatch.length;

            } catch (chunkError) {
                console.error(`Error processing batch ${i}:`, chunkError);
                const failedStates: SceneGenerationState[] = currentBatch.map((s, idx) => ({
                     id: `scene-fail-${Date.now()}-${startIdx + idx}`,
                     data: s,
                     rawJson: JSON.stringify(s, null, 2),
                     isGenerating: false,
                     videoUrl: null,
                     error: "Lỗi tạo Prompt chi tiết (Batch Error)"
                }));
                setSceneList(prev => [...prev, ...failedStates]);
                totalProcessed += currentBatch.length;
            }
        }
        setPromptStatusText(`Đã tạo xong (${totalProcessed} prompt)`);

    } catch (e: any) {
         setError("Lỗi khi tạo danh sách Prompt chi tiết: " + formatError(e));
         setSimplePrompt(generatedPrompt);
         setPromptStatusText("Đã tạo xong (Lỗi)");
    } finally {
        setIsCreatingVeoPrompts(false);
        setCreationProgress('');
    }
  };

  const handleCreateVideoForScene = async (sceneId: string, forcedProfileId?: string) => {
    const profileId = forcedProfileId || project.selectedProfileId;
    const profileExists = profileId ? getProfileById(profileId) : null;

    if (!profileId || !profileExists) {
        setPendingAction({ type: 'single', payload: sceneId });
        handleProfileIndicatorClick();
        return;
    }

    const sceneIndex = sceneList.findIndex(s => s.id === sceneId);
    if (sceneIndex === -1) return;
    const scene = sceneList[sceneIndex];

    // Generate Request ID
    const requestId = `req-${sceneId}-${Date.now()}`;
    activeRequests.current.set(sceneId, requestId);

    setSceneList(prev => prev.map(s => s.id === sceneId ? { ...s, isGenerating: true, error: null } : s));

    try {
        // Pass Model, Output Count AND requestId to the service
        // aspectRatio is now coming from the component state which is sync'd with project.aspectRatio
        const url = await generateVideo(
            scene.rawJson, 
            aspectRatio, 
            profileId, 
            veoModel, 
            outputCount,
            requestId
        );

        if (url) {
            setSceneList(prev => prev.map(s => s.id === sceneId ? { ...s, isGenerating: false, videoUrl: url } : s));
        } else {
             throw new Error("Không nhận được URL video từ hệ thống.");
        }
    } catch (e: any) {
        // Only update error if NOT cancelled (handled in cancel function usually, 
        // but double check to be safe if the promise rejects with Cancelled error)
        if (e.message !== "CANCELLED") {
             console.error(e);
             setSceneList(prev => prev.map(s => s.id === sceneId ? { ...s, isGenerating: false, error: formatError(e) } : s));
        }
    } finally {
        activeRequests.current.delete(sceneId);
    }
  };

  const updateSceneJson = (id: string, newJson: string) => {
      setSceneList(prev => prev.map(s => s.id === id ? { ...s, rawJson: newJson } : s));
  };

  const deleteScene = (id: string) => {
      setSceneList(prev => prev.filter(s => s.id !== id));
      if (selectedScenes.has(id)) {
          const newSet = new Set(selectedScenes);
          newSet.delete(id);
          setSelectedScenes(newSet);
      }
  };

  // --- Character Handlers ---
  const addCharacter = () => {
    const newChar: Character = {
        id: Math.random().toString(36).substr(2, 9),
        name: `NV${characters.length + 1}`,
        images: [],
        description: '',
        isAnalyzing: false
    };
    setCharacters([...characters, newChar]);
  };

  const removeCharacter = (id: string) => {
    setCharacters(characters.filter(c => c.id !== id));
  };

  const updateCharacterName = (id: string, name: string) => {
    setCharacters(characters.map(c => c.id === id ? { ...c, name } : c));
  };

  const handleUploadClick = (id: string) => {
    setActiveCharIdForUpload(id);
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && activeCharIdForUpload) {
        const newImages: string[] = [];
        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            const reader = new FileReader();
            const base64Promise = new Promise<string>((resolve) => {
                reader.onload = (e) => {
                    const res = e.target?.result as string;
                    const base64 = res.split(',')[1];
                    resolve(base64);
                };
            });
            reader.readAsDataURL(file);
            newImages.push(await base64Promise);
        }

        setCharacters(characters.map(c => 
            c.id === activeCharIdForUpload 
            ? { ...c, images: [...c.images, ...newImages] } 
            : c
        ));
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
    setActiveCharIdForUpload(null);
  };

  const generateCharDescription = async (id: string) => {
     const char = characters.find(c => c.id === id);
     if (!char || char.images.length < 3) return;

     setError(null);
     setCharacters(characters.map(c => c.id === id ? { ...c, isAnalyzing: true } : c));

     try {
         const desc = await generateCharacterDescription(char.images, char.name);
         
         if (desc.startsWith("Lỗi") || desc.startsWith("Error")) {
             setError(desc); 
             setCharacters(characters.map(c => c.id === id ? { ...c, isAnalyzing: false } : c));
         } else {
             setCharacters(characters.map(c => c.id === id ? { ...c, description: desc, isAnalyzing: false } : c));
         }
     } catch (e: any) {
         setError(`Lỗi phân tích nhân vật: ${formatError(e)}`);
         setCharacters(characters.map(c => c.id === id ? { ...c, isAnalyzing: false } : c));
     }
  };

  // --- Manual Scene Creation ---
  const addNewScene = () => {
      const newId = `manual-scene-${Date.now()}`;
      const defaultData: VeoScenePrompt = {
          title: "Phân cảnh thủ công",
          duration: videoDuration,
          style: videoStyle,
          environment: "",
          visuals: "Mô tả hình ảnh chi tiết...",
          characters: [],
          physics_realism: { body_motion: "", object_motion: "", weapon_recoil: "", environment_interaction: "" },
          actions: "",
          camera_motion: "",
          mood: "",
          audio: "",
          technical: `Aspect Ratio: ${aspectRatio}`,
          storyboard: { "0-2s": "", "2-4s": "", "4-6s": "", "6-8s": "" }
      };

      const newState: SceneGenerationState = {
          id: newId,
          data: defaultData,
          rawJson: JSON.stringify(defaultData, null, 2),
          isGenerating: false,
          videoUrl: null,
          error: null
      };

      setSceneList(prev => [...prev, newState]);
  };

  // --- Components ---
  const renderTabs = () => (
    <div className="flex space-x-1 bg-[#1f2937] p-1 rounded-lg border border-gray-700">
        <button 
            onClick={() => setActiveTab('SCRIPT_TO_PROMPT')}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-all flex items-center gap-2 ${
                activeTab === 'SCRIPT_TO_PROMPT' 
                ? 'bg-[#0068ff] text-white shadow-md' 
                : 'text-gray-400 hover:text-gray-200 hover:bg-gray-700'
            }`}
        >
            <FileText size={16} />
            <span>Kịch bản To Prompt</span>
        </button>
        <button 
            onClick={() => setActiveTab('PROMPT_TO_VIDEO')}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-all flex items-center gap-2 ${
                activeTab === 'PROMPT_TO_VIDEO' 
                ? 'bg-[#0068ff] text-white shadow-md' 
                : 'text-gray-400 hover:text-gray-200 hover:bg-gray-700'
            }`}
        >
            <Video size={16} />
            <span>Prompt to Video</span>
        </button>
        <button 
            onClick={() => setActiveTab('IMAGE_TO_VIDEO')}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-all flex items-center gap-2 ${
                activeTab === 'IMAGE_TO_VIDEO' 
                ? 'bg-[#0068ff] text-white shadow-md' 
                : 'text-gray-400 hover:text-gray-200 hover:bg-gray-700'
            }`}
        >
            <ImageIcon size={16} />
            <span>Image to Video</span>
        </button>
    </div>
  );

  const renderScriptToPromptView = () => (
    <div className="flex-1 flex flex-col items-center justify-start p-6 w-full gap-6 animate-in fade-in duration-300 overflow-y-auto">
        <input 
            type="file" 
            ref={fileInputRef}
            className="hidden"
            multiple
            accept="image/*"
            onChange={handleFileChange}
        />
        <div className="w-full bg-[#1f2937] rounded-xl border border-gray-700 p-5 shadow-lg">
            <div className="flex justify-between items-center mb-4">
                <h3 className="font-semibold text-gray-200 flex items-center gap-2">
                    <User size={18} className="text-orange-400"/>
                    Quản lý Nhân vật
                </h3>
                <button 
                    onClick={addCharacter}
                    className="px-3 py-1.5 bg-[#0068ff] hover:bg-blue-600 text-white text-sm rounded-lg flex items-center gap-1 transition-colors"
                >
                    <Plus size={16} /> Thêm nhân vật
                </button>
            </div>
            {characters.length === 0 ? (
                <div className="text-center py-6 border-2 border-dashed border-gray-700 rounded-lg text-gray-500">
                    <p>Chưa có nhân vật nào. Thêm nhân vật để AI hiểu rõ hơn về đối tượng trong video.</p>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {characters.map((char) => (
                        <div key={char.id} className="bg-[#111827] rounded-lg p-3 border border-gray-700 flex flex-col gap-3">
                            <div className="flex justify-between items-center">
                                <input 
                                    value={char.name}
                                    onChange={(e) => updateCharacterName(char.id, e.target.value)}
                                    className="bg-transparent text-gray-200 font-medium text-sm focus:outline-none border-b border-transparent focus:border-[#0068ff] w-full mr-2"
                                    placeholder="Tên nhân vật..."
                                />
                                <button onClick={() => removeCharacter(char.id)} className="text-gray-500 hover:text-red-400">
                                    <X size={16} />
                                </button>
                            </div>
                            <div className="flex gap-2 overflow-x-auto custom-scrollbar pb-2 min-h-[60px]">
                                {char.images.map((img, idx) => (
                                    <img key={idx} src={`data:image/jpeg;base64,${img}`} className="w-14 h-14 object-cover rounded-md border border-gray-600 flex-shrink-0" alt="char ref" />
                                ))}
                                <button 
                                    onClick={() => handleUploadClick(char.id)}
                                    className="w-14 h-14 rounded-md border-2 border-dashed border-gray-600 flex items-center justify-center text-gray-500 hover:text-white hover:border-gray-400 flex-shrink-0 transition-colors"
                                    title="Thêm ảnh"
                                >
                                    <Upload size={20} />
                                </button>
                            </div>
                            <div className="relative flex-1">
                                <textarea 
                                    value={char.description}
                                    readOnly
                                    placeholder="Mô tả nhân vật sẽ hiện ở đây..."
                                    className="w-full h-20 bg-[#1f2937] text-xs text-gray-300 p-2 rounded border border-gray-700 resize-none focus:outline-none custom-scrollbar"
                                />
                                <button 
                                    onClick={() => generateCharDescription(char.id)}
                                    disabled={char.images.length < 3 || char.isAnalyzing}
                                    className={`absolute bottom-2 right-2 p-1.5 rounded-lg shadow-lg transition-all ${
                                        char.images.length < 3 
                                        ? 'bg-gray-700 text-gray-500 cursor-not-allowed' 
                                        : 'bg-purple-600 text-white hover:bg-purple-500'
                                    }`}
                                    title={char.images.length < 3 ? "Cần ít nhất 3 ảnh" : "Lấy mô tả từ ảnh"}
                                >
                                    {char.isAnalyzing ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                                </button>
                            </div>
                            {char.images.length < 3 && <p className="text-[10px] text-red-400 text-right">* Cần tối thiểu 3 ảnh</p>}
                        </div>
                    ))}
                </div>
            )}
        </div>
        <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-6 h-full min-h-[400px]">
            <div className="flex flex-col h-full bg-[#1f2937] rounded-xl border border-gray-700 overflow-hidden shadow-lg">
                <div className="p-4 border-b border-gray-700 bg-gray-800/50 flex flex-col gap-4">
                    <div className="flex justify-between items-center">
                        <div className="flex items-center gap-2">
                             <h3 className="font-semibold text-gray-200 flex items-center gap-2">
                                <FileText size={18} className="text-blue-400"/>
                                Kịch bản & Cài đặt
                            </h3>
                            {isOptimizingPrompt ? (
                                <span className="text-xs bg-yellow-900/50 text-yellow-400 px-2 py-0.5 rounded animate-pulse">Đang phân tích...</span>
                            ) : scriptStatusText && (
                                <span className="text-xs bg-green-900/50 text-green-400 px-2 py-0.5 rounded animate-in fade-in">{scriptStatusText}</span>
                            )}
                        </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                         <div className="bg-[#111827] rounded-lg p-2 border border-gray-700">
                             <label className="text-xs text-gray-400 block mb-1 flex items-center gap-1"><Settings2 size={10}/> Độ dài</label>
                             <select 
                                value={videoDuration}
                                onChange={(e) => setVideoDuration(e.target.value)}
                                className="w-full bg-transparent text-sm text-gray-200 focus:outline-none cursor-pointer"
                             >
                                 <option className="bg-[#111827] text-gray-200" value="8s">8 giây</option>
                                 <option className="bg-[#111827] text-gray-200" value="10s">10 giây</option>
                             </select>
                         </div>
                         <div className="bg-[#111827] rounded-lg p-2 border border-gray-700">
                             <label className="text-xs text-gray-400 block mb-1 flex items-center gap-1"><Wand2 size={10}/> Phong cách</label>
                             <select 
                                value={videoStyle}
                                onChange={(e) => setVideoStyle(e.target.value)}
                                className="w-full bg-transparent text-sm text-gray-200 focus:outline-none cursor-pointer"
                             >
                                 <option className="bg-[#111827] text-gray-200" value="Cinematic">Cinematic</option>
                                 <option className="bg-[#111827] text-gray-200" value="3D Documentary">3D Documentary</option>
                             </select>
                         </div>
                         <div className="bg-[#111827] rounded-lg p-2 border border-gray-700">
                             <label className="text-xs text-gray-400 block mb-1 flex items-center gap-1"><Ratio size={10}/> Tỷ lệ</label>
                             <select 
                                value={aspectRatio}
                                onChange={(e) => setAspectRatio(e.target.value)}
                                className="w-full bg-transparent text-sm text-gray-200 focus:outline-none cursor-pointer"
                             >
                                 <option className="bg-[#111827]" value="16:9">16:9 (Ngang)</option>
                                 <option className="bg-[#111827]" value="9:16">9:16 (Dọc)</option>
                                 <option className="bg-[#111827]" value="1:1">1:1 (Vuông)</option>
                             </select>
                         </div>
                    </div>
                </div>
                <textarea 
                    value={scriptInput}
                    onChange={(e) => setScriptInput(e.target.value)}
                    placeholder="Nhập ý tưởng hoặc kịch bản video thô sơ của bạn vào đây..."
                    className="flex-1 bg-[#111827] text-gray-200 p-4 resize-none focus:outline-none focus:bg-gray-900 transition-colors custom-scrollbar text-base leading-relaxed"
                />
                <div className="p-4 border-t border-gray-700 bg-gray-800/30">
                    <button 
                        onClick={handleOptimizeScript}
                        disabled={isOptimizingPrompt || !scriptInput.trim()}
                        className={`w-full py-3 rounded-lg font-medium flex items-center justify-center gap-2 transition-all ${
                            !scriptInput.trim() 
                            ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
                            : 'bg-[#0068ff] hover:bg-blue-600 text-white shadow-lg hover:shadow-blue-500/30'
                        }`}
                    >
                        {isOptimizingPrompt ? <Loader2 size={18} className="animate-spin" /> : <Wand2 size={18} />}
                        <span>{isOptimizingPrompt ? (progressStep || 'Đang xử lý...') : 'Phân Tích & tạo phân cảnh'}</span>
                    </button>
                </div>
            </div>
            <div className="flex flex-col h-full bg-[#1f2937] rounded-xl border border-gray-700 overflow-hidden shadow-lg">
                <div className="p-4 border-b border-gray-700 bg-gray-800/50 flex justify-between items-center">
                    <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-gray-200 flex items-center gap-2">
                            <Wand2 size={18} className="text-purple-400"/>
                            Prompt Đề xuất (AI)
                        </h3>
                         {isCreatingVeoPrompts ? (
                            <span className="text-xs bg-yellow-900/50 text-yellow-400 px-2 py-0.5 rounded animate-pulse">{creationProgress || 'Đang tạo...'}</span>
                         ) : promptStatusText && (
                            <span className="text-xs bg-green-900/50 text-green-400 px-2 py-0.5 rounded animate-in fade-in">{promptStatusText}</span>
                        )}
                    </div>
                </div>
                <div className="flex-1 relative bg-[#111827]">
                     <textarea 
                        value={generatedPrompt}
                        onChange={(e) => setGeneratedPrompt(e.target.value)}
                        placeholder="Kết quả Prompt tối ưu sẽ hiện ở đây..."
                        className="w-full h-full bg-transparent text-gray-200 p-4 resize-none focus:outline-none custom-scrollbar text-base leading-relaxed font-mono whitespace-pre"
                        style={{ whiteSpace: 'pre' }}
                    />
                </div>
                <div className="p-4 border-t border-gray-700 bg-gray-800/30">
                    <button 
                         onClick={handleTransferPrompt}
                         disabled={!generatedPrompt || isCreatingVeoPrompts}
                         className={`w-full py-3 rounded-lg font-medium flex items-center justify-center gap-2 transition-all ${
                            !generatedPrompt || isCreatingVeoPrompts
                            ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
                            : 'bg-green-600 hover:bg-green-500 text-white shadow-lg hover:shadow-green-500/30'
                        }`}
                    >
                        {isCreatingVeoPrompts ? <Loader2 size={18} className="animate-spin" /> : <ArrowRight size={18} />}
                        <span>{isCreatingVeoPrompts ? (creationProgress || 'Đang tạo...') : 'Tạo Prompt'}</span>
                    </button>
                </div>
            </div>
        </div>
    </div>
  );

  const renderPromptToVideoView = () => (
    <div className="flex-1 p-6 overflow-y-auto animate-in fade-in duration-300 flex flex-col items-center">
        {isCreatingVeoPrompts && (
            <div className="w-full max-w-4xl mb-6 bg-blue-900/20 border border-blue-500/30 p-4 rounded-xl flex items-center gap-4 animate-in slide-in-from-top-4">
                <Loader2 size={24} className="text-[#0068ff] animate-spin" />
                <div className="flex-1">
                    <p className="text-blue-200 font-medium mb-1">Đang tạo danh sách Prompt chi tiết...</p>
                    <p className="text-xs text-blue-400">{creationProgress}</p>
                </div>
            </div>
        )}
        {sceneList.length === 0 && !simplePrompt && !isCreatingVeoPrompts ? (
            <div className="text-center text-gray-500 mt-20">
                 <div className="w-20 h-20 bg-gray-800 rounded-2xl flex items-center justify-center mx-auto mb-6">
                    <Video size={40} className="opacity-50" />
                </div>
                <h3 className="text-lg font-medium text-gray-300 mb-2">Chưa có Prompt nào</h3>
                <p className="max-w-md mx-auto mb-6">Hãy quay lại tab "Kịch bản" để tạo prompt tự động hoặc thêm prompt thủ công ngay tại đây.</p>
                <button 
                    onClick={addNewScene}
                    className="px-5 py-2.5 bg-[#0068ff] hover:bg-blue-600 text-white rounded-lg flex items-center gap-2 mx-auto font-medium transition-colors shadow-lg shadow-blue-500/20"
                >
                    <Plus size={18} />
                    <span>Thêm Phân Cảnh Thủ Công</span>
                </button>
            </div>
        ) : (
            <div className="w-full max-w-5xl space-y-8">
                {sceneList.length > 0 && (
                    <div className="flex flex-col md:flex-row justify-between items-center mb-4 bg-[#1f2937] p-4 rounded-xl border border-gray-700 shadow-sm sticky top-0 z-10 backdrop-blur-sm bg-opacity-90 gap-4">
                        <div className="flex items-center gap-4">
                            <label className="flex items-center gap-2 cursor-pointer text-gray-300 hover:text-white select-none">
                                <input 
                                    type="checkbox" 
                                    checked={sceneList.length > 0 && selectedScenes.size === sceneList.length}
                                    onChange={toggleSelectAll}
                                    className="w-5 h-5 rounded border-gray-600 bg-gray-800 text-[#0068ff] focus:ring-[#0068ff] focus:ring-offset-gray-900 transition-colors"
                                />
                                <span className="font-semibold text-sm">Chọn tất cả ({sceneList.length})</span>
                            </label>
                            {selectedScenes.size > 0 && (
                                <span className="text-xs bg-blue-900/50 text-blue-300 px-2 py-1 rounded-full animate-in fade-in">
                                    Đã chọn: {selectedScenes.size}
                                </span>
                            )}
                        </div>

                        <div className="flex items-center gap-3">
                             {/* Veo Model Selector */}
                             <div className="flex items-center gap-2 bg-[#111827] px-3 py-1.5 rounded-lg border border-gray-600">
                                <Cpu size={14} className="text-purple-400"/>
                                <select 
                                    value={veoModel} 
                                    onChange={(e) => setVeoModel(e.target.value)}
                                    className="bg-transparent text-sm text-gray-200 outline-none border-none cursor-pointer min-w-[120px]"
                                >
                                    <option className="bg-[#111827]" value="veo-3.1-fast">veo-3.1-fast</option>
                                    <option className="bg-[#111827]" value="veo-3.1-quality">veo-3.1-quality</option>
                                </select>
                             </div>

                             {/* Output Count Selector */}
                             <div className="flex items-center gap-2 bg-[#111827] px-3 py-1.5 rounded-lg border border-gray-600">
                                <span className="text-xs text-gray-400 font-bold">Qty:</span>
                                <select 
                                    value={outputCount} 
                                    onChange={(e) => setOutputCount(e.target.value)}
                                    className="bg-transparent text-sm text-gray-200 outline-none border-none cursor-pointer"
                                >
                                    <option className="bg-[#111827]" value="1">1</option>
                                    <option className="bg-[#111827]" value="2">2</option>
                                    <option className="bg-[#111827]" value="3">3</option>
                                    <option className="bg-[#111827]" value="4">4</option>
                                </select>
                             </div>

                            {/* REMOVED Aspect Ratio Selector from Toolbar as requested */}

                            <div className="h-6 w-px bg-gray-600 mx-1"></div>

                            {/* Manual Add Button even when list exists */}
                            <button 
                                onClick={addNewScene}
                                className="px-3 py-2 bg-gray-700 hover:bg-gray-600 text-gray-200 rounded-lg font-medium text-sm flex items-center gap-2 transition-all"
                                title="Thêm phân cảnh mới"
                            >
                                <Plus size={16} />
                            </button>

                            {selectedScenes.size > 0 && (
                                isBatchProcessing ? (
                                    <button 
                                        onClick={() => handleStopBatch()}
                                        className="px-4 py-2 rounded-lg font-medium text-sm flex items-center gap-2 transition-all bg-red-600 hover:bg-red-500 text-white shadow-lg shadow-red-500/20"
                                    >
                                        <Square size={16} fill="white"/>
                                        <span>Dừng Batch</span>
                                    </button>
                                ) : (
                                    <button 
                                        onClick={() => handleBatchGenerate()}
                                        className="px-4 py-2 rounded-lg font-medium text-sm flex items-center gap-2 transition-all bg-gradient-to-r from-[#0068ff] to-purple-600 text-white hover:shadow-lg hover:shadow-blue-500/20"
                                    >
                                        <Layers size={16} />
                                        <span>Tạo Video Hàng Loạt ({selectedScenes.size})</span>
                                    </button>
                                )
                            )}
                        </div>
                    </div>
                )}
                
                {/* LIST OF SCENES */}
                {sceneList.map((scene, index) => (
                    <div 
                        key={scene.id} 
                        className={`bg-[#1f2937] border rounded-xl overflow-hidden shadow-lg transition-all hover:border-gray-500 animate-in fade-in slide-in-from-bottom-2 duration-500 ${
                            selectedScenes.has(scene.id) ? 'border-[#0068ff] ring-1 ring-[#0068ff]/30' : 'border-gray-700'
                        }`}
                    >
                        <div className={`p-4 border-b flex justify-between items-center ${
                             selectedScenes.has(scene.id) ? 'bg-blue-900/10 border-[#0068ff]/30' : 'bg-gray-800/50 border-gray-700'
                        }`}>
                            <div className="flex items-center gap-4">
                                <input 
                                    type="checkbox" 
                                    checked={selectedScenes.has(scene.id)}
                                    onChange={() => toggleSelectScene(scene.id)}
                                    className="w-5 h-5 rounded border-gray-600 bg-gray-800 text-[#0068ff] focus:ring-[#0068ff] focus:ring-offset-gray-900 cursor-pointer"
                                />
                                <div className="flex items-center gap-3">
                                    <span className="bg-[#0068ff]/20 text-[#0068ff] text-xs font-bold px-2 py-1 rounded">Scene {index + 1}</span>
                                    <h3 className="font-semibold text-gray-200">
                                        {scene.data.title || "Phân cảnh chưa đặt tên"} <span className="text-gray-500 font-normal text-sm ml-2">({scene.data.duration || "8s"})</span>
                                    </h3>
                                </div>
                            </div>
                            <button onClick={() => deleteScene(scene.id)} className="text-gray-500 hover:text-red-400 p-1">
                                <Trash2 size={16} />
                            </button>
                        </div>

                        <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-6">
                            <div className="flex flex-col h-full min-h-[300px]">
                                <label className="text-xs text-gray-400 mb-2 font-medium">Veo Prompt (JSON)</label>
                                <textarea
                                    value={scene.rawJson}
                                    onChange={(e) => updateSceneJson(scene.id, e.target.value)}
                                    className="flex-1 bg-[#111827] text-gray-300 p-3 rounded-lg border border-gray-700 focus:border-[#0068ff] focus:outline-none font-mono text-sm resize-none custom-scrollbar leading-relaxed"
                                    spellCheck={false}
                                />
                                <div className="mt-3 flex justify-end">
                                    {scene.isGenerating ? (
                                        <button 
                                            onClick={() => handleCancelGeneration(scene.id)}
                                            className="px-4 py-2 rounded-lg font-medium flex items-center gap-2 transition-all bg-red-600 hover:bg-red-500 text-white shadow-lg"
                                        >
                                            <Square size={16} fill="white" />
                                            <span>Dừng lại</span>
                                        </button>
                                    ) : (
                                        <button 
                                            onClick={() => handleCreateVideoForScene(scene.id)}
                                            className="px-4 py-2 rounded-lg font-medium flex items-center gap-2 transition-all bg-[#0068ff] hover:bg-blue-600 text-white shadow-lg shadow-blue-500/20"
                                        >
                                            <Video size={16} />
                                            <span>Tạo Video</span>
                                        </button>
                                    )}
                                </div>
                                {scene.error && (
                                    <p className="mt-2 text-red-400 text-xs flex items-center gap-1"><AlertCircle size={12}/> {scene.error}</p>
                                )}
                            </div>

                            <div className="bg-black rounded-lg border border-gray-800 flex items-center justify-center overflow-hidden relative min-h-[300px]">
                                {scene.videoUrl ? (
                                    <div className="w-full h-full relative group">
                                        <video 
                                            src={scene.videoUrl} 
                                            controls 
                                            loop 
                                            className="w-full h-full object-contain"
                                        />
                                        <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                            <a href={scene.videoUrl} download target="_blank" rel="noreferrer" className="bg-black/50 hover:bg-black/80 text-white p-2 rounded-full backdrop-blur-sm block">
                                                <Download size={16} />
                                            </a>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="text-center p-6">
                                        {scene.isGenerating ? (
                                            <div className="flex flex-col items-center">
                                                <Loader2 size={32} className="text-[#0068ff] animate-spin mb-3" />
                                                <p className="text-gray-400 text-sm animate-pulse">Đang mở Chrome để tạo video...</p>
                                            </div>
                                        ) : (
                                            <div className="flex flex-col items-center text-gray-600">
                                                <Video size={48} className="opacity-30 mb-2" />
                                                <p className="text-sm">Video kết quả sẽ hiển thị tại đây</p>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                ))}
                
                {sceneList.length === 0 && simplePrompt && !isCreatingVeoPrompts && (
                   <div className="bg-[#1f2937] border border-gray-700 rounded-xl p-6">
                       <h3 className="text-lg font-bold text-gray-200 mb-4">Prompt Đơn (Legacy)</h3>
                       <textarea 
                           className="w-full bg-[#111827] text-gray-200 p-4 rounded-lg mb-4 h-32"
                           value={simplePrompt}
                           readOnly
                       />
                       <p className="text-yellow-500 text-sm">Vui lòng sử dụng luồng "Tạo Prompt" mới để có danh sách phân cảnh chi tiết.</p>
                   </div>
                )}
            </div>
        )}
    </div>
  );

  const renderImageToVideoView = () => (
    <div className="flex-1 flex flex-col items-center justify-center p-6 text-gray-500 animate-in fade-in duration-300">
        <div className="w-24 h-24 bg-gray-800/50 rounded-full flex items-center justify-center mb-6">
            <ImageIcon size={48} className="opacity-50" />
        </div>
        <h3 className="text-xl font-bold text-gray-300 mb-2">Image to Video</h3>
        <p className="max-w-md text-center">
            Tính năng đang được phát triển. Bạn sẽ sớm có thể tải ảnh lên và biến chúng thành video động.
        </p>
    </div>
  );

  const currentProfile = project.selectedProfileId ? getProfileById(project.selectedProfileId) : null;

  return (
    <div className="flex-1 bg-[#111827] flex flex-col h-full relative">
      <div className="min-h-[64px] py-3 border-b border-gray-800 flex flex-col md:flex-row items-center px-6 justify-between flex-shrink-0 bg-[#0f172a] gap-4">
        <div className="flex items-center gap-3 w-full md:w-auto">
          <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center flex-shrink-0">
             <Folder size={20} className="text-white" />
          </div>
          <div className="min-w-0">
             <input 
                type="text" 
                value={projectName}
                onChange={(e) => {
                    setProjectName(e.target.value);
                    onUpdateProject(project.id, { title: e.target.value });
                }}
                className="bg-transparent text-gray-200 font-bold text-lg focus:outline-none focus:border-b border-blue-500 w-full md:w-64 placeholder-gray-600 truncate"
                placeholder="Đặt tên dự án..."
             />
          </div>
        </div>
        
        {renderTabs()}

        <div className="hidden md:flex items-center gap-3">
            <div 
                onClick={handleProfileIndicatorClick}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-full border border-gray-700 transition-colors cursor-pointer select-none ${
                    currentProfile ? 'bg-[#1e293b] hover:bg-gray-800' : 'bg-red-900/20 border-red-800/50 hover:bg-red-900/30'
                }`}
            >
                 {currentProfile ? (
                     <>
                        <div className="w-5 h-5 rounded-full bg-gray-600 overflow-hidden">
                            <img src={currentProfile.avatar} alt="p" className="w-full h-full"/>
                        </div>
                        <span className="text-xs text-gray-300 max-w-[80px] truncate">{currentProfile.name}</span>
                     </>
                 ) : (
                     <span className="text-xs text-red-400 flex items-center gap-1"><UserCircle size={14}/> Chưa chọn Profile</span>
                 )}
            </div>
            
            <button className="text-gray-400 hover:text-white items-center gap-2 text-sm px-3 py-1.5 rounded-lg hover:bg-gray-800 transition-colors hidden lg:flex">
                <Save size={16} />
                <span>Lưu</span>
            </button>
        </div>
      </div>

      {error && (
        <div className="absolute top-20 left-1/2 transform -translate-x-1/2 z-50 bg-red-900/90 text-red-200 px-4 py-2 rounded-lg shadow-xl border border-red-700 flex items-center gap-2 animate-in fade-in slide-in-from-top-4">
            <AlertCircle size={18} />
            <span>{error}</span>
            <button onClick={() => setError(null)} className="ml-2 hover:bg-red-800 p-1 rounded-full"><X size={14}/></button>
        </div>
      )}

      {activeTab === 'SCRIPT_TO_PROMPT' && renderScriptToPromptView()}
      {activeTab === 'PROMPT_TO_VIDEO' && renderPromptToVideoView()}
      {activeTab === 'IMAGE_TO_VIDEO' && renderImageToVideoView()}

      {showProfileSelector && (
          <ProfileSelectorModal 
             profiles={getUserProfiles()}
             onSelect={handleProfileSelect}
             onClose={() => {
                 setShowProfileSelector(false);
                 setPendingAction(null);
             }}
             onOpenSettings={onOpenSettings}
             usedProfileIds={usedProfileIds}
             currentProfileId={project.selectedProfileId}
          />
      )}

    </div>
  );
};

export default VideoCreator;