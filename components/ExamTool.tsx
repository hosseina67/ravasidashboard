import React, { useState, useEffect } from 'react';
import { FileUp, FileCheck, Save, Trash2, Edit, Plus, Settings, Play, Download, BarChart2, CheckCircle2, XCircle, FileArchive } from 'lucide-react';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { BarChart, Bar, XAxis, YAxis, Tooltip as RechartsTooltip, Legend, ResponsiveContainer, CartesianGrid, Cell } from 'recharts';
import { saveAs } from 'file-saver';
import { ExamTemplate, ExamSubSection, ExamQuestion, ExcelRow } from '../types';
import { getAccessToken, googleSignIn } from '../services/auth';

const ExamTool: React.FC = () => {
  const [templates, setTemplates] = useState<ExamTemplate[]>([]);
  const [activeTab, setActiveTab] = useState<'manager' | 'grader'>('manager');
  
  // Manager State
  const [currentTemplate, setCurrentTemplate] = useState<Partial<ExamTemplate>>({
    name: '', questions: [], subSections: []
  });
  const [isEditingKey, setIsEditingKey] = useState(false);
  
  // Grader State
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [responsesData, setResponsesData] = useState<ExcelRow[]>([]);
  const [duplicateStrategy, setDuplicateStrategy] = useState<'keep_highest' | 'keep_latest' | 'keep_earliest'>('keep_highest');
  const [uidColumn, setUidColumn] = useState<string>('');
  const [identityColumns, setIdentityColumns] = useState<string[]>([]);
  const [processedResults, setProcessedResults] = useState<ExcelRow[]>([]);
  const [detailedResults, setDetailedResults] = useState<any[]>([]);
  const [chartData, setChartData] = useState<any[]>([]);

  useEffect(() => {
    const saved = localStorage.getItem('exam_templates');
    if (saved) {
      setTemplates(JSON.parse(saved));
    }
  }, []);

  const saveTemplates = (newTemplates: ExamTemplate[]) => {
    setTemplates(newTemplates);
    localStorage.setItem('exam_templates', JSON.stringify(newTemplates));
  };

  // --- Manager Methods ---

  const handleKeyFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const bstr = evt.target?.result;
      const wb = XLSX.read(bstr, { type: 'binary' });
      const wsname = wb.SheetNames[0];
      const ws = wb.Sheets[wsname];
      const data = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 });

      if (data.length < 2) {
        alert('فایل باید حداقل شامل دو ردیف باشد (ردیف اول سوالات، ردیف دوم کلید پاسخ)');
        return;
      }

      // Assume row 0 is header (questions), row 1 is answers
      const headers = data[0] as string[];
      const firstRowAnswers = data[1] as any[];

      const extractedQuestions: ExamQuestion[] = [];
      headers.forEach((h, idx) => {
        if (h && String(h).trim() !== '') {
          extractedQuestions.push({
            id: `q_${idx}_${Date.now()}`,
            text: String(h).trim(),
            correctAnswer: firstRowAnswers[idx] !== undefined ? String(firstRowAnswers[idx]).trim() : '',
            points: 1
          });
        }
      });

      setCurrentTemplate(prev => ({ ...prev, questions: extractedQuestions }));
      setIsEditingKey(true);
    };
    reader.readAsBinaryString(file);
    e.target.value = ''; // reset
  };

  const handleAddSubSection = () => {
    const newSection: ExamSubSection = {
      id: `sec_${Date.now()}`,
      name: 'بخش جدید',
      instructor: '',
      totalPoints: 0, // not used anymore but keeping for type
      defaultPoints: 1
    };
    setCurrentTemplate(prev => ({
      ...prev,
      subSections: [...(prev.subSections || []), newSection]
    }));
  };

  const handleUpdateSubSection = (id: string, field: keyof ExamSubSection, value: any) => {
    setCurrentTemplate(prev => ({
      ...prev,
      subSections: prev.subSections?.map(s => s.id === id ? { ...s, [field]: value } : s)
    }));
  };

  const distributePoints = (secId: string) => {
    const sec = currentTemplate.subSections?.find(s => s.id === secId);
    if (!sec) return;

    if (sec.defaultPoints === undefined) {
      alert('نمره پیش‌فرضی برای این بخش تعیین نشده است.');
      return;
    }

    setCurrentTemplate(prev => ({
      ...prev,
      questions: prev.questions?.map(q => 
        q.subSectionId === secId ? { ...q, points: sec.defaultPoints } : q
      )
    }));
  };

  const handleDeleteSubSection = (id: string) => {
    setCurrentTemplate(prev => {
      // Also remove this subsection from any questions
      const newQuestions = prev.questions?.map(q => q.subSectionId === id ? { ...q, subSectionId: undefined } : q);
      return {
        ...prev,
        subSections: prev.subSections?.filter(s => s.id !== id),
        questions: newQuestions
      };
    });
  };

  const handleSaveTemplate = () => {
    if (!currentTemplate.name) {
      alert('لطفاً نام آزمون را وارد کنید');
      return;
    }
    const newTemplate: ExamTemplate = {
      id: currentTemplate.id || `tpl_${Date.now()}`,
      name: currentTemplate.name || '',
      questions: currentTemplate.questions || [],
      subSections: currentTemplate.subSections || [],
      createdAt: currentTemplate.createdAt || Date.now(),
      duplicateStrategy,
      uidColumn,
      passingScore: currentTemplate.passingScore
    };

    let updatedTemplates;
    if (templates.some(t => t.id === newTemplate.id)) {
      updatedTemplates = templates.map(t => t.id === newTemplate.id ? newTemplate : t);
    } else {
      updatedTemplates = [...templates, newTemplate];
    }

    saveTemplates(updatedTemplates);
    setIsEditingKey(false);
    setCurrentTemplate({ name: '', questions: [], subSections: [] });
    alert('کلید آزمون با موفقیت ذخیره شد');
  };

  const handleDownloadKeyExcel = () => {
    if (!currentTemplate.questions || currentTemplate.questions.length === 0) return;
    
    const headers = currentTemplate.questions.map(q => q.text);
    const answers = currentTemplate.questions.map(q => q.correctAnswer);
    
    const ws = XLSX.utils.aoa_to_sheet([headers, answers]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "کلید");
    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Key_${currentTemplate.name || 'آزمون'}.xlsx`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleSaveKeyToDrive = async () => {
    if (!currentTemplate.questions || currentTemplate.questions.length === 0) return;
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

    if (!window.confirm(`آیا از ذخیره کلید این آزمون در گوگل درایو اطمینان دارید؟`)) return;

    const headers = currentTemplate.questions.map(q => q.text);
    const answers = currentTemplate.questions.map(q => q.correctAnswer);
    
    const ws = XLSX.utils.aoa_to_sheet([headers, answers]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "کلید");
    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

    try {
        const metadata = {
            name: `Key_${currentTemplate.name || 'آزمون'}.xlsx`,
            mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        };
        const form = new FormData();
        form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
        form.append('file', blob);

        const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: form
        });
        if (!res.ok) throw new Error('Upload failed');
        alert('کلید با موفقیت در گوگل درایو ذخیره شد!');
    } catch (e: any) {
        console.error(e);
        alert('خطا در ذخیره‌سازی کلید در گوگل درایو.');
    }
  };

  // --- Grader Methods ---

  const handleResponsesUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const bstr = evt.target?.result;
      const wb = XLSX.read(bstr, { type: 'binary' });
      const wsname = wb.SheetNames[0];
      const ws = wb.Sheets[wsname];
      const data = XLSX.utils.sheet_to_json<ExcelRow>(ws);
      setResponsesData(data);
      if (data.length > 0) {
        // Auto select uid column maybe
        const ObjectKeys = Object.keys(data[0]);
        const matched = ObjectKeys.find(c => c.includes('کد ملی') || c.includes('موبایل') || c.includes('شناسه'));
        if (matched) setUidColumn(matched);
        
        // Auto suspect some identity columns
        const potentialIds = ObjectKeys.filter(c => 
          c.includes('نام') || c.includes('ایمیل') || c.includes('استان') || 
          c.includes('شهر') || c.includes('موبایل') || c.includes('کد ملی') || c.includes('شماره')
        );
        setIdentityColumns(potentialIds);
      }
    };
    reader.readAsBinaryString(file);
    e.target.value = '';
  };

  const processGrading = () => {
    if (!selectedTemplateId) {
      alert('لطفاً یک کلید آزمون انتخاب کنید');
      return;
    }
    const template = templates.find(t => t.id === selectedTemplateId);
    if (!template) return;

    if (!uidColumn) {
      alert('لطفاً ستون شناسه یکتا را مشخص کنید');
      return;
    }

    // First assign scores to all rows
    const scoredRows = responsesData.map(row => {
      let totalScore = 0;
      const sectionScores: Record<string, number> = {};

      template.subSections.forEach(sec => {
        const secQuestions = template.questions.filter(q => q.subSectionId === sec.id);
        let secScore = 0;
        if (secQuestions.length > 0) {
          secQuestions.forEach(q => {
            const userAns = row[q.text];
            if (userAns !== undefined && String(userAns).trim() === q.correctAnswer) {
              secScore += Number(q.points ?? 1);
            }
          });
        }
        sectionScores[sec.name] = secScore;
        totalScore += secScore;
      });

      // Handle questions without a section
      const noSecQuestions = template.questions.filter(q => !q.subSectionId);
      noSecQuestions.forEach(q => {
        const userAns = row[q.text];
        if (userAns !== undefined && String(userAns).trim() === q.correctAnswer) {
          totalScore += Number(q.points ?? 1);
        }
      });

      return {
        ...row,
        _processed_total: totalScore,
        _processed_sections: sectionScores,
        _processed_uid: row[uidColumn] ? String(row[uidColumn]).trim() : Math.random().toString()
      };
    });

    // Handle duplicates
    const grouped = new Map<string, any[]>();
    scoredRows.forEach(row => {
      if (!grouped.has(row._processed_uid)) {
        grouped.set(row._processed_uid, []);
      }
      grouped.get(row._processed_uid)?.push(row);
    });

    const finalResult: ExcelRow[] = [];
    grouped.forEach((groupRows) => {
      if (groupRows.length === 1) {
        finalResult.push(groupRows[0]);
      } else {
        if (duplicateStrategy === 'keep_highest') {
          groupRows.sort((a, b) => b._processed_total - a._processed_total);
          finalResult.push(groupRows[0]);
        } else if (duplicateStrategy === 'keep_latest') {
          // Assuming array is chronologically chronological (bottom is latest)
          finalResult.push(groupRows[groupRows.length - 1]);
        } else {
          // earliest
          finalResult.push(groupRows[0]);
        }
      }
    });

    // Clean up internal fields and format for excel
    let totalExamScoreSum = 0;
    const sectionScoreSums: Record<string, number> = {};
    
    template.subSections.forEach(sec => {
      sectionScoreSums[`نمره بخش: ${sec.name} (${sec.instructor})`] = 0;
    });

    const tempDetailed: any[] = [];

    const exportable = finalResult.map(res => {
      const { _processed_total, _processed_sections, _processed_uid, ...original } = res;
      const formatted: ExcelRow = {};
      
      // Keep only identity columns along with the results
      identityColumns.forEach(idCol => {
        if (original[idCol] !== undefined) {
           formatted[idCol] = original[idCol];
        }
      });
      
      const wrongQuestionsList: number[] = [];
      const questionDetails: any[] = [];

      template.questions.forEach((q, idx) => {
        const userAns = original[q.text];
        const isCorrect = userAns !== undefined && String(userAns).trim() === q.correctAnswer;
        if (!isCorrect) {
          wrongQuestionsList.push(idx + 1);
        }
        
        const sec = template.subSections.find(s => s.id === q.subSectionId);

        questionDetails.push({
          index: idx + 1,
          text: q.text,
          sectionName: sec ? sec.name : 'بدون بخش',
          instructor: sec ? sec.instructor : '',
          userAnswer: userAns !== undefined ? String(userAns) : '',
          correctAnswer: q.correctAnswer,
          points: isCorrect ? Number(q.points ?? 1) : 0,
          status: isCorrect ? 'صحیح' : 'غلط'
        });
      });

      template.subSections.forEach(sec => {
        const colName = `نمره بخش: ${sec.name} (${sec.instructor})`;
        const score = _processed_sections[sec.name];
        formatted[colName] = score;
        sectionScoreSums[colName] += score;
      });
      formatted['نمره کل آزمون'] = _processed_total;
      totalExamScoreSum += _processed_total;
      
      formatted['شماره سوالات غلط'] = wrongQuestionsList.join('، ');

      const statusStr = (template.passingScore !== undefined && template.passingScore > 0) 
                         ? (_processed_total >= template.passingScore ? 'قبول' : 'رد') : '-';
      
      if (template.passingScore !== undefined && template.passingScore > 0) {
        formatted['وضعیت'] = statusStr;
      }

      tempDetailed.push({
        uid: _processed_uid,
        identityRow: { ...formatted },
        totalScore: _processed_total,
        status: statusStr,
        sectionScores: _processed_sections,
        wrongQuestionNumbers: wrongQuestionsList,
        questionDetails
      });
      
      return formatted;
    });

    // Add average row
    if (exportable.length > 0) {
      const avgRow: ExcelRow = {};
      if (identityColumns.length > 0) {
        avgRow[identityColumns[0]] = 'میانگین کل';
      } else {
        avgRow['نمره کل آزمون'] = 'میانگین کل';
      }
      
      template.subSections.forEach(sec => {
        const colName = `نمره بخش: ${sec.name} (${sec.instructor})`;
        avgRow[colName] = sectionScoreSums[colName] / exportable.length;
      });
      avgRow['نمره کل آزمون'] = totalExamScoreSum / exportable.length;
      
      if (template.passingScore !== undefined && template.passingScore > 0) {
        const passedCount = exportable.filter(r => r['وضعیت'] === 'قبول').length;
        avgRow['وضعیت'] = `${passedCount} قبولی از ${exportable.length}`;
      }
      exportable.push(avgRow);
    }

    // Chart Data Generation
    const cData: any[] = [];
    template.subSections.forEach(sec => {
      const avg = sectionScoreSums[`نمره بخش: ${sec.name} (${sec.instructor})`] / exportable.length;
      const maxScore = template.questions.filter(q => q.subSectionId === sec.id).reduce((sum, q) => sum + Number(q.points ?? 1), 0);
      cData.push({
        name: sec.name,
        average: Number(avg.toFixed(2)),
        maxScore: maxScore
      });
    });

    setChartData(cData);
    setDetailedResults(tempDetailed);
    setProcessedResults(exportable);
    alert('تصحیح آزمون با موفقیت انجام شد!');
  };

  const exportZipDetailed = async () => {
    if (detailedResults.length === 0) return;
    const template = templates.find(t => t.id === selectedTemplateId);
    if (!template) return;

    const zip = new JSZip();
    
    detailedResults.forEach(detail => {
      // Create detailed sheet for individual
      const wsData: any[][] = [];
      wsData.push([`کارنامه آموزشی آزمون ${template.name}`]);
      wsData.push([]);
      
      // Info
      Object.entries(detail.identityRow).forEach(([key, val]) => {
        if (key !== 'شماره سوالات غلط') { // hide wrong list from the top info, it's in the table
           wsData.push([key, val]);
        }
      });
      wsData.push([]);

      // Section averages for the user vs max possible
      wsData.push(['نام بخش', 'مدرس', 'نمره اکتسابی']);
      template.subSections.forEach(sec => {
        wsData.push([sec.name, sec.instructor, detail.sectionScores[sec.name] || 0]);
      });
      wsData.push([]);
      
      // Question Details
      wsData.push(['شماره سوال', 'متن سوال', 'بخش', 'نام استاد', 'پاسخ صحیح', 'پاسخ کاربر', 'وضعیت پاسخ', 'نمره']);
      detail.questionDetails.forEach((qd: any) => {
        wsData.push([
          qd.index, qd.text, qd.sectionName, qd.instructor, qd.correctAnswer, qd.userAnswer, qd.status, qd.points
        ]);
      });

      const ws = XLSX.utils.aoa_to_sheet(wsData);

      // Merge first row title
      if(!ws['!merges']) ws['!merges'] = [];
      ws['!merges'].push({s: {r: 0, c: 0}, e: {r: 0, c: 7}}); // Merge A1:H1

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "کارنامه");
      const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      
      const fileName = `${detail.uid}_${template.name}.xlsx`.replace(/[\\/:"*?<>|]+/g, ''); // sanitize
      zip.file(fileName, wbout);
    });

    try {
      const content = await zip.generateAsync({ type: "blob" });
      saveAs(content, `ReportCards_${template.name}_${Date.now()}.zip`);
    } catch(err) {
      console.error(err);
      alert('خطا در تولید فایل Zip');
    }
  };

  const exportExcel = () => {
    if (processedResults.length === 0) return;
    const ws = XLSX.utils.json_to_sheet(processedResults);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "نتایج");
    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Exam_Results_${Date.now()}.xlsx`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleSaveResultsToDrive = async () => {
    if (processedResults.length === 0) return;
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

    if (!window.confirm(`آیا از ذخیره پاسخ‌نامه و لیست کامل نتایج به گوگل درایو اطمینان دارید؟`)) return;

    const ws = XLSX.utils.json_to_sheet(processedResults);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "نتایج");
    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

    try {
        const metadata = {
            name: `Exam_Results_${Date.now()}.xlsx`,
            mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        };
        const form = new FormData();
        form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
        form.append('file', blob);

        const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: form
        });
        if (!res.ok) throw new Error('Upload failed');
        alert('نتایج با موفقیت در گوگل درایو ذخیره شد!');
    } catch (e: any) {
        console.error(e);
        alert('خطا در ذخیره‌سازی نتایج در گوگل درایو.');
    }
  };

  return (
    <div className="bg-white h-full w-full flex flex-col">
      <div className="flex border-b border-slate-100 bg-white sticky top-0 z-10">
        <button
          onClick={() => setActiveTab('manager')}
          className={`flex-1 py-4 px-6 text-center font-bold text-lg transition-colors ${
            activeTab === 'manager' ? 'bg-indigo-50 text-indigo-700 border-b-2 border-indigo-500' : 'text-slate-500 hover:bg-slate-50'
          }`}
        >
          مدیریت کلیدها و بخش‌ها
        </button>
        <button
          onClick={() => setActiveTab('grader')}
          className={`flex-1 py-4 px-6 text-center font-bold text-lg transition-colors ${
            activeTab === 'grader' ? 'bg-emerald-50 text-emerald-700 border-b-2 border-emerald-500' : 'text-slate-500 hover:bg-slate-50'
          }`}
        >
          تصحیح و نمره‌دهی
        </button>
      </div>

      <div className="p-6 sm:p-10">
        {activeTab === 'manager' && (
          <div className="space-y-8 animate-in fade-in">
            {!isEditingKey ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {/* Upload New Key */}
                <div className="bg-indigo-50/50 p-6 rounded-2xl border border-indigo-100">
                  <h3 className="text-xl font-bold text-indigo-900 mb-4 flex items-center gap-2">
                    <FileUp className="w-6 h-6 text-indigo-500" />
                    آپلود کلید جدید
                  </h3>
                  <p className="text-slate-600 mb-6 text-sm">
                    فایل اکسل حاوی سوالات (ردیف اول) و پاسخ‌های صحیح (ردیف دوم) را آپلود کنید.
                  </p>
                  <label className="flex items-center justify-center w-full h-32 px-4 transition bg-white border-2 border-indigo-300 border-dashed rounded-xl hover:border-indigo-400 hover:bg-indigo-50 cursor-pointer">
                    <span className="flex items-center space-x-2 space-x-reverse">
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6 text-indigo-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                      </svg>
                      <span className="font-medium text-indigo-600">انتخاب فایل اکسل</span>
                    </span>
                    <input type="file" name="file_upload" className="hidden" accept=".xlsx, .xls" onChange={handleKeyFileUpload} />
                  </label>
                </div>

                {/* List of Saved Keys */}
                <div className="bg-slate-50 p-6 rounded-2xl border border-slate-200">
                  <h3 className="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
                    <FileCheck className="w-6 h-6 text-slate-500" />
                    کلیدهای ذخیره شده
                  </h3>
                  <div className="space-y-3 max-h-64 overflow-y-auto custom-scrollbar pr-2">
                    {templates.length === 0 ? (
                      <p className="text-slate-500 text-sm italic text-center py-4">هنوز کلیدی ذخیره نشده است.</p>
                    ) : (
                      templates.map(tpl => (
                        <div key={tpl.id} className="flex items-center justify-between bg-white p-3 rounded-lg border border-slate-200 shadow-sm">
                          <div>
                            <p className="font-bold text-slate-700">{tpl.name}</p>
                            <p className="text-xs text-slate-500">{tpl.questions.length} سوال | {tpl.subSections.length} بخش</p>
                          </div>
                          <div className="flex gap-2">
                            <button 
                              onClick={() => {
                                setCurrentTemplate(tpl);
                                setIsEditingKey(true);
                              }}
                              className="text-blue-500 hover:text-blue-700 bg-blue-50 p-2 rounded-md"
                              title="ویرایش"
                            >
                              <Edit size={16} />
                            </button>
                            <button 
                              onClick={() => setTemplates(templates.filter(t => t.id !== tpl.id))}
                              className="text-red-500 hover:text-red-700 bg-red-50 p-2 rounded-md"
                              title="حذف"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            ) : (
              // Editing Key Configuration
              <div className="space-y-8 animate-in slide-in-from-bottom-4">
                <div className="flex flex-wrap items-end bg-slate-50 p-4 rounded-xl border border-slate-200 gap-4">
                  <div className="flex-1 min-w-[200px]">
                    <label className="block text-sm font-bold text-slate-700 mb-1">نام آزمون <span className="text-red-500">*</span></label>
                    <input 
                      type="text" 
                      value={currentTemplate.name || ''}
                      onChange={e => setCurrentTemplate({...currentTemplate, name: e.target.value})}
                      className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                      placeholder="مثال: آزمون جامع اردیبهشت"
                    />
                  </div>
                  <div className="w-32">
                    <label className="block text-sm font-bold text-slate-700 mb-1">حد نصاب قبولی</label>
                    <input 
                      type="number" 
                      value={currentTemplate.passingScore ?? ''}
                      onChange={e => setCurrentTemplate({...currentTemplate, passingScore: Number(e.target.value)})}
                      className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                      placeholder="مثلاً: 10"
                    />
                  </div>
                  <div className="w-32 text-center bg-indigo-100 rounded-lg border border-indigo-200 py-1.5 px-2">
                    <span className="block text-xs font-bold text-indigo-800 mb-0.5">نمره کل آزمون</span>
                    <span className="font-black text-indigo-700 text-lg">
                      {currentTemplate.questions?.reduce((sum, q) => sum + Number(q.points ?? 1), 0) || 0}
                    </span>
                  </div>
                  <div className="flex gap-2 w-full md:w-auto">
                    <button onClick={() => {
                        setIsEditingKey(false);
                        setCurrentTemplate({ name: '', questions: [], subSections: [] });
                      }} 
                      className="flex-1 md:flex-none px-4 py-2 text-slate-600 hover:bg-slate-200 bg-slate-100 rounded-lg transition"
                    >
                      انصراف
                    </button>
                    <button onClick={handleSaveTemplate} className="flex-1 md:flex-none px-4 py-2 flex items-center justify-center gap-2 text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition">
                      <Save size={18} /> ذخیره کلید
                    </button>
                    <button onClick={handleDownloadKeyExcel} className="flex-1 md:flex-none px-4 py-2 flex items-center justify-center gap-2 text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm transition">
                      <Download size={18} /> دانلود اکسل
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                  {/* SubSections Config */}
                  <div className="lg:col-span-1 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm h-fit">
                    <div className="flex items-center justify-between mb-4">
                      <h4 className="font-bold text-slate-800 text-lg">بخش‌های آزمون</h4>
                      <button onClick={handleAddSubSection} className="text-indigo-600 bg-indigo-50 p-2 rounded-lg hover:bg-indigo-100 transition">
                        <Plus size={20} />
                      </button>
                    </div>
                    {currentTemplate.subSections?.length === 0 ? (
                      <p className="text-sm text-slate-500 italic">برای گروه‌بندی سوالات و تخصیص نمرات متفاوت، بخش جدید اضافه کنید.</p>
                    ) : (
                      <div className="space-y-4">
                        {currentTemplate.subSections?.map(sec => (
                          <div key={sec.id} className="p-4 border border-slate-200 rounded-xl bg-slate-50 space-y-3 relative group">
                            <button 
                              onClick={() => handleDeleteSubSection(sec.id)}
                              className="absolute top-2 left-2 text-red-400 hover:text-red-600 opacity-0 group-hover:opacity-100 transition"
                            >
                              <Trash2 size={16} />
                            </button>
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">نام بخش</label>
                              <input 
                                type="text" value={sec.name || ''} 
                                onChange={e => handleUpdateSubSection(sec.id, 'name', e.target.value)}
                                className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm outline-none focus:border-indigo-500" 
                              />
                            </div>
                            <div className="flex gap-2">
                              <div className="w-1/2">
                                <label className="block text-xs font-semibold text-slate-600 mb-1">نام مدرس/طراح</label>
                                <input 
                                  type="text" value={sec.instructor || ''} 
                                  onChange={e => handleUpdateSubSection(sec.id, 'instructor', e.target.value)}
                                  className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm outline-none focus:border-indigo-500" 
                                />
                              </div>
                              <div className="w-1/4">
                                <label className="block text-xs font-semibold text-slate-600 mb-1">نمره پیش‌فرض</label>
                                <input 
                                  type="number" value={sec.defaultPoints ?? 1} 
                                  onChange={e => handleUpdateSubSection(sec.id, 'defaultPoints', Number(e.target.value))}
                                  className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm outline-none focus:border-indigo-500"
                                  step="0.5" 
                                />
                              </div>
                              <div className="w-1/4">
                                <label className="block text-xs font-semibold text-slate-600 mb-1">جمع نمره بخش</label>
                                <div className="w-full px-3 py-1.5 border border-slate-200 bg-slate-100/50 rounded text-sm font-bold text-slate-700 text-center">
                                  {currentTemplate.questions?.filter(q => q.subSectionId === sec.id).reduce((sum, q) => sum + Number(q.points ?? 1), 0) || 0}
                                </div>
                              </div>
                            </div>
                            <button 
                              onClick={() => distributePoints(sec.id)}
                              className="w-full mt-2 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded border border-indigo-200 transition-colors"
                            >
                              اعمال نمره پیش‌فرض روی سوالات مربوطه
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Questions List */}
                  <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
                    <div className="p-4 border-b border-slate-200 bg-slate-50">
                      <h4 className="font-bold text-slate-800 text-lg flex items-center gap-2">
                        <FileCheck className="text-emerald-600" />
                        تطبیق و ویرایش سوالات
                      </h4>
                      <p className="text-sm text-slate-500 mt-1">تعداد سوالات شناسایی شده: {currentTemplate.questions?.length}</p>
                    </div>
                    <div className="overflow-x-auto p-0">
                      <table className="w-full text-right text-sm">
                        <thead className="bg-slate-100 text-slate-600">
                          <tr>
                            <th className="p-3 font-semibold">ردیف</th>
                            <th className="p-3 font-semibold">سوال مستخرج از اکسل</th>
                            <th className="p-3 font-semibold w-48">پاسخ صحیح (قابل ویرایش)</th>
                            <th className="p-3 font-semibold w-24">امتیاز (بارم)</th>
                            <th className="p-3 font-semibold w-40">بخش مربوطه</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {currentTemplate.questions?.map((q, idx) => (
                            <tr key={q.id} className={`transition-colors ${q.subSectionId ? 'bg-indigo-50/20 hover:bg-indigo-50/40' : 'hover:bg-slate-50'}`}>
                              <td className="p-3 text-slate-500 font-mono">{idx + 1}</td>
                              <td className="p-3 font-medium text-slate-800 whitespace-normal break-words leading-relaxed max-w-sm">{q.text}</td>
                              <td className="p-3 align-top">
                                <input 
                                  type="text" 
                                  value={q.correctAnswer || ''}
                                  onChange={e => {
                                    const newQs = [...(currentTemplate.questions || [])];
                                    newQs[idx].correctAnswer = e.target.value;
                                    setCurrentTemplate({...currentTemplate, questions: newQs});
                                  }}
                                  className="w-full px-3 py-1 border border-emerald-300 rounded focus:ring-1 focus:ring-emerald-500 outline-none text-emerald-800 font-semibold bg-emerald-50"
                                />
                              </td>
                              <td className="p-3 align-top">
                                <input 
                                  type="number" 
                                  value={q.points ?? 1}
                                  onChange={e => {
                                    const newQs = [...(currentTemplate.questions || [])];
                                    newQs[idx].points = Number(e.target.value);
                                    setCurrentTemplate({...currentTemplate, questions: newQs});
                                  }}
                                  className="w-full px-2 py-1 border border-indigo-300 rounded focus:ring-1 focus:ring-indigo-500 outline-none text-center font-mono"
                                  min="0"
                                  step="0.5"
                                />
                              </td>
                              <td className="p-3 align-top">
                                <select 
                                  value={q.subSectionId || ''}
                                  onChange={e => {
                                    const newQs = [...(currentTemplate.questions || [])];
                                    const secId = e.target.value;
                                    newQs[idx].subSectionId = secId || undefined;
                                    if (secId) {
                                      const sec = currentTemplate.subSections?.find(s => s.id === secId);
                                      if (sec && sec.defaultPoints !== undefined) {
                                        newQs[idx].points = sec.defaultPoints;
                                      }
                                    }
                                    setCurrentTemplate({...currentTemplate, questions: newQs});
                                  }}
                                  className={`w-full px-2 py-2 border rounded-lg text-sm outline-none focus:ring-2 font-bold shadow-sm transition-all ${
                                    q.subSectionId ? 'bg-indigo-50 border-indigo-300 text-indigo-700 focus:ring-indigo-500' : 'bg-slate-50 border-slate-300 text-slate-600 focus:ring-indigo-500'
                                  }`}
                                >
                                  <option value="" className="text-slate-500 font-normal">بدون بخش</option>
                                  {currentTemplate.subSections?.map(s => (
                                    <option key={s.id} value={s.id} className="text-indigo-800 font-bold">{s.name}</option>
                                  ))}
                                </select>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'grader' && (
          <div className="space-y-8 animate-in fade-in">
            <div className="bg-emerald-50/30 p-6 rounded-2xl border border-emerald-100">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                
                {/* Step 1: Select Key */}
                <div className="space-y-2">
                  <label className="font-bold text-slate-800 flex items-center gap-2">
                    <span className="bg-emerald-100 text-emerald-700 w-6 h-6 rounded-full inline-flex items-center justify-center text-sm">۱</span>
                    انتخاب کلید آزمون
                  </label>
                  <select 
                    value={selectedTemplateId} 
                    onChange={e => setSelectedTemplateId(e.target.value)}
                    className="w-full p-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none bg-white"
                  >
                    <option value="">-- یک کلید را انتخاب کنید --</option>
                    {templates.map(t => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                </div>

                {/* Step 2: Upload Responses */}
                <div className="space-y-2 col-span-1 md:col-span-2">
                  <label className="font-bold text-slate-800 flex items-center gap-2">
                    <span className="bg-emerald-100 text-emerald-700 w-6 h-6 rounded-full inline-flex items-center justify-center text-sm">۲</span>
                    آپلود اکسل پاسخ‌نامه‌ها
                  </label>
                  <div className="flex gap-4">
                    <label className="flex-1 flex items-center justify-center h-12 px-4 transition bg-white border-2 border-emerald-300 border-dashed rounded-xl hover:border-emerald-400 hover:bg-emerald-50 cursor-pointer">
                      <span className="flex items-center space-x-2 space-x-reverse">
                        <FileUp className="w-5 h-5 text-emerald-600" />
                        <span className="font-medium text-emerald-600">انتخاب فایل</span>
                      </span>
                      <input type="file" className="hidden" accept=".xlsx, .xls" onChange={handleResponsesUpload} />
                    </label>
                    <div className="flex-1 flex items-center px-4 bg-white border border-slate-200 rounded-xl text-slate-600 text-sm">
                      {responsesData.length > 0 ? `${responsesData.length} ردیف آماده تصحیح` : 'فایلی انتخاب نشده'}
                    </div>
                  </div>
                </div>

              </div>

              {/* Settings for grading */}
              {responsesData.length > 0 && selectedTemplateId && (
                <div className="mt-8 pt-6 border-t border-emerald-100 animate-in slide-in-from-top-4 space-y-6">
                  <h4 className="font-bold text-slate-800 flex items-center gap-2">
                    <Settings className="w-5 h-5 text-emerald-600" />
                    تنظیمات تصحیح و رفع تکرار
                  </h4>
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-white p-5 rounded-xl border border-slate-200">
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-2">ستون شناسه یکتا (کد ملی / شماره)</label>
                      <select 
                        value={uidColumn || ''} 
                        onChange={e => setUidColumn(e.target.value)}
                        className="w-full p-2 border border-slate-300 rounded-lg focus:ring-1 focus:ring-emerald-500 outline-none"
                      >
                        <option value="">-- انتخاب کنید --</option>
                        {Object.keys(responsesData[0] || {}).map(k => (
                          <option key={k} value={k}>{k}</option>
                        ))}
                      </select>
                      <p className="text-xs text-slate-500 mt-1">برای تشخیص آزمون‌های تکراری یک فرد استفاده می‌شود.</p>
                    </div>

                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-2">سیاست مواجهه با تکرار</label>
                      <select 
                        value={duplicateStrategy} 
                        onChange={e => setDuplicateStrategy(e.target.value as any)}
                        className="w-full p-2 border border-slate-300 rounded-lg focus:ring-1 focus:ring-emerald-500 outline-none"
                      >
                        <option value="keep_highest">بالاترین نمره حفظ شود</option>
                        <option value="keep_latest">آخرین آزمون (پایین‌ترین ردیف) حفظ شود</option>
                        <option value="keep_earliest">اولین آزمون حفظ شود</option>
                      </select>
                    </div>
                  </div>

                  <div className="bg-white p-5 rounded-xl border border-slate-200">
                    <label className="block text-sm font-semibold text-slate-700 mb-3">
                      ستون‌های اطلاعات هویتی و عمومی (در خروجی حفظ می‌شوند)
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {Object.keys(responsesData[0] || {}).map(k => (
                        <label key={k} className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg text-sm cursor-pointer hover:bg-slate-100 transition">
                          <input 
                            type="checkbox" 
                            className="text-emerald-600 focus:ring-emerald-500 rounded"
                            checked={identityColumns.includes(k)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setIdentityColumns([...identityColumns, k]);
                              } else {
                                setIdentityColumns(identityColumns.filter(c => c !== k));
                              }
                            }}
                          />
                          <span className="text-slate-700">{k}</span>
                        </label>
                      ))}
                    </div>
                    <p className="text-xs text-slate-500 mt-2">ستون‌های انتخاب شده از محاسبه نمره تستی مستثنی می‌شوند، اما در فایل نهایی قابل مشاهده خواهند بود.</p>
                  </div>

                  <div className="flex justify-center pt-2">
                    <button 
                      onClick={processGrading}
                      className="px-8 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-md transition-transform transform hover:scale-105 flex items-center gap-2"
                    >
                      <Play fill="currentColor" size={20} />
                      شروع تصحیح هوشمند
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Results */}
            {processedResults.length > 0 && (
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm animate-in zoom-in-95 mt-8 space-y-8">
                
                {/* Stats & Charts */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                   <div className="lg:col-span-1 border border-slate-200 rounded-xl p-5 bg-gradient-to-br from-slate-50 to-white flex flex-col justify-center">
                     <h4 className="text-lg font-bold text-slate-700 mb-6 flex items-center gap-2">
                       <BarChart2 className="text-indigo-500" /> نمای کلی آزمون
                     </h4>
                     <div className="space-y-4">
                       <div className="flex justify-between items-center border-b border-slate-100 pb-2">
                         <span className="text-slate-500 font-medium">تعداد کل نفرات:</span>
                         <span className="font-bold text-xl text-slate-800">{detailedResults.length}</span>
                       </div>
                       <div className="flex justify-between items-center border-b border-slate-100 pb-2">
                         <span className="text-slate-500 font-medium">میانگین کل کلاس:</span>
                         <span className="font-bold text-xl text-indigo-600">
                           {detailedResults.length > 0 ? (detailedResults.reduce((sum, d) => sum + d.totalScore, 0) / detailedResults.length).toFixed(2) : 0}
                         </span>
                       </div>
                       <div className="flex justify-between items-center border-b border-slate-100 pb-2">
                         <span className="text-slate-500 font-medium">قبول / رد:</span>
                         <div className="flex items-center gap-3">
                           <span className="font-bold text-emerald-600 flex items-center gap-1"><CheckCircle2 size={16}/> {detailedResults.filter(d => d.status === 'قبول').length}</span>
                           <span className="text-slate-300">|</span>
                           <span className="font-bold text-red-500 flex items-center gap-1"><XCircle size={16}/> {detailedResults.filter(d => d.status === 'رد').length}</span>
                         </div>
                       </div>
                     </div>
                   </div>

                   <div className="lg:col-span-2 border border-slate-200 rounded-xl p-5 bg-white h-72">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis dataKey="name" tick={{fill: '#64748b', fontSize: 12, fontFamily: 'inherit'}} axisLine={{stroke: '#cbd5e1'}} tickLine={false} />
                          <YAxis tick={{fill: '#64748b', fontSize: 12, fontFamily: 'inherit'}} axisLine={false} tickLine={false} />
                          <RechartsTooltip 
                             contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontFamily: 'inherit'}}
                             cursor={{fill: '#f1f5f9'}}
                          />
                          <Legend wrapperStyle={{fontSize: '12px', paddingTop: '10px', fontFamily: 'inherit'}} />
                          <Bar dataKey="maxScore" name="نمره کل بخش" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="average" name="میانگین کلاس" fill="#6366f1" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                   </div>
                </div>

                <div>
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
                    <div>
                      <h3 className="text-xl font-black text-slate-800">جداول و کارنامه‌ها</h3>
                      <p className="text-slate-500 mt-1">تعداد نهایی ردیف‌ها پس از حذف تکرار: {detailedResults.length}</p>
                    </div>
                    <div className="flex gap-3 flex-wrap">
                      <button 
                        onClick={exportZipDetailed}
                        className="flex items-center justify-center gap-2 bg-emerald-600 text-white px-5 py-2.5 rounded-xl hover:bg-emerald-700 transition font-bold shadow-sm"
                      >
                        <FileArchive size={20} />
                        دانلود کارنامه فردی (ZIP)
                      </button>
                      <button 
                        onClick={exportExcel}
                        className="flex items-center justify-center gap-2 bg-indigo-600 text-white px-5 py-2.5 rounded-xl hover:bg-indigo-700 transition font-bold shadow-sm"
                      >
                        <Download size={20} />
                        دانلود نماینده کلاس (Excel)
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-sm text-right">
                    <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                      <tr>
                        <th className="p-3">ردیف</th>
                        {Object.keys(processedResults[0]).slice(0, 8).map(k => (
                          <th key={k} className="p-3">{k}</th>
                        ))}
                        {Object.keys(processedResults[0]).length > 8 && (
                          <th className="p-3 text-slate-400">...</th>
                        )}
                        {Object.keys(processedResults[0]).includes('وضعیت') && Object.keys(processedResults[0]).indexOf('وضعیت') >= 8 && (
                           <th className="p-3 border-r-2 border-slate-200 text-emerald-800">وضعیت</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {processedResults.slice(0, 15).map((row, idx) => (
                        <tr key={idx} className={`hover:bg-slate-50 transition-colors ${row['نمره کل آزمون'] === 'میانگین کل' ? 'bg-indigo-50/50 font-bold' : ''}`}>
                          <td className="p-3">{row['نمره کل آزمون'] === 'میانگین کل' ? '-' : idx + 1}</td>
                          {Object.keys(processedResults[0]).slice(0, 8).map(k => (
                            <td key={k} className="p-3">
                              {typeof row[k] === 'number' && typeof row[k] !== 'string' ? Number(row[k]).toFixed(2) : row[k]}
                            </td>
                          ))}
                          {Object.keys(processedResults[0]).length > 8 && (
                            <td className="p-3 text-slate-400">...</td>
                          )}
                          {Object.keys(processedResults[0]).includes('وضعیت') && Object.keys(processedResults[0]).indexOf('وضعیت') >= 8 && (
                            <td className="p-3 border-r-2 border-slate-200 font-bold">
                              {row['وضعیت'] === 'قبول' ? <span className="text-emerald-600 bg-emerald-50 px-2 py-1 rounded">قبول</span> : 
                               (row['وضعیت'] === 'رد' ? <span className="text-red-500 bg-red-50 px-2 py-1 rounded">رد</span> : row['وضعیت'])}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {processedResults.length > 15 && (
                    <div className="p-3 text-center text-slate-500 text-sm bg-slate-50 border-t border-slate-200">
                      نمایش ۱۵ ردیف اول از {processedResults.length} ردیف. برای مشاهده کامل، فایل را دانلود کنید.
                    </div>
                  )}
                </div>
              </div>
            </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default ExamTool;
