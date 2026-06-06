import React, { useState, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { ExcelRow, SmsLogEntry } from '../types';
import { standardizePhoneNumber, toPersianDigits, guessColumnType } from '../services/utils';

interface FileStat {
  name: string;
  totalFound: number;
  uniqueAdded: number;
  phoneCols: string[];
}

interface Props {
  initialData?: ExcelRow[] | null;
  onClearInitialData?: () => void;
}

const SmsTool: React.FC<Props> = ({ initialData, onClearInitialData }) => {
  const [template, setTemplate] = useState('سلام {{نام و نام خانوادگی}} عزیز\nبه جمع ما خوش آمدید.');
  const [processed, setProcessed] = useState<ExcelRow[]>([]);
  const [fileStats, setFileStats] = useState<FileStat[]>([]);
  const [availableColumns, setAvailableColumns] = useState<string[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [logs, setLogs] = useState<SmsLogEntry[]>([]);
  const [activeTab, setActiveTab] = useState<'editor' | 'reports'>('editor');
  const [manualInput, setManualInput] = useState('');
  const [autoUnsubscribe, setAutoUnsubscribe] = useState(true);
  const [isBankOpen, setIsBankOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [selectedReport, setSelectedReport] = useState<SmsLogEntry | null>(null);

  const [apiSettings, setApiSettings] = useState({
    username: '',
    password: '',
    from: '',
    apiId: ''
  });
  const [isSending, setIsSending] = useState(false);
  const [isRefreshingReport, setIsRefreshingReport] = useState(false);
  const [creditInfo, setCreditInfo] = useState<string | null>(null);
  const [sessionLogs, setSessionLogs] = useState<{msg: string, type: 'info' | 'error' | 'success'}[]>([]);

  // Pagination for Report Details
  const [reportPage, setReportPage] = useState(1);
  const [reportSearch, setReportSearch] = useState('');
  const reportPageSize = 50;

  useEffect(() => {
    const savedLogs = localStorage.getItem('sms_logs');
    if (savedLogs) setLogs(JSON.parse(savedLogs));
    const savedContacts = localStorage.getItem('sms_contacts_bank');
    if (savedContacts) setProcessed(JSON.parse(savedContacts));
    const savedSettings = localStorage.getItem('sms_api_settings');
    if (savedSettings) setApiSettings(JSON.parse(savedSettings));
    const savedStats = localStorage.getItem('sms_file_stats');
    if (savedStats) setFileStats(JSON.parse(savedStats));
  }, []);

  useEffect(() => {
    localStorage.setItem('sms_contacts_bank', JSON.stringify(processed));
    localStorage.setItem('sms_file_stats', JSON.stringify(fileStats));
    if (processed.length > 0) {
      const cols = new Set<string>();
      processed.forEach(row => Object.keys(row).forEach(k => {
        if (!k.startsWith('_') && k !== 'شماره تماس' && k !== '_sourceFile') cols.add(k);
      }));
      setAvailableColumns(Array.from(cols));
    } else {
      setAvailableColumns([]);
    }
  }, [processed, fileStats]);

  useEffect(() => {
    localStorage.setItem('sms_logs', JSON.stringify(logs));
  }, [logs]);

  useEffect(() => {
    localStorage.setItem('sms_api_settings', JSON.stringify(apiSettings));
  }, [apiSettings]);

  useEffect(() => {
    if (initialData && initialData.length > 0) {
      addRecordsToBank(initialData, "انتقال از ادغام اکسل");
      if (onClearInitialData) onClearInitialData();
    }
  }, [initialData]);

  const addLog = (msg: string, type: 'info' | 'error' | 'success' = 'info') => {
    setSessionLogs(prev => [{msg, type}, ...prev].slice(0, 50));
  };

  const addRecordsToBank = (newRows: ExcelRow[], sourceName: string) => {
    const currentMap = new Map<string, ExcelRow>();
    processed.forEach(row => {
      const ph = row['شماره تماس'];
      if (ph) currentMap.set(ph, row);
    });

    let foundInFile = 0;
    let addedUnique = 0;
    const phoneColsDetected = new Set<string>();

    newRows.forEach(row => {
      const allCols = Object.keys(row);
      const phoneCols = allCols.filter(k => guessColumnType(k) === 'phone');
      phoneCols.forEach(c => phoneColsDetected.add(c));

      const targetCols = phoneCols.length > 0 ? phoneCols : allCols;
      
      targetCols.forEach(col => {
        const rawVal = row[col]?.v !== undefined ? row[col].v : row[col];
        const ph = standardizePhoneNumber(rawVal);
        if (ph) {
          foundInFile++;
          if (!currentMap.has(ph)) {
            addedUnique++;
            currentMap.set(ph, { ...row, 'شماره تماس': ph, _sourceFile: sourceName });
          }
        }
      });
    });

    const newStat: FileStat = {
      name: sourceName,
      totalFound: foundInFile,
      uniqueAdded: addedUnique,
      phoneCols: Array.from(phoneColsDetected)
    };

    setFileStats(prev => [newStat, ...prev].slice(0, 20));
    setProcessed(Array.from(currentMap.values()));
    addLog(`فایل "${sourceName}": ${toPersianDigits(addedUnique)} مخاطب جدید اضافه شد.`, 'success');
  };

  const checkCredit = async () => {
    if (!apiSettings.username || !apiSettings.password) return;
    setCreditInfo("...");
    try {
      const p = new URLSearchParams({ username: apiSettings.username, password: apiSettings.password });
      const response = await fetch(`/sms-proxy/api/json/CheckCredit?${p.toString()}`);
      const rawText = await response.text();
      try {
        const json = JSON.parse(rawText);
        setCreditInfo(toPersianDigits(json.response || rawText.slice(0,10)));
      } catch { setCreditInfo(toPersianDigits(rawText.substring(0, 10))); }
    } catch (e) { setCreditInfo("خطا"); }
  };

  const handleManualProcess = () => {
    if (!manualInput.trim()) return;
    const rawList = manualInput.split(/[\n\s,،]+/).filter(x => x.trim() !== "");
    const fakeRows = rawList.map(num => ({ 'شماره تماس': num, 'نام و نام خانوادگی': 'ورود دستی' }));
    addRecordsToBank(fakeRows, "ورود دستی");
    setManualInput('');
  };

  const getSmsStats = (text: string) => {
    let finalText = text.trim();
    if (autoUnsubscribe && !text.includes('لغو')) finalText += '\nلغو ۱۱';
    const len = finalText.length;
    const segments = len === 0 ? 0 : (len <= 70 ? 1 : Math.ceil(len / 67));
    return { chars: len, count: segments, final: finalText };
  };

  const stats = useMemo(() => getSmsStats(template), [template, autoUnsubscribe]);

  const filteredData = useMemo(() => {
    if (!searchTerm) return processed;
    const term = searchTerm.toLowerCase();
    return processed.filter(r => Object.values(r).some(v => String(v).toLowerCase().includes(term)));
  }, [processed, searchTerm]);

  const generateFinalSmsText = (row: ExcelRow) => {
    const msg = template.replace(/\{\{([^}]+)\}\}/g, (_, p1) => {
        const val = row[p1.trim()];
        const cleanVal = (val?.v !== undefined ? val.v : val) || '';
        return cleanVal;
    });
    return getSmsStats(msg).final;
  };

  const copyNumbersToClipboard = () => {
    const nums = filteredData.map(r => r['شماره تماس']).join('\n');
    navigator.clipboard.writeText(nums);
    addLog(`${toPersianDigits(filteredData.length)} شماره کپی شد.`, 'info');
    alert('شماره‌ها در حافظه کپی شدند.');
  };

  const exportNumbersAndTexts = () => {
    const data = filteredData.map((r, i) => ({
      'ردیف': i + 1,
      'نام مخاطب': (r['نام و نام خانوادگی']?.v !== undefined ? r['نام و نام خانوادگی'].v : r['نام و نام خانوادگی']) || 'نامشخص',
      'شماره تماس': r['شماره تماس'],
      'متن اختصاصی پیامک': generateFinalSmsText(r)
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Final_List");
    XLSX.writeFile(wb, `Final_Sms_List_${new Date().getTime()}.xlsx`);
    addLog("خروجی نهایی اکسل تولید شد.", 'success');
  };

  const exportReportExcel = (log: SmsLogEntry) => {
    if (!log.details) return;
    const data = log.details.map((d, i) => ({
      'ردیف': i + 1,
      'نام مخاطب': d.name,
      'شماره موبایل': d.number,
      'متن پیامک': d.text,
      'وضعیت تحویل': d.status
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "SMS_Report");
    XLSX.writeFile(wb, `SMS_Report_${log.id_group_send}_${new Date().getTime()}.xlsx`);
  };

  const sendSmsDirectly = async () => {
    if (filteredData.length === 0) return;
    if (!apiSettings.apiId || !apiSettings.username) {
        alert('لطفاً تنظیمات سامانه پیامک (API ID و نام کاربری) را تکمیل کنید.');
        setShowSettings(true);
        return;
    }

    setIsSending(true);
    setShowConfirmModal(false);
    addLog(`در حال ارسال برای ${toPersianDigits(filteredData.length)} مخاطب...`, 'info');
    
    try {
      let rawBody = `username=${encodeURIComponent(apiSettings.username)}` +
                    `&password=${encodeURIComponent(apiSettings.password)}` +
                    `&from=${encodeURIComponent(apiSettings.from)}` +
                    `&api=${apiSettings.apiId.toString()}`;

      const messageDetails: any[] = [];

      filteredData.forEach((r, i) => {
        const finalText = generateFinalSmsText(r);
        rawBody += `&to[${i}]=${encodeURIComponent(r['شماره تماس'])}`;
        rawBody += `&text[${i}]=${encodeURIComponent(finalText)}`;
        
        messageDetails.push({
          number: r['شماره تماس'],
          name: (r['نام و نام خانوادگی']?.v !== undefined ? r['نام و نام خانوادگی'].v : r['نام و نام خانوادگی']) || 'نامشخص',
          text: finalText,
          status: 'در صف ارسال'
        });
      });

      const response = await fetch('/sms-proxy/api/json/sendgrouppost2', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: rawBody
      });

      const responseText = await response.text();
      const match = responseText.match(/\d+/);
      if (match && responseText.length < 25) {
        const groupId = match[0];
        addLog(`ارسال موفق. شناسه: ${groupId}`, 'success');
        const newEntry: SmsLogEntry = {
          id: Math.random().toString(36).substr(2, 9),
          id_group_send: groupId,
          timestamp: new Date().toISOString(),
          recipientCount: filteredData.length,
          smsCount: filteredData.length * stats.count,
          template: template,
          filename: `ارسال گروهی - ${toPersianDigits(groupId)}`,
          details: messageDetails,
          summary: { delivered: 0, failed: 0, pending: filteredData.length }
        };
        
        setLogs(prev => [newEntry, ...prev]);
        exportReportExcel(newEntry);
        alert(`ارسال با موفقیت انجام شد.\nشناسه گروه پیگیری: ${groupId}`);
      } else {
        addLog(`خطای سامانه پیامک: ${responseText.substring(0, 100)}`, 'error');
        alert(`عدم موفقیت در ارسال. پاسخ سامانه:\n${responseText}`);
      }
    } catch (error) {
      addLog("خطا در ارتباط با وب‌سرویس لینوکس", 'error');
      alert('خطا در ارتباط با سرور. لطفاً تنظیمات و پروکسی را بررسی کنید.');
    } finally {
      setIsSending(false);
    }
  };

  const refreshDeliveryReport = async (log: SmsLogEntry) => {
    if (!log.id_group_send || log.id_group_send === "0") return;
    setIsRefreshingReport(true);
    try {
      const p = new URLSearchParams({
        username: apiSettings.username,
        password: apiSettings.password,
        id_group_send: log.id_group_send
      });
      const resp = await fetch(`/sms-proxy/api/json/get_group_report?${p.toString()}`);
      const json = await resp.json();
      
      if (json && Array.isArray(json)) {
        let del = 0, fail = 0, pend = 0;
        const updatedDetails = log.details?.map(d => {
          const remote = json.find((x: any) => standardizePhoneNumber(x.to) === d.number);
          const statusStr = remote ? remote.status_text || remote.status : 'نامشخص';
          if (statusStr.includes('رسیده') || statusStr.includes('delivered') || statusStr === "200") del++;
          else if (statusStr.includes('نرسیده') || statusStr.includes('failed')) fail++;
          else pend++;
          return { ...d, status: statusStr };
        });

        const updatedLog = {
          ...log,
          details: updatedDetails,
          summary: { delivered: del, failed: fail, pending: pend }
        };

        setLogs(prev => prev.map(l => l.id === log.id ? updatedLog : l));
        setSelectedReport(updatedLog);
        addLog(`گزارش تحویل بروزرسانی شد.`, 'success');
      }
    } catch (e) {
      addLog("خطا در دریافت گزارش", 'error');
    } finally {
      setIsRefreshingReport(false);
    }
  };

  const downloadFullArchive = () => {
    if (logs.length === 0) return alert('بایگانی خالی است.');
    const blob = new Blob([JSON.stringify(logs, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SMS_BACKUP_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
  };

  const importFullArchive = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const importedLogs = JSON.parse(event.target?.result as string);
        if (Array.isArray(importedLogs)) {
          setLogs(prev => {
            const existingIds = new Set(prev.map(l => l.id));
            const newOnes = importedLogs.filter(l => !existingIds.has(l.id));
            return [...newOnes, ...prev];
          });
          alert('بازیابی انجام شد.');
        }
      } catch (err) { alert('فایل نامعتبر است.'); }
    };
    reader.readAsText(file);
  };

  const filteredReportDetails = useMemo(() => {
    if (!selectedReport || !selectedReport.details) return [];
    if (!reportSearch) return selectedReport.details;
    const s = reportSearch.toLowerCase();
    return selectedReport.details.filter(d => 
      d.number.includes(s) || (d.name && d.name.toLowerCase().includes(s)) || d.status.toLowerCase().includes(s)
    );
  }, [selectedReport, reportSearch]);

  const paginatedReportDetails = useMemo(() => {
    const start = (reportPage - 1) * reportPageSize;
    return filteredReportDetails.slice(start, start + reportPageSize);
  }, [filteredReportDetails, reportPage]);

  return (
    <div className="flex flex-col h-full w-full text-right relative min-h-[700px]" dir="rtl">
      <div className="flex bg-slate-100 p-2 rounded-2xl shadow-sm mx-auto mb-6 w-full max-w-sm border border-slate-200">
        <button onClick={() => { setActiveTab('editor'); setSelectedReport(null); }} className={`flex-1 py-4 rounded-[1.8rem] font-black text-xs transition-all ${activeTab === 'editor' ? 'bg-blue-600 text-white shadow-lg' : 'text-gray-400'}`}>✏️ عملیات ارسال</button>
        <button onClick={() => setActiveTab('reports')} className={`flex-1 py-4 rounded-[1.8rem] font-black text-xs transition-all ${activeTab === 'reports' ? 'bg-indigo-600 text-white shadow-lg' : 'text-gray-400'}`}>📊 بایگانی و دلیوری</button>
      </div>

      {activeTab === 'editor' ? (
        <div className="space-y-8 animate-in fade-in duration-500">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-white p-8 rounded-[2.5rem] shadow-xl border-b-8 border-blue-500">
                <span className="text-[10px] font-black text-gray-400 uppercase block mb-2">کل مخاطبین یکتا</span>
                <span className="text-4xl font-black text-slate-800">{toPersianDigits(processed.length)}</span>
              </div>
              <div className="bg-white p-8 rounded-[2.5rem] shadow-xl border-b-8 border-indigo-500">
                <span className="text-[10px] font-black text-gray-400 uppercase block mb-2">آماده ارسال</span>
                <span className="text-4xl font-black text-indigo-600">{toPersianDigits(filteredData.length)}</span>
              </div>
              <div className="bg-white p-8 rounded-[2.5rem] shadow-xl border-b-8 border-emerald-500 overflow-hidden">
                <span className="text-[10px] font-black text-gray-400 uppercase block mb-2">اعتبار سامانه</span>
                <div className="flex items-center justify-between">
                  <span className="text-2xl font-black text-emerald-600 truncate max-w-[120px]">{creditInfo || '---'}</span>
                  <button onClick={checkCredit} className="p-2 hover:bg-emerald-50 rounded-full transition-all">🔄</button>
                </div>
              </div>
            </div>
            
            <div className="lg:col-span-4 bg-slate-900 rounded-[2.5rem] p-6 shadow-2xl h-48 overflow-hidden flex flex-col">
              <span className="text-[9px] font-black text-slate-500 mb-3 uppercase tracking-widest">گزارش لحظه‌ای سیستم</span>
              <div className="flex-grow overflow-y-auto custom-scrollbar space-y-2">
                {sessionLogs.map((log, i) => (
                  <div key={i} className={`text-[9px] font-bold p-2.5 rounded-xl ${log.type === 'error' ? 'bg-red-500/10 text-red-400' : log.type === 'success' ? 'bg-green-500/10 text-green-400' : 'bg-blue-500/10 text-blue-400'}`}>
                    {log.msg}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-4 space-y-6">
              <div className="bg-white p-8 rounded-[3rem] shadow-xl border border-slate-50">
                <h3 className="text-lg font-black text-slate-800 mb-6 flex items-center gap-2">📥 ورودی هوشمند</h3>
                <div className="space-y-4">
                  <div className="relative group">
                    <input type="file" multiple accept=".xlsx" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" onChange={async (e) => {
                       const files = Array.from(e.target.files || []) as File[];
                       for (const file of files) {
                         const dataBuf = await file.arrayBuffer();
                         const workbook = XLSX.read(dataBuf, { type: 'array' });
                         const json = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { defval: "" }) as ExcelRow[];
                         addRecordsToBank(json, file.name);
                       }
                       e.target.value = "";
                    }} />
                    <div className="w-full p-8 bg-blue-50/40 rounded-[2rem] border-2 border-dashed border-blue-200 group-hover:bg-blue-50 transition-all flex flex-col items-center gap-3">
                      <span className="text-4xl">📁</span>
                      <span className="font-black text-blue-600 text-xs">انتخاب فایل اکسل</span>
                    </div>
                  </div>
                  <textarea className="w-full p-5 bg-slate-50 border-none rounded-[1.5rem] font-mono text-[10px] h-28 outline-none focus:ring-2 focus:ring-blue-100" placeholder="شماره‌های 09... (جدا شده با اینتر)" value={manualInput} onChange={e => setManualInput(e.target.value)} />
                  <button onClick={handleManualProcess} className="w-full bg-slate-800 text-white py-4 rounded-2xl font-black text-xs hover:bg-slate-900 transition-all">ثبت شماره‌های دستی</button>
                </div>
              </div>

              <div className="bg-white p-8 rounded-[3rem] shadow-xl border border-slate-50">
                 <h3 className="text-sm font-black text-slate-800 mb-6">📊 گزارش فایل‌ها</h3>
                 <div className="space-y-4 max-h-60 overflow-y-auto custom-scrollbar">
                   {fileStats.length === 0 ? (
                     <p className="text-[10px] text-slate-400 italic text-center py-4">فایلی وارد نشده.</p>
                   ) : (
                     fileStats.map((st, i) => (
                       <div key={i} className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                          <div className="flex justify-between items-center mb-2">
                             <span className="text-[10px] font-black text-slate-600 truncate max-w-[150px]">{st.name}</span>
                          </div>
                          <div className="flex justify-between items-center">
                             <span className="text-[9px] text-slate-400 font-bold">کل: {toPersianDigits(st.totalFound)}</span>
                             <span className="text-[9px] text-emerald-500 font-black">جدید: {toPersianDigits(st.uniqueAdded)}</span>
                          </div>
                       </div>
                     ))
                   )}
                 </div>
              </div>
            </div>

            <div className="lg:col-span-8 space-y-6">
              <div className="bg-white p-10 rounded-[3.5rem] shadow-xl border border-slate-50">
                <div className="flex justify-between items-center mb-8">
                  <h3 className="text-2xl font-black text-slate-800 tracking-tighter">طراحی متن هوشمند</h3>
                  <select onChange={(e) => setTemplate(prev => prev + ` {{${e.target.value}}}`)} value="" className="bg-indigo-50 text-indigo-700 px-5 py-2.5 rounded-2xl font-black text-[10px] outline-none border border-indigo-100">
                      <option value="" disabled>➕ متغیر هوشمند</option>
                      {availableColumns.map((c, idx) => <option key={`${c}-${idx}`} value={c}>{c}</option>)}
                  </select>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-5 gap-10">
                  <div className="xl:col-span-3 space-y-5">
                    <textarea className="w-full p-8 bg-slate-50 border-none rounded-[2.5rem] text-sm font-medium leading-relaxed outline-none focus:ring-4 focus:ring-indigo-50" rows={7} value={template} onChange={e => setTemplate(e.target.value)} />
                    <div className="flex justify-between items-center px-4">
                      <div className="flex gap-6">
                        <span className={`text-[10px] font-black ${stats.chars > 70 ? 'text-amber-600' : 'text-indigo-600'}`}>کاراکتر: {toPersianDigits(stats.chars)}</span>
                        <span className="text-[10px] font-black text-blue-600">بخش: {toPersianDigits(stats.count)}</span>
                      </div>
                      <label className="flex items-center gap-3 cursor-pointer bg-slate-100 px-4 py-2 rounded-2xl">
                        <span className="text-[10px] font-black text-slate-500">افزودن "لغو ۱۱"</span>
                        <input type="checkbox" checked={autoUnsubscribe} onChange={e => setAutoUnsubscribe(e.target.checked)} className="w-4 h-4 accent-indigo-600" />
                      </label>
                    </div>
                  </div>
                  <div className="xl:col-span-2 flex flex-col justify-end gap-5">
                    <button onClick={copyNumbersToClipboard} className="bg-slate-100 text-slate-600 py-4 rounded-2xl font-black text-[10px] hover:bg-slate-200 transition-all">📋 کپی شماره‌ها</button>
                    <button onClick={exportNumbersAndTexts} className="bg-indigo-50 text-indigo-600 py-4 rounded-2xl font-black text-[10px] border border-indigo-100 hover:bg-indigo-100 transition-all">📥 خروجی اکسل</button>
                    <button 
                      onClick={() => {
                        if (filteredData.length === 0) return alert('لیست خالی است.');
                        setShowConfirmModal(true);
                      }} 
                      className="w-full bg-blue-600 text-white py-8 rounded-[2.5rem] font-black text-base shadow-2xl hover:bg-blue-700 active:scale-95"
                    >
                      🚀 تایید و ارسال نهایی
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-[3rem] shadow-xl border border-slate-50 overflow-hidden">
                <button onClick={() => setIsBankOpen(!isBankOpen)} className="w-full p-8 flex justify-between items-center hover:bg-slate-50 transition-all">
                  <div className="flex items-center gap-4">
                    <h3 className="text-xl font-black text-slate-800">📱 مدیریت شماره‌ها</h3>
                  </div>
                  <span className={`text-slate-400 transition-all ${isBankOpen ? 'rotate-180' : ''}`}>▼</span>
                </button>
                {isBankOpen && (
                  <div className="p-10 border-t border-slate-50 animate-in slide-in-from-top duration-300">
                    <input type="text" placeholder="جستجو..." className="w-full sm:w-80 mb-8 px-6 py-4 bg-slate-50 rounded-2xl text-xs font-bold outline-none" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />
                    <div className="overflow-auto max-h-[400px] custom-scrollbar">
                        <table className="w-full text-right">
                          <thead className="bg-white sticky top-0"><tr className="text-slate-400 font-black text-[10px]"><th className="pb-4">ردیف</th><th className="pb-4">شماره</th><th className="pb-4">نام</th></tr></thead>
                          <tbody>
                            {filteredData.slice(0, 100).map((r, i) => (
                              <tr key={i} className="hover:bg-slate-50 transition-all">
                                <td className="p-4 text-slate-300 font-black text-[10px]">{toPersianDigits(i + 1)}</td>
                                <td className="p-4 font-mono font-black text-blue-700 text-xs">{r['شماره تماس']}</td>
                                <td className="p-4 text-xs font-bold text-slate-600">{(r['نام و نام خانوادگی']?.v !== undefined ? r['نام و نام خانوادگی'].v : r['نام و نام خانوادگی']) || '---'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="animate-in fade-in duration-500">
          {!selectedReport ? (
            <div className="bg-white p-12 md:p-16 rounded-[4rem] shadow-2xl">
              <div className="flex justify-between items-center mb-12">
                 <h2 className="text-3xl font-black text-slate-900">آرشیو ارسال‌ها</h2>
                 <div className="flex gap-3">
                   <button onClick={downloadFullArchive} className="bg-slate-800 text-white px-6 py-3 rounded-2xl font-black text-[10px]">💾 بکاپ کامل</button>
                   <label className="bg-white border-2 border-slate-100 text-slate-500 px-6 py-3 rounded-2xl font-black text-[10px] cursor-pointer">
                     📂 بازیابی
                     <input type="file" accept=".json" className="hidden" onChange={importFullArchive} />
                   </label>
                 </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                {logs.map(log => (
                  <div key={log.id} onClick={() => { setSelectedReport(log); setReportPage(1); }} className="p-8 bg-slate-50 rounded-[2.5rem] border border-slate-100 hover:shadow-xl cursor-pointer transition-all">
                    <div className="text-[10px] font-black text-indigo-500 mb-2">{toPersianDigits(new Date(log.timestamp).toLocaleString('fa-IR'))}</div>
                    <div className="text-base font-black text-slate-800 mb-6 line-clamp-1">{log.filename}</div>
                    <div className="flex gap-3">
                       <span className="bg-white p-3 rounded-2xl flex-1 text-center text-blue-600 font-black">{toPersianDigits(log.recipientCount)} گیرنده</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-8">
               <div className="bg-white p-10 rounded-[3.5rem] shadow-2xl">
                  <div className="flex justify-between items-center mb-10">
                     <button onClick={() => setSelectedReport(null)} className="w-12 h-12 bg-slate-100 rounded-2xl flex items-center justify-center">➡️</button>
                     <div className="flex gap-3">
                        <button onClick={() => refreshDeliveryReport(selectedReport)} disabled={isRefreshingReport} className="bg-blue-600 text-white px-6 py-3 rounded-xl font-black text-[10px]">{isRefreshingReport ? '...' : '🔄 بروزرسانی دلیوری'}</button>
                        <button onClick={() => exportReportExcel(selectedReport)} className="bg-emerald-50 text-emerald-700 px-6 py-3 rounded-xl font-black text-[10px]">📥 دانلود اکسل گزارش</button>
                     </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-10 text-center">
                     <div className="bg-slate-50 p-6 rounded-[2rem]">کل: {toPersianDigits(selectedReport.recipientCount)}</div>
                     <div className="bg-emerald-50 p-6 rounded-[2rem] text-emerald-600">رسیده: {toPersianDigits(selectedReport.summary?.delivered || 0)}</div>
                     <div className="bg-red-50 p-6 rounded-[2rem] text-red-600">خطا: {toPersianDigits(selectedReport.summary?.failed || 0)}</div>
                     <div className="bg-blue-50 p-6 rounded-[2rem] text-blue-600">درصد: {toPersianDigits(Math.round(((selectedReport.summary?.delivered || 0) / (selectedReport.recipientCount || 1)) * 100))}%</div>
                  </div>
                  <div className="overflow-auto rounded-[2rem] border border-slate-100">
                     <table className="w-full text-right">
                        <thead className="bg-slate-50"><tr className="text-[9px] font-black"><th className="p-4">ردیف</th><th className="p-4">موبایل</th><th className="p-4">وضعیت</th></tr></thead>
                        <tbody>
                           {paginatedReportDetails.map((d, i) => (
                              <tr key={i} className="border-b last:border-0">
                                 <td className="p-4 text-[9px] font-black text-slate-300">{toPersianDigits(i + 1)}</td>
                                 <td className="p-4 font-mono text-xs font-black text-blue-600">{d.number}</td>
                                 <td className="p-4">
                                    <span className={`px-3 py-1 rounded-lg text-[8px] font-black ${d.status.includes('رسیده') ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>{d.status}</span>
                                 </td>
                              </tr>
                           ))}
                        </tbody>
                     </table>
                  </div>
               </div>
            </div>
          )}
        </div>
      )}

      {showConfirmModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md z-[100] flex items-center justify-center p-6">
          <div className="bg-white w-full max-w-lg rounded-[3.5rem] p-12 shadow-2xl animate-in zoom-in-95 text-right">
            <h3 className="text-3xl font-black text-slate-900 mb-8">🚀 تایید نهایی ارسال</h3>
            <div className="bg-blue-50/50 p-8 rounded-[2.5rem] border border-blue-100 grid grid-cols-2 gap-6 mb-12">
                <div className="text-center">
                  <span className="text-[10px] font-bold text-blue-400 block mb-2">گیرندگان</span>
                  <span className="text-4xl font-black text-blue-700">{toPersianDigits(filteredData.length)}</span>
                </div>
                <div className="text-center">
                  <span className="text-[10px] font-bold text-blue-400 block mb-2">کل پارت‌ها</span>
                  <span className="text-4xl font-black text-blue-700">{toPersianDigits(filteredData.length * stats.count)}</span>
                </div>
            </div>
            <div className="flex gap-4">
               <button onClick={sendSmsDirectly} disabled={isSending} className="flex-1 bg-blue-600 text-white py-5 rounded-3xl font-black shadow-2xl">
                 {isSending ? 'در حال ارسال...' : 'تایید و ارسال نهایی'}
               </button>
               <button onClick={() => setShowConfirmModal(false)} className="flex-1 bg-slate-100 text-slate-500 py-5 rounded-3xl font-black">انصراف</button>
            </div>
          </div>
        </div>
      )}

      <div className="fixed bottom-10 right-10 z-[80]">
        <button onClick={() => setShowSettings(!showSettings)} className="bg-slate-900 text-white w-16 h-16 rounded-full shadow-2xl flex items-center justify-center border-4 border-slate-800">
          <span className="text-xl">{showSettings ? '✕' : '⚙️'}</span>
        </button>
        {showSettings && (
          <div className="absolute bottom-20 right-0 w-80 bg-slate-900 text-white p-8 rounded-[2.5rem] shadow-2xl animate-in slide-in-from-bottom-4">
            <h3 className="text-sm font-black mb-6 flex items-center gap-3">🌐 تنظیمات وب‌سرویس</h3>
            <div className="space-y-4">
              <input type="text" placeholder="نام کاربری" className="w-full bg-slate-800 rounded-xl p-3 text-[11px] font-bold outline-none" value={apiSettings.username || ''} onChange={e => setApiSettings({...apiSettings, username: e.target.value})} />
              <input type="password" placeholder="کلمه عبور" className="w-full bg-slate-800 rounded-xl p-3 text-[11px] font-bold outline-none" value={apiSettings.password || ''} onChange={e => setApiSettings({...apiSettings, password: e.target.value})} />
              <input type="text" placeholder="شماره فرستنده" className="w-full bg-slate-800 rounded-xl p-3 text-[11px] font-bold outline-none" value={apiSettings.from || ''} onChange={e => setApiSettings({...apiSettings, from: e.target.value})} />
              <input type="text" placeholder="API ID (عددی)" className="w-full bg-slate-800 rounded-xl p-3 text-[11px] font-bold outline-none" value={apiSettings.apiId || ''} onChange={e => setApiSettings({...apiSettings, apiId: e.target.value})} />
              <button onClick={checkCredit} className="w-full bg-blue-600/20 py-3 rounded-xl text-[10px] font-black text-blue-400">استعلام اعتبار</button>
              <button onClick={() => setShowSettings(false)} className="w-full bg-slate-800 py-2 rounded-xl text-[9px] font-black text-slate-500">ذخیره و بستن</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default SmsTool;