
import React, { useState, useCallback, useEffect, useRef } from 'react';
import Sidebar from './components/Sidebar';
import ProjectList from './components/ProjectList';
import WelcomeScreen from './components/WelcomeScreen';
import VideoCreator from './components/VideoCreator';
import SettingsModal from './components/SettingsModal';
import { ViewState, Project } from './types';

const MIN_SIDEBAR_WIDTH = 260;
const MAX_SIDEBAR_WIDTH = 600;

const App: React.FC = () => {
  const [currentView, setCurrentView] = useState<ViewState>(ViewState.WELCOME);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Resizing State
  const [sidebarWidth, setSidebarWidth] = useState(340);
  const [isResizing, setIsResizing] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);

  // --- Resizing Logic ---
  const startResizing = useCallback(() => {
    setIsResizing(true);
  }, []);

  const stopResizing = useCallback(() => {
    setIsResizing(false);
  }, []);

  const resize = useCallback(
    (mouseMoveEvent: MouseEvent) => {
      if (isResizing) {
        // 64 is the width of the fixed icon sidebar
        const newWidth = mouseMoveEvent.clientX - 64;
        if (newWidth >= MIN_SIDEBAR_WIDTH && newWidth <= MAX_SIDEBAR_WIDTH) {
          setSidebarWidth(newWidth);
        }
      }
    },
    [isResizing]
  );

  useEffect(() => {
    window.addEventListener("mousemove", resize);
    window.addEventListener("mouseup", stopResizing);
    return () => {
      window.removeEventListener("mousemove", resize);
      window.removeEventListener("mouseup", stopResizing);
    };
  }, [resize, stopResizing]);


  // --- Project Management Handlers ---
  const handleCreateProject = (name: string) => {
    const now = new Date();
    const formattedDate = `${now.getDate().toString().padStart(2, '0')}/${(now.getMonth() + 1).toString().padStart(2, '0')}/${now.getFullYear()}`;

    const newProject: Project = {
      id: Math.random().toString(36).substr(2, 9),
      title: name,
      lastMessage: `Ngày tạo: ${formattedDate}`,
      timestamp: 'Vừa xong',
      unreadCount: 0,
      avatarUrl: '',
      type: 'video',
      // Initialize empty data for new project
      scriptContent: '',
      generatedPrompt: '',
      characters: [],
      scenes: []
    };
    setProjects([newProject, ...projects]);
    setSelectedProjectId(newProject.id);
    setCurrentView(ViewState.CREATE);
  };

  const handleUpdateProject = (id: string, updates: Partial<Project>) => {
    setProjects(prev => prev.map(p => 
      p.id === id ? { ...p, ...updates } : p
    ));
  };
  
  // Wrapper for simple title update used by ProjectList
  const handleUpdateProjectTitle = (id: string, newTitle: string) => {
      handleUpdateProject(id, { title: newTitle });
  };

  const handleDeleteProject = (id: string) => {
    // Xóa dự án khỏi danh sách
    setProjects(prevProjects => prevProjects.filter(p => p.id !== id));
    
    // Nếu đang xem dự án bị xóa, quay về màn hình Welcome
    if (selectedProjectId === id) {
      setSelectedProjectId(null);
      setCurrentView(ViewState.WELCOME);
    }
  };

  const handleSelectProject = (id: string) => {
    setSelectedProjectId(id);
    setCurrentView(ViewState.CREATE);
  };

  const handleSidebarViewChange = (view: ViewState) => {
    if (view === ViewState.CREATE) {
      setSelectedProjectId(null);
    }
    setCurrentView(view);
  };

  // --- Logic for Unique Profile Usage ---
  // Get list of Profile IDs currently assigned to ANY project
  const usedProfileIds = projects
    .map(p => p.selectedProfileId)
    .filter((id): id is string => !!id);

  // Callback when a new profile is added via Settings
  const handleProfileAdded = (newProfileId: string) => {
      // If we are currently in a project AND that project has no profile, auto-assign it
      if (currentView === ViewState.CREATE && selectedProjectId) {
          const currentProject = projects.find(p => p.id === selectedProjectId);
          if (currentProject && !currentProject.selectedProfileId) {
              handleUpdateProject(selectedProjectId, { selectedProfileId: newProfileId });
          }
      }
  };

  const getActiveContent = () => {
    switch (currentView) {
        case ViewState.WELCOME:
            return <WelcomeScreen />;
        case ViewState.CREATE:
            const selectedProject = projects.find(p => p.id === selectedProjectId);
            if (selectedProject) {
              return (
                <VideoCreator 
                    // CRITICAL: Adding key forces React to re-mount component when ID changes
                    key={selectedProject.id}
                    project={selectedProject} 
                    onUpdateProject={handleUpdateProject}
                    onOpenSettings={() => setIsSettingsOpen(true)}
                    usedProfileIds={usedProfileIds}
                />
              );
            }
            return <WelcomeScreen />;
        default:
            return <WelcomeScreen />;
    }
  };

  return (
    <div className="flex h-screen w-screen bg-[#0f172a] font-sans antialiased text-white overflow-hidden selection:bg-blue-500 selection:text-white relative">
      {/* 1. Left Icon Sidebar (Fixed) */}
      <Sidebar 
        currentView={currentView} 
        onViewChange={handleSidebarViewChange} 
        onOpenSettings={() => setIsSettingsOpen(true)}
        hasProjects={projects.length > 0}
      />

      {/* 2. Project List Sidebar (Resizable) */}
      <div 
        ref={sidebarRef}
        style={{ width: sidebarWidth }}
        className="flex-shrink-0 flex flex-col h-full bg-[#111827] relative"
      >
        <ProjectList 
          projects={projects}
          selectedProjectId={selectedProjectId}
          onSelectProject={handleSelectProject}
          onCreateProject={handleCreateProject}
          onUpdateProject={handleUpdateProjectTitle}
          onDeleteProject={handleDeleteProject}
        />
      </div>

      {/* Resizer Handle */}
      <div
        className={`w-1 cursor-col-resize hover:bg-[#0068ff] transition-colors z-50 flex flex-col justify-center items-center group ${isResizing ? 'bg-[#0068ff]' : 'bg-gray-800'}`}
        onMouseDown={startResizing}
      >
          {/* Visual grip indicator */}
          <div className={`h-8 w-1 rounded-full group-hover:bg-white/50 ${isResizing ? 'bg-white/50' : 'bg-transparent'}`}></div>
      </div>

      {/* 3. Main Workspace */}
      <main className="flex-1 flex flex-col h-full min-w-0 bg-[#111827]">
        {getActiveContent()}
      </main>
      
      {/* Global Cursor Overlay while Resizing to prevent selection issues */}
      {isResizing && (
        <div className="fixed inset-0 z-[9999] cursor-col-resize bg-transparent" />
      )}

      {/* Settings Modal Popup */}
      {isSettingsOpen && (
        <SettingsModal 
            onClose={() => setIsSettingsOpen(false)} 
            usedProfileIds={usedProfileIds}
            onProfileAdded={handleProfileAdded}
        />
      )}
    </div>
  );
};

export default App;