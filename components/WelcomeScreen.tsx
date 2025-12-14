import React from 'react';
import { MessageSquareDashed } from 'lucide-react';

const WelcomeScreen: React.FC = () => {
  return (
    <div className="flex-1 bg-[#111827] flex flex-col items-center justify-center h-full relative overflow-hidden text-center p-6 select-none">
        <div className="w-24 h-24 bg-gray-800/50 rounded-full flex items-center justify-center mb-6 text-gray-600">
            <MessageSquareDashed size={48} />
        </div>
        <h2 className="text-2xl font-bold text-gray-200 mb-2">Chào mừng đến với MakeVideo AI</h2>
        <p className="text-gray-500 max-w-md">
            Chọn một dự án từ danh sách bên trái hoặc tạo dự án mới để bắt đầu sáng tạo video với AI.
        </p>
    </div>
  );
};

export default WelcomeScreen;