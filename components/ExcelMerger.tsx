
import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import MergerMapping from './MergerMapping';
import MergerDashboard from './MergerDashboard';
import MergerReview from './MergerReview';
import { performSmartClustering, synthesizeData, ClusteringOptions, ClusteringMode } from '../services/mergerService';
import { guessColumnType, toPersianDigits, getPersianDateString, getSmartDefault } from '../services/utils';
import { ExcelRow } from '../types';

interface Props {
  onTransferToSms: (data: ExcelRow[]) => void;
}

const ExcelMerger: React.FC<Props> = ({ onTransferToSms }) => {
  const [step, setStep] = useState<1 | 2 | 2.5 | 3>(1);
  const [files, setFiles] = useState<any[]>([]);
  const [processing, setProcessing] = useState(false);
  const [progressPercent, setProgressPercent] = useState<number | undefined>(undefined);
  const [progressMsg, setProgressMsg] = useState<string | undefined>(undefined);
  const [mergedResult, setMergedResult] = useState<any[] | null>(null);
  const [reviewClusters, setReviewClusters] = useState<any[]>([]);
  const [autoClusters, setAutoClusters] = useState<any[][]>([]);
  
  const [threshold, setThreshold] = useState(0.85);
  const [advOptions, setAdvOptions] = useState<Partial<ClusteringOptions>>({
    strategy: 'complete',
    mode: 'identity_centric',
    separator: ' | ',
    preserveStyles: false,
    minimalExport: true,
    collectSuspicious: true,
    normalizeNames: true,
    detectGender: true,
    validateNationalCode: true,
    correctCities: true
  });

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFiles = Array.from(e.target.files || []) as File[];
    if (rawFiles.length === 0) return;
    
    setProcessing(true);
    const newFiles: any[] = [];
    for (const file of rawFiles) {
      try {
        const buffer = await file.arrayBuffer();
        const wb = XLSX.read(buffer, { cellStyles: true });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const headers: string[] = [];
        
        const range = XLSX.utils.decode_range(ws['!ref'] || "A1:A1");
        for (let C = range.s.c; C <= range.e.c; ++C) {
          const cell = ws[XLSX.utils.encode_cell({ r: range.s.r, c: C })];
          headers.push(cell ? String(cell.v).trim() : `ستون ${C + 1}`);
        }

        const dataRows: any[] = [];
        for (let R = range.s.r + 1; R <= range.e.r; ++R) {
          const rowObj: any = {};
          for (let C = range.s.c; C <= range.e.c; ++C) {
            const cellRef = XLSX.utils.encode_cell({ r: R, c: C });
            const cell = ws[cellRef];
            rowObj[headers[C - range.s.c]] = cell ? { v: cell.v, s: cell.s } : { v: "" };
          }
          dataRows.push(rowObj);
        }

        const initName = headers.find((h: string) => guessColumnType(h) === 'name') || '';
        let initNameExtra = '';
        let showExtraName = false;
        
        if (initName && initName.includes('نام خانوادگی') && !initName.includes('نام و')) {
          const hasFirstNameCol = headers.find((h: string) => h.trim() === 'نام' || h.includes('نام'));
          if (hasFirstNameCol) {
            initNameExtra = hasFirstNameCol;
            showExtraName = true;
          }
        }

        newFiles.push({
          id: Math.random().toString(36).substr(2, 9),
          name: file.name.replace('.xlsx', ''),
          headers,
          data: dataRows,
          _showExtraName: showExtraName,
          mapping: {
            name: initName,
            name_extra: initNameExtra,
            phone: headers.find((h: string) => guessColumnType(h) === 'phone') || '',
            national_code: headers.find((h: string) => guessColumnType(h) === 'national_code') || '',
            province: headers.find((h: string) => guessColumnType(h) === 'province') || '',
            city: headers.find((h: string) => guessColumnType(h) === 'city') || '',
            group_name: headers.find((h: string) => guessColumnType(h) === 'group_name') || '',
          }
        });
      } catch (err: any) {
        console.error(`Error loading ${file.name}:`, err);
        const errMessage = err.message || String(err);
        if (errMessage.toLowerCase().includes("password")) {
           alert(`فایل "${file.name}" دارای رمز عبور است و نرم‌افزار نمی‌تواند آن را باز کند. لطفاً ابتدا رمز فایل اکسل را حذف کرده و مجدداً امتحان کنید.`);
        } else {
           alert(`خطا در باز کردن فایل "${file.name}". ممکن است فایل خراب یا با فرمت نامعتبر باشد.`);
        }
      }
    }
    setFiles(prev => [...prev, ...newFiles]);
    setStep(2);
    setProcessing(false);
  };

  const handleStartAnalysis = async (options: ClusteringOptions) => {
    setProcessing(true);
    setAdvOptions(options); 
    
    options.onProgress = (pct, msg) => {
       setProgressPercent(pct);
       setProgressMsg(msg);
    };

    let rawCountTotal = 0;
    files.forEach(f => {
       f.data.forEach((r:any) => rawCountTotal++)
    });

    try {
      const { finalAuto, finalReview } = await performSmartClustering(files, options);
      setAutoClusters(finalAuto);
      setReviewClusters(finalReview);
      
      if (finalReview.length > 0 && (options.mode === 'flexible' || options.collectSuspicious)) {
        setStep(2.5);
        setProcessing(false);
      } else {
        const finalReviewMembersFlagged = finalReview.map(r => 
          r.members.map((m: any) => ({ ...m, _isFromReview: true }))
        );
        const synthesized = await synthesizeData([...finalAuto, ...finalReviewMembersFlagged], files, options);
        setMergedResult({
           data: synthesized,
           totalRaw: rawCountTotal
        });
        setStep(3);
        setProcessing(false);
      }
    } catch (err) {
      console.error("خطا در پردازش:", err);
      setProcessing(false);
      alert("خطایی رخ داد. لطفا دوباره تلاش کنید.");
    }
  };

  const handleFinalizeMerge = async (options?: { applyGenderDetection: boolean, applyValidateNationalCode?: boolean, appendExportCause?: boolean }) => {
    setProcessing(true);
    setProgressPercent(10);
    setProgressMsg("در حال آماده‌سازی برای سنتز نهایی...");

    let rawCountTotal = 0;
    files.forEach(f => {
       f.data.forEach((r:any) => rawCountTotal++)
    });

    const allClusters = [...autoClusters];
    reviewClusters.forEach(cluster => {
      const isReallySeparated = cluster.decision === 'separate';
      const decisionText = isReallySeparated ? 'تفکیک شد' : 'ادغام شد';
      const reasonText = cluster.conflictReason || 'تضاد ناشناخته';
      
      let discardedInfoStr = "";
      if (cluster.decision === 'merge' && advOptions.includeDiscardedInfo) {
        const discarded = cluster.members.filter((m: any) => !m._isMaster);
        if (discarded.length > 0) {
          const details = discarded.map((m: any) => `(${m.originalName || '-'} / ${m.phone || '-'})`).join('، ');
          discardedInfoStr = ` [داده‌های حذف شده: ${details}]`;
        }
      }

      let computedFinalEdit = cluster.finalEdit;
      if (cluster.decision === 'merge') {
        const master = cluster.members.find((m: any) => m._isMaster) || cluster.members[0];
        computedFinalEdit = {
           name: getSmartDefault(cluster, 'name'),
           nc: getSmartDefault(cluster, 'nc'),
           phone: getSmartDefault(cluster, 'phone'),
           province: getSmartDefault(cluster, 'province'),
           city: getSmartDefault(cluster, 'city'),
        };
      }

      const membersWithReviewFlag = cluster.members.map((m: any) => ({ 
        ...m, 
        _isFromReview: true,
        _reviewInfo: `وضعیت: ${decisionText} (علت: ${reasonText})${discardedInfoStr}`,
        _conflictReason: reasonText,
        _finalEdit: m._isMaster ? computedFinalEdit : undefined
      }));
      
      if (cluster.decision === 'merge') {
        allClusters.push(membersWithReviewFlag);
      } else {
        // If decision is to separate, each member is a completely independent cluster
        membersWithReviewFlag.forEach((m: any) => {
          allClusters.push([m]);
        });
      }
    });
    
    const finalOptions: ClusteringOptions = { 
      ...advOptions, 
      detectGender: options?.applyGenderDetection !== undefined ? options.applyGenderDetection : advOptions.detectGender,
      validateNationalCode: options?.applyValidateNationalCode !== undefined ? options.applyValidateNationalCode : advOptions.validateNationalCode,
      appendExportCause: options?.appendExportCause,
      threshold,  
      strictProvince: true,
      strategy: advOptions.strategy || 'complete',
      mode: advOptions.mode || 'identity_centric',
      collectSuspicious: advOptions.collectSuspicious !== undefined ? advOptions.collectSuspicious : true,
      preserveStyles: advOptions.preserveStyles || false,
      minimalExport: advOptions.minimalExport !== undefined ? advOptions.minimalExport : true,
      onProgress: (pct, msg) => {
        setProgressPercent(pct);
        setProgressMsg(msg);
      }
    };

    try {
      let synthesized = await synthesizeData(allClusters, files, finalOptions);

      setMergedResult({
         data: synthesized,
         totalRaw: rawCountTotal
      });
      setStep(3);
      setProcessing(false);
    } catch (err) {
      console.error(err);
      alert('خطایی در حین پردازش رخ داد: ' + String(err));
      setProcessing(false);
    }
  };

  const handleFinalExport = (data: any[], filename: string, exportOptions?: { splitFirstLastName: boolean, appendExportCause?: boolean }) => {
    if (data.length === 0) return;

    // ترتیب‌بندی ستون‌ها بر اساس خواسته کاربر
    let fixedHeaders = ['نام و نام خانوادگی', 'جنسیت', 'کد ملی', 'شماره تماس', 'داده‌های مشکوک', 'استان', 'شهر', 'نام گروه/مجموعه', 'شاخص وفاداری'];
    if (exportOptions?.splitFirstLastName) {
      fixedHeaders = ['نام', 'نام خانوادگی', 'جنسیت', 'کد ملی', 'شماره تماس', 'داده‌های مشکوک', 'استان', 'شهر', 'نام گروه/مجموعه', 'شاخص وفاداری'];
    }
    const presenceHeaders = files.map(f => `حضور در ${f.name}`);
    const allKnownHeaders = new Set([...fixedHeaders, 'نام و نام خانوادگی', ...presenceHeaders]);
    
    // Add "علت ارجاع در بررسی" to known headers if it exists or user requested it
    const hasConflictReason = exportOptions?.appendExportCause || data.some(r => r['علت ارجاع در بررسی']?.v || r['علت ارجاع در بررسی'] || r['_conflictReason']);
    if (hasConflictReason) {
       fixedHeaders.push('علت ارجاع در بررسی');
       allKnownHeaders.add('علت ارجاع در بررسی');
    }

    const otherHeaders = Object.keys(data[0]).filter(k => !k.startsWith('_') && !allKnownHeaders.has(k));
    const finalHeadersOrder = [...fixedHeaders, ...presenceHeaders, ...otherHeaders];

    const rows = data.map(r => {
      const clean: any = {};
      
      let firstName = "";
      let lastName = "";
      let fullNameVal = r['نام و نام خانوادگی'] !== null && typeof r['نام و نام خانوادگی'] === 'object' && 'v' in r['نام و نام خانوادگی'] ? r['نام و نام خانوادگی'].v : r['نام و نام خانوادگی'];
      fullNameVal = fullNameVal ? String(fullNameVal).trim() : "";

      if (exportOptions?.splitFirstLastName && fullNameVal) {
          const parts = fullNameVal.split(/\s+/);
          if (parts.length === 1) {
             firstName = parts[0];
             lastName = "";
          } else if (parts.length === 2) {
             firstName = parts[0];
             lastName = parts[1];
          } else {
             const prefixes = ['سید', 'سیده', 'امیر', 'محمد', 'علی', 'غلام', 'ام', 'ابو', 'عبد', 'میر'];
             if (prefixes.includes(parts[0]) && parts.length > 2) {
                 firstName = parts[0] + ' ' + parts[1];
                 lastName = parts.slice(2).join(' ');
             } else {
                 firstName = parts[0];
                 lastName = parts.slice(1).join(' ');
             }
          }
      }

      finalHeadersOrder.forEach(k => {
        let val;
        
        if (k === 'نام' && exportOptions?.splitFirstLastName) {
           val = firstName;
        } else if (k === 'نام خانوادگی' && exportOptions?.splitFirstLastName) {
           val = lastName;
        } else if (k === 'علت ارجاع در بررسی') {
           val = r['علت ارجاع در بررسی'] || r['_conflictReason'] || '';
           if (typeof val === 'object' && val !== null && 'v' in val) val = val.v;
        } else {
           if (advOptions.minimalExport) {
               val = r[k] !== null && typeof r[k] === 'object' && 'v' in r[k] ? r[k].v : r[k];
           } else {
               val = r[k]?.v !== undefined ? r[k].v : r[k];
           }
        }
        
        // بهینه‌سازی شدید حجم: نریختن مقادیر خالی در آبجکت تا در اکسل سلول خالی تولید نشود
        if (val !== "" && val !== undefined && val !== null) {
          clean[k] = val;
        }
      });
      return clean;
    });

    const ws = XLSX.utils.json_to_sheet(rows, { header: finalHeadersOrder });

    if (!advOptions.minimalExport) {
      // اعمال استایل‌های سلول به صورت بهینه (فقط در صورت لزوم)
      if (advOptions.preserveStyles) {
        data.forEach((row, R) => {
          finalHeadersOrder.forEach((h, C) => {
            const cellRef = XLSX.utils.encode_cell({ r: R + 1, c: C });
            if (row[h] && row[h].s) {
              if (!ws[cellRef]) ws[cellRef] = { v: row[h].v };
              // بهینه‌سازی: فقط استایل‌های ضروری را نگه می‌داریم تا حجم فایل کم شود
              ws[cellRef].s = {
                font: row[h].s.font || {},
                fill: row[h].s.fill || {},
                alignment: row[h].s.alignment || {}
              };
            }
          });
        });
      }

      ws['!cols'] = finalHeadersOrder.map(() => ({ wpx: 130 }));
      ws['!rows'] = [{ hpt: 35 }];

      // استایل مدرن سرستون (Slate-900)
      finalHeadersOrder.forEach((h, i) => {
        const cellAddress = XLSX.utils.encode_cell({ r: 0, c: i });
        if (!ws[cellAddress]) ws[cellAddress] = { v: h };
        ws[cellAddress].s = {
          fill: { fgColor: { rgb: "0F172A" } },
          font: { color: { rgb: "FFFFFF" }, bold: true, sz: 11, name: 'Tahoma' },
          alignment: { horizontal: "center", vertical: "center" },
          border: { bottom: { style: "thick", color: { rgb: "3B82F6" } } }
        };
      });
    } else {
      ws['!cols'] = finalHeadersOrder.map(() => ({ wpx: 100 }));
    }

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Database");
    
    try {
      if (advOptions.minimalExport) {
        XLSX.writeFile(wb, `${filename}_${getPersianDateString()}.xlsx`, { bookSST: false });
      } else {
        XLSX.writeFile(wb, `${filename}_${getPersianDateString()}.xlsx`, { cellStyles: true });
      }
    } catch (error) {
      console.error('Error saving Excel file:', error);
      alert('خطا در ذخیره فایل اکسل. ممکن است حجم داده‌ها بسیار زیاد باشد. لطفا با فیلتر کردن، تعداد رکوردها را کاهش دهید.');
    }
  };

  return (
    <div className="w-full h-full flex flex-col space-y-6 pb-12 text-right" dir="rtl">
      <div className="bg-white p-6 sm:p-8 border-b-4 border-blue-600 relative overflow-hidden flex-shrink-0">
        <div className="absolute top-0 left-0 w-2 h-full bg-blue-600 opacity-20" />
        <div className="flex flex-col md:flex-row justify-between items-center gap-6">
          <div>
            <h2 className="text-4xl font-black text-gray-900 mb-2">تجمیع و پالایش هوشمند اکسل</h2>
            <p className="text-gray-500 font-bold">مدیریت دیتابیس‌های استانی با الگوریتم حذف تکرار چندلایه</p>
          </div>
          <div className="flex gap-4">
            <button 
              onClick={() => { if(confirm('کل داده‌ها پاک شوند؟')) { setStep(1); setFiles([]); setMergedResult(null); } }}
              className="bg-red-50 text-red-600 px-8 py-4 rounded-2xl font-black hover:bg-red-100 transition-all border border-red-100"
            >
              پاکسازی کل سیستم
            </button>
          </div>
        </div>
      </div>

      {step === 1 && (
        <div className="bg-white p-24 rounded-[4rem] shadow-xl border-4 border-dashed border-gray-100 flex flex-col items-center hover:border-blue-400 transition-all group relative">
          <input type="file" multiple accept=".xlsx" onChange={handleFileUpload} className="absolute inset-0 opacity-0 cursor-pointer z-10" />
          <div className="w-40 h-40 bg-blue-600 text-white rounded-[3rem] flex items-center justify-center mb-10 shadow-2xl group-hover:scale-110 transition-transform duration-500">
            <svg className="w-20 h-20" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M9 13h6m-3-3v6m-9 1V7a2 2 0 012-2h6l2 2h6a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" /></svg>
          </div>
          <h3 className="text-3xl font-black text-gray-800 mb-4">بارگذاری فایل‌های اکسل استانی</h3>
          <p className="text-gray-400 font-medium text-center max-w-md">فایل‌های مورد نظر را اینجا رها کنید.</p>
        </div>
      )}

      {step === 2 && (
        <MergerMapping 
          files={files} 
          setFiles={setFiles} 
          onAddFiles={handleFileUpload}
          onNext={handleStartAnalysis} 
          onBack={() => setStep(1)}
          threshold={threshold}
          setThreshold={setThreshold}
          processing={processing}
          progressPercent={progressPercent}
          progressMsg={progressMsg}
          advOptions={advOptions}
          setAdvOptions={setAdvOptions}
        />
      )}

      {step === 2.5 && (
        <MergerReview 
          reviewClusters={reviewClusters}
          setReviewClusters={setReviewClusters}
          onFinalize={handleFinalizeMerge}
          onBack={() => setStep(2)}
          totalFiles={files.length}
          processing={processing}
          progressPercent={progressPercent}
          progressMsg={progressMsg}
          advOptions={advOptions}
        />
      )}

      {step === 3 && mergedResult && (
        <MergerDashboard 
          mergedResult={mergedResult} 
          files={files} 
          onBack={() => setStep(2)}
          onExport={handleFinalExport}
          onTransferToSms={onTransferToSms}
          onAddMoreFiles={() => setStep(1)}
          onOpenReviewWorkspace={reviewClusters.length > 0 ? () => setStep(2.5) : undefined}
        />
      )}
    </div>
  );
};

export default ExcelMerger;
