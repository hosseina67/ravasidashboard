
import React, { useState, Component, ErrorInfo, ReactNode } from 'react';
import CertificateTool from './components/CertificateTool';
import ExcelMerger from './components/ExcelMerger';
import SmsTool from './components/SmsTool';
import ExamTool from './components/ExamTool';
import { ToolType, ExcelRow } from './types';

class ErrorBoundary extends Component<{children: ReactNode}, {hasError: boolean, error: Error | null}> {
  constructor(props: any) { super(props); this.state = { hasError: false, error: null }; }
  static getDerivedStateFromError(error: Error) { return { hasError: true, error }; }
  componentDidCatch(error: Error, errorInfo: ErrorInfo) { console.error(error, errorInfo); }
  render() { 
    if (this.state.hasError) return <div className="p-10 font-mono text-xs text-red-500 bg-red-50 h-screen w-full flex-col flex overflow-auto"><h1>ERROR</h1><pre>{this.state.error?.stack}</pre><button onClick={() => this.setState({hasError: false, error: null})} className="mt-4 p-2 bg-black text-white w-fit">Dismiss</button></div>; 
    return this.props.children; 
  }
}

const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ToolType>('exam');
  const [prefilledSmsData, setPrefilledSmsData] = useState<ExcelRow[] | null>(null);

  const handleTransferToSms = (data: ExcelRow[]) => {
    setPrefilledSmsData(data);
    setActiveTab('sms');
  };

  return (
    <div className="min-h-screen bg-white text-slate-800 font-sans selection:bg-blue-100 selection:text-blue-900 flex flex-col">
      {/* Top Header / Navigation Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-full px-4 sm:px-6 lg:px-8 h-16 flex items-center flex-wrap justify-between gap-4">
          <div className="flex items-center">
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">داشبورد ابزارهای کاربردی</h1>
          </div>
          
          <nav className="flex space-x-1 space-x-reverse bg-slate-100 p-1 rounded-xl">
            {[
              { id: 'certificate', label: '📜 صدور گواهینامه' },
              { id: 'merger', label: '🔗 ادغام اکسل' },
              { id: 'sms', label: '💬 پنل پیامک' },
              { id: 'exam', label: '📝 آزمون تستی' }
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as ToolType)}
                className={`py-1.5 px-3 sm:px-4 rounded-lg font-bold text-xs sm:text-sm transition-all duration-200 ${
                  activeTab === tab.id 
                  ? 'bg-white text-slate-900 shadow-sm' 
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 w-full relative">
        <ErrorBoundary>
        <div className={activeTab === 'certificate' ? 'block animate-in fade-in h-full' : 'hidden'}>
           <CertificateTool />
        </div>
        
        <div className={activeTab === 'merger' ? 'block animate-in fade-in h-full' : 'hidden'}>
          <ExcelMerger onTransferToSms={handleTransferToSms} />
        </div>
        
        <div className={activeTab === 'sms' ? 'block animate-in fade-in h-full' : 'hidden'}>
           <SmsTool 
            initialData={prefilledSmsData} 
            onClearInitialData={() => setPrefilledSmsData(null)} 
          />
        </div>

        <div className={activeTab === 'exam' ? 'block animate-in fade-in h-full' : 'hidden'}>
           <ExamTool />
        </div>
        </ErrorBoundary>
      </main>
    </div>
  );
};

export default App;
