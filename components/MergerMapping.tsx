
import React from 'react';
import { ClusteringOptions, ClusteringMode } from '../services/mergerService';
import { MergeStrategy } from '../types';

interface Props {
  files: any[];
  setFiles: React.Dispatch<React.SetStateAction<any[]>>;
  onAddFiles: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onNext: (options: any) => void;
  onBack: () => void;
  threshold: number;
  setThreshold: (t: number) => void;
  processing: boolean;
  progressPercent?: number;
  progressMsg?: string;
  advOptions: Partial<ClusteringOptions>;
  setAdvOptions: React.Dispatch<React.SetStateAction<Partial<ClusteringOptions>>>;
}

const MergerMapping: React.FC<Props> = ({ 
  files, setFiles, onAddFiles, onNext, onBack, 
  threshold, setThreshold, processing, progressPercent, progressMsg,
  advOptions, setAdvOptions
}) => {
  
  const [previewFile, setPreviewFile] = React.useState<any>(null);
  const [testedCcs, setTestedCcs] = React.useState<Record<string, {file: string, matches: string[]}[]>>({});

  React.useEffect(() => {
    if (!advOptions.strategy) {
      setAdvOptions(prev => ({ 
        ...prev, 
        strategy: 'complete', 
        mode: 'identity_centric', 
        separator: ' | ',
        preserveStyles: false,
        minimalExport: true
      }));
    }
  }, []);

  const testCustomColumn = (cc: any) => {
    if (!cc.keywords) return;
    const keywords = cc.keywords.split(/[,،]/).map((k: string) => k.trim().toLowerCase()).filter((k: string) => k);
    const results = files.map(file => {
      const matches = file.headers.filter((h: string) => {
        const hLower = h.toLowerCase();
        return keywords.some((k: string) => hLower.includes(k));
      });
      return { file: file.name, matches };
    });
    setTestedCcs(prev => ({ ...prev, [cc.id]: results }));
  };

  const confirmCustomColumn = (cc: any) => {
    setAdvOptions(p => ({
      ...p,
      customColumns: p.customColumns?.map(c => c.id === cc.id ? {...c, isConfirmed: true} : c)
    }));
    
    if (cc.keywords) {
       const keywords = cc.keywords.split(/[,،]/).map((k: string) => k.trim().toLowerCase()).filter((k: string) => k);
       setFiles(prev => prev.map(file => {
         const newMapping = { ...file.mapping };
         const matches = file.headers.filter((h: string) => {
           const hLower = h.toLowerCase();
           return keywords.some((k: string) => hLower.includes(k));
         });
         if (matches.length > 0) {
            newMapping[cc.id] = matches[0];
         }
         return { ...file, mapping: newMapping };
       }));
    }
  };

  const handleFieldChange = (fileId: string, fieldKey: string, value: string) => {
    setFiles(prev => prev.map(file => {
      if (file.id !== fileId) return file;
      
      const newMapping = { ...file.mapping, [fieldKey]: value };
      let showExtraName = file._showExtraName;
      
      // Smart detection for separate First Name / Last Name
      if (fieldKey === 'name' && value.includes('نام خانوادگی') && !value.includes('نام و')) {
        const hasFirstNameCol = file.headers.find((h: string) => h.trim() === 'نام' || h.includes('نام'));
        if (hasFirstNameCol) {
          showExtraName = true;
          newMapping['name_extra'] = hasFirstNameCol;
        }
      }

      return { ...file, mapping: newMapping, _showExtraName: showExtraName };
    }));
  };

  const handleStart = () => {
    onNext({
      ...advOptions,
      threshold,
      strictProvince: true,
      strategy: advOptions.strategy || 'complete',
      mode: advOptions.mode || 'identity_centric',
      separator: advOptions.separator || ' | ',
      collectSuspicious: advOptions.collectSuspicious !== undefined ? advOptions.collectSuspicious : true,
      preserveStyles: advOptions.preserveStyles || false,
      minimalExport: advOptions.minimalExport !== undefined ? advOptions.minimalExport : true
    } as ClusteringOptions);
  };

  return (
    <>
      {previewFile && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
              <div>
                <h3 className="font-black text-slate-800 flex items-center gap-2">
                   👁 پیش‌نمایش داده‌ها: <span className="text-indigo-600">{previewFile.name}</span>
                </h3>
                <p className="text-[10px] text-slate-500 mt-1">
                   در این بخش می‌توانید ۵ ردیف اول فایل را با توجه به ستون‌های انتخاب شده ببینید تا از درستی آنها اطمینان حاصل کنید.
                </p>
              </div>
              <button 
                 onClick={() => setPreviewFile(null)}
                 className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-slate-200 text-slate-500 transition-colors"
              >
                ✕
              </button>
            </div>
            <div className="flex-1 overflow-auto p-6 bg-white">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr>
                    <th className="p-3 text-[10px] font-black text-slate-400 border-b border-slate-200 bg-slate-50 rounded-tr-xl">ردیف</th>
                    {([
                      { key: 'name', label: 'نام کامل' },
                      { key: 'phone', label: 'شماره همراه' },
                      { key: 'national_code', label: 'کد ملی' },
                      { key: 'province', label: 'استان' },
                      { key: 'city', label: 'شهر' },
                      { key: 'group_name', label: 'گروه' }
                    ].concat((advOptions.customColumns || []).filter(c => c.isConfirmed).map(c => ({
                      key: c.id,
                      label: c.name || 'ستون سفارشی'
                    })))).map(field => {
                       const mappedCol = previewFile.mapping[field.key];
                       return (
                         <th key={field.key} className="p-3 text-[10px] font-black border-b border-slate-200 bg-slate-50">
                            <div className="text-slate-400">{field.label}</div>
                            {mappedCol ? (
                              <div className="text-indigo-600 truncate max-w-[120px] bg-indigo-50 px-2 py-0.5 rounded mt-1 border border-indigo-100" title={mappedCol}>{mappedCol}</div>
                            ) : (
                              <div className="text-red-400 truncate max-w-[120px] bg-red-50 px-2 py-0.5 rounded mt-1 border border-red-100">تنظیم نشده</div>
                            )}
                         </th>
                       );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {previewFile.data?.slice(0, 5).map((row: any, idx: number) => (
                    <tr key={idx} className="hover:bg-slate-50 transition-colors border-b border-slate-50 last:border-0">
                      <td className="p-3 text-xs text-slate-400 font-bold">{idx + 1}</td>
                      {([
                        { key: 'name' },
                        { key: 'phone' },
                        { key: 'national_code' },
                        { key: 'province' },
                        { key: 'city' },
                        { key: 'group_name' }
                      ].concat((advOptions.customColumns || []).filter(c => c.isConfirmed).map(c => ({
                        key: c.id
                      })))).map(field => {
                         const mappedCol = previewFile.mapping[field.key];
                         let val = mappedCol ? row[mappedCol]?.v : undefined;
                         
                         // specific logic for preview extra name
                         if (field.key === 'name' && previewFile._showExtraName && previewFile.mapping['name_extra']) {
                            const valExtra = row[previewFile.mapping['name_extra']]?.v;
                            if (val && valExtra) {
                               val = String(valExtra).trim() + " " + String(val).trim();
                            } else if (valExtra && !val) {
                               val = String(valExtra).trim();
                            }
                         }

                         return (
                           <td key={field.key} className="p-3 text-xs text-slate-700 font-medium">
                              {val !== undefined && val !== "" ? String(val) : <span className="text-slate-300">-</span>}
                           </td>
                         );
                      })}
                    </tr>
                  ))}
                  {(!previewFile.data || previewFile.data.length === 0) && (
                     <tr>
                        <td colSpan={7 + ((advOptions.customColumns || []).filter(c => c.isConfirmed).length)} className="p-8 text-center text-slate-400 text-sm">داده‌ای یافت نشد.</td>
                     </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

    <div className="grid grid-cols-1 lg:grid-cols-4 gap-8 animate-in slide-in-from-left duration-500 text-right">
      <div className="lg:col-span-3 space-y-8">
        <div className="bg-white p-10 rounded-[3rem] shadow-xl border border-gray-50">
          <div className="flex justify-between items-center mb-10">
            <h3 className="text-2xl font-black flex items-center gap-4 text-gray-800">
              <span className="w-12 h-12 bg-blue-600 text-white rounded-2xl flex items-center justify-center shadow-lg shadow-blue-100">۲</span>
              تطبیق هوشمند ستون‌ها
            </h3>
            
            <div className="flex gap-4">
              <button 
                onClick={() => {
                  const newCol = { id: 'cc_' + Date.now(), name: '', keywords: '', strategy: 'join' as const };
                  setAdvOptions(prev => ({ ...prev, customColumns: [...(prev.customColumns || []), newCol] }));
                }}
                className="bg-indigo-50 text-indigo-600 px-6 py-3 rounded-2xl font-black text-xs border border-indigo-100 hover:bg-indigo-100 transition-all">
                ➕ افزودن ستون سفارشی
              </button>
              <div className="relative">
                <input 
                  type="file" multiple accept=".xlsx" 
                  onChange={onAddFiles} 
                  className="absolute inset-0 opacity-0 cursor-pointer" 
                />
                <button className="bg-blue-50 text-blue-600 px-6 py-3 rounded-2xl font-black text-xs border border-blue-100 hover:bg-blue-100 transition-all">
                  ➕ افزودن اکسل جدید
                </button>
              </div>
            </div>
          </div>

          {(advOptions.customColumns && advOptions.customColumns.length > 0) && (
            <div className="mb-8 p-6 bg-indigo-50/50 rounded-3xl border border-indigo-100 space-y-4">
              <h4 className="font-black text-indigo-800 text-sm mb-4">ستون‌های سفارشی (تشخیص هوشمند)</h4>
              {advOptions.customColumns.map((cc, idx) => (
                <div key={cc.id} className="bg-white p-4 rounded-2xl shadow-sm border border-indigo-50">
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                     <div>
                       <label className="block text-[10px] font-black text-slate-500 mb-1">نام ستون نهایی</label>
                       <input 
                          type="text" 
                          value={cc.name}
                          placeholder="مثلا: کد تخفیف"
                          onChange={(e) => {
                            const val = e.target.value;
                            setAdvOptions(p => ({ ...p, customColumns: p.customColumns?.map((c, i) => i === idx ? {...c, name: val} : c) }));
                          }}
                          className="w-full text-xs p-2 border border-slate-200 rounded-lg outline-none focus:border-indigo-400"
                       />
                     </div>
                     <div className="md:col-span-2">
                       <label className="block text-[10px] font-black text-slate-500 mb-1">کلمات کلیدی (با کاما جدا کنید)</label>
                       <input 
                          type="text" 
                          value={cc.keywords}
                          placeholder="مثلا: تخفیف, هدیه"
                          onChange={(e) => {
                            const val = e.target.value;
                            setAdvOptions(p => ({ ...p, customColumns: p.customColumns?.map((c, i) => i === idx ? {...c, keywords: val} : c) }));
                          }}
                          className="w-full text-xs p-2 border border-slate-200 rounded-lg outline-none focus:border-indigo-400"
                       />
                     </div>
                     <div className="flex flex-col gap-2">
                       <div className="flex gap-2 items-center">
                         <div className="flex-1">
                           <label className="block text-[10px] font-black text-slate-500 mb-1">رفتار هنگام تکرار</label>
                           <select 
                              value={cc.strategy}
                              onChange={(e) => {
                                const val = e.target.value as 'smart'|'join';
                                setAdvOptions(p => ({ ...p, customColumns: p.customColumns?.map((c, i) => i === idx ? {...c, strategy: val} : c) }));
                              }}
                              className="w-full text-xs p-2 border border-slate-200 rounded-lg outline-none focus:border-indigo-400"
                           >
                             <option value="join">تجمیع (با جداکننده)</option>
                             <option value="smart">انتخاب هوشمند (یک مورد)</option>
                           </select>
                         </div>
                         <button 
                            onClick={() => setAdvOptions(p => ({ ...p, customColumns: p.customColumns?.filter((_, i) => i !== idx) }))}
                            className="bg-red-50 text-red-500 p-2 rounded-lg hover:bg-red-100 transition-colors mt-5"
                         >
                            ❌
                         </button>
                       </div>
                       <button
                          onClick={() => testCustomColumn(cc)}
                          className="w-full bg-blue-50 text-blue-600 font-black text-[10px] py-1.5 rounded-lg border border-blue-100 hover:bg-blue-100 transition-colors"
                       >
                          🔄 بررسی در همه فایل‌ها
                       </button>
                       {!cc.isConfirmed && (
                         <button
                            onClick={() => confirmCustomColumn(cc)}
                            className="w-full bg-green-50 text-green-600 font-black text-[10px] py-1.5 rounded-lg border border-green-100 hover:bg-green-100 transition-colors mt-2"
                         >
                            ✅ تایید و افزودن به ستون‌ها
                         </button>
                       )}
                     </div>
                  </div>
                  {testedCcs[cc.id] && (
                    <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-2 bg-indigo-50/50 p-3 rounded-xl border border-indigo-100/50">
                      <p className="md:col-span-2 text-[10px] font-black text-indigo-800 mb-1">نتایج یافت شده در فایل‌ها:</p>
                      {testedCcs[cc.id].map(res => (
                        <div key={res.file} className="bg-white p-2 text-[10px] rounded border border-indigo-50 flex flex-col gap-1 shadow-sm">
                          <span className="font-bold text-slate-700 truncate">{res.file}</span>
                          {res.matches.length > 0 ? (
                             <span className="font-mono text-indigo-600 font-bold">{res.matches.join(' ، ')}</span>
                          ) : (
                             <span className="text-red-400">یافت نشد</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          
          <div className="space-y-8">
            {files.map(f => (
              <div key={f.id} className="p-8 bg-gray-50 rounded-[2.5rem] border border-gray-100 hover:border-blue-200 transition-all group">
                <div className="flex justify-between items-center mb-8">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 bg-white rounded-xl flex items-center justify-center text-xl shadow-sm">📄</div>
                    <span className="text-xl font-black text-gray-800">{f.name}</span>
                  </div>
                  <div className="flex gap-2">
                    <button 
                      onClick={() => setPreviewFile(f)}
                      className="text-indigo-600 font-black text-[10px] bg-indigo-50 px-4 py-2.5 rounded-xl border border-indigo-100 hover:bg-indigo-100 transition-colors"
                    >
                      👁 پیش‌نمایش
                    </button>
                    <button 
                      onClick={() => setFiles(prev => prev.filter(x => x.id !== f.id))}
                      className="text-red-500 font-black text-[10px] bg-red-50 px-4 py-2.5 rounded-xl border border-red-100 hover:bg-red-100 transition-colors"
                    >
                      حذف فایل
                    </button>
                  </div>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                  {([
                    { key: 'name', label: 'نام و نام خانوادگی' },
                    { key: 'phone', label: 'شماره همراه / عضو' },
                    { key: 'national_code', label: 'کد ملی' },
                    { key: 'province', label: 'استان' },
                    { key: 'city', label: 'شهر' },
                    { key: 'group_name', label: 'نام مجموعه/گروه' }
                  ].concat((advOptions.customColumns || []).filter(c => c.isConfirmed).map(c => ({
                    key: c.id,
                    label: c.name || 'ستون سفارشی',
                    isCustom: true
                  })))).map(field => (
                    <div key={field.key} className="space-y-2">
                      <div className="flex items-center justify-between mb-2">
                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">{field.label}</label>
                        {field.key === 'name' && (
                          <button 
                            title="در صورت جدا بودن نام و نام خانوادگی در فایل، از این دکمه برای انتخاب ستون دوم (نام یا نام خانوادگی) استفاده کنید تا با هم ادغام شوند."
                            onClick={() => setFiles(prev => prev.map(file => {
                              if (file.id !== f.id) return file;
                              let newMapping = { ...file.mapping };
                              let showExt = !file._showExtraName;
                              if (showExt && !newMapping['name_extra']) {
                                 const hasFirstNameCol = file.headers.find((h: string) => h.trim() === 'نام' || h.includes('نام'));
                                 if (hasFirstNameCol) {
                                   newMapping['name_extra'] = hasFirstNameCol;
                                 }
                              }
                              return { ...file, _showExtraName: showExt, mapping: newMapping };
                            }))}
                            className="bg-blue-100 hover:bg-blue-200 text-blue-600 text-[10px] px-2 py-0.5 rounded-full font-black ml-1 transition"
                          >
                            + ستون دوم
                          </button>
                        )}
                      </div>
                      <select 
                        className="w-full p-4 bg-white border border-gray-200 rounded-2xl font-bold text-sm shadow-sm focus:ring-4 focus:ring-blue-50 outline-none transition-all"
                        value={f.mapping[field.key] || ''}
                        onChange={(e) => handleFieldChange(f.id, field.key, e.target.value)}
                      >
                        <option value="">-- انتخاب ستون --</option>
                        {f.headers.map((h: string, idx: number) => <option key={`${f.id}-h-${idx}`} value={h}>{h}</option>)}
                      </select>

                      {field.key === 'name' && f._showExtraName && (
                        <div className="pt-2 animate-in slide-in-from-top-2 fade-in duration-300">
                          <label className="block text-[10px] font-black text-blue-500 mb-2 uppercase tracking-widest">ستون دوم (برای ترکیب با ستون بالا)</label>
                          <select 
                            className="w-full p-4 bg-blue-50 border border-blue-200 rounded-2xl font-bold text-sm shadow-sm focus:ring-4 focus:ring-blue-100 outline-none transition-all text-blue-800"
                            value={f.mapping['name_extra'] || ''}
                            onChange={(e) => setFiles(prev => prev.map(file => 
                              file.id === f.id ? {...file, mapping: {...file.mapping, name_extra: e.target.value}} : file
                            ))}
                          >
                            <option value="">-- انتخاب ستون دوم --</option>
                            {f.headers.map((h: string, idx: number) => <option key={`${f.id}-hextra-${idx}`} value={h}>{h}</option>)}
                          </select>
                          <div className="mt-2 flex items-start gap-2 bg-yellow-50 p-2 rounded-lg border border-yellow-100">
                             <span className="text-yellow-600 text-sm">💡</span>
                             <p className="text-[9px] text-yellow-700 leading-relaxed font-bold">
                               سیستم به صورت خودکار مقادیر این دو ستون را ترکیب و نرمال‌سازی می‌کند. حتما برای اطمینان از تفکیک یا ادغام درست افراد هم‌نام در این حالت، در بخش "بازبینی (ورک‌اسپیس)" نتایج را با کمک تلفن و شهر بررسی کنید.
                             </p>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-slate-900 p-10 rounded-[3rem] text-white shadow-2xl relative overflow-hidden">
          <div className="relative z-10">
            <h4 className="text-xl font-black mb-6 flex items-center gap-3">
              <span className="bg-white/20 p-2 rounded-lg">⚙️</span>
              منطق‌های تشخیص تکرار (Merging Logic)
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              {[
                { 
                  id: 'nc_centric', 
                  title: 'کد ملی محور (جدید)', 
                  desc: 'اولویت اول با کد ملی است. در صورت یکی بودن کد ملی، کامل‌ترین داده به عنوان رکورد اصلی منظور می‌گردد.' 
                },
                { 
                  id: 'identity_centric', 
                  title: 'هویت‌محور (پیشنهادی)', 
                  desc: 'دقیق‌ترین حالت: اولویت با کد ملی و شماره تماس است. اگر شماره یکی باشد اما اسامی تفاوت جزئی داشته باشند (مثل زهراسجادیان و زهرا سجادیان)، سیستم آن‌ها را یکی تشخیص داده و تکرارها را حذف می‌کند.' 
                },
                { 
                  id: 'flexible', 
                  title: 'جامع و منعطف', 
                  desc: 'اگر نام و استان یکی بود، حتی با شماره متفاوت ادغام کن. داده‌های متفاوت (مثل دو شماره تماس مختلف) در ستون "داده‌های مشکوک" تجمیع می‌شوند تا چیزی از دست نرود.' 
                },
                { 
                  id: 'phone_first', 
                  title: 'شماره‌محور', 
                  desc: 'اولویت مطلق با شماره تماس است. هر رکوردی که شماره یکسانی داشته باشد، به عنوان یک فرد واحد در نظر گرفته می‌شود، مگر اینکه اسامی کاملاً متفاوت باشند.' 
                },
                { 
                  id: 'strict', 
                  title: 'سخت‌گیرانه', 
                  desc: 'باید تمام اطلاعات کلیدی (نام، شماره و استان) دقیقاً مطابقت داشته باشند. کوچکترین تفاوت در نگارش باعث جدا ماندن ردیف‌ها می‌شود.' 
                }
              ].map(m => (
                <label key={m.id} className={`p-6 rounded-[2rem] border-2 cursor-pointer transition-all ${advOptions.mode === m.id ? 'bg-white/10 border-blue-500' : 'bg-white/5 border-transparent hover:bg-white/10'}`}>
                  <input 
                    type="radio" name="merging_mode" className="hidden" 
                    checked={advOptions.mode === m.id} 
                    onChange={() => setAdvOptions({...advOptions, mode: m.id as ClusteringMode})} 
                  />
                  <p className="font-black text-blue-400 text-[10px] mb-2">● {m.title}</p>
                  <p className="text-[9px] text-slate-300 leading-relaxed">{m.desc}</p>
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="lg:col-span-1 space-y-6 lg:sticky lg:top-8 h-fit">
        <div className="bg-white p-8 rounded-[3rem] shadow-xl border-t-8 border-indigo-600">
          <h3 className="text-xl font-black mb-8 text-gray-900">تنظیمات نهایی</h3>
          
          <div className="space-y-6 mb-10">
            <div>
              <label className="block text-[10px] font-black text-gray-400 mb-3 uppercase tracking-wider">حساسیت شباهت اسامی</label>
              <input 
                type="range" min="0.75" max="1" step="0.05" 
                className="w-full accent-indigo-600 h-2 bg-gray-100 rounded-lg appearance-none cursor-pointer" 
                value={threshold} 
                onChange={(e) => setThreshold(parseFloat(e.target.value))} 
              />
              <p className="text-[9px] text-gray-400 mt-2 font-bold leading-tight">دقت تطبیق: %{Math.round(threshold * 100)}</p>
            </div>

            <div className="p-6 bg-slate-50 rounded-[2rem] border border-slate-100 space-y-5">
              <h4 className="text-xs font-black text-slate-800 flex items-center gap-2">
                🎨 استراتژی تجمیع داده
              </h4>
              <div className="space-y-3">
                <label className="flex items-center gap-3 p-3 bg-white rounded-xl border border-green-100 cursor-pointer hover:bg-green-50 transition-all bg-green-50/30">
                  <input 
                    type="checkbox" 
                    checked={advOptions.minimalExport} 
                    onChange={(e) => setAdvOptions({...advOptions, minimalExport: e.target.checked, preserveStyles: e.target.checked ? false : advOptions.preserveStyles})}
                    className="w-4 h-4 accent-green-600"
                  />
                  <span className="text-[10px] font-black text-green-800">⚡ خروجی فشرده و سبک (بدون متادیتا - سرعت بالا)</span>
                </label>
                
                <label className={`flex items-center gap-3 p-3 bg-white rounded-xl border border-gray-100 cursor-pointer transition-all ${advOptions.minimalExport ? 'opacity-40 cursor-not-allowed' : 'hover:bg-blue-50'}`}>
                  <input 
                    type="checkbox" 
                    checked={advOptions.preserveStyles && !advOptions.minimalExport} 
                    disabled={advOptions.minimalExport}
                    onChange={(e) => setAdvOptions({...advOptions, preserveStyles: e.target.checked})}
                    className="w-4 h-4 accent-blue-600"
                  />
                  <span className="text-[10px] font-black text-slate-600">حفظ استایل مبدأ (نیاز به غیرفعال‌سازی حالت فشرده)</span>
                </label>
                
                <label className={`flex items-center gap-3 p-3 bg-white rounded-xl border border-gray-100 cursor-pointer transition-all hover:bg-blue-50`}>
                  <input 
                    type="checkbox" 
                    checked={advOptions.collectSuspicious} 
                    onChange={(e) => setAdvOptions({...advOptions, collectSuspicious: e.target.checked})}
                    className="w-4 h-4 accent-amber-500"
                  />
                  <span className="text-[10px] font-black text-slate-800">ایجاد ورک‌اسپیس استثنائات (جداسازی مغایرت‌ها جهت بازبینی)</span>
                </label>

                <label className={`flex items-center gap-3 p-3 bg-white rounded-xl border border-gray-100 cursor-pointer transition-all hover:bg-blue-50`}>
                  <input 
                    type="checkbox" 
                    checked={advOptions.normalizeNames} 
                    onChange={(e) => setAdvOptions({...advOptions, normalizeNames: e.target.checked})}
                    className="w-4 h-4 accent-orange-500"
                  />
                  <span className="text-[10px] font-black text-slate-800">نرمالایز اسامی (تشخیص نام/نام‌خانوادگی، اصلاح فاصله‌ها و ی/ک)</span>
                </label>

                <label className={`flex items-center gap-3 p-3 bg-white rounded-xl border border-gray-100 cursor-pointer transition-all hover:bg-emerald-50`}>
                  <input 
                    type="checkbox" 
                    checked={advOptions.correctCities !== false} 
                    onChange={(e) => setAdvOptions({...advOptions, correctCities: e.target.checked})}
                    className="w-4 h-4 accent-emerald-500"
                  />
                  <span className="text-[10px] font-black text-slate-800">🗺️ اصلاح هوشمند غلط املایی و نرمالایز شهرها و استان‌های ایران (مثلاً تبدیل عومن به فومن)</span>
                </label>

                <label className={`flex items-center gap-3 p-3 bg-white rounded-xl border border-gray-100 cursor-pointer transition-all hover:bg-blue-50`}>
                  <input 
                    type="checkbox" 
                    checked={advOptions.detectGender} 
                    onChange={(e) => setAdvOptions({...advOptions, detectGender: e.target.checked})}
                    className="w-4 h-4 accent-pink-500"
                  />
                  <span className="text-[10px] font-black text-slate-800">تشخیص جنسیت (اضافه کردن ستون جنسیت آقا/خانم به فایل خروجی)</span>
                </label>

                <label className={`flex items-center gap-3 p-3 bg-white rounded-xl border border-gray-100 cursor-pointer transition-all hover:bg-blue-50`}>
                  <input 
                    type="checkbox" 
                    checked={advOptions.validateNationalCode} 
                    onChange={(e) => setAdvOptions({...advOptions, validateNationalCode: e.target.checked})}
                    className="w-4 h-4 accent-cyan-500"
                  />
                  <span className="text-[10px] font-black text-slate-800">اعتبارسنجی کد ملی (بررسی صحت الگوریتم کد ملی و گزارش در داده‌های مشکوک)</span>
                </label>

                <label className={`flex items-center gap-3 p-3 bg-white rounded-xl border border-gray-100 cursor-pointer transition-all hover:bg-blue-50`}>
                  <input 
                    type="checkbox" 
                    checked={advOptions.includeDiscardedInfo} 
                    onChange={(e) => setAdvOptions({...advOptions, includeDiscardedInfo: e.target.checked})}
                    className="w-4 h-4 accent-indigo-500"
                  />
                  <span className="text-[10px] font-black text-slate-800">درج اطلاعات نادیده‌گرفته‌شدگان در ستون داده‌های مشکوک (پس از بازبینی)</span>
                </label>

                {[
                  { id: 'complete', title: '✨ هوشمند (کامل‌ترین و دقیق‌ترین)', desc: 'انتخاب هوشمندانه‌ی نام (ترکیب طولانی‌ترین، با جزئیات‌ترین و پرتکرارترین) و پر کردن خلاءهای سایر فیلدها' },
                  { id: 'join', title: 'تجمیع تمام مقادیر متفاوت', desc: 'ترکیب تمام داده‌های متفاوت با جداکننده بدون حذف' }
                ].map((st) => (
                  <label key={st.id} className={`block p-4 rounded-2xl border-2 cursor-pointer transition-all duration-300 relative overflow-hidden ${advOptions.strategy === st.id ? 'bg-blue-50/50 border-blue-500 shadow-[0_0_15px_rgba(59,130,246,0.15)] ring-1 ring-blue-500/20' : 'bg-white border-slate-100/80 hover:border-blue-200 hover:bg-slate-50/50 hover:shadow-sm'}`}>
                    <div className="flex items-center gap-3 mb-2">
                      <div className={`flex items-center justify-center w-5 h-5 rounded-full border transition-colors ${advOptions.strategy === st.id ? 'border-blue-600 bg-blue-600' : 'border-slate-300 bg-white'}`}>
                         {advOptions.strategy === st.id && <div className="w-2 h-2 rounded-full bg-white animate-in zoom-in" />}
                      </div>
                      <input 
                        type="radio" 
                        name="strategy" 
                        checked={advOptions.strategy === st.id} 
                        onChange={() => setAdvOptions({...advOptions, strategy: st.id as MergeStrategy})}
                        className="hidden"
                      />
                      <span className={`text-[11px] font-black transition-colors ${advOptions.strategy === st.id ? 'text-blue-900' : 'text-slate-700'}`}>{st.title}</span>
                    </div>
                    <p className={`text-[9px] mr-8 transition-colors leading-relaxed ${advOptions.strategy === st.id ? 'text-blue-700/80' : 'text-slate-400'}`}>{st.desc}</p>
                    
                    {advOptions.strategy === st.id && (
                       <div className="absolute top-0 right-0 w-16 h-16 bg-blue-500/5 rounded-bl-[100px] pointer-events-none" />
                    )}
                  </label>
                ))}
              </div>
            </div>
          </div>

          {processing && progressPercent !== undefined && (
            <div className="w-full bg-gray-100 rounded-full h-3 mb-4 overflow-hidden border border-gray-200">
              <div 
                className="bg-indigo-600 h-full transition-all duration-300 ease-out flex items-center justify-center text-[8px] text-white font-bold" 
                style={{ width: `${progressPercent}%` }}
              >
              </div>
            </div>
          )}

          <button 
            onClick={handleStart} 
            disabled={processing || files.length === 0}
            className="relative overflow-hidden w-full bg-indigo-600 text-white py-6 rounded-3xl font-black text-lg shadow-2xl active:scale-95 disabled:opacity-50 hover:bg-indigo-700 transition-all"
          >
            {processing ? (progressMsg || 'درحال تحلیل...') : 'شروع عملیات ادغام'}
          </button>
          <button onClick={onBack} className="w-full mt-4 py-3 text-gray-400 font-black text-sm hover:text-indigo-600 transition-colors">← بازگشت به آپلود فایل‌ها</button>
        </div>
      </div>
    </div>
    </>
  );
};

export default MergerMapping;
