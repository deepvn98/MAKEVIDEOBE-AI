import React from 'react';
import { Contact, CheckSquare, Cloud, Briefcase, Settings, Folder, Video } from 'lucide-react';
import { ViewState } from '../types';

interface SidebarProps {
  currentView: ViewState;
  onViewChange: (view: ViewState) => void;
  onOpenSettings: () => void;
  hasProjects: boolean;
}

const Sidebar: React.FC<SidebarProps> = ({ currentView, onViewChange, onOpenSettings, hasProjects }) => {
  const iconClass = (isActive: boolean) => 
    `p-3 rounded-xl transition-colors cursor-pointer mb-4 ${
      isActive 
      ? 'bg-[#0068ff] text-white shadow-lg shadow-blue-500/20' 
      : 'text-gray-400 hover:bg-gray-800 hover:text-white'
    }`;

  const handleProjectClick = () => {
    if (hasProjects) {
        onViewChange(ViewState.CREATE);
    } else {
        onViewChange(ViewState.WELCOME);
    }
  };

  return (
    <div className="w-[64px] bg-[#0f172a] flex flex-col items-center py-6 border-r border-gray-800 flex-shrink-0 z-20">
      <div 
        className="mb-8 cursor-pointer group" 
        onClick={() => onViewChange(ViewState.WELCOME)}
        title="Trang chủ"
      >
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#0068ff] to-purple-600 flex items-center justify-center shadow-lg shadow-blue-500/20 transition-transform group-hover:scale-105 active:scale-95">
            <Video size={22} className="text-white" />
        </div>
      </div>

      <nav className="flex-1 flex flex-col items-center w-full px-2">
        <div 
          className={iconClass(currentView === ViewState.CREATE)}
          onClick={handleProjectClick}
          title="Dự án"
        >
          <Folder size={24} />
        </div>

        <div 
            className={iconClass(false)}
            title="Danh bạ"
        >
          <Contact size={24} />
        </div>

        <div 
            className={iconClass(false)}
            title="To-Do"
        >
            <CheckSquare size={24} />
        </div>

        <div className="mt-auto flex flex-col items-center w-full">
            <div className={iconClass(false)}>
                <Cloud size={24} />
            </div>
            <div className={iconClass(false)}>
                <Briefcase size={24} />
            </div>
            <div 
                className={iconClass(false)}
                onClick={onOpenSettings}
                title="Cài đặt"
            >
                <Settings size={24} />
            </div>
        </div>
      </nav>
    </div>
  );
};

export default Sidebar;