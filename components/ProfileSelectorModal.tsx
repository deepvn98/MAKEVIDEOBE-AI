
import React from 'react';
import { UserProfile } from '../types';
import { X, User, CheckCircle, Plus, Lock } from 'lucide-react';

interface ProfileSelectorModalProps {
  profiles: UserProfile[];
  onSelect: (profileId: string) => void;
  onClose: () => void;
  onOpenSettings: () => void;
  usedProfileIds: string[];
  currentProfileId?: string;
}

const ProfileSelectorModal: React.FC<ProfileSelectorModalProps> = ({ profiles, onSelect, onClose, onOpenSettings, usedProfileIds, currentProfileId }) => {
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
        <div className="bg-[#1e293b] border border-gray-700 rounded-xl shadow-2xl p-6 w-full max-w-md relative animate-in zoom-in-95">
            <button onClick={onClose} className="absolute top-4 right-4 text-gray-500 hover:text-white">
                <X size={20} />
            </button>

            <h3 className="text-lg font-bold text-white mb-2">Chọn Profile để Tạo Video</h3>
            <p className="text-sm text-gray-400 mb-6">
                Chọn tài khoản Google Labs để sử dụng. Những tài khoản đang được dùng bởi dự án khác sẽ bị khóa.
            </p>

            <div className="space-y-2 max-h-[300px] overflow-y-auto custom-scrollbar mb-4">
                {profiles.map(profile => {
                    const isUsedByOther = usedProfileIds.includes(profile.id) && profile.id !== currentProfileId;
                    const isCurrent = profile.id === currentProfileId;
                    
                    return (
                        <div 
                            key={profile.id}
                            onClick={() => !isUsedByOther && onSelect(profile.id)}
                            className={`flex items-center gap-4 p-3 rounded-lg border transition-all group relative ${
                                isUsedByOther 
                                ? 'bg-gray-800/50 border-gray-700 opacity-60 cursor-not-allowed' 
                                : isCurrent
                                    ? 'bg-[#1e3a8a]/20 border-[#0068ff] cursor-default'
                                    : 'bg-[#0f172a] border-gray-700 hover:border-[#0068ff] hover:bg-[#1e3a8a]/10 cursor-pointer'
                            }`}
                        >
                            <div className="w-10 h-10 rounded-full bg-gray-800 overflow-hidden relative">
                                <img src={profile.avatar} alt="avatar" className={`w-full h-full object-cover ${isUsedByOther ? 'grayscale' : ''}`}/>
                                {isUsedByOther && (
                                    <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                                        <Lock size={14} className="text-gray-300"/>
                                    </div>
                                )}
                            </div>
                            <div className="flex-1">
                                <h4 className={`font-medium text-sm ${isUsedByOther ? 'text-gray-500' : 'text-gray-200 group-hover:text-blue-200'}`}>
                                    {profile.name}
                                </h4>
                                <div className="flex items-center gap-2">
                                    <p className="text-xs text-gray-500 truncate w-32">ID: {profile.id}</p>
                                    {isUsedByOther && (
                                        <span className="text-[10px] bg-red-900/50 text-red-400 px-1.5 py-0.5 rounded border border-red-800/50">Đang dùng</span>
                                    )}
                                </div>
                            </div>
                            {isCurrent && <CheckCircle size={18} className="text-[#0068ff]" />}
                            {!isUsedByOther && !isCurrent && <CheckCircle size={18} className="text-[#0068ff] opacity-0 group-hover:opacity-100 transition-opacity" />}
                        </div>
                    );
                })}
                
                {profiles.length === 0 && (
                    <div className="text-center py-6 border border-dashed border-gray-700 rounded-lg">
                        <p className="text-gray-500 text-sm mb-2">Chưa có Profile nào được lưu.</p>
                    </div>
                )}
            </div>

            <button 
                onClick={() => { onClose(); onOpenSettings(); }}
                className="w-full py-2 bg-gray-700 hover:bg-gray-600 text-white rounded-lg text-sm font-medium flex items-center justify-center gap-2 transition-colors"
            >
                <Plus size={16} /> Thêm Profile Mới trong Cài đặt
            </button>
        </div>
    </div>
  );
};

export default ProfileSelectorModal;
