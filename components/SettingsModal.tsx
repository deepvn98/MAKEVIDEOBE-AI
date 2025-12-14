
import React, { useState, useEffect } from 'react';
import { X, Key, Trash2, CheckCircle2, AlertTriangle, Cookie, Plus, Users, Shield, Copy, HelpCircle, ExternalLink, Lock } from 'lucide-react';
import { checkApiKey, setManualApiKey, getManualApiKey, getUserProfiles, addUserProfile, removeUserProfile } from '../services/geminiService';
import { UserProfile } from '../types';

interface SettingsModalProps {
  onClose: () => void;
  usedProfileIds?: string[];
  onProfileAdded?: (id: string) => void;
}

const SettingsModal: React.FC<SettingsModalProps> = ({ onClose, usedProfileIds = [], onProfileAdded }) => {
  // --- Gemini API Key State ---
  const [hasKey, setHasKey] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const [maskedKey, setMaskedKey] = useState<string>('');

  // --- Profiles State ---
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileCookie, setNewProfileCookie] = useState('');
  const [isAddingProfile, setIsAddingProfile] = useState(false);

  useEffect(() => {
    // 1. Check Gemini API Key
    const manualKey = getManualApiKey();
    if (manualKey) {
        setHasKey(true);
        const lastChars = manualKey.length > 6 ? manualKey.slice(-6) : manualKey;
        setMaskedKey(`...${lastChars}`);
    }

    // 2. Load Profiles
    setProfiles(getUserProfiles());
  }, []);

  // --- API Key Handlers ---
  const handleAddKey = () => {
    if (inputValue.trim()) {
        const key = inputValue.trim();
        setManualApiKey(key);
        setHasKey(true);
        setMaskedKey(`...${key.slice(-6)}`);
        setInputValue('');
    }
  };

  const handleDeleteKey = () => {
    setManualApiKey(null);
    setHasKey(false);
    setMaskedKey('');
    setInputValue('');
  };

  // --- Profile Handlers ---
  const handleAddProfile = () => {
      if (newProfileCookie.trim()) {
          const name = newProfileName.trim() || `Profile ${profiles.length + 1}`;
          const newProfile = addUserProfile(name, newProfileCookie.trim());
          setProfiles(prev => [...prev, newProfile]);
          
          // Trigger parent callback (to auto-assign)
          if (onProfileAdded) {
              onProfileAdded(newProfile.id);
          }

          // Reset form
          setNewProfileName('');
          setNewProfileCookie('');
          setIsAddingProfile(false);
      }
  };

  const handleDeleteProfile = (id: string) => {
      removeUserProfile(id);
      setProfiles(prev => prev.filter(p => p.id !== id));
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-[2px] animate-in fade-in duration-200">
      <div className="w-full max-w-[700px] bg-[#0f172a] border border-gray-800 rounded-xl shadow-2xl p-6 relative animate-in zoom-in-95 duration-200 flex flex-col gap-6 max-h-[90vh] overflow-y-auto custom-scrollbar">
        
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gray-800 pb-4">
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <SettingsIcon /> Cài đặt & Kết nối
            </h2>
            <button onClick={onClose} className="text-gray-400 hover:text-white transition-colors">
                <X size={20} />
            </button>
        </div>

        {/* SECTION 1: Chrome Profiles (Labs Cookies) */}
        <div className="space-y-4">
            <div className="flex justify-between items-end">
                <div className="flex items-center gap-2 text-purple-400">
                    <Users size={20} />
                    <h3 className="font-semibold text-gray-200 text-lg">Chrome Profiles (Cookies)</h3>
                </div>
                {!isAddingProfile && (
                    <button 
                        onClick={() => setIsAddingProfile(true)}
                        className="px-3 py-1.5 bg-[#0068ff] hover:bg-blue-600 text-white text-sm rounded-lg flex items-center gap-1 transition-colors"
                    >
                        <Plus size={16} /> Thêm Profile
                    </button>
                )}
            </div>
            
            <div className="bg-yellow-900/20 border border-yellow-700/50 p-3 rounded text-xs text-yellow-200 leading-relaxed">
                <p className="font-bold mb-1"><AlertTriangle size={12} className="inline mr-1"/> Quan trọng:</p>
                Để sử dụng Labs, bạn cần đăng nhập Chrome, lấy Cookie và lưu vào đây. Mỗi Profile đại diện cho một tài khoản Google.<br/>
                Khi tạo video, nếu Dự án chưa chọn Profile, bạn sẽ được hỏi chọn Profile nào để dùng.
            </div>

            {/* List of Profiles */}
            <div className="grid grid-cols-1 gap-3 max-h-[300px] overflow-y-auto custom-scrollbar pr-1">
                {profiles.map(profile => {
                    const isUsed = usedProfileIds.includes(profile.id);
                    return (
                        <div key={profile.id} className={`bg-[#1e293b] p-3 rounded-lg border flex justify-between items-center transition-colors ${
                            isUsed ? 'border-red-900/30 bg-red-900/10' : 'border-gray-700 group hover:border-gray-500'
                        }`}>
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-full bg-gray-700 overflow-hidden flex-shrink-0 relative">
                                    <img src={profile.avatar} alt="avatar" className={`w-full h-full ${isUsed ? 'grayscale opacity-70' : ''}`} />
                                    {isUsed && (
                                        <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                                            <Lock size={12} className="text-white"/>
                                        </div>
                                    )}
                                </div>
                                <div>
                                    <h4 className={`font-medium text-sm ${isUsed ? 'text-gray-400' : 'text-gray-200'}`}>{profile.name}</h4>
                                    <div className="flex items-center gap-2 text-xs text-gray-500">
                                        <Cookie size={10} />
                                        <span className="truncate max-w-[200px] opacity-70">
                                            {profile.cookie.substring(0, 20)}...
                                        </span>
                                    </div>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                {isUsed ? (
                                    <span className="text-[10px] bg-red-900/50 text-red-400 px-2 py-1 rounded border border-red-800/50 flex items-center gap-1">
                                        Đang dùng <Lock size={10}/>
                                    </span>
                                ) : (
                                    <span className="text-xs bg-green-900/30 text-green-400 px-2 py-1 rounded border border-green-900/50">Sẵn sàng</span>
                                )}
                                
                                <button 
                                    onClick={() => handleDeleteProfile(profile.id)}
                                    disabled={isUsed}
                                    className={`p-2 rounded transition-colors ${
                                        isUsed 
                                        ? 'text-gray-600 cursor-not-allowed' 
                                        : 'text-gray-500 hover:text-red-400 hover:bg-white/5'
                                    }`}
                                    title={isUsed ? "Không thể xóa Profile đang được sử dụng" : "Xóa Profile"}
                                >
                                    <Trash2 size={16} />
                                </button>
                            </div>
                        </div>
                    );
                })}

                {profiles.length === 0 && !isAddingProfile && (
                    <div className="text-center py-8 text-gray-500 border border-dashed border-gray-700 rounded-lg">
                        Chưa có Profile nào. Hãy thêm một tài khoản để bắt đầu.
                    </div>
                )}
            </div>

            {/* Add Profile Form */}
            {isAddingProfile && (
                <div className="bg-[#1e293b] border border-[#0068ff] rounded-lg p-4 animate-in fade-in slide-in-from-top-2">
                    <h4 className="text-sm font-semibold text-gray-200 mb-3 flex items-center gap-2">
                        <Plus size={16} className="text-[#0068ff]"/> Thêm Profile Mới
                    </h4>
                    
                    {/* Hướng dẫn lấy Cookie */}
                    <div className="bg-blue-900/20 border border-blue-700/30 p-3 rounded mb-4">
                        <h5 className="text-xs font-bold text-blue-300 mb-2 flex items-center gap-1">
                            <HelpCircle size={12}/> Hướng dẫn lấy Cookie:
                        </h5>
                        <ol className="list-decimal pl-4 space-y-1 text-[11px] text-gray-300 leading-relaxed">
                            <li>
                                Truy cập <a href="https://labs.google/fx/api/auth/session" target="_blank" rel="noreferrer" className="text-blue-400 hover:underline inline-flex items-center">labs.google/fx/api/auth/session <ExternalLink size={10} className="ml-0.5"/></a>
                            </li>
                            <li>Nhấn <b>F12</b> (hoặc chuột phải {'>'} Kiểm tra) {'>'} Chọn tab <b>Network</b>.</li>
                            <li>Tải lại trang (F5). Tìm request tên là <code>session</code>.</li>
                            <li>Kéo xuống phần <b>Request Headers</b> {'>'} Copy toàn bộ giá trị dòng <b>Cookie</b>.</li>
                        </ol>
                    </div>

                    <div className="space-y-3">
                        <div>
                            <label className="text-xs text-gray-400 mb-1 block">Tên hiển thị (Ví dụ: Tài khoản chính)</label>
                            <input 
                                type="text"
                                value={newProfileName}
                                onChange={(e) => setNewProfileName(e.target.value)}
                                placeholder="Nhập tên gợi nhớ..."
                                className="w-full bg-[#0f172a] border border-gray-700 rounded p-2 text-sm text-white focus:border-[#0068ff] focus:outline-none"
                            />
                        </div>
                        <div>
                            <label className="text-xs text-gray-400 mb-1 block">Cookie String (Dán toàn bộ vào đây)</label>
                            <textarea 
                                value={newProfileCookie}
                                onChange={(e) => setNewProfileCookie(e.target.value)}
                                placeholder="SID=...; __Secure-1PSID=..."
                                className="w-full bg-[#0f172a] border border-gray-700 rounded p-2 text-sm text-gray-300 focus:border-[#0068ff] focus:outline-none h-20 resize-none font-mono text-xs"
                            />
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button 
                                onClick={() => setIsAddingProfile(false)}
                                className="px-3 py-1.5 text-gray-400 hover:text-white text-sm"
                            >
                                Hủy
                            </button>
                            <button 
                                onClick={handleAddProfile}
                                disabled={!newProfileCookie.trim()}
                                className="px-4 py-1.5 bg-[#0068ff] hover:bg-blue-600 text-white text-sm rounded font-medium disabled:opacity-50"
                            >
                                Lưu & Chọn
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>

        <div className="h-px bg-gray-800 w-full" />

        {/* SECTION 2: Gemini API Key */}
        <div className="space-y-3">
            <div className="flex items-center gap-2 text-emerald-500 mb-1">
                <Key size={18} />
                <h3 className="font-semibold text-gray-200">Gemini API Key</h3>
            </div>
            <p className="text-gray-400 text-xs leading-relaxed">
                Dùng để phân tích ảnh, tạo kịch bản và prompt.
            </p>

            {hasKey ? (
                <div className="flex items-center justify-between p-3 rounded-lg border border-gray-800 bg-[#020617]">
                    <div className="flex items-center gap-3">
                        <div className="w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_8px] shadow-emerald-500/50"></div>
                        <span className="text-gray-300 font-mono text-sm">{maskedKey}</span>
                        <span className="text-gray-500 text-xs ml-2 italic">(Đã lưu)</span>
                    </div>
                    <button onClick={handleDeleteKey} className="text-gray-500 hover:text-red-400 p-2 rounded hover:bg-white/5 transition-colors">
                        <Trash2 size={16} />
                    </button>
                </div>
            ) : (
                 <div className="flex gap-2">
                    <div className="relative flex-1">
                        <input 
                            type="text" 
                            value={inputValue}
                            onChange={(e) => setInputValue(e.target.value)}
                            placeholder="Paste Gemini API Key (Alza...)"
                            className="w-full bg-[#1e293b] text-gray-200 text-sm rounded-lg px-3 py-2.5 focus:outline-none focus:ring-1 focus:ring-emerald-500 border border-gray-700"
                        />
                        {inputValue && (
                             <button onClick={() => setInputValue('')} className="absolute right-2 top-2.5 text-gray-500 hover:text-gray-300"><X size={14} /></button>
                        )}
                    </div>
                    <button 
                        onClick={handleAddKey}
                        disabled={!inputValue.trim()}
                        className="bg-[#10b981] hover:bg-emerald-600 text-white font-medium px-4 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed text-sm"
                    >
                        Thêm
                    </button>
                </div>
            )}
        </div>

      </div>
    </div>
  );
};

const SettingsIcon = () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.1a2 2 0 0 1-1-1.72v-.51a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"></path>
        <circle cx="12" cy="12" r="3"></circle>
    </svg>
)

export default SettingsModal;
