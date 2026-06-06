
import React, { useMemo, useState, useEffect } from 'react';
import { toPersianDigits } from '../services/utils';
import { IRAN_PROVINCES } from '../services/mergerService';
import { ExcelRow } from '../types';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { getAccessToken, googleSignIn } from '../services/auth';

import * as XLSX from 'xlsx';

interface Props {
  mergedResult: { data: any[], totalRaw: number };
  files: any[];
  onBack: () => void;
  onExport: (data: any[], filename: string, exportOptions?: { splitFirstLastName: boolean }) => void;
  onTransferToSms: (data: ExcelRow[]) => void;
  onAddMoreFiles: () => void;
  onOpenReviewWorkspace?: () => void;
}

const MergerDashboard: React.FC<Props> = ({ mergedResult, files, onBack, onExport, onTransferToSms, onAddMoreFiles, onOpenReviewWorkspace }) => {
  const [selectedFileFilters, setSelectedFileFilters] = useState<string[]>(files.map(f => f.id));
  const [selectedProvinces, setSelectedProvinces] = useState<string[]>(IRAN_PROVINCES);
  const [identityFilter, setIdentityFilter] = useState<'all' | 'has_nc' | 'no_nc' | 'has_phone' | 'suspicious'>('all');
  const [searchGlobal, setSearchGlobal] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  
  const [selectedDownloadProvinces, setSelectedDownloadProvinces] = useState<string[]>([]);
  const [isZipping, setIsZipping] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isSavingToSheets, setIsSavingToSheets] = useState(false);

  const [splitName, setSplitName] = useState(false);
  const [appendExportCause, setAppendExportCause] = useState(false);

  const handleExportClick = () => {
     setIsExporting(true);
     setTimeout(() => {
        try {
            onExport(filteredResult, `پایگاه_داده_یکپارچه`, { splitFirstLastName: splitName, appendExportCause: appendExportCause });
        } finally {
            setIsExporting(false);
        }
     }, 100);
  };

  const handleSaveToSheets = async () => {
    let token = await getAccessToken();
    if (!token) {
        try {
            const loginRes = await googleSignIn();
            if (loginRes) token = loginRes.accessToken;
        } catch (e) {
            alert('ورود به حساب گوگل با خطا مواجه شد.');
            return;
        }
    }
    if (!token) return;

    if (!window.confirm(`آیا از انتقال ${filteredResult.length} رکورد به گوگل شیت اطمینان دارید؟`)) return;

    setIsSavingToSheets(true);
    try {
        const fixedHeaders = ['نام و نام خانوادگی', 'جنسیت', 'کد ملی', 'شماره تماس', 'داده‌های مشکوک', 'استان', 'شهر', 'نام گروه/مجموعه', 'شاخص وفاداری'];
        const presenceHeaders = files.map(f => `حضور در ${f.name}`);
        const allKnownHeaders = new Set([...fixedHeaders, ...presenceHeaders]);
        const otherHeaders = Object.keys(filteredResult[0] || {}).filter(k => !k.startsWith('_') && !allKnownHeaders.has(k));
        const headers = [...fixedHeaders, ...presenceHeaders, ...otherHeaders];

        const sheetData = [headers];
        filteredResult.forEach(r => {
            const rowValues = headers.map(h => {
                const val = r[h] !== null && typeof r[h] === 'object' && 'v' in r[h] ? r[h].v : r[h];
                return val !== undefined && val !== null ? String(val) : '';
            });
            sheetData.push(rowValues);
        });

        const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                properties: { title: `پایگاه داده یکپارچه - ${new Date().toLocaleDateString('fa-IR')}` }
            })
        });
        const createData = await createRes.json();
        if (!createRes.ok) throw new Error(createData.error?.message || 'Failed to create spreadsheet');
        const sheetId = createData.spreadsheetId;

        const updateRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/A1?valueInputOption=USER_ENTERED`, {
            method: 'PUT',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ range: 'A1', majorDimension: 'ROWS', values: sheetData })
        });
        if (!updateRes.ok) throw new Error('Failed to update spreadsheet cells');

        window.open(`https://docs.google.com/spreadsheets/d/${sheetId}/edit`, '_blank');
        alert('موفقیت‌آمیز! فایل گوگل شیت شما ایجاد شد.');
    } catch (e: any) {
        console.error(e);
        alert('خطا در ذخیره‌سازی در گوگل شیت: ' + e.message);
    } finally {
        setIsSavingToSheets(false);
    }
  };

  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 50;
  
  const [sortField, setSortField] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchGlobal);
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(handler);
  }, [searchGlobal]);

  const filteredResult = useMemo(() => {
    const s = debouncedSearch.toLowerCase();
    const activeFileIds = new Set(selectedFileFilters);
    const activeProvinces = new Set(selectedProvinces);
    const allProvincesSelected = activeProvinces.size === IRAN_PROVINCES.length;
    const allFilesSelected = activeFileIds.size === files.length;

    return mergedResult.data.filter(row => {
      if (!allFilesSelected) {
        const presence = row['_presence_ids'] as string[];
        if (presence && presence.length > 0) {
          if (!presence.some(id => activeFileIds.has(id))) {
             (row as any)._filterReason = "presence_mismatch";
             return false;
          }
        }
      }

      if (!allProvincesSelected) {
        const rowProv = row['استان'] || "نامشخص";
        const provTokens = rowProv.split(/[-،,]/).map((p:string) => p.trim());
        const hasProv = provTokens.some((p:string) => activeProvinces.has(p));
        if (!hasProv) {
          (row as any)._filterReason = "province";
          return false;
        }
      }

      if (identityFilter === 'has_nc' && !row['کد ملی']) {
        (row as any)._filterReason = "has_nc"; return false;
      }
      if (identityFilter === 'no_nc' && row['کد ملی']) {
         (row as any)._filterReason = "no_nc"; return false;
      }
      if (identityFilter === 'has_phone' && !row['شماره تماس']) {
         (row as any)._filterReason = "has_phone"; return false;
      }
      if (identityFilter === 'suspicious' && !row._is_suspicious) {
         (row as any)._filterReason = "suspicious"; return false;
      }

      if (s) {
        const textToSearch = `${row['نام و نام خانوادگی']?.v || row['نام و نام خانوادگی']} ${row['شماره تماس']} ${row['کد ملی']} ${row['شهر']} ${row['جنسیت']?.v || row['جنسیت'] || ''}`.toLowerCase();
        if (!textToSearch.includes(s)) {
           (row as any)._filterReason = "search"; return false;
        }
      }
      return true;
    });
  }, [mergedResult, selectedFileFilters, selectedProvinces, identityFilter, debouncedSearch]);

  const sortedResult = useMemo(() => {
    if (!sortField) return filteredResult;
    return [...filteredResult].sort((a, b) => {
      let aVal = a[sortField];
      let bVal = b[sortField];
      
      // Handle potential cell wrappers
      if (aVal && typeof aVal === 'object' && 'v' in aVal) aVal = aVal.v;
      if (bVal && typeof bVal === 'object' && 'v' in bVal) bVal = bVal.v;
      
      if (sortField === 'شاخص وفاداری') {
        const aNum = Number(aVal || 0);
        const bNum = Number(bVal || 0);
        return sortDirection === 'asc' ? aNum - bNum : bNum - aNum;
      }
      
      const strA = aVal !== undefined && aVal !== null ? String(aVal).trim() : "";
      const strB = bVal !== undefined && bVal !== null ? String(bVal).trim() : "";
      
      return sortDirection === 'asc' 
        ? strA.localeCompare(strB, 'fa')
        : strB.localeCompare(strA, 'fa');
    });
  }, [filteredResult, sortField, sortDirection]);

  const handleSort = (field: string) => {
    if (sortField === field) {
      if (sortDirection === 'asc') {
        setSortDirection('desc');
      } else {
        setSortField(null);
      }
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
    setCurrentPage(1);
  };

  const debugCounts = useMemo(() => {
     const counts: any = { province: 0, has_nc: 0, no_nc: 0, has_phone: 0, suspicious: 0, search: 0, presence: 0 };
     mergedResult.data.forEach(row => {
        const presence = row['_presence_ids'] as string[];
        const activeFileIds = new Set(selectedFileFilters);
        if (!presence || !presence.some(id => activeFileIds.has(id))) {
           counts.presence++;
        } else if ((row as any)._filterReason) {
           counts[(row as any)._filterReason]++;
        }
     });
     return counts;
  }, [mergedResult, selectedFileFilters, filteredResult]);

  const stats = useMemo(() => {
    let hasNc = 0, hasPhone = 0, suspicious = 0;
    mergedResult.data.forEach(r => {
      if(r['کد ملی']) hasNc++;
      if(r['شماره تماس']) hasPhone++;
      if(r._is_suspicious) suspicious++;
    });
    return { hasNc, hasPhone, suspicious };
  }, [mergedResult]);

  const handleZipDownload = async () => {
    if (selectedDownloadProvinces.length === 0) return alert('حداقل یک استان را برای دانلود انتخاب کنید.');
    
    setIsZipping(true);
    
    setTimeout(async () => {
      try {
        const zip = new JSZip();
        
        for (const province of selectedDownloadProvinces) {
          const provinceData = mergedResult.data.filter(r => {
            const rowProv = String(r['استان'] || "نامشخص").trim();
            return rowProv === province || rowProv.split(/[-،,]/).map(x => x.trim()).includes(province);
          });
          if (provinceData.length > 0) {
            // ایجاد فایل اکسل به صورت Blob (موقت)
            const wb = XLSX.utils.book_new();
            
            const headers = Object.keys(provinceData[0]).filter(k => !k.startsWith('_'));
            const rows = provinceData.map(r => {
              const clean: any = {};
              headers.forEach(k => { clean[k] = r[k]?.v !== undefined ? r[k].v : r[k]; });
              return clean;
            });
            
            const ws = XLSX.utils.json_to_sheet(rows);
            XLSX.utils.book_append_sheet(wb, ws, "Data");
            
            const excelBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
            zip.file(`${province}.xlsx`, excelBuf);
          }
        }
        
        const content = await zip.generateAsync({ type: 'blob' });
        saveAs(content, `Provinces_Export_${new Date().getTime()}.zip`);
      } catch (e) {
        console.error(e);
        alert('خطا در ایجاد فایل فشرده');
      } finally {
        setIsZipping(false);
      }
    }, 100);
  };

  const totalPages = Math.ceil(sortedResult.length / pageSize);
  const paginatedResult = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedResult.slice(start, start + pageSize);
  }, [sortedResult, currentPage]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-8 animate-in slide-in-from-bottom duration-500">
      <div className="lg:col-span-1 space-y-6">
        <div className="bg-white p-6 rounded-[2.5rem] shadow-xl border border-gray-50 flex flex-col gap-4">
          <h3 className="text-lg font-black text-gray-800 px-2">🛠 ابزارهای پالایش</h3>
          
          <div className="space-y-2">
            {[
              { id: 'all', label: 'همه رکوردها', icon: '👥', count: mergedResult.data.length },
              { id: 'has_nc', label: 'دارای کد ملی', icon: '🆔', count: stats.hasNc },
              { id: 'has_phone', label: 'دارای شماره تماس', icon: '📱', count: stats.hasPhone },
              { id: 'suspicious', label: 'نیاز به بازبینی', icon: '⚠️', count: stats.suspicious }
            ].map(item => (
              <button 
                key={item.id} 
                onClick={() => { setIdentityFilter(item.id as any); setCurrentPage(1); }}
                className={`w-full flex justify-between items-center p-3 rounded-2xl font-bold text-[10px] transition-all ${identityFilter === item.id ? 'bg-indigo-600 text-white shadow-lg' : 'bg-gray-50 text-gray-600 hover:bg-gray-100'}`}
              >
                <span>{item.icon} {item.label}</span>
                <span className="opacity-60">{toPersianDigits(item.count)}</span>
              </button>
            ))}

            <div className="mt-4 p-3 bg-blue-50 border border-blue-100 rounded-2xl text-[10px] text-blue-800 space-y-1 font-bold">
               <div className="flex justify-between"><span>تعداد رکوردهای اولیه (در همه فایل‌ها)</span> <span>{toPersianDigits(mergedResult.totalRaw)}</span></div>
               <div className="flex justify-between text-green-700"><span>تعداد خروجی (پس از ادغام)</span> <span>{toPersianDigits(mergedResult.data.length)}</span></div>
               <div className="flex justify-between text-red-600 border-t border-blue-200 mt-1 pt-1"><span>رکوردهای تکراری ادغام شده</span> <span>{toPersianDigits(mergedResult.totalRaw - mergedResult.data.length)}</span></div>
            </div>

            <div className="text-[9px] text-gray-500 overflow-hidden bg-gray-50 p-2 rounded">
              Debug drops: Presence({debugCounts.presence}) Prov({debugCounts.province}) NC({debugCounts.has_nc}) search({debugCounts.search})
            </div>
            
            <button 
              onClick={onOpenReviewWorkspace}
              disabled={!onOpenReviewWorkspace}
              className={`w-full flex justify-center items-center gap-2 p-3 mt-4 rounded-2xl font-black text-[11px] transition-all shadow-sm ${onOpenReviewWorkspace ? 'bg-amber-100 text-amber-700 hover:bg-amber-200 border border-amber-200' : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'}`}
            >
              <span>🗂️ {onOpenReviewWorkspace ? 'ورود به ورک‌اسپیس حرفه‌ای بازبینی' : 'هیچ مغایرتی برای بازبینی یافت نشد'}</span>
            </button>
          </div>

          <hr className="border-gray-100" />

          <div className="max-h-40 overflow-y-auto custom-scrollbar space-y-2">
            <p className="text-[10px] font-black text-gray-400 mb-2 px-2 uppercase tracking-widest">فایل‌های مبدا</p>
            {files.map(f => (
              <label key={f.id} className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer border-2 transition-all ${selectedFileFilters.includes(f.id) ? 'bg-blue-50 border-blue-200 text-blue-700' : 'bg-white border-transparent hover:border-gray-100'}`}>
                <input type="checkbox" className="w-4 h-4 rounded accent-blue-600" checked={selectedFileFilters.includes(f.id)} onChange={() => { setSelectedFileFilters(p => p.includes(f.id) ? p.filter(x => x !== f.id) : [...p, f.id]); setCurrentPage(1); }} />
                <span className="font-bold text-[10px] truncate">{f.name}</span>
              </label>
            ))}
          </div>

          <hr className="border-gray-100" />

          {/* فیلتر پیشرفته بر اساس استان‌ها */}
          <div className="space-y-2">
            <div className="flex justify-between items-center px-1">
              <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">فیلتر استان‌ها ({toPersianDigits(selectedProvinces.length)})</p>
              <button 
                type="button"
                onClick={() => {
                  if (selectedProvinces.length === IRAN_PROVINCES.length) {
                    setSelectedProvinces([]);
                  } else {
                    setSelectedProvinces([...IRAN_PROVINCES]);
                  }
                  setCurrentPage(1);
                }}
                className="text-[9px] text-indigo-600 hover:text-indigo-800 font-bold bg-slate-50 border border-slate-200 px-2 py-0.5 rounded cursor-pointer"
              >
                {selectedProvinces.length === IRAN_PROVINCES.length ? '✖ هیچ‌کدام' : '✓ همه'}
              </button>
            </div>
            <div className="max-h-48 overflow-y-auto custom-scrollbar grid grid-cols-2 gap-1.5 p-1 border border-slate-100 rounded-xl bg-slate-50/50">
              {IRAN_PROVINCES.map(p => {
                const count = mergedResult.data.filter(row => {
                  const rowProv = row['استان'] || "نامشخص";
                  return rowProv.split(/[-،,]/).map((x:string) => x.trim()).includes(p);
                }).length;

                return (
                  <label key={p} className={`flex items-center justify-between p-2 rounded-xl border cursor-pointer select-none transition-all ${selectedProvinces.includes(p) ? 'bg-indigo-50 border-indigo-200 text-indigo-900 shadow-sm' : 'bg-white border-transparent hover:border-gray-100 text-slate-600'}`}>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <input type="checkbox" className="w-3.5 h-3.5 rounded text-indigo-600 accent-indigo-600 cursor-pointer" checked={selectedProvinces.includes(p)} onChange={() => { setSelectedProvinces(prev => prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p]); setCurrentPage(1); }} />
                      <span className="text-[9px] font-bold truncate">{p}</span>
                    </div>
                    {count > 0 && <span className="text-[8px] font-bold text-slate-400 bg-slate-100 px-1 py-0.5 rounded-sm shrink-0">{toPersianDigits(count)}</span>}
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        {/* بخش جدید: دانلود ZIP استانی */}
        <div className="bg-white p-6 rounded-[2.5rem] shadow-xl border border-blue-50 space-y-4">
           <div className="flex justify-between items-center px-1">
              <h3 className="text-xs font-black text-slate-800 flex items-center gap-2">📦 دانلود به تفکیک استان</h3>
              <button 
                type="button"
                onClick={() => {
                  if (selectedDownloadProvinces.length === IRAN_PROVINCES.length) {
                    setSelectedDownloadProvinces([]);
                  } else {
                    setSelectedDownloadProvinces([...IRAN_PROVINCES]);
                  }
                }}
                className="text-[9px] text-blue-600 hover:text-blue-800 font-bold bg-slate-100 border border-slate-200 px-2 py-1 rounded transition cursor-pointer"
              >
                {selectedDownloadProvinces.length === IRAN_PROVINCES.length ? '✖ هیچ‌کدام' : '✓ انتخاب همه'}
              </button>
           </div>
           <div className="grid grid-cols-2 gap-2 max-h-40 overflow-y-auto custom-scrollbar p-1">
              {IRAN_PROVINCES.map(p => (
                <label key={p} className={`flex items-center gap-2 p-2 rounded-xl border cursor-pointer transition-all ${selectedDownloadProvinces.includes(p) ? 'bg-blue-50 border-blue-200' : 'border-gray-100 hover:bg-gray-50'}`}>
                   <input type="checkbox" className="w-3 h-3 accent-blue-600" checked={selectedDownloadProvinces.includes(p)} onChange={() => setSelectedDownloadProvinces(prev => prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p])} />
                   <span className="text-[9px] font-bold">{p}</span>
                </label>
              ))}
           </div>
           <button 
             onClick={handleZipDownload}
             disabled={isZipping || selectedDownloadProvinces.length === 0}
             className="w-full bg-slate-800 text-white py-3 rounded-xl font-black text-[10px] shadow-lg hover:bg-black disabled:opacity-40 transition-all"
           >
             {isZipping ? 'در حال ایجاد ZIP...' : '📥 دانلود ZIP انتخاب شده'}
           </button>
        </div>

        <div className="bg-slate-900 p-8 rounded-[3rem] text-white shadow-xl space-y-4">
           <div>
              <span className="block text-[10px] font-black text-slate-400 mb-1 uppercase tracking-widest">مجموع رکوردهای نهایی (نمایش داده شده)</span>
              <span className="text-4xl font-black block">{toPersianDigits(filteredResult.length)}</span>
           </div>
           
           <div className="pt-2 pb-2 border-t border-slate-700 flex flex-col gap-2">
               <label className="flex items-center gap-3 cursor-pointer text-xs font-bold text-slate-300">
                   <input type="checkbox" className="w-4 h-4 accent-blue-600 rounded bg-slate-800 border-slate-600" checked={splitName} onChange={e => setSplitName(e.target.checked)} />
                   <span>جداسازی «نام» و «نام خانوادگی» در اکسل</span>
               </label>
               <label className="flex items-center gap-3 cursor-pointer text-xs font-bold text-slate-300">
                   <input type="checkbox" className="w-4 h-4 accent-blue-600 rounded bg-slate-800 border-slate-600" checked={appendExportCause} onChange={e => setAppendExportCause(e.target.checked)} />
                   <span>افزودن ستون «علت ارجاع در بررسی» به اکسل</span>
               </label>
           </div>

           <button 
             onClick={handleExportClick}
             disabled={isExporting}
             className="w-full bg-blue-600 text-white py-4 rounded-2xl font-black text-xs shadow-xl active:scale-95 transition-all hover:bg-blue-500 disabled:opacity-50"
           >
             {isExporting ? 'در حال آماده‌سازی فایل اکسل...' : '📥 دانلود آفلاین اکسل'}
           </button>
           <button 
             onClick={() => onTransferToSms(filteredResult)} 
             className="w-full bg-emerald-600 text-white py-4 rounded-2xl font-black text-xs shadow-xl active:scale-95 transition-all hover:bg-emerald-500"
           >
             🚀 انتقال به پنل پیامک
           </button>
        </div>
      </div>

      <div className="lg:col-span-3">
        <div className="bg-white p-8 rounded-[3.5rem] shadow-xl border border-gray-50 flex flex-col h-full min-h-[800px]">
          <div className="flex flex-col xl:flex-row justify-between items-center mb-8 gap-6 border-b border-gray-50 pb-8">
            <div className="flex items-center gap-4">
              <button onClick={onAddMoreFiles} className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-full flex items-center justify-center hover:bg-indigo-100 transition-all text-xs font-black" title="افزودن فایل جدید">➕</button>
              <h3 className="text-2xl font-black text-gray-900 tracking-tight">پایگاه داده هوشمند</h3>
            </div>
            <input 
              type="text" 
              placeholder="جستجو در نام، شماره یا شهر..." 
              className="pr-10 pl-4 py-3 bg-gray-50 border-none rounded-xl text-[11px] font-bold w-full xl:w-80 outline-none focus:ring-2 focus:ring-blue-100 text-right" 
              value={searchGlobal} 
              onChange={e => setSearchGlobal(e.target.value)} 
            />
          </div>

          <div className="flex-grow overflow-auto custom-scrollbar border rounded-2xl">
            <table className="w-full text-[11px] text-right">
              <thead className="sticky top-0 bg-white z-20 shadow-sm select-none">
                <tr className="text-slate-500 font-bold border-b bg-slate-50">
                  <th 
                    onClick={() => handleSort('نام و نام خانوادگی')}
                    className="p-4 cursor-pointer hover:bg-slate-100 hover:text-slate-800 transition-colors"
                  >
                    <div className="flex items-center gap-1.5 justify-start">
                      <span>نام و نام خانوادگی</span>
                      <span className="text-[9px] text-slate-400 font-black shrink-0">
                        {sortField === 'نام و نام خانوادگی' ? (sortDirection === 'asc' ? '▲' : '▼') : '↕'}
                      </span>
                    </div>
                  </th>
                  <th 
                    onClick={() => handleSort('شماره تماس')}
                    className="p-4 cursor-pointer hover:bg-slate-100 hover:text-slate-800 transition-colors"
                  >
                    <div className="flex items-center gap-1.5 justify-start">
                      <span>شماره تماس / کد ملی</span>
                      <span className="text-[9px] text-slate-400 font-black shrink-0">
                        {sortField === 'شماره تماس' ? (sortDirection === 'asc' ? '▲' : '▼') : '↕'}
                      </span>
                    </div>
                  </th>
                  <th 
                    onClick={() => handleSort('استان')}
                    className="p-4 cursor-pointer hover:bg-slate-100 hover:text-slate-800 transition-colors"
                  >
                    <div className="flex items-center gap-1.5 justify-start">
                      <span>موقعیت</span>
                      <span className="text-[9px] text-slate-400 font-black shrink-0">
                        {sortField === 'استان' ? (sortDirection === 'asc' ? '▲' : '▼') : '↕'}
                      </span>
                    </div>
                  </th>
                  <th className="p-4 text-center cursor-default">حضور در فایل‌ها</th>
                  <th 
                    onClick={() => handleSort('شاخص وفاداری')}
                    className="p-4 text-center cursor-pointer hover:bg-slate-100 hover:text-slate-800 transition-colors"
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <span>وفاداری</span>
                      <span className="text-[9px] text-slate-400 font-black shrink-0">
                        {sortField === 'شاخص وفاداری' ? (sortDirection === 'asc' ? '▲' : '▼') : '↕'}
                      </span>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {paginatedResult.map((row, idx) => (
                  <tr key={row._id || idx} className={`border-b border-gray-50 hover:bg-blue-50/40 transition-all ${row._is_suspicious ? 'bg-amber-50/30' : ''}`}>
                    <td className="p-4 font-black text-gray-900">
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          {row._is_suspicious && <span className="w-2 h-2 bg-amber-500 rounded-full animate-pulse" />}
                          {row['نام و نام خانوادگی']?.v || row['نام و نام خانوادگی']}
                        </div>
                        {(row['جنسیت']?.v || row['جنسیت']) && (
                          <span className={`text-[9px] w-max px-2 py-0.5 rounded-full font-bold ${
                            (row['جنسیت']?.v || row['جنسیت']) === 'آقا' ? 'bg-blue-100 text-blue-700' :
                            (row['جنسیت']?.v || row['جنسیت']) === 'خانم' ? 'bg-pink-100 text-pink-700' :
                            'bg-slate-100 text-slate-500'
                          }`}>
                            {(row['جنسیت']?.v || row['جنسیت'])}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-4">
                       <div className="flex flex-col">
                          <span className="font-mono font-black text-blue-600">{toPersianDigits(row['شماره تماس'] || "---")}</span>
                          <span className="text-[8px] text-gray-400">{row['کد ملی'] ? toPersianDigits(row['کد ملی']) : 'فاقد کد ملی'}</span>
                       </div>
                    </td>
                    <td className="p-4">
                      <span className={`px-2 py-1 rounded-lg font-black text-[9px] ${row['استان'] === 'نامشخص' ? 'bg-red-50 text-red-500' : 'bg-slate-100 text-slate-600'}`}>
                        {row['استان']}
                      </span> / {row['شهر'] || '---'}
                    </td>
                    <td className="p-4">
                      <div className="flex justify-center gap-1 flex-wrap max-w-[120px] mx-auto">
                        {files.map(f => {
                          const cellVal = row[`حضور در ${f.name}`];
                          const presenceCount = cellVal && typeof cellVal === 'object' && 'v' in cellVal ? cellVal.v : cellVal;
                          const countNum = Number(presenceCount || 0);
                          const isPresent = countNum > 0;
                          return (
                            <div 
                              key={f.id} 
                              title={`${f.name} (حضور: ${toPersianDigits(countNum)} بار)`}
                              className={`w-2.5 h-2.5 rounded-full border ${isPresent ? 'bg-blue-500 border-blue-600 shadow-[0_0_4px_rgba(59,130,246,0.5)]' : 'bg-gray-100 border-gray-200'}`} 
                            />
                          );
                        })}
                      </div>
                    </td>
                    <td className="p-4 text-center">
                      <span className={`px-3 py-1 rounded-full text-[9px] font-black ${row['شاخص وفاداری'] > 1 ? 'bg-green-100 text-green-700' : 'bg-blue-50 text-blue-500'}`}>
                        {toPersianDigits(row['شاخص وفاداری'])} / {toPersianDigits(files.length)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="mt-8 flex justify-between items-center bg-gray-50 p-6 rounded-3xl border border-gray-100">
             <button disabled={currentPage === 1} onClick={() => setCurrentPage(p => p - 1)} className="px-6 py-2 bg-white border rounded-xl font-black text-[10px] disabled:opacity-30">قبلی</button>
             <span className="text-[10px] font-black text-blue-600">صفحه {toPersianDigits(currentPage)} از {toPersianDigits(totalPages || 1)}</span>
             <button disabled={currentPage === totalPages} onClick={() => setCurrentPage(p => p + 1)} className="px-6 py-2 bg-white border rounded-xl font-black text-[10px] disabled:opacity-30">بعدی</button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MergerDashboard;
