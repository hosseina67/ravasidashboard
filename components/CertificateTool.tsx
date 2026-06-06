import React, { useState, useRef, useEffect, useCallback } from 'react';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { jsPDF } from 'jspdf';
import { TextElement, ExcelRow, PresetLayout } from '../types';
import { toPersianDigits, sanitizeFilename } from '../services/utils';
import { getAccessToken, googleSignIn } from '../services/auth';

const openFontsDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('CertificateFontsDB', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('fonts')) {
        db.createObjectStore('fonts', { keyPath: 'name' });
      }
    };
  });
};

const openTemplatesDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('CertificateTemplatesDB', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('templates')) {
        db.createObjectStore('templates', { keyPath: 'id' });
      }
    };
  });
};

const FontPicker: React.FC<{
  selectedFont: string;
  onSelect: (val: string) => void;
  customFonts: {name: string, value: string}[];
  onHover?: (val: string) => void;
}> = ({ selectedFont, onSelect, customFonts, onHover }) => {
  const [open, setOpen] = useState(false);
  const [baseFont, setBaseFont] = useState(selectedFont);

  const fonts = [
    { name: 'وزیرمتن', value: 'Vazirmatn' },
    { name: 'تاهوما', value: 'Tahoma' },
    { name: 'بی نازنین', value: 'B Nazanin' },
    { name: 'تیتر', value: 'B Titr' },
    { name: 'یکان', value: 'B Yekan' },
    { name: 'آریال', value: 'Arial' },
    ...customFonts
  ];
  
  const current = fonts.find(f => f.value === baseFont) || fonts[0];

  return (
    <div className="relative w-full">
      {open && (
        <div 
           className="fixed inset-0 z-40" 
           onClick={() => { 
             setOpen(false); 
             if (onHover) onHover(baseFont); 
           }} 
        />
      )}
      <button 
        type="button"
        onClick={() => {
          if (!open) setBaseFont(selectedFont);
          setOpen(!open);
        }}
        className="w-full relative z-50 p-2 border rounded-md text-sm cursor-pointer flex justify-between items-center bg-white"
        style={{ fontFamily: current.value }}
      >
        <span>{current.name}</span>
        <span className="text-[10px]">▼</span>
      </button>
      {open && (
        <div className="absolute z-50 top-full left-0 right-0 mt-1 max-h-60 overflow-y-auto bg-white border rounded-md shadow-xl py-1">
          {fonts.map(font => (
            <button
              key={font.value}
              className={`w-full text-right p-2 text-sm hover:bg-indigo-100 border-b border-gray-50 last:border-0 transition-colors ${baseFont === font.value ? 'bg-indigo-50 text-indigo-700 font-bold' : ''}`}
              style={{ fontFamily: font.value }}
              onMouseEnter={() => onHover && onHover(font.value)}
              onClick={() => {
                setBaseFont(font.value);
                onSelect(font.value);
                setOpen(false);
              }}
            >
              {font.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const RichTemplateEditor: React.FC<{
  value: string;
  onChange: (val: string) => void;
  fonts: {name: string, value: string}[];
  autoFocus?: boolean;
  className?: string;
  id?: string;
  style?: React.CSSProperties;
  placeholder?: string;
  rows?: number;
  onCommit?: () => void;
  elementColor?: string;
  onElementColorChange?: (val: string) => void;
  elementFontFamily?: string;
  onElementFontFamilyChange?: (val: string) => void;
  elementFontSize?: number;
  onElementFontSizeChange?: (val: number) => void;
  isBold?: boolean;
  onBoldChange?: (val: boolean) => void;
  textAlign?: string;
  onTextAlignChange?: (val: string) => void;
}> = ({ value, onChange, fonts, autoFocus, className, id, style, placeholder, rows, onCommit, elementColor, onElementColorChange, elementFontFamily, onElementFontFamilyChange, elementFontSize, onElementFontSizeChange, isBold, onBoldChange, textAlign, onTextAlignChange }) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const insertTag = (openTag: string, closeTag: string, defaultText = 'متن', stealFocus: boolean = true) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    
    const currentValue = textarea.value;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    let newTemplate = currentValue;
    let newCursorStart = start;
    let newCursorEnd = end;

    let beforeText = currentValue.substring(0, start);
    let selectedText = currentValue.substring(start, end);
    let afterText = currentValue.substring(end);

    const tagTypeMatch = openTag.match(/^<([a-z]+)/i);
    if (tagTypeMatch) {
       const tagBase = tagTypeMatch[1]; // 'c', 'f', 's', 'b', 'i'
       
       // Clean outer tags if we are re-applying over exactly the same bounds
       const regexBefore = new RegExp(`(.*)(<${tagBase}(?:=[^>]+)?>)$`);
       const regexAfter = new RegExp(`^(</${tagBase}>)(.*)`);
       
       let matched = true;
       while (matched) {
         const mB = beforeText.match(regexBefore);
         const mA = afterText.match(regexAfter);
         if (mB && mA) {
            beforeText = mB[1];
            afterText = mA[2];
         } else {
            matched = false;
         }
       }
       
       // Clean inner tags of the same type inside selectedText
       if (selectedText.length > 0) {
         const innerOpenRegex = new RegExp(`<${tagBase}(?:=[^>]+)?>`, 'g');
         const innerCloseRegex = new RegExp(`</${tagBase}>`, 'g');
         selectedText = selectedText.replace(innerOpenRegex, '').replace(innerCloseRegex, '');
       }
    }

    if (start === end) {
      newTemplate = beforeText + openTag + defaultText + closeTag + afterText;
      newCursorStart = beforeText.length + openTag.length;
      newCursorEnd = newCursorStart + defaultText.length;
    } else {
      newTemplate = beforeText + openTag + selectedText + closeTag + afterText;
      newCursorStart = beforeText.length + openTag.length;
      newCursorEnd = beforeText.length + openTag.length + selectedText.length;
    }

    textarea.value = newTemplate;
    textarea.setSelectionRange(newCursorStart, newCursorEnd);
    onChange(newTemplate);
    
    if (stealFocus) {
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
        }
      }, 10);
    }
  };

  const handleAction = (val: any, baseSetter?: (v: any) => void, inlineAction?: () => void) => {
    const textarea = textareaRef.current;
    if (textarea && textarea.selectionStart !== textarea.selectionEnd) {
      if (inlineAction) inlineAction();
    } else {
      if (baseSetter) baseSetter(val);
      else if (inlineAction) inlineAction();
    }
  };

  return (
    <div className="flex flex-col w-full border border-slate-200 rounded-lg overflow-hidden bg-white shadow-sm focus-within:border-indigo-400 focus-within:ring-1 focus-within:ring-indigo-100 transition-all duration-200" onClick={e => e.stopPropagation()}>
      <div className="flex flex-wrap gap-1 p-1 bg-slate-50 border-b border-slate-200 items-center min-h-[40px] sticky top-0 z-10 rounded-t-lg rich-editor-toolbar">
        {/* Font Family */}
        <select 
          className="text-[11px] p-1 border rounded-md bg-white cursor-pointer outline-none hover:border-indigo-300 transition-colors shadow-sm font-medium focus:border-indigo-500"
          title="فونت"
          value={elementFontFamily || ""}
          onChange={e => {
            const val = e.target.value;
            handleAction(val, onElementFontFamilyChange, () => insertTag(`<f=${val}>`, '</f>', 'متن'));
          }}
          style={{ width: '80px' }}
        >
          <option value="" disabled>فونت</option>
          {fonts.map(f => <option key={f.value} value={f.value} style={{fontFamily: f.value}}>{f.name}</option>)}
        </select>

        {/* Font Size & Presets */}
        <div className="flex bg-white border border-slate-200 rounded-md shadow-sm items-center px-1 overflow-hidden divide-x divide-slate-100 max-h-[28px] focus-within:border-indigo-400" title="سایز فونت کادر (مانند مایکروسافت ورد)">
           {/* Direct input */}
           <div className="flex items-center px-1" title="سایز دستی (بر حسب پیکسل)">
             <input 
               type="number"
               className="text-[11px] p-0.5 w-[30px] text-center outline-none bg-transparent font-semibold text-slate-800"
               value={elementFontSize || ""}
               placeholder="سایز"
               onChange={e => {
                 const val = parseInt(e.target.value);
                 if (val > 0) handleAction(val, onElementFontSizeChange, () => insertTag(`<s=${val}>`, '</s>', 'متن', false));
               }}
             />
             <span className="text-[9px] text-gray-400 font-bold select-none pointer-events-none pe-0.5">px</span>
           </div>

           {/* Presets dropdown like MS Word */}
           <div className="flex items-center bg-transparent shrink-0">
             <select
               className="text-[11px] h-6 py-0 px-0.5 bg-transparent cursor-pointer outline-none hover:text-indigo-600 font-bold text-slate-700 border-0"
               title="لیست سایزهای استاندارد"
               value={elementFontSize && [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 36, 42, 48, 64, 72].includes(elementFontSize) ? elementFontSize : ""}
               onChange={e => {
                 const val = parseInt(e.target.value);
                 if (val > 0) {
                   handleAction(val, onElementFontSizeChange, () => insertTag(`<s=${val}>`, '</s>', 'متن', false));
                 }
               }}
             >
               <option value="" disabled>▼</option>
               {[8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 36, 42, 48, 64, 72].map(s => <option key={s} value={s}>{s}</option>)}
             </select>
           </div>

           {/* Increase/Decrease buttons */}
           <div className="flex items-center ps-0.5 border-s border-slate-100 gap-[2px]">
             <button
               type="button"
               title="بزرگ کردن سایز کادر (A+)"
               onClick={() => {
                 const current = elementFontSize || 20;
                 const newValue = current + 2;
                 handleAction(newValue, onElementFontSizeChange, () => insertTag(`<s=${newValue}>`, '</s>', 'متن', false));
               }}
               className="w-4 h-5 flex items-center justify-center text-[10px] font-black hover:bg-slate-100 rounded text-slate-700 transition-colors"
             >
               A⁺
             </button>
             <button
               type="button"
               title="کوچک کردن سایز کادر (A-)"
               onClick={() => {
                 const current = elementFontSize || 20;
                 const newValue = Math.max(4, current - 2);
                 handleAction(newValue, onElementFontSizeChange, () => insertTag(`<s=${newValue}>`, '</s>', 'متن', false));
               }}
               className="w-4 h-5 flex items-center justify-center text-[10px] font-black hover:bg-slate-100 rounded text-slate-700 transition-colors"
             >
               A⁻
             </button>
           </div>
        </div>

        <div className="w-px h-5 bg-slate-300 mx-0.5"></div>

        {/* Bold Button */}
        <button 
          title="متن ضخیم"
          type="button"
          onClick={() => handleAction(!isBold, onBoldChange, () => insertTag('<b>', '</b>', 'متن'))}
          className={`w-7 h-7 flex items-center justify-center font-black font-serif border rounded-md transition-colors shadow-sm ${isBold ? 'bg-indigo-100 text-indigo-700 border-indigo-300' : 'bg-white hover:bg-slate-100'}`}
        >
          B
        </button>

        {/* Italic Button */}
        <button 
          title="ایتالیک (تکه‌ای)"
          type="button"
          onClick={() => insertTag('<i>', '</i>', 'متن')}
          className="w-7 h-7 flex items-center justify-center font-bold font-serif italic border rounded-md bg-white hover:bg-slate-100 hover:text-indigo-600 transition-colors shadow-sm"
        >
          I
        </button>

        <div className="w-px h-5 bg-slate-300 mx-0.5"></div>

        {/* Alignment */}
        {onTextAlignChange && (
          <div className="flex bg-white border rounded-md shadow-sm overflow-hidden text-slate-600">
             <button onClick={() => onTextAlignChange('right')} title="راست‌چین" type="button" className={`w-6 h-7 flex justify-center items-center font-bold text-xs ${textAlign === 'right' ? 'bg-indigo-100 text-indigo-700' : 'hover:bg-slate-100'}`}>R</button>
             <button onClick={() => onTextAlignChange('center')} title="وسط‌چین" type="button" className={`w-6 h-7 flex justify-center items-center border-x font-bold text-xs ${textAlign === 'center' ? 'bg-indigo-100 text-indigo-700' : 'hover:bg-slate-100'}`}>C</button>
             <button onClick={() => onTextAlignChange('left')} title="چپ‌چین" type="button" className={`w-6 h-7 flex justify-center items-center font-bold text-xs ${textAlign === 'left' ? 'bg-indigo-100 text-indigo-700' : 'hover:bg-slate-100'}`}>L</button>
          </div>
        )}

        <div className="w-px h-5 bg-slate-300 mx-0.5"></div>

        {/* Main/Base Color picker */}
        {onElementColorChange && (
          <div className="relative flex items-center justify-center w-7 h-7 border rounded-md transition-colors shadow-sm group bg-white hover:bg-slate-100" title="رنگ کل متن کادر (رنگ اصلی)">
            <input 
              type="color" 
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              value={elementColor || '#000000'}
              onChange={(e) => {
                onElementColorChange(e.target.value);
              }}
            />
            <div className="flex flex-col items-center justify-center pointer-events-none">
               <span className="text-[12px] font-bold h-3 leading-none transition-colors" style={{color: elementColor || '#000000'}}>A</span>
               <div className="w-3 h-0.5 mt-0.5 rounded-full" style={{backgroundColor: elementColor || '#000000'}}></div>
            </div>
          </div>
        )}

        {/* Segment/Part Color picker */}
        <div className="relative flex items-center justify-center w-7 h-7 border rounded-md transition-colors shadow-sm group bg-white hover:bg-slate-100" title="رنگ متن انتخابی (تکه‌ای)">
          <input 
            type="color" 
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            defaultValue="#ff0000"
            onChange={(e) => {
              const textarea = textareaRef.current;
              if (textarea) {
                if (textarea.selectionStart !== textarea.selectionEnd) {
                  insertTag(`<c=${e.target.value}>`, '</c>', 'متن', false);
                } else {
                  insertTag(`<c=${e.target.value}>`, '</c>', 'متن رنگی', false);
                }
              }
            }}
          />
          <div className="flex flex-col items-center justify-center pointer-events-none">
             <span className="text-[12px] font-bold h-3 leading-none transition-colors bg-gradient-to-r from-red-500 via-green-500 to-blue-500 bg-clip-text text-transparent">A</span>
             <div className="w-3 h-0.5 mt-0.5 rounded-full bg-gradient-to-r from-red-500 via-green-500 to-blue-500"></div>
          </div>
        </div>

        {onCommit && (
          <button 
            type="button" 
            onClick={onCommit} 
            className="mr-auto ml-1 bg-green-500 text-white px-3 py-1 rounded-md text-[10px] font-bold shadow-sm hover:bg-green-600 transition-colors flex items-center gap-1"
          >
            تایید ✓
          </button>
        )}
      </div>
      <textarea
        ref={textareaRef}
        id={id}
        autoFocus={autoFocus}
        className={`w-full p-2 bg-transparent outline-none resize-y placeholder:text-gray-300 ${className || ''}`}
        style={{ 
          color: elementColor, 
          fontFamily: elementFontFamily || 'Vazirmatn',
          fontWeight: isBold ? 'bold' : 'normal', 
          textAlign: (textAlign as any) || 'right', 
          fontSize: id === 'template-textarea' ? '15px' : (elementFontSize ? `${elementFontSize}px` : undefined), 
          ...style 
        }}
        value={value}
        rows={rows || 3}
        onChange={e => onChange(e.target.value)}
        onBlur={e => {
           if (onCommit && !(e.relatedTarget as HTMLElement)?.closest?.('.rich-editor-toolbar')) {
              setTimeout(onCommit, 200);
           }
        }}
        placeholder={placeholder || "متن خود را اینجا وارد کنید..."}
        dir="auto"
      />
    </div>
  );
};

const CertificateTool: React.FC = () => {
  const [template, setTemplate] = useState<HTMLImageElement | null>(null);
  const [excelData, setExcelData] = useState<ExcelRow[]>([]);
  const [excelColumns, setExcelColumns] = useState<string[]>([]);
  const [textElements, setTextElements] = useState<TextElement[]>([]);
  useEffect(() => {
    const saved = localStorage.getItem('cert_text_elements');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setTextElements(parsed.map(el => ({ ...el, template: el.template || el.text || "متن نمونه" })));
        }
      } catch(e) {}
    }
  }, []);

  useEffect(() => {
    if (textElements.length > 0) {
      localStorage.setItem('cert_text_elements', JSON.stringify(textElements));
    }
  }, [textElements]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingElementId, setEditingElementId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState('');
  const [showFinalModal, setShowFinalModal] = useState(false);
  const [filenameColumn, setFilenameColumn] = useState('');
  const [outputFormat, setOutputFormat] = useState<'png' | 'jpeg' | 'pdf'>('png');
  const [exportQuality, setExportQuality] = useState<'high' | 'medium' | 'low'>('medium');
  const [progress, setProgress] = useState<{current: number, total: number, label: string} | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const finalCanvasRef = useRef<HTMLCanvasElement>(null);

  const [fonts] = useState([
    { name: 'وزیرمتن', value: 'Vazirmatn' },
    { name: 'سیستم', value: 'Tahoma' }
  ]);

  const [customFonts, setCustomFonts] = useState<{name: string, value: string}[]>([]);
  const [savedTemplates, setSavedTemplates] = useState<{id: string, name: string, dataUrl: string}[]>([]);
  const [previewScale, setPreviewScale] = useState(1);
  const [presets, setPresets] = useState<PresetLayout[]>([]);
  const [showPresetsMenu, setShowPresetsMenu] = useState(false);
  const [showTemplatesMenu, setShowTemplatesMenu] = useState(false);

  useEffect(() => {
    const savedPresets = localStorage.getItem('cert_layout_presets');
    if (savedPresets) {
      try {
        setPresets(JSON.parse(savedPresets));
      } catch(e) {}
    }
  }, []);

  useEffect(() => {
    const loadStoredFonts = async () => {
      try {
        const db = await openFontsDB();
        const tx = db.transaction('fonts', 'readonly');
        const store = tx.objectStore('fonts');
        const req = store.getAll();
        req.onsuccess = async () => {
          const storedFonts = req.result as { name: string, dataUrl: string }[];
          const loaded: { name: string, value: string }[] = [];
          for (const f of storedFonts) {
            try {
              const font = new FontFace(f.name, `url(${f.dataUrl})`);
              await font.load();
              document.fonts.add(font);
              loaded.push({ name: f.name, value: f.name });
            } catch (err) {
              console.error('Failed to register stored font:', f.name, err);
            }
          }
          if (loaded.length > 0) {
            setCustomFonts(loaded);
          }
        };
      } catch (e) {
        console.error('IndexedDB load error:', e);
      }
    };
    
    const loadStoredTemplates = async () => {
      try {
        const db = await openTemplatesDB();
        const tx = db.transaction('templates', 'readonly');
        const store = tx.objectStore('templates');
        const req = store.getAll();
        req.onsuccess = () => {
          setSavedTemplates(req.result as {id: string, name: string, dataUrl: string}[]);
        };
      } catch (e) {
        console.error('Templates IndexedDB load error:', e);
      }
    };

    loadStoredFonts();
    loadStoredTemplates();
  }, []);

  const savePreset = () => {
    const name = prompt('نام این قالب/آرشیو را وارد کنید (مثلا: مدرک مقدماتی):');
    if (!name) return;
    const newPreset: PresetLayout = {
      id: Math.random().toString(36).substr(2, 9),
      name,
      elements: [...textElements]
    };
    const updated = [...presets, newPreset];
    setPresets(updated);
    localStorage.setItem('cert_layout_presets', JSON.stringify(updated));
    alert('قالب با موفقیت ذخیره شد.');
  };

  const loadPreset = (preset: PresetLayout) => {
    if (confirm('تغییرات فعلی شما با کادرهای این قالب جایگزین خواهد شد. ادامه می‌دهید؟')) {
      setTextElements(preset.elements);
      setSelectedId(null);
      setShowPresetsMenu(false);
    }
  };
  
  const deletePreset = (presetId: string) => {
    if (confirm('آیا از حذف این قالب اطمینان دارید؟')) {
      const updated = presets.filter(p => p.id !== presetId);
      setPresets(updated);
      localStorage.setItem('cert_layout_presets', JSON.stringify(updated));
    }
  };

  const selectedElement = textElements.find(el => el.id === selectedId);

  const handleFontUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      const fontName = file.name.split('.')[0].replace(/[^a-zA-Z0-9]/g, '');
      const dataUrl = event.target?.result as string;
      try {
        const font = new FontFace(fontName, `url(${dataUrl})`);
        await font.load();
        document.fonts.add(font);
        
        // Save to IndexedDB
        try {
          const db = await openFontsDB();
          const tx = db.transaction('fonts', 'readwrite');
          const store = tx.objectStore('fonts');
          store.put({ name: fontName, dataUrl });
        } catch (dbErr) {
          console.error("Failed to save to IndexedDB:", dbErr);
        }

        setCustomFonts(prev => {
          if (prev.some(f => f.value === fontName)) return prev;
          return [...prev, { name: fontName, value: fontName }];
        });
        if (selectedId) updateElement(selectedId, { fontFamily: fontName });
      } catch (err) {
        alert('خطا در بارگذاری فونت. بررسی کنید که فایل ttf یا woff معتبر باشد.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleInsertVariable = (col: string) => {
    const textarea = document.getElementById('template-textarea') as HTMLTextAreaElement;
    if (!textarea || !selectedId || !selectedElement) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const val = selectedElement.template;
    
    if (typeof start !== 'number' || typeof end !== 'number') {
      updateElement(selectedId, { template: val + ` {{${col}}}` });
      return;
    }
    
    const before = val.substring(0, start);
    const after = val.substring(end);
    const newText = `${before}{{${col}}}${after}`;
    updateElement(selectedId, { template: newText });
    
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + col.length + 4, start + col.length + 4);
    }, 0);
  };

  const handleTemplateUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const templateName = file.name.split('.')[0];
    const reader = new FileReader();
    reader.onload = async (event) => {
      const img = new Image();
      const dataUrl = event.target?.result as string;
      img.onload = () => setTemplate(img);
      img.src = dataUrl;
      
      const newTemplate = { id: Math.random().toString(36).substr(2, 9), name: templateName, dataUrl };
      setSavedTemplates(prev => [...prev, newTemplate]);
      
      try {
        const db = await openTemplatesDB();
        const tx = db.transaction('templates', 'readwrite');
        const store = tx.objectStore('templates');
        store.put(newTemplate);
      } catch (err) {
        console.error('Failed to save template to IndexedDB:', err);
      }
    };
    reader.readAsDataURL(file);
  };
  
  const loadSavedTemplate = (dataUrl: string) => {
    const img = new Image();
    img.onload = () => setTemplate(img);
    img.src = dataUrl;
  };
  
  const deleteSavedTemplate = async (templateId: string) => {
    if (confirm('آیا از حذف این تصویر پس‌زمینه اطمینان دارید؟')) {
      try {
        const db = await openTemplatesDB();
        const tx = db.transaction('templates', 'readwrite');
        const store = tx.objectStore('templates');
        store.delete(templateId);
        setSavedTemplates(prev => prev.filter(t => t.id !== templateId));
      } catch (err) {
        console.error('Failed to delete template from IndexedDB:', err);
      }
    }
  };

  const handleExcelUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const data = new Uint8Array(event.target?.result as ArrayBuffer);
      const workbook = XLSX.read(data, { type: 'array' });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const json = XLSX.utils.sheet_to_json(sheet) as ExcelRow[];
      setExcelData(json);
      if (json.length > 0) {
        const cols = Object.keys(json[0]);
        setExcelColumns(cols);
        const ncCol = cols.find(c => c.includes('ملی') || c.includes('nc') || c.includes('national'));
        if (ncCol) setFilenameColumn(ncCol);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const estimateHeight = (el: TextElement, rowData: ExcelRow | null) => {
    if (el.height !== undefined && el.height > 0) {
      return el.height;
    }
    let text = rowData ? el.template.replace(/\{\{([^}]+)\}\}/g, (_, p1) => (rowData[p1.trim()] != null ? rowData[p1.trim()] : '')) : el.template;
    const cleanText = text.replace(/<\/?[bfcs][^>]*>|\*\*|<\/?[bi]>/gi, '');
    const convertedText = toPersianDigits(cleanText);
    const paragraphs = convertedText.split('\n');
    let lineCount = 0;
    paragraphs.forEach(seg => {
      const words = seg.split(' ');
      let currentLineWidth = 0;
      let wordsInLine = 0;
      // Approximate avg character width
      const avgCharW = el.fontSize * 0.55; 
      for (let n = 0; n < words.length; n++) {
        const wordW = words[n].length * avgCharW;
        if (currentLineWidth + wordW > el.maxWidth && wordsInLine > 0) {
          lineCount++;
          currentLineWidth = wordW;
          wordsInLine = 1;
        } else {
          currentLineWidth += wordW;
          wordsInLine++;
        }
      }
      if (wordsInLine > 0) {
        lineCount++;
      }
    });
    return Math.max(1, lineCount) * el.fontSize * (el.lineHeight || 1.5);
  };

  const addTextBox = () => {
    if (!template) return;
    const newEl: TextElement = {
      id: Math.random().toString(36).substr(2, 9),
      template: "متن نمونه",
      x: template.naturalWidth / 2,
      y: template.naturalHeight / 3,
      fontSize: 50,
      color: '#000000',
      rotation: 0,
      fontFamily: 'Vazirmatn',
      textAlign: 'right',
      maxWidth: 800,
      lineHeight: 1.5
    };
    setTextElements(prev => [...prev, newEl]);
    setSelectedId(newEl.id);
  };

  const wrapText = (
    ctx: CanvasRenderingContext2D, 
    text: string, 
    x: number, 
    y: number, 
    maxWidth: number, 
    lineHeight: number, 
    textAlign: string, 
    elFontSize: number, 
    elFontFamily: string, 
    elIsBold?: boolean, 
    fillColor?: string,
    customHeight?: number,
    borderRadius?: number,
    rootColor?: string,
    scale: number = 1
  ) => {
    const paragraphs = text.split('\n');
    const lines: { words: { cleanWord: string, isBold: boolean, width: number, fontFamily: string, color: string, fontSize: number }[], totalWidth: number }[] = [];

    // Lexer to parse tags and extract styled words
    paragraphs.forEach(seg => {
      let currentLineWords: { cleanWord: string, isBold: boolean, width: number, fontFamily: string, color: string, fontSize: number }[] = [];
      let currentLineWidth = 0;
      
      let curBold = !!elIsBold;
      let curFont = elFontFamily;
      let curColor = rootColor || '#000';
      let curFontSize = elFontSize;
      
      // Tokenize by spaces and tags
      const tokens = seg.split(/(<\/?[bfcs][^>]*>|\*\*|<\/?[bi]>)/i);
      
      for (const p of tokens) {
        if (!p) continue;
        const lower = p.toLowerCase();
        if (lower === '<b>' || lower === '**' || lower === '<i>') { curBold = true; }
        else if (lower === '</b>' || lower === '</i>') { curBold = false; }
        else if (lower.startsWith('<f=')) {
          const match = p.match(/<f=['"]?([^>'"\n]+?)['"]?>/i);
          if (match) curFont = match[1];
        }
        else if (lower === '</f>') { curFont = elFontFamily; }
        else if (lower.startsWith('<c=')) {
          const match = p.match(/<c=['"]?([^>'" ]+)['"]?>/i);
          if (match) curColor = match[1];
        }
        else if (lower === '</c>') { curColor = rootColor || '#000'; }
        else if (lower.startsWith('<s=')) {
          const match = p.match(/<s=['"]?(\d+)['"]?>/i);
          if (match) curFontSize = parseInt(match[1]) * scale;
        }
        else if (lower === '</s>') { curFontSize = elFontSize; }
        else if (lower.startsWith('</') || lower.startsWith('<')) {
          // ignore other unbalanced or unknown tags
        }
        else {
          const cleanP = toPersianDigits(p);
          const words = cleanP.split(/(\s+)/);
          for (const w of words) {
            if (w.length === 0) continue;
            ctx.font = `${curBold ? 'bold ' : ''}${curFontSize}px ${curFont}`;
            const wWidth = ctx.measureText(w).width;
            
            if (w.trim().length === 0) {
              // It's just spaces
              if (currentLineWidth + wWidth > maxWidth && currentLineWords.length > 0) {
                // If spaces exceed, we just wrap
                lines.push({ words: currentLineWords, totalWidth: currentLineWidth });
                currentLineWords = [];
                currentLineWidth = 0;
              } else {
                currentLineWords.push({ cleanWord: w, isBold: curBold, width: wWidth, fontFamily: curFont, color: curColor, fontSize: curFontSize });
                currentLineWidth += wWidth;
              }
            } else {
              // It's a word
              if (currentLineWidth + wWidth > maxWidth && currentLineWords.length > 0) {
                // Only wrap if it's not the very first word in the visual line
                let trailingSpaceWidth = 0;
                if (currentLineWords.length > 0 && currentLineWords[currentLineWords.length - 1].cleanWord.trim() === '') {
                  trailingSpaceWidth = currentLineWords[currentLineWords.length - 1].width;
                  currentLineWords.pop();
                }
                lines.push({ words: currentLineWords, totalWidth: currentLineWidth - trailingSpaceWidth });
                currentLineWords = [{ cleanWord: w, isBold: curBold, width: wWidth, fontFamily: curFont, color: curColor, fontSize: curFontSize }];
                currentLineWidth = wWidth;
              } else {
                currentLineWords.push({ cleanWord: w, isBold: curBold, width: wWidth, fontFamily: curFont, color: curColor, fontSize: curFontSize });
                currentLineWidth += wWidth;
              }
            }
          }
        }
      }
      
      // Trim trailing space from last line of paragraph
      if (currentLineWords.length > 0 && currentLineWords[currentLineWords.length - 1].cleanWord.trim() === '') {
        currentLineWidth -= currentLineWords[currentLineWords.length - 1].width;
        currentLineWords.pop();
      }
      if (currentLineWords.length > 0) {
        lines.push({ words: currentLineWords, totalWidth: currentLineWidth });
      }
    });

    const totalHeight = lines.length * lineHeight;
    const rectH = customHeight !== undefined ? customHeight : totalHeight;
    let startY = y - totalHeight / 2 + lineHeight / 2;

    if (fillColor) {
      ctx.save();
      ctx.fillStyle = fillColor;
      const paddingX = 12;
      const paddingY = 8;
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(
          x - maxWidth / 2 - paddingX,
          y - rectH / 2 - paddingY,
          maxWidth + paddingX * 2,
          rectH + paddingY * 2,
          Math.max(0, borderRadius || 0)
        );
      } else {
        ctx.rect(
          x - maxWidth / 2 - paddingX,
          y - rectH / 2 - paddingY,
          maxWidth + paddingX * 2,
          rectH + paddingY * 2
        );
      }
      ctx.fill();
      ctx.restore();
    }

    lines.forEach((lineObj, i) => {
      const curY = startY + (i * lineHeight);
      let currentX = x;

      // Extract non-space words for justified calculation
      const textWords = lineObj.words.filter(w => w.cleanWord.trim().length > 0);
      const spaces = lineObj.words.filter(w => w.cleanWord.trim().length === 0);
      let extraSpacePerSlot = 0;

      if (textAlign === 'justify' && i < lines.length - 1 && textWords.length > 1) {
         const totalTextWidth = textWords.reduce((sum, w) => sum + w.width, 0);
         const sltCnt = textWords.length - 1;
         const remainingSpace = maxWidth - totalTextWidth;
         // overwrite spaces width conceptually
         extraSpacePerSlot = remainingSpace / sltCnt;
         currentX = x + maxWidth / 2;
      } else if (textAlign === 'left') {
         currentX = x - maxWidth / 2 + lineObj.totalWidth;
      } else if (textAlign === 'right') {
         currentX = x + maxWidth / 2;
      } else {
         currentX = x + lineObj.totalWidth / 2;
      }

      ctx.textAlign = 'right';
      
      let textWordIdx = 0;
      for (let j = 0; j < lineObj.words.length; j++) {
        const w = lineObj.words[j];
        if (w.cleanWord.trim().length === 0) {
          if (textAlign === 'justify' && i < lines.length - 1 && textWords.length > 1) {
            // we ignore the literal space object width, and advance by extraSpacePerSlot
            if (textWordIdx < textWords.length) currentX -= extraSpacePerSlot;
          } else {
            currentX -= w.width; // normal right-to-left
          }
        } else {
          ctx.font = `${w.isBold ? 'bold ' : ''}${w.fontSize}px ${w.fontFamily}`;
          ctx.fillStyle = w.color;
          ctx.fillText(w.cleanWord, currentX, curY);
          currentX -= w.width;
          textWordIdx++;
        }
      }
    });
  };

  const drawText = useCallback((ctx: CanvasRenderingContext2D, el: TextElement, rowData: ExcelRow | null, scale = 1) => {
    if (el.isVisible === false) return;
    const text = rowData ? el.template.replace(/\{\{([^}]+)\}\}/g, (_, p1) => (rowData[p1.trim()] != null ? rowData[p1.trim()] : '')) : el.template;
    ctx.save();
    ctx.translate(el.x * scale, el.y * scale);
    ctx.rotate(el.rotation * Math.PI / 180);
    ctx.textBaseline = 'middle';
    ctx.direction = 'rtl';
    wrapText(
      ctx, 
      text, 
      0, 
      0, 
      el.maxWidth * scale, 
      el.fontSize * el.lineHeight * scale, 
      el.textAlign, 
      el.fontSize * scale, 
      el.fontFamily, 
      el.isBold, 
      el.fillColor,
      el.height !== undefined ? el.height * scale : undefined,
      el.borderRadius ? el.borderRadius * scale : 0,
      el.color,
      scale
    );
    ctx.restore();
  }, []);

  const renderPreview = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || !template) return;

    const scaleRaw = Math.min((container.clientWidth || 800) / (template.naturalWidth || 800), (container.clientHeight || 600) / (template.naturalHeight || 600));
    const scale = isFinite(scaleRaw) && scaleRaw > 0 ? scaleRaw : 1;
    canvas.width = (template.naturalWidth || 800) * scale;
    canvas.height = (template.naturalHeight || 600) * scale;
    setPreviewScale(scale);
    
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(template, 0, 0, canvas.width, canvas.height);
    textElements.forEach(el => drawText(ctx, el, excelData[0] || null, scale));
  }, [template, textElements, excelData, drawText]);

  useEffect(() => {
    renderPreview();
  }, [renderPreview]);

  const updateElement = (id: string, props: Partial<TextElement>) => {
    setTextElements(prev => prev.map(el => el.id === id ? { ...el, ...props } : el));
  };

  const handleInteraction = (
    e: React.MouseEvent,
    id: string,
    action: 'move' | 'rotate' | 'resize' | 'resize-edge' | 'resize-width' | 'resize-height' | 'resize-corner'
  ) => {
    e.stopPropagation();
    setSelectedId(id);
    const element = textElements.find(el => el.id === id);
    if (!element || !template) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const scale = canvas.width / template.naturalWidth;
    const startX = e.clientX;
    const startY = e.clientY;
    const initialElX = element.x;
    const initialElY = element.y;
    const initialRot = element.rotation;
    const initialWidth = element.maxWidth;
    const initialFontSize = element.fontSize;
    const initialHeight = element.height !== undefined ? element.height : estimateHeight(element, excelData[0] || null);
    const canvasRect = canvas.getBoundingClientRect();
    const centerX = (element.x * scale) + canvasRect.left;
    const centerY = (element.y * scale) + canvasRect.top;

    const onMove = (moveEvent: MouseEvent) => {
      if (action === 'move') {
        updateElement(id, {
          x: initialElX + (moveEvent.clientX - startX) / scale,
          y: initialElY + (moveEvent.clientY - startY) / scale
        });
      } else if (action === 'rotate') {
        const angle = Math.atan2(moveEvent.clientY - centerY, moveEvent.clientX - centerX) * 180 / Math.PI;
        const startAngle = Math.atan2(startY - centerY, startX - centerX) * 180 / Math.PI;
        updateElement(id, { rotation: initialRot + (angle - startAngle) });
      } else if (action === 'resize-edge' || action === 'resize-width') {
        const mouseX = (moveEvent.clientX - canvasRect.left) / scale;
        const distanceToCenter = Math.abs(mouseX - initialElX);
        updateElement(id, { maxWidth: Math.max(50, distanceToCenter * 2) });
      } else if (action === 'resize-height') {
        const mouseY = (moveEvent.clientY - canvasRect.top) / scale;
        const distanceToCenterY = Math.abs(mouseY - initialElY);
        updateElement(id, { height: Math.max(20, Math.round(distanceToCenterY * 2)) });
      } else if (action === 'resize' || action === 'resize-corner') {
        const mouseX = (moveEvent.clientX - canvasRect.left) / scale;
        const mouseY = (moveEvent.clientY - canvasRect.top) / scale;
        const distanceToCenterX = Math.abs(mouseX - initialElX);
        const distanceToCenterY = Math.abs(mouseY - initialElY);
        updateElement(id, {
          maxWidth: Math.max(50, Math.round(distanceToCenterX * 2)),
          height: Math.max(20, Math.round(distanceToCenterY * 2))
        });
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startBatchProcess = async () => {
    if (!template || excelData.length === 0) return alert('ابتدا قالب و فایل اکسل را بارگذاری کنید.');
    setShowFinalModal(true);
    setTimeout(() => {
      const canvas = finalCanvasRef.current;
      if (!canvas) return;
      const scale = 0.5;
      canvas.width = template.naturalWidth * scale;
      canvas.height = template.naturalHeight * scale;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(template, 0, 0, canvas.width, canvas.height);
        textElements.forEach(el => drawText(ctx, el, excelData[0], scale));
      }
    }, 100);
  };

  const generateAndDownload = async () => {
    setShowFinalModal(false);
    setLoading(true);
    setProgress({ current: 0, total: excelData.length, label: 'آماده‌سازی برای پردازش است...' });
    const zip = new JSZip();

    const scaleConfig = { low: 0.4, medium: 0.7, high: 1.0 };
    const exportScale = scaleConfig[exportQuality];

    const canvas = document.createElement('canvas');
    canvas.width = template!.naturalWidth * exportScale;
    canvas.height = template!.naturalHeight * exportScale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    for (let i = 0; i < excelData.length; i++) {
      if (i % 5 === 0) {
        await new Promise(r => setTimeout(r, 0));
      }
      setProgress({ current: i + 1, total: excelData.length, label: `پردازش ردیف ${i + 1} از ${excelData.length}` });

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(template!, 0, 0, canvas.width, canvas.height);
      const row = excelData[i];

      textElements.forEach(el => drawText(ctx, el, row, exportScale));

      const name = filenameColumn ? sanitizeFilename(row[filenameColumn] || `cert_${i}`) : `cert_${i}`;
      
      if (outputFormat === 'pdf') {
        const compressPdf = true;
        const imgQuality = exportQuality === 'high' ? 0.95 : (exportQuality === 'medium' ? 0.8 : 0.6);
        const pdf = new jsPDF({ 
          orientation: canvas.width > canvas.height ? 'l' : 'p', 
          unit: 'px', 
          format: [canvas.width, canvas.height],
          compress: compressPdf
        });
        const imgData = canvas.toDataURL('image/jpeg', imgQuality);
        pdf.addImage(imgData, 'JPEG', 0, 0, canvas.width, canvas.height, undefined, 'FAST');
        zip.file(`${name}.pdf`, pdf.output('blob'));
      } else {
        const imgQuality = exportQuality === 'high' ? 1.0 : (exportQuality === 'medium' ? 0.8 : 0.6);
        const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, `image/${outputFormat}`, imgQuality));
        if (blob) zip.file(`${name}.${outputFormat}`, blob);
      }
    }

    setProgress(prev => ({ current: excelData.length, total: excelData.length, label: "در حال بسته‌بندی فایل ZIP نهایی (ممکن است طول بکشد)..." }));
    await new Promise(r => setTimeout(r, 50));
    
    const content = await zip.generateAsync({ 
        type: 'blob',
        compression: 'STORE'
    });
    saveAs(content, `certificates_${new Date().getTime()}.zip`);
    setProgress(null);
    setLoading(false);
  };

  const generateAndSaveToDrive = async () => {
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

    if (!window.confirm(`آیا از پردازش و ذخیره گواهینامه‌ها مستقیماً در گوگل درایو اطمینان دارید؟`)) return;

    setShowFinalModal(false);
    setLoading(true);
    setProgress({ current: 0, total: excelData.length, label: 'آماده‌سازی برای پردازش است...' });
    const zip = new JSZip();

    const scaleConfig = { low: 0.4, medium: 0.7, high: 1.0 };
    const exportScale = scaleConfig[exportQuality];

    const canvas = document.createElement('canvas');
    canvas.width = template!.naturalWidth * exportScale;
    canvas.height = template!.naturalHeight * exportScale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    for (let i = 0; i < excelData.length; i++) {
      if (i % 5 === 0) {
        await new Promise(r => setTimeout(r, 0));
      }
      setProgress({ current: i + 1, total: excelData.length, label: `پردازش ردیف ${i + 1} از ${excelData.length}` });

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(template!, 0, 0, canvas.width, canvas.height);
      const row = excelData[i];

      textElements.forEach(el => drawText(ctx, el, row, exportScale));

      const name = filenameColumn ? sanitizeFilename(row[filenameColumn] || `cert_${i}`) : `cert_${i}`;
      
      if (outputFormat === 'pdf') {
        const compressPdf = true;
        const imgQuality = exportQuality === 'high' ? 0.95 : (exportQuality === 'medium' ? 0.8 : 0.6);
        const pdf = new jsPDF({ 
          orientation: canvas.width > canvas.height ? 'l' : 'p', 
          unit: 'px', 
          format: [canvas.width, canvas.height],
          compress: compressPdf
        });
        const imgData = canvas.toDataURL('image/jpeg', imgQuality);
        pdf.addImage(imgData, 'JPEG', 0, 0, canvas.width, canvas.height, undefined, 'FAST');
        zip.file(`${name}.pdf`, pdf.output('blob'));
      } else {
        const imgQuality = exportQuality === 'high' ? 1.0 : (exportQuality === 'medium' ? 0.8 : 0.6);
        const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, `image/${outputFormat}`, imgQuality));
        if (blob) zip.file(`${name}.${outputFormat}`, blob);
      }
    }

    setProgress(prev => ({ current: excelData.length, total: excelData.length, label: "در حال بسته‌بندی فایل ZIP نهایی..." }));
    await new Promise(r => setTimeout(r, 50));
    
    const content = await zip.generateAsync({ 
        type: 'blob',
        compression: 'STORE'
    });

    setProgress(prev => ({ current: excelData.length, total: excelData.length, label: "در حال انتقال به گوگل درایو..." }));

    try {
        const metadata = {
            name: `certificates_${new Date().getTime()}.zip`,
            mimeType: 'application/zip'
        };
        const form = new FormData();
        form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
        form.append('file', content);

        const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: form
        });
        if (!res.ok) throw new Error('Upload failed');
        alert('موفقیت‌آمیز! فایل ZIP در پوشه گوگل درایو شما ذخیره شد.');
    } catch (e: any) {
        console.error(e);
        alert('خطا در ذخیره‌سازی در گوگل درایو.');
    } finally {
        setProgress(null);
        setLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
      <div className="lg:col-span-1 space-y-6">
        <div className="bg-white p-6 rounded-xl shadow-md border-t-4 border-blue-500">
          <h2 className="text-xl font-bold mb-4 flex items-center gap-2">۱. بارگذاری (نسخه آفلاین)</h2>
          <div className="space-y-4">
            <div className="flex gap-2 w-full">
              <label className="flex-1 text-center bg-blue-500 hover:bg-blue-600 text-white px-4 py-3 rounded-lg cursor-pointer transition-colors font-bold text-sm">
                انتخاب تصویر جدید
                <input type="file" className="hidden" accept="image/*" onChange={handleTemplateUpload} />
              </label>
              {savedTemplates.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowTemplatesMenu(!showTemplatesMenu)}
                  className="bg-sky-100 text-sky-700 hover:bg-sky-200 px-3 py-3 rounded-lg font-bold text-sm border border-sky-300 transition-colors"
                  title="تصاویر قبلی"
                >
                  پُرمصرف‌
                </button>
              )}
            </div>
            
            {showTemplatesMenu && savedTemplates.length > 0 && (
              <div className="border border-sky-200 bg-sky-50 p-3 rounded-lg flex flex-col gap-2 max-h-48 overflow-y-auto">
                <span className="font-bold text-sky-900 text-xs text-center border-b border-sky-200 pb-2">تصاویر قالب پیشین</span>
                {savedTemplates.map(t => (
                  <div key={t.id} className="flex justify-between items-center bg-white p-2 border rounded-md shadow-sm">
                    <span className="font-bold text-slate-800 text-xs truncate max-w-[120px]">{t.name}</span>
                    <div className="flex gap-1">
                      <button onClick={() => { loadSavedTemplate(t.dataUrl); setShowTemplatesMenu(false); }} className="bg-blue-50 text-blue-600 hover:bg-blue-100 px-2 py-1 flex-1 rounded text-[10px] font-bold">انتخاب</button>
                      <button onClick={() => deleteSavedTemplate(t.id)} className="bg-red-50 text-red-600 hover:bg-red-100 px-2 flex-none py-1 rounded text-[10px]" title="حذف">❌</button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <label className="block w-full text-center bg-indigo-500 hover:bg-indigo-600 text-white px-4 py-3 rounded-lg cursor-pointer transition-colors font-bold">
              انتخاب فایل اکسل
              <input type="file" className="hidden" accept=".xlsx" onChange={handleExcelUpload} />
            </label>
            {excelData.length > 0 && <p className="text-xs text-green-600 font-bold text-center">✅ {excelData.length} ردیف آماده است</p>}
          </div>
        </div>

        {template && (
          <div className="bg-white p-6 rounded-xl shadow-md animate-in slide-in-from-right">
            <h2 className="text-xl font-bold mb-4">۲. ویرایشگر</h2>
            
            <div className="mb-4 space-y-2">
               <div className="flex gap-2 mb-2">
                 <button onClick={addTextBox} className="flex-1 bg-slate-800 hover:bg-black text-white font-bold py-3 px-4 rounded-lg shadow transition text-sm">➕ افزودن کادر متن جدید</button>
                 <button onClick={() => setShowPresetsMenu(!showPresetsMenu)} className="bg-indigo-100 text-indigo-700 hover:bg-indigo-200 font-bold py-3 px-4 rounded-lg shadow transition text-sm">آرشیوها 📚</button>
               </div>
               
               {showPresetsMenu && (
                 <div className="border bg-indigo-50/50 p-3 rounded-lg mb-4 text-sm animate-in fade-in">
                   <div className="flex justify-between items-center mb-3">
                     <span className="font-bold text-indigo-900">آرشیو قالب‌های من</span>
                     <button onClick={savePreset} disabled={textElements.length === 0} className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 rounded disabled:opacity-50 text-[10px]">➕ ذخیره کادرهای فعلی به عنوان آرشیو</button>
                   </div>
                   {presets.length === 0 ? (
                     <div className="text-center text-xs text-gray-500 py-2">هیچ آرشیوی یافت نشد. می‌توانید ترکیب کادرهای فعلی را ذخیره کنید تا بعداً روی فرم‌های دیگر استفاده کنید.</div>
                   ) : (
                     <div className="flex flex-col gap-2 max-h-40 overflow-y-auto">
                       {presets.map(p => (
                         <div key={p.id} className="flex justify-between items-center bg-white p-2 border rounded-md shadow-sm">
                           <span className="font-bold text-slate-800 text-xs">{p.name} <span className="text-[10px] text-gray-500 font-normal">({p.elements.length} کادر)</span></span>
                           <div className="flex gap-1">
                             <button onClick={() => loadPreset(p)} className="bg-green-100 text-green-700 hover:bg-green-200 px-2 py-1 rounded text-[10px] font-bold">فعال‌سازی</button>
                             <button onClick={() => deletePreset(p.id)} className="bg-red-50 text-red-600 hover:bg-red-100 px-2 py-1 rounded text-[10px]">حذف</button>
                           </div>
                         </div>
                       ))}
                     </div>
                   )}
                 </div>
               )}

               {textElements.length > 0 && (
                  <div className="flex flex-col gap-1 border p-2 rounded-lg bg-slate-50 max-h-64 overflow-y-auto">
                    <span className="text-[10px] text-gray-500 font-bold mb-1">تنظیمات لایه‌ها (برای ویرایش کلیک کنید)</span>
                    {textElements.map((el, idx) => (
                      <div 
                        key={el.id} 
                        className={`flex justify-between items-center p-1.5 pl-2 pr-2 rounded cursor-pointer border transition ${selectedId === el.id ? 'bg-blue-100 border-blue-500 shadow-sm' : 'bg-white border-gray-200 hover:bg-gray-50'}`}
                        onClick={() => setSelectedId(el.id)}
                      >
                        <div className="flex items-center gap-2 overflow-hidden flex-1">
                           <button 
                             onClick={(e) => { e.stopPropagation(); updateElement(el.id, { isVisible: el.isVisible === false ? true : false }); }}
                             className="opacity-60 hover:opacity-100 text-sm transition"
                             title={el.isVisible === false ? "نمایش" : "مخفی‌سازی"}
                           >
                             {el.isVisible === false ? '👁️‍🗨️' : '👁️'}
                           </button>
                           <span className={`text-xs font-bold truncate max-w-[130px] ${el.isVisible === false ? 'text-gray-400 line-through' : 'text-slate-800'}`}>
                             {el.name || `کادر ${idx + 1}`} 
                           </span>
                           <span className="text-[9px] text-gray-400 truncate flex-1 block mt-0.5" dir="ltr">{el.template.substring(0, 15)}{el.template.length > 15 ? '...' : ''}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={(e) => { e.stopPropagation(); const name = prompt('نام کادر را وارد کنید (مثلا: تاریخ، شماره نامه، متن اصلی):', el.name || `کادر ${idx + 1}`); if (name) updateElement(el.id, { name }); }}
                            className="text-indigo-500 hover:text-white hover:bg-indigo-500 text-[10px] bg-indigo-50 px-1.5 py-1 rounded transition"
                            title="تغییر نام کادر برای مدیریت راحت‌تر"
                          >✏️</button>
                          <button 
                            onClick={(e) => { 
                              e.stopPropagation(); 
                              setTextElements(prev => prev.filter(t => t.id !== el.id)); 
                              if(selectedId === el.id) setSelectedId(null); 
                            }} 
                            className="text-red-500 hover:text-white hover:bg-red-500 text-[10px] bg-red-50 px-1.5 py-1 rounded transition"
                            title="حذف"
                          >🗑️</button>
                        </div>
                      </div>
                    ))}
                  </div>
               )}
            </div>
            
            {selectedElement && (
              <div className="space-y-4 mt-4 border-t pt-4">
                <div>
                  <div className="flex justify-between items-center mb-1">
                     <label className="text-xs font-bold">متن کادر:</label>
                     <label className="text-[9px] text-blue-600 cursor-pointer hover:underline">
                        + آپلود فونت دلخواه
                        <input type="file" className="hidden" accept=".ttf,.woff,.woff2" onChange={handleFontUpload} />
                     </label>
                  </div>
                  <RichTemplateEditor 
                    id="template-textarea"
                    value={selectedElement.template}
                    onChange={(val) => updateElement(selectedId!, { template: val })}
                    elementColor={selectedElement.color || '#000000'}
                    onElementColorChange={(color) => updateElement(selectedId!, { color })}
                    elementFontFamily={selectedElement.fontFamily}
                    onElementFontFamilyChange={(family) => updateElement(selectedId!, { fontFamily: family })}
                    elementFontSize={selectedElement.fontSize}
                    onElementFontSizeChange={(size) => updateElement(selectedId!, { fontSize: size })}
                    textAlign={selectedElement.textAlign || 'right'}
                    onTextAlignChange={(align) => updateElement(selectedId!, { textAlign: align })}
                    isBold={selectedElement.isBold || false}
                    onBoldChange={(bold) => updateElement(selectedId!, { isBold: bold })}
                    fonts={[
                      { name: 'وزیرمتن', value: 'Vazirmatn' },
                      { name: 'تاهوما', value: 'Tahoma' },
                      { name: 'بی نازنین', value: 'B Nazanin' },
                      { name: 'تیتر', value: 'B Titr' },
                      { name: 'یکان', value: 'B Yekan' },
                      { name: 'آریال', value: 'Arial' },
                      ...customFonts
                    ]}
                    className="text-right text-sm mb-2"
                    placeholder="متن گواهینامه یا متغیرها را اینجا وارد کنید..."
                    rows={4}
                  />
                  
                  {excelColumns.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      <span className="text-[10px] text-gray-500 w-full mb-1">افزودن متغیر از فایل: (در محل کرسر متنی)</span>
                      {excelColumns.map((col, idx) => (
                        <button 
                          key={`${col}-${idx}`} 
                          onMouseDown={(e) => { e.preventDefault(); handleInsertVariable(col); }} 
                          className="text-[10px] bg-slate-100 hover:bg-indigo-100 hover:text-indigo-700 border border-slate-200 px-2 py-1 rounded-full transition cursor-pointer"
                        >
                          +{col}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col gap-1">
                     <div className="flex justify-between items-center">
                        <span className="text-[10px] text-gray-500 font-bold">رنگ کادر پس‌زمینه</span>
                        <label className="flex items-center gap-1 cursor-pointer select-none">
                           <input 
                             type="checkbox" 
                             className="w-3.5 h-3.5 rounded text-indigo-600 accent-indigo-600 cursor-pointer" 
                             checked={!!selectedElement.fillColor} 
                             onChange={(e) => updateElement(selectedId!, { fillColor: e.target.checked ? '#ffffff' : undefined })}
                           />
                           <span className="text-[10px] font-bold text-indigo-600">فعال</span>
                        </label>
                     </div>
                     <input 
                       type="color" 
                       className="w-full h-[38px] border rounded-md p-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                       value={selectedElement.fillColor || '#ffffff'}
                       disabled={!selectedElement.fillColor}
                       onChange={(e) => updateElement(selectedId!, { fillColor: e.target.value })}
                     />
                  </div>
                  <div className="flex flex-col gap-1">
                     <span className="text-[10px] text-gray-500 font-bold">گردی گوشه‌ها کادر (px)</span>
                     <input 
                       type="number" 
                       className="w-full p-2 border rounded-md text-sm text-center disabled:opacity-40"
                       value={selectedElement.borderRadius || 0}
                       disabled={!selectedElement.fillColor}
                       onChange={(e) => updateElement(selectedId!, { borderRadius: parseInt(e.target.value) || 0 })}
                     />
                  </div>
                  <div className="flex flex-col gap-1 justify-end">
                     <div className="text-[9px] text-slate-400 bg-slate-50 border border-slate-100 p-2 rounded-md leading-relaxed h-[38px] flex items-center">
                       رنگ پس‌زمینه برای خوانایی بیشتر فرم‌های طرح‌دار مناسب است.
                     </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-2 gap-2 mt-2">
                  <div className="flex flex-col gap-1">
                     <span className="text-[10px] text-gray-500 font-bold">طول کادر (px)</span>
                     <input 
                       type="number" 
                       className="w-full p-2 border rounded-md text-sm text-center"
                       value={Math.round(selectedElement.maxWidth || 100)}
                       onChange={(e) => updateElement(selectedId!, { maxWidth: parseInt(e.target.value) || 100 })}
                     />
                  </div>
                  <div className="flex flex-col gap-1">
                     <div className="flex justify-between items-center">
                        <span className="text-[10px] text-gray-500 font-bold">ارتفاع کادر</span>
                        <label className="flex items-center gap-1 cursor-pointer select-none">
                           <input 
                             type="checkbox" 
                             className="w-3.5 h-3.5 rounded text-indigo-600 accent-indigo-600 cursor-pointer" 
                             checked={selectedElement.height !== undefined} 
                             onChange={(e) => {
                               const currentEst = estimateHeight(selectedElement, excelData[0] || null);
                               updateElement(selectedId!, { height: e.target.checked ? Math.round(currentEst) : undefined });
                             }}
                           />
                           <span className="text-[9px] font-bold text-indigo-600">ثابت</span>
                        </label>
                     </div>
                     <input 
                       type="number" 
                       className="w-full p-2 border rounded-md text-sm text-center disabled:bg-slate-100 disabled:text-slate-400"
                       value={selectedElement.height !== undefined ? Math.round(selectedElement.height) : Math.round(estimateHeight(selectedElement, excelData[0] || null))}
                       disabled={selectedElement.height === undefined}
                       onChange={(e) => updateElement(selectedId!, { height: parseInt(e.target.value) || 10 })}
                     />
                  </div>
                   <div className="flex flex-col gap-1 justify-end">
                      {/* Empty slot or other tools in future */}
                   </div>
                </div>

                <div className="flex gap-2 pt-2 border-t mt-2">
                  <button 
                    onClick={() => setSelectedId(null)}
                    className="flex-1 bg-green-500 hover:bg-green-600 text-white font-bold py-2 rounded-lg text-xs transition-colors flex items-center justify-center gap-2"
                  >
                    <span>✅ تأیید و ذخیره تنظیمات</span>
                  </button>
                  <button 
                    onClick={() => { setTextElements(prev => prev.filter(el => el.id !== selectedId)); setSelectedId(null); }}
                    className="flex-1 bg-red-50 text-red-600 py-2 rounded-lg text-xs font-bold hover:bg-red-100 transition-colors"
                  >
                    🗑️ حذف کادر
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {excelData.length > 0 && template && (
          <div className="bg-white p-6 rounded-xl shadow-md border-b-4 border-green-500">
            <h2 className="text-xl font-bold mb-4">۳. دانلود نهایی</h2>
            <button 
              onClick={startBatchProcess}
              className="w-full bg-green-500 hover:bg-green-600 text-white font-black py-4 rounded-lg text-lg shadow-lg"
            >
              🚀 شروع تولید گروهی
            </button>
          </div>
        )}
      </div>

      <div className="lg:col-span-2 bg-white p-4 rounded-xl shadow-md min-h-[500px] flex items-center justify-center">
        <div ref={containerRef} className="canvas-container w-full h-full flex items-center justify-center">
          {template ? (
            <div className="relative" style={{ width: template.naturalWidth * previewScale, height: template.naturalHeight * previewScale }}>
              <canvas ref={canvasRef} className="block rounded shadow-lg" />
              <div className="absolute inset-0" onClick={() => { setSelectedId(null); setEditingElementId(null); }}>
                {textElements.map(el => {
                  if (el.isVisible === false) return null;
                  const scale = previewScale;
                  const estimatedH = estimateHeight(el, excelData[0] || null);
                  const isSelected = selectedId === el.id;
                  const isEditing = editingElementId === el.id;
                  
                  return (
                    <div
                      key={el.id}
                      className={`absolute group border transition-all duration-150 p-2 ${
                        isSelected 
                          ? 'border-dashed border-indigo-600 ring-1 ring-indigo-400 bg-indigo-50/5' 
                          : 'border-transparent hover:border-dashed hover:border-slate-300 hover:bg-slate-400/5'
                      } ${isEditing ? '!border-solid !border-blue-500 !bg-white/90 !backdrop-blur drop-shadow-xl z-50 rounded-lg' : ''}`}
                      style={{
                        left: el.x * scale,
                        top: el.y * scale,
                        width: isEditing ? (Math.max(200, el.maxWidth * scale) + 60) : (el.maxWidth * scale || 100),
                        height: isEditing ? (Math.max(100, estimatedH * scale) + 120) : (estimatedH * scale || 50),
                        transform: `translate(-50%, -50%) rotate(${el.rotation}deg)`,
                      }}
                    >
                      {/* Drag cover */}
                      {!isEditing && <div className="absolute inset-0 cursor-move" onMouseDown={(e) => handleInteraction(e, el.id, 'move')} onDoubleClick={(e) => { e.stopPropagation(); setEditingElementId(el.id); setSelectedId(el.id); }} />}
                      
                      {isEditing && (
                         <div className="w-full h-full shadow-2xl bg-white rounded-lg" onClick={e => e.stopPropagation()}>
                            <RichTemplateEditor 
                              id={`inline-textarea-${el.id}`}
                              value={el.template} 
                              onChange={(val) => updateElement(el.id, { template: val })} 
                              elementColor={el.color || '#000000'}
                              onElementColorChange={(color) => updateElement(el.id, { color })}
                              elementFontFamily={el.fontFamily}
                              onElementFontFamilyChange={(family) => updateElement(el.id, { fontFamily: family })}
                              elementFontSize={el.fontSize}
                              onElementFontSizeChange={(size) => updateElement(el.id, { fontSize: size })}
                              textAlign={el.textAlign || 'right'}
                              onTextAlignChange={(align) => updateElement(el.id, { textAlign: align })}
                              isBold={el.isBold || false}
                              onBoldChange={(bold) => updateElement(el.id, { isBold: bold })}
                              fonts={[{ name: 'وزیرمتن', value: 'Vazirmatn' },
                                { name: 'تاهوما', value: 'Tahoma' },
                                { name: 'بی نازنین', value: 'B Nazanin' },
                                { name: 'تیتر', value: 'B Titr' },
                                { name: 'یکان', value: 'B Yekan' },
                                { name: 'آریال', value: 'Arial' },
                                ...customFonts]}
                              autoFocus 
                              onCommit={() => setEditingElementId(null)}
                              style={{ direction: 'rtl', fontFamily: el.fontFamily, fontSize: Math.max(8, el.fontSize * scale), color: el.color || '#000' }}
                              className="h-full grow min-h-[60px]"
                            />
                         </div>
                      )}

                      {isSelected && !isEditing && (
                         <>
                           {/* 4 Diagonal Corners */}
                           <div className="absolute -left-1.5 -top-1.5 w-3 h-3 bg-white border-2 border-indigo-600 rounded-sm cursor-nwse-resize z-10 hover:scale-125 transition-transform shadow-sm" onMouseDown={(e) => handleInteraction(e, el.id, 'resize-corner')} title="تغییر ابعاد همزمان" />
                           <div className="absolute -right-1.5 -top-1.5 w-3 h-3 bg-white border-2 border-indigo-600 rounded-sm cursor-nesw-resize z-10 hover:scale-125 transition-transform shadow-sm" onMouseDown={(e) => handleInteraction(e, el.id, 'resize-corner')} title="تغییر ابعاد همزمان" />
                           <div className="absolute -left-1.5 -bottom-1.5 w-3 h-3 bg-white border-2 border-indigo-600 rounded-sm cursor-nesw-resize z-10 hover:scale-125 transition-transform shadow-sm" onMouseDown={(e) => handleInteraction(e, el.id, 'resize-corner')} title="تغییر ابعاد همزمان" />
                           <div className="absolute -right-1.5 -bottom-1.5 w-3 h-3 bg-white border-2 border-indigo-600 rounded-sm cursor-nwse-resize z-10 hover:scale-125 transition-transform shadow-sm" onMouseDown={(e) => handleInteraction(e, el.id, 'resize-corner')} title="تغییر ابعاد همزمان" />

                           {/* 4 Edges */}
                           <div className="absolute -left-1.5 top-1/2 -translate-y-1/2 w-3 h-3 bg-white border-2 border-indigo-600 rounded-sm cursor-ew-resize z-10 hover:scale-125 transition-transform shadow-sm" onMouseDown={(e) => handleInteraction(e, el.id, 'resize-width')} title="تغییر عرض کادر" />
                           <div className="absolute -right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 bg-white border-2 border-indigo-600 rounded-sm cursor-ew-resize z-10 hover:scale-125 transition-transform shadow-sm" onMouseDown={(e) => handleInteraction(e, el.id, 'resize-width')} title="تغییر عرض کادر" />
                           <div className="absolute left-1/2 -translate-x-1/2 -top-1.5 w-3 h-3 bg-white border-2 border-indigo-600 rounded-sm cursor-ns-resize z-10 hover:scale-125 transition-transform shadow-sm" onMouseDown={(e) => handleInteraction(e, el.id, 'resize-height')} title="تغییر سایز متن (ارتفاع)" />
                           <div className="absolute left-1/2 -translate-x-1/2 -bottom-1.5 w-3 h-3 bg-white border-2 border-indigo-600 rounded-sm cursor-ns-resize z-10 hover:scale-125 transition-transform shadow-sm" onMouseDown={(e) => handleInteraction(e, el.id, 'resize-height')} title="تغییر سایز متن (ارتفاع)" />

                           {/* Rotation Handle */}
                           <div className="absolute left-1/2 -translate-x-1/2 -top-7 w-5 h-5 bg-indigo-600 border border-white text-white rounded-full cursor-grab active:cursor-grabbing z-10 shadow-sm flex items-center justify-center text-[9px] hover:scale-110 transition-transform" onMouseDown={(e) => handleInteraction(e, el.id, 'rotate')} title="چرخش باکس">
                             ↻
                           </div>
                           <div className="absolute left-1/2 -translate-x-1/2 -top-7 w-0.5 h-6 bg-indigo-400 -z-10" />

                           {/* Hover Info Badge */}
                           <div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 bg-slate-800 text-white text-[10px] py-1 px-2 rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none drop-shadow-md whitespace-nowrap z-20">
                             دابل-کلیک برای ویرایش
                           </div>
                         </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="text-gray-300 text-center font-black">
              <p className="text-4xl mb-4">🖼️</p>
              <p>تصویر قالب را بارگذاری کنید</p>
            </div>
          )}
        </div>
      </div>

      {loading && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[100] flex flex-col items-center justify-center text-white">
          <div className="loader mb-6" />
          {progress ? (
            <div className="w-full max-w-md bg-slate-800 rounded-full h-4 mb-4 overflow-hidden border border-slate-700">
               <div className="bg-blue-500 h-full transition-all duration-200" style={{ width: `${(progress.current / progress.total) * 100}%` }} />
            </div>
          ) : null}
          <p className="font-black text-2xl">{progress ? progress.label : loadingStatus}</p>
          <p className="text-xs text-gray-400 mt-2">این نسخه کاملاً آفلاین کار می‌کند (بدون اشغال سرور)</p>
          {progress && progress.current === progress.total && (
            <p className="text-xs text-amber-500 mt-4 animate-pulse">در حال ذخیره‌سازی، لطفاً مرورگر را نبندید...</p>
          )}
        </div>
      )}

      {showFinalModal && (
        <div className="fixed inset-0 bg-black/90 z-[90] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-8 w-full max-w-2xl text-center">
            <h2 className="text-3xl font-black mb-6">تنظیمات خروجی آفلاین</h2>
            
            <div className="grid grid-cols-2 gap-4 mb-8">
              <div className="text-right bg-slate-50 p-4 rounded-xl border border-slate-200">
                <label className="block text-sm font-bold text-slate-700 mb-2">نام‌گذاری فایل‌ها:</label>
                <select 
                  className="w-full p-3 border rounded-lg bg-white" 
                  value={filenameColumn} 
                  onChange={(e) => setFilenameColumn(e.target.value)}
                >
                  <option value="">پیش‌فرض (cert_1, cert_2)</option>
                  {excelColumns.map((col, idx) => (
                    <option key={`${col}-${idx}`} value={col}>{col}</option>
                  ))}
                </select>
              </div>

              <div className="text-right bg-slate-50 p-4 rounded-xl border border-slate-200">
                <label className="block text-sm font-bold text-slate-700 mb-2">کیفیت خروجی (حجم):</label>
                <select 
                  className="w-full p-3 border rounded-lg bg-white" 
                  value={exportQuality} 
                  onChange={(e) => setExportQuality(e.target.value as any)}
                >
                  <option value="low">کم‌حجم (سریع - مناسب مرور گوشی)</option>
                  <option value="medium">متوسط (تعادل بین حجم و کیفیت)</option>
                  <option value="high">بالاترین کیفیت (مخصوص چاپ)</option>
                </select>
              </div>
            </div>

            <div className="flex justify-center gap-10 mb-10">
              {(['png', 'jpeg', 'pdf'] as const).map(fmt => (
                <label key={fmt} className="flex flex-col items-center gap-2 cursor-pointer group">
                  <input 
                    type="radio" name="format" value={fmt} 
                    checked={outputFormat === fmt} 
                    onChange={() => setOutputFormat(fmt)}
                    className="w-5 h-5 accent-blue-600"
                  />
                  <span className="uppercase font-black text-slate-500 group-hover:text-blue-600">{fmt}</span>
                </label>
              ))}
            </div>
            <div className="flex gap-4">
              <button onClick={() => setShowFinalModal(false)} className="flex-1 py-4 bg-gray-100 rounded-2xl font-bold">انصراف</button>
              <button onClick={generateAndDownload} className="flex-1 py-4 bg-blue-600 text-white rounded-2xl font-black shadow-xl">شروع دانلود آفلاین</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CertificateTool;