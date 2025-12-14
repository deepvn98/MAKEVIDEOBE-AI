
import React, { useState, useRef, useEffect } from 'react';
import { Search, Plus, Trash2, Edit2, Check, X, Folder, AlertCircle } from 'lucide-react';
import { Project } from '../types';

interface ProjectListProps {
  projects: Project[];
  selectedProjectId: string | null;
  onSelectProject: (id: string) => void;
  onCreateProject: (name: string) => void;
  onUpdateProject: (id: string, newTitle: string) => void;
  onDeleteProject: (id: string) => void;
}

const ProjectList: React.FC<ProjectListProps> = ({ 
  projects, 
  selectedProjectId, 
  onSelectProject, 
  onCreateProject,
  onUpdateProject,
  onDeleteProject
}) => {
  const [isCreating, setIsCreating] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [showMenuId, setShowMenuId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null); 
  
  // Search State
  const [searchTerm, setSearchTerm] = useState('');
  const [matchedProjectId, setMatchedProjectId] = useState<string | null>(null);
  
  const createInputRef = useRef<HTMLInputElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  
  // Refs to project items for scrolling
  const projectRefs = useRef<{ [key: string]: HTMLDivElement | null }>({});

  useEffect(() => {
    if (isCreating && createInputRef.current) {
      createInputRef.current.focus();
    }
  }, [isCreating]);

  useEffect(() => {
    if (editingId && editInputRef.current) {
      editInputRef.current.focus();
    }
  }, [editingId]);

  // --- Search Logic ---
  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const term = e.target.value;
    setSearchTerm(term);

    if (!term.trim()) {
        setMatchedProjectId(null);
        return;
    }

    const lowerTerm = term.toLowerCase();
    
    // Priority 1: Starts with term
    // Priority 2: Contains term
    const match = projects.find(p => p.title.toLowerCase().startsWith(lowerTerm)) 
               || projects.find(p => p.title.toLowerCase().includes(lowerTerm));

    if (match) {
        setMatchedProjectId(match.id);
        // Scroll to the matched element
        const el = projectRefs.current[match.id];
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    } else {
        setMatchedProjectId(null);
    }
  };

  // Helper functions to handle creation state
  const startCreating = () => {
    setNewProjectName(''); 
    setError(null);
    setIsCreating(true);
  };

  const cancelCreating = () => {
    setNewProjectName(''); 
    setError(null);
    setIsCreating(false);
  };

  const checkDuplicate = (name: string, excludeId?: string): boolean => {
      const normalizedName = name.trim().toLowerCase();
      return projects.some(p => {
          if (excludeId && p.id === excludeId) return false;
          return p.title.toLowerCase() === normalizedName;
      });
  };

  const handleCreate = () => {
    const name = newProjectName.trim();
    if (!name) return;

    if (checkDuplicate(name)) {
        setError("Tên dự án đã tồn tại!");
        return;
    }

    onCreateProject(name);
    setNewProjectName('');
    setIsCreating(false);
    setError(null);
  };

  const handleUpdate = (id: string) => {
    const name = editName.trim();
    
    // If empty or no change, just close edit mode
    const currentProject = projects.find(p => p.id === id);
    if (!name || (currentProject && currentProject.title === name)) {
        setEditingId(null);
        setShowMenuId(null);
        setError(null);
        return;
    }

    if (checkDuplicate(name, id)) {
        setError("Tên đã tồn tại!");
        return;
    }

    onUpdateProject(id, name);
    setEditingId(null);
    setShowMenuId(null);
    setError(null);
  };

  const startEdit = (project: Project, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(project.id);
    setEditName(project.title);
    setError(null);
    setShowMenuId(null);
  };

  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    onDeleteProject(id);
  };

  return (
    <div className="w-full bg-[#111827] flex flex-col flex-shrink-0 h-full select-none overflow-hidden">
      {/* Header */}
      <div className="p-4 border-b border-gray-800">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-lg text-gray-200">Dự án của tôi</h2>
          <button 
            onClick={startCreating}
            className="p-1.5 bg-[#0068ff] text-white rounded-lg hover:bg-blue-600 transition-colors"
            title="Thêm dự án mới"
          >
            <Plus size={20} />
          </button>
        </div>
        
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 transform -translate-y-1/2 text-gray-500" size={16} />
          <input 
            type="text" 
            value={searchTerm}
            onChange={handleSearchChange}
            placeholder="Tìm kiếm..." 
            className="w-full bg-[#1f2937] text-gray-200 text-sm rounded-lg pl-9 pr-3 py-2 focus:outline-none focus:ring-1 focus:ring-[#0068ff] border border-transparent focus:border-[#0068ff]/50 placeholder-gray-600"
          />
        </div>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-1">
        
        {/* Creating New Item */}
        {isCreating && (
          <div className={`px-3 py-3 bg-[#1f2937] rounded-xl border animate-in fade-in slide-in-from-top-2 ${error ? 'border-red-500' : 'border-[#0068ff]'}`}>
            <input 
              ref={createInputRef}
              type="text"
              value={newProjectName}
              onChange={(e) => {
                  setNewProjectName(e.target.value);
                  if (error) setError(null);
              }}
              placeholder="Tên dự án mới..."
              className="w-full bg-transparent text-white text-sm focus:outline-none mb-2 font-medium"
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreate();
                if (e.key === 'Escape') cancelCreating();
              }}
            />
            {error && <p className="text-[10px] text-red-400 mb-2 flex items-center gap-1"><AlertCircle size={10}/> {error}</p>}
            <div className="flex justify-end gap-2">
              <button onClick={cancelCreating} className="p-1 hover:bg-gray-700 rounded text-gray-400"><X size={14}/></button>
              <button onClick={handleCreate} className="p-1 bg-[#0068ff] text-white rounded hover:bg-blue-600"><Check size={14}/></button>
            </div>
          </div>
        )}

        {projects.map((project) => (
          <div 
            key={project.id}
            ref={(el) => { projectRefs.current[project.id] = el; }} // Attach ref
            onClick={() => {
                if (editingId !== project.id) onSelectProject(project.id);
            }}
            className={`group relative px-3 py-3 rounded-xl flex gap-3 cursor-pointer transition-all border ${
              // Visual priority: Editing > Selected > Matched Search > Hover > Default
              editingId === project.id 
                 ? 'bg-[#111827] border-[#0068ff]'
                 : selectedProjectId === project.id 
                    ? 'bg-[#1e3a8a]/30 border-blue-900/50' 
                    : matchedProjectId === project.id
                        ? 'bg-[#1f2937] border-orange-500/50 shadow-[0_0_10px_rgba(249,115,22,0.1)]' // Highlight matched item
                        : 'border-transparent hover:bg-[#1f2937] hover:border-gray-800'
            }`}
            onMouseLeave={() => setShowMenuId(null)}
          >
            {/* Avatar / Icon */}
            <div className={`w-12 h-12 rounded-lg flex items-center justify-center flex-shrink-0 transition-colors ${
                selectedProjectId === project.id 
                ? 'bg-[#0068ff] text-white' 
                : matchedProjectId === project.id 
                    ? 'bg-orange-900/30 text-orange-400' 
                    : 'bg-gray-800 text-gray-400'
            }`}>
                <Folder size={20} />
            </div>

            {/* Content or Edit Form */}
            <div className="flex-1 min-w-0 flex flex-col justify-center">
              {editingId === project.id ? (
                <div className="w-full" onClick={(e) => e.stopPropagation()}>
                    <div className={`flex items-center gap-2 border rounded px-2 py-1 bg-[#111827] ${error ? 'border-red-500' : 'border-[#0068ff]'}`}>
                        <input 
                            ref={editInputRef}
                            type="text" 
                            value={editName}
                            onChange={(e) => {
                                setEditName(e.target.value);
                                if (error) setError(null);
                            }}
                            className="w-full bg-transparent text-white text-sm focus:outline-none"
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') handleUpdate(project.id);
                                if (e.key === 'Escape') setEditingId(null);
                            }}
                        />
                        <button onClick={() => handleUpdate(project.id)} className="text-[#0068ff] hover:text-blue-400"><Check size={16}/></button>
                    </div>
                    {error && <p className="text-[10px] text-red-400 mt-1 ml-1">{error}</p>}
                </div>
              ) : (
                <>
                    <div className="flex justify-between items-center mb-1">
                        <h3 className={`font-medium truncate text-sm transition-colors ${
                            selectedProjectId === project.id 
                            ? 'text-blue-100' 
                            : matchedProjectId === project.id
                                ? 'text-orange-200'
                                : 'text-gray-200'
                        }`}>
                            {project.title}
                        </h3>
                        {/* Hover Actions */}
                        <div className="hidden group-hover:flex items-center gap-1">
                             <button 
                                onClick={(e) => startEdit(project, e)}
                                className="p-1 text-gray-400 hover:text-white hover:bg-gray-700 rounded"
                                title="Đổi tên"
                            >
                                <Edit2 size={14} />
                             </button>
                             <button 
                                onClick={(e) => handleDelete(project.id, e)}
                                className="p-1 text-gray-400 hover:text-red-400 hover:bg-gray-700 rounded"
                                title="Xóa"
                            >
                                <Trash2 size={14} />
                             </button>
                        </div>
                        {/* Timestamp (hide on hover) */}
                        <span className="text-[10px] text-gray-500 group-hover:hidden">{project.timestamp}</span>
                    </div>
                    <p className="text-xs text-gray-500 truncate">
                        {project.lastMessage}
                    </p>
                </>
              )}
            </div>
          </div>
        ))}

        {projects.length === 0 && !isCreating && (
            <div className="text-center py-10 text-gray-500">
                <p className="text-sm">Chưa có dự án nào</p>
                <button onClick={startCreating} className="text-[#0068ff] text-sm hover:underline mt-2">Tạo dự án mới</button>
            </div>
        )}
      </div>
    </div>
  );
};

export default ProjectList;