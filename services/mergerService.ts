
import { 
  standardizePersianChars, 
  standardizePhoneNumber, 
  standardizeNationalCode,
  isValidNationalCode,
  levenshteinDistance 
} from './utils';
import { MergeStrategy } from '../types';

import { FEMALE_NAMES_DB, MALE_NAMES_DB, detectGender } from './genderDetector';
import { findSmartCityAndProvince, normalizeIranianPlaceName, cleanForDisplay } from './iranCities';

let sortedNamesCache: string[] | null = null;
function getSortedNames() {
  if (!sortedNamesCache) {
     const all = Array.from(FEMALE_NAMES_DB).concat(Array.from(MALE_NAMES_DB));
     sortedNamesCache = all.sort((a, b) => b.length - a.length);
  }
  return sortedNamesCache;
}

export const applyNameSpacing = (name: string): string => {
  if (!name) return name;
  let newName = name.replace(/ي/g, 'ی').replace(/ك/g, 'ک');
  
  // Clean multiple spaces
  newName = newName.replace(/\s+/g, ' ').trim();

  // اضافه کردن فاصله بین پیشوندهای نام‌های رایج و بقیه حروف (تشخیص نام از نام خانوادگی)
  if (!newName.includes(' ') || newName.length > 5) {
     const prefixesRegex = /^(سید|سیده|امیر|محمد|علی|حسین|حسن|ابوالفضل|عبدال|فاطمه|زهرا|رضا|علیرضا|غلام|مهدی|حامد|احمد|محمود|سعید|مریم|سارا|زینب|رقیه|سمیه|حمید|احسان|مجید|مسعود|امید|امین)(?=[آ-ی۰-۹]{2,})/;
     if (prefixesRegex.test(newName) && !newName.startsWith('عبدالله')) {
        newName = newName.replace(prefixesRegex, '$1 ');
     }
     
     if (!newName.includes(' ')) {
       // Search via dictionary if it is totally combined without space (e.g. "رضوانراحمی", "فرزانهعسگرلو", "مهدیاررسولی")
       const sortedList = getSortedNames();
       for (const n of sortedList) {
           if (newName.startsWith(n) && newName !== n) {
              const suffix = newName.substring(n.length);
              // Avoid incorrectly splitting names if it leaves just 1 letter unless it's a known short surname
              if (suffix.length > 1 && !/^[ا-ی]$/.test(suffix)) { 
                  newName = n + ' ' + suffix;
                  break;
              }
           }
       }
     }

     if (newName.endsWith('سادات') && !newName.endsWith(' سادات')) {
        newName = newName.replace(/سادات$/, ' سادات');
     }
     
     // تصحیح ترکیبات چسبیده نام خانوادگی، به شرطی که کلمه قبلی به اندازه کافی بزرگ باشد
     newName = newName.replace(/([^ ]{3,})(پور|زاده|نیا|وند|لو|فر|نژاد)$/, '$1 $2');
  }
  
  // پاکسازی نهایی فاصله‌ها
  return newName.replace(/\s+/g, ' ').trim();
};

export const normalizeAdvancedNames = (clusters: any[]) => {
  return clusters.map(c => {
    const updatedMembers = c.members.map((m: any) => {
      let finalName = m.originalName;
      if (finalName) {
        finalName = applyNameSpacing(finalName);
      }
      return { ...m, originalName: finalName };
    });
    return { ...c, members: updatedMembers };
  });
};

export const IRAN_PROVINCES = [
  "آذربایجان شرقی", "آذربایجان غربی", "اردبیل", "اصفهان", "البرز", "ایلام", "بوشهر", 
  "تهران", "چهارمحال و بختیاری", "خراسان جنوبی", "خراسان رضوی", "خراسان شمالی", 
  "خوزستان", "زنجان", "سمنان", "سیستان و بلوچستان", "فارس", "قزوین", "قم", 
  "کردستان", "کرمان", "کرمانشاه", "کهگیلویه و بویراحمد", "گلستان", "گیلان", 
  "لرستان", "مازندران", "مرکزی", "هرمزگان", "همدان", "یزد", "نامشخص"
];

const CITY_TO_PROVINCE: Record<string, string> = {
  "تبریز": "آذربایجان شرقی", "ارومیه": "آذربایجان غربی", "اردبیل": "اردبیل", "اصفهان": "اصفهان", "کرج": "البرز", "ایلام": "ایلام", "بوشهر": "بوشهر", "تهران": "تهران", "شهرکرد": "چهارمحال و بختیاری", "بیرجند": "خراسان جنوبی", "مشهد": "خراسان رضوی", "بجنورد": "خراسان شمالی", "اهواز": "خوزستان", "زنجان": "زنجان", "سمنان": "سمنان", "زاهدان": "سیستان و بلوچستان", "شیراز": "فارس", "قزوین": "قزوین", "قم": "قم", "سنندج": "کردستان", "کرمان": "کرمان", "کرمانشاه": "کرمانشاه", "یاسوج": "کهگیلویه و بویراحمد", "گرگان": "گلستان", "رشت": "گیلان", "خرم‌آباد": "لرستان", "ساری": "مازندران", "اراک": "مرکزی", "بندرعباس": "هرمزگان", "همدان": "همدان", "یزد": "یزد"
};

export const normalizeProvince = (p: any, c: any): string => {
  const provText = String(p || "").trim();
  const cityText = String(c || "").trim();
  for (const province of IRAN_PROVINCES) {
    if (provText.includes(province)) return province;
  }
  if (cityText) {
    for (const [city, province] of Object.entries(CITY_TO_PROVINCE)) {
      if (cityText.includes(city)) return province;
    }
  }
  return provText || "نامشخص";
};

export type ClusteringMode = 'strict' | 'flexible' | 'phone_first' | 'identity_centric' | 'nc_centric';

export interface CustomColumnDef {
  id: string;
  name: string;
  keywords: string;
  strategy: 'smart' | 'join';
}

export interface ClusteringOptions {
  customColumns?: CustomColumnDef[];
  threshold: number;
  strictProvince: boolean;
  strategy: MergeStrategy;
  mode: ClusteringMode;
  separator?: string;
  collectSuspicious: boolean;
  preserveStyles: boolean;
  minimalExport?: boolean;
  includeDiscardedInfo?: boolean;
  normalizeNames?: boolean;
  detectGender?: boolean;
  validateNationalCode?: boolean;
  correctCities?: boolean;
  appendExportCause?: boolean;
  onProgress?: (percent: number, status: string) => void;
}

export const performSmartClustering = async (files: any[], options: ClusteringOptions) => {
  const allClusters: any[][] = [];
  const { threshold, mode, onProgress } = options;
  
  if (onProgress) onProgress(5, "در حال نرمال‌سازی داده‌ها...");
  await new Promise(r => setTimeout(r, 0));

  // مرحله ۱: نرمال‌سازی تمام ردیف‌ها
  const normalizedRows = files.flatMap(f => f.data.map((row: any) => {
    let rawName = String(row[f.mapping.name]?.v || "").trim();
    const rawNameExtra = String(row[f.mapping.name_extra]?.v || "").trim();
    if (rawNameExtra) {
       // if both are present, we safely combine them (handling ordering heuristically or just joining)
       // usually extra is first name and main is last name if they were separated.
       // It doesn't matter much as we normalize it.
       rawName = (rawNameExtra + " " + rawName).trim();
    }
    const rawPhone = standardizePhoneNumber(row[f.mapping.phone]?.v);
    const rawNC = standardizeNationalCode(row[f.mapping.national_code]?.v);

    if (!rawName && !rawPhone && !rawNC) return null;

    let preNormalizedName = standardizePersianChars(rawName);
    // User requested: "بهمراه نرمالایزی که بعدش انجام میدهی برای سناریو هویت محور"
    // Apply name spacing
    preNormalizedName = applyNameSpacing(preNormalizedName);

    const cityVal = String(row[f.mapping.city]?.v || "").trim();
    const provVal = String(row[f.mapping.province]?.v || "").trim();
    let resolvedCity = cityVal;
    let resolvedProv = "نامشخص";

    if (options.correctCities !== false) {
      const mapped = findSmartCityAndProvince(provVal, cityVal);
      resolvedCity = mapped.city;
      resolvedProv = mapped.province;
    } else {
      resolvedProv = normalizeProvince(provVal, cityVal);
    }

    resolvedCity = cleanForDisplay(resolvedCity);
    resolvedProv = cleanForDisplay(resolvedProv);

    return {
      _source: row,
      _fId: f.id,
      _fName: f.name,
      name: preNormalizedName,
      originalName: rawName,
      group: standardizePersianChars(String(row[f.mapping.group_name]?.v || "")),
      originalGroup: String(row[f.mapping.group_name]?.v || ""),
      phone: rawPhone,
      nc: rawNC,
      city: resolvedCity,
      _normProv: resolvedProv,
      originalCity: cityVal,
      originalProvince: provVal
    };
  }).filter((r: any) => r !== null));

  if (onProgress) onProgress(10, "داده‌ها نرمال‌سازی شدند. شروع تحلیل و خوشه‌بندی...");
  await new Promise(r => setTimeout(r, 0));

  // ایندکس‌های سریع برای جستجوی قطعی (کد ملی و شماره)
  const ncMap = new Map<string, number>();
  const phoneMap = new Map<string, number>();
  const nameMap = new Map<string, number>();

  // مرحله ۲: خوشه‌بندی هوشمند با Chunking
  const batchSize = 200;
  for (let rIdx = 0; rIdx < normalizedRows.length; rIdx++) {
    if (rIdx % batchSize === 0) {
      if (onProgress) onProgress(10 + Math.floor((rIdx / normalizedRows.length) * 70), `در حال خوشه‌بندی رکورد ${rIdx} از ${normalizedRows.length}...`);
      await new Promise(r => setTimeout(r, 0)); // yield
    }

    const row = normalizedRows[rIdx];
    let foundIdx = -1;
    const isNameEmpty = !row.name || row.name.length < 2;

    // جستجوی سریع در ایندکس‌های کد ملی و شماره تلفن
    if (row.nc && isValidNationalCode(row.nc) && ncMap.has(row.nc)) {
      foundIdx = ncMap.get(row.nc)!;
    } else if (row.phone && phoneMap.has(row.phone)) {
      const pIdx = phoneMap.get(row.phone)!;
      const rep = allClusters[pIdx][0];
      
      let nameScore = 0;
      if (!isNameEmpty && rep.name && rep.name.length >= 2) {
        const maxLen = Math.max(row.name.length, rep.name.length);
        nameScore = 1 - (levenshteinDistance(row.name, rep.name) / (maxLen || 1));
      }

      if (mode === 'identity_centric' || mode === 'phone_first') {
        if (isNameEmpty || !rep.name || rep.name.length < 2 || nameScore >= 0.4) foundIdx = pIdx;
      } else if (mode === 'strict') {
          const clusterProvinces = new Set(allClusters[pIdx].map(m => m._normProv).filter(p => p !== "نامشخص"));
          const hasProvConflict = row._normProv !== "نامشخص" && clusterProvinces.size > 0 && !clusterProvinces.has(row._normProv);
          if (!isNameEmpty && nameScore >= 0.95 && !hasProvConflict) foundIdx = pIdx;
      } else if (mode === 'flexible') {
          if (isNameEmpty || nameScore >= 0.5) foundIdx = pIdx;
      }
    }

    // جستجوی سریع در نام
    if (foundIdx === -1 && !isNameEmpty && nameMap.has(row.name)) {
       const mappedIdx = nameMap.get(row.name)!;
       const clusterProvinces = new Set(allClusters[mappedIdx].map(m => m._normProv).filter(p => p !== "نامشخص"));
       const hasProvConflict = row._normProv !== "نامشخص" && clusterProvinces.size > 0 && !clusterProvinces.has(row._normProv);
       if (!hasProvConflict) {
           foundIdx = mappedIdx;
       }
    }

    // اگر جستجوی سریع نتیجه نداد، جستجوی کامل (فقط موردی که لازم است)
    if (foundIdx === -1 && !isNameEmpty && mode !== 'nc_centric' && mode !== 'identity_centric') {
      for (let i = 0; i < allClusters.length; i++) {
        const cluster = allClusters[i];
        const representative = cluster[0];

        const isRepNameEmpty = !representative.name || representative.name.length < 2;
        if (isRepNameEmpty) continue;

        let nameScore = 0;
        const nameDist = levenshteinDistance(row.name, representative.name);
        const maxLen = Math.max(row.name.length, representative.name.length);
        nameScore = 1 - (nameDist / (maxLen || 1));

        if (nameScore >= threshold) {
          const clusterProvinces = new Set(cluster.map(m => m._normProv).filter(p => p !== "نامشخص"));
          const hasProvConflict = row._normProv !== "نامشخص" && clusterProvinces.size > 0 && !clusterProvinces.has(row._normProv);

          let isMatch = false;
          if (mode === 'identity_centric') {
             // در حالت identity_centric فقط در صورت تطابق نام کامل یا کد ملی/تلفن (که قبلا چک شد)
          } else if (mode === 'strict') {
            isMatch = nameScore >= 0.95 && !hasProvConflict && row.phone === representative.phone;
          } else { // flexible
            isMatch = nameScore >= threshold && !hasProvConflict;
          }

          if (isMatch) {
            foundIdx = i;
            break;
          }
        }
      }
    }

    if (foundIdx > -1) {
      allClusters[foundIdx].push(row);
      // بروزرسانی ایندکس‌ها با اطلاعات رکورد جدید اگر وجود نداشتند
      if (row.nc && isValidNationalCode(row.nc) && !ncMap.has(row.nc)) ncMap.set(row.nc, foundIdx);
      if (row.phone && !phoneMap.has(row.phone)) phoneMap.set(row.phone, foundIdx);
      if (!isNameEmpty && !nameMap.has(row.name)) nameMap.set(row.name, foundIdx);
    } else {
      const newIdx = allClusters.length;
      allClusters.push([row]);
      if (row.nc && isValidNationalCode(row.nc)) ncMap.set(row.nc, newIdx);
      if (row.phone) phoneMap.set(row.phone, newIdx);
      if (!isNameEmpty) nameMap.set(row.name, newIdx);
    }
  }

  if (options.normalizeNames) {
    if (onProgress) onProgress(80, "در حال نرمال‌سازی پیشرفته اسامی...");
    await new Promise(r => setTimeout(r, 0));
    for (const cluster of allClusters) {
      for (const m of cluster) {
        if (m.originalName) m.originalName = applyNameSpacing(m.originalName);
      }
    }
  }

  if (onProgress) onProgress(85, "خوشه‌بندی پایان یافت. در حال تفکیک رکوردهای مشکوک...");
  await new Promise(r => setTimeout(r, 0));

  const finalAuto: any[][] = [];
  const finalReview: any[] = [];

  for (let i = 0; i < allClusters.length; i++) {
    if (i % batchSize === 0) {
      if (onProgress) onProgress(85 + Math.floor((i / allClusters.length) * 5), `تفکیک خوشه ${i}...`);
      await new Promise(r => setTimeout(r, 0));
    }
    const cluster = allClusters[i];
    const ncs = new Set(cluster.map(r => r.nc).filter(v => !!v));
    const phones = new Set(cluster.map(r => r.phone).filter(v => !!v));
    const names = new Set(cluster.map(r => r.name).filter(n => n.length >= 2));
    
    let reasons: string[] = [];
    if (names.size > 1) {
      const arr = Array.from(names);
      const isPartial = arr.some(n1 => arr.some(n2 => typeof n1 === 'string' && typeof n2 === 'string' && n1 !== n2 && (n1.includes(n2) || n2.includes(n1))));
      if (isPartial) reasons.push('تفاوت نام کامل یا ناقص');
      else reasons.push('تفاوت نام');
    }
    if (phones.size > 1) {
      reasons.push('تفاوت شماره');
    }
    if (ncs.size > 1) {
      reasons.push('تفاوت کد ملی');
    }
    
    const cities = new Set(cluster.map(r => r.city).filter(c => !!c && c !== "---"));
    const clusterProvinces = new Set(cluster.map(m => m._normProv).filter(p => p !== "نامشخص"));
    if (cities.size > 1 || clusterProvinces.size > 1) {
      reasons.push('تفاوت شهر یا استان');
    }

    if (options.validateNationalCode) {
      const invalidNCs = Array.from(ncs).filter(nc => !isValidNationalCode(nc as string));
      if (invalidNCs.length > 0) reasons.push('کد ملی نامعتبر');
    }

    let autoDecision = 'separate';
    if (cluster.length === 1) {
      autoDecision = 'merge';
    } else {
      // هوش مصنوعی برای تشخیص یکتایی بر اساس شماره، استان و نام
      const hasNCConflict = reasons.includes('تفاوت کد ملی');
      const hasSinglePhone = phones.size === 1 && Array.from(phones)[0];
      const hasSingleProvince = clusterProvinces.size <= 1;
      const hasSingleLongName = names.size === 1 && Array.from(names)[0]?.length >= 8;
      
      let namesAreSimilar = names.size === 1;
      if (names.size > 1) {
         const arr = Array.from(names).filter((n: any) => typeof n === 'string');
         namesAreSimilar = arr.some(n1 => arr.some(n2 => {
            if (n1 === n2) return false;
            if (n1.includes(n2) || n2.includes(n1)) return true;
            const maxLen = Math.max(n1.length, n2.length);
            const nameScore = 1 - (levenshteinDistance(n1, n2) / (maxLen || 1));
            return nameScore >= 0.7;
         }));
      }

      const hasLongName = Array.from(names).some((n: any) => typeof n === 'string' && n.length >= 8);
      
      if (hasSinglePhone && hasSingleProvince) {
        // اگر شماره و استان یکی هستند، به نفع ادغام رای می‌دهیم حتی اگر تضاد ظاهری دیگری وجود داشته باشد
        autoDecision = 'merge';
      } else if (hasSinglePhone && !hasSingleProvince && hasNCConflict) {
        // اگر شماره یکی است ولی استان کاملا فرق دارد و کد ملی هم متناقض است => تفکیک قطعی
        autoDecision = 'separate';
      } else if (hasSinglePhone && namesAreSimilar && (hasSingleLongName || hasLongName)) {
        // در صورت تشابه نام و یکسان بودن شماره، ادغام
        autoDecision = 'merge';
      } else if (hasNCConflict) {
        // در صورت تناقض کد ملی و نبود شواهد قوی دیگر => تفکیک
        autoDecision = 'separate';
      }
    }

    if ((mode === 'flexible' || options.collectSuspicious) && reasons.length > 0) {
      finalReview.push({
        id: 'rev_' + String(Math.random()).substr(2, 6) + '_' + String(Date.now()).substr(6),
        province: cluster[0]._normProv,
        members: cluster,
        decision: autoDecision,
        conflictReason: reasons.join(' و ')
      });
    } else {
      finalAuto.push(cluster);
    }
  }

  if (onProgress) onProgress(90, "آماده‌سازی نهایی...");
  await new Promise(r => setTimeout(r, 0));

  return { finalAuto, finalReview };
};

export const synthesizeData = async (clusters: any[][], files: any[], options: ClusteringOptions) => {
  const strategy = options.strategy;
  const sep = options.separator || ' | ';
  const preserveStyles = options.preserveStyles;
  const { onProgress } = options;
  const filesMap = new Map(files.map(f => [f.id, f]));
  
  if (onProgress) onProgress(90, "در حال ترکیب داده‌های نهایی...");
  await new Promise(r => setTimeout(r, 0));

  const synthesizedRows: any[] = [];
  const synthBatchSize = 100;

  for (let cIdx = 0; cIdx < clusters.length; cIdx++) {
    if (cIdx > 0 && cIdx % synthBatchSize === 0) {
      if (onProgress) onProgress(90 + Math.floor((cIdx / clusters.length) * 10), `سنتز خوشه ${cIdx} از ${clusters.length}...`);
      await new Promise(r => setTimeout(r, 0));
    }

    const cluster = clusters[cIdx];
    const entry: any = { _id: Math.random().toString(36).substr(2, 9) };
    
    // انتخاب رکورد مرجع (امکان انتخاب دستی توسط کاربر اضافه شده است)
    let baseMember = cluster.find((m: any) => m._isMaster);
    if (!baseMember) {
      baseMember = cluster[0];
      let maxFields = -1;
      for(const m of cluster) {
        const count = Object.values(m._source).filter(v => !!(v as any)?.v || !!v).length;
        const validNcScore = isValidNationalCode(m.nc) ? 100 : 0;
        const score = count + validNcScore;
        if(score > maxFields) { maxFields = score; baseMember = m; }
      }
    }

    const getSafeName = (m: any) => m.originalName || "---";
    const allValidNames = Array.from(new Set(cluster.map((m: any) => getSafeName(m)).filter((n: string) => n !== "---")));

    const isReviewed = cluster.some((m: any) => m._isFromReview);

    // ۱. نام و نام خانوادگی
    let finalName = getSafeName(baseMember);
    if (baseMember._finalEdit?.name !== undefined) {
      finalName = baseMember._finalEdit.name;
    } else if (isReviewed) {
      finalName = getSafeName(baseMember);
    } else if (strategy === 'join') {
      finalName = allValidNames.join(sep);
    } else if (strategy === 'most_words') {
      finalName = allValidNames.reduce((most: string, current: string) => current.split(' ').length > most.split(' ').length ? current : most, finalName === "---" ? "" : finalName);
    } else if (strategy === 'longest_name') {
      finalName = allValidNames.reduce((best: string, current: string) => {
        if (!best) return current;
        if (current.length > best.length + 1) return current;
        if (current.length >= best.length - 1 && current.split(' ').length > best.split(' ').length) return current;
        return best;
      }, finalName === "---" ? "" : finalName);
    } else {
      // default / complete: انتخاب بهترین و کامل‌ترین نام (همراه با پر تکرار ترین)
      const nameFreq = new Map<string, number>();
      cluster.forEach((m:any) => {
        const n = getSafeName(m);
        if(n && n !== "---") nameFreq.set(n, (nameFreq.get(n) || 0) + 1);
      });
      
      let bestScore = -1;
      nameFreq.forEach((count, name) => {
        let score = 0;
        const words = name.split(/[\s‌]+/);
        if (words.length > 1) score += 100; // Has space (First Name + Last Name)
        score += words.length * 30; // More words = more complete
        score += name.length * 2; // Longer string = more accurate details
        score += count * 25; // Higher frequency = more optimized / voted by data
        
        if (score > bestScore) {
          bestScore = score;
          finalName = name;
        }
      });
    }
    if (!finalName) finalName = "---";
    
    // اعمال فاصله در اسامی فاقد فاصله
    if (options.normalizeNames !== false) {
      finalName = applyNameSpacing(finalName);
    }
    
    const baseFile = filesMap.get(baseMember._fId);
    
    if (options.detectGender) {
      const gender = detectGender(finalName);
      if (preserveStyles && baseFile) {
        const nameCol = baseFile.mapping.name;
        entry['جنسیت'] = { v: gender, s: baseMember._source[nameCol]?.s || {} };
      } else {
        entry['جنسیت'] = gender;
      }
    }

    if (preserveStyles && baseFile) {
      const nameCol = baseFile.mapping.name;
      entry['نام و نام خانوادگی'] = { v: finalName, s: baseMember._source[nameCol]?.s || {} };
    } else {
      entry['نام و نام خانوادگی'] = finalName;
    }

    // استخراج تمامی داده‌های موجود برای پر کردن خلاءها و یافتن تناقضات
    const allNCs = Array.from(new Set(cluster.map((m: any) => m.nc).filter((v: any) => !!v)));
    const allPhones = Array.from(new Set(cluster.map((m: any) => m.phone).filter((v: any) => !!v)));
    const allCities = Array.from(new Set(cluster.map((m: any) => m.city).filter((c: any) => !!c && c !== "---")));
    const allProvinces = Array.from(new Set(cluster.map((m: any) => m._normProv).filter((p: any) => !!p && p !== "نامشخص")));
    const allGroups = Array.from(new Set(cluster.map((m: any) => m.originalGroup).filter((v: any) => !!v)));

    // ۲. کد ملی و شماره تماس
    if (baseMember._finalEdit) {
      entry['کد ملی'] = baseMember._finalEdit.nc !== undefined ? baseMember._finalEdit.nc : (baseMember.nc || "");
      entry['شماره تماس'] = baseMember._finalEdit.phone !== undefined ? baseMember._finalEdit.phone : (baseMember.phone || "");
    } else if (isReviewed) {
      entry['کد ملی'] = baseMember.nc || "";
      entry['شماره تماس'] = baseMember.phone || "";
    } else {
      entry['کد ملی'] = allNCs.join(sep); // در صورت تعدد، متصل می‌شوند
      entry['شماره تماس'] = allPhones.join(sep);
    }
    
    // جمع‌آوری تناقضات برای ستون داده‌های مشکوک
    let conflicts: string[] = [];
    
    // Check for invalid national codes if requested
    if (options.validateNationalCode) {
      let ncToCheck = entry['کد ملی'];
      if (ncToCheck && !ncToCheck.includes(sep)) {
        if (!isValidNationalCode(ncToCheck)) conflicts.push(`کد ملی غلط است (${ncToCheck})`);
      } else if (!ncToCheck) {
        // Empty is not necessarily completely wrong, just empty. We won't flag it as invalid here unless we want to, but standard behavior is to only flag actual bad input.
      } else {
        // If it's a joined string without review
        const invalidNCs = allNCs.filter((nc: string) => !isValidNationalCode(nc));
        if (invalidNCs.length > 0) {
           conflicts.push(`کد ملی غلط است (${invalidNCs.join(sep)})`);
        }
      }
    }

    if (allValidNames.length > 1 && strategy !== 'join') conflicts.push(`نام‌ها: ${allValidNames.join(sep)}`);
    if (allNCs.length > 1) conflicts.push(`کد ملی‌ها: ${allNCs.join(sep)}`);
    if (allPhones.length > 1) conflicts.push(`شماره‌ها: ${allPhones.join(sep)}`);
    if (allProvinces.length > 1) conflicts.push(`استان‌ها: ${allProvinces.join(sep)}`);
    if (allCities.length > 1) conflicts.push(`شهرها: ${allCities.join(sep)}`);
    
    // ۳. استان و شهر (انتخاب مقدار معتبر به جای نامشخص)
    if (baseMember._finalEdit) {
      entry['استان'] = baseMember._finalEdit.province !== undefined ? baseMember._finalEdit.province : (baseMember._normProv && baseMember._normProv !== "نامشخص" ? baseMember._normProv : "نامشخص");
      entry['شهر'] = baseMember._finalEdit.city !== undefined ? baseMember._finalEdit.city : (baseMember.city || "");
    } else if (isReviewed) {
      entry['استان'] = baseMember._normProv && baseMember._normProv !== "نامشخص" ? baseMember._normProv : "نامشخص";
      entry['شهر'] = baseMember.city || "";
    } else {
      entry['استان'] = allProvinces.join(sep) || "نامشخص";
      entry['شهر'] = allCities.join(sep) || "";
    }
    
    // ۴. نام گروه
    entry['نام گروه/مجموعه'] = (strategy === 'join') ? allGroups.join(sep) : (allGroups[0] || "");

    // ۵. ستون‌های حضور و وفاداری (تطبیق با ادغام ردیف‌های تکراری در یک فایل)
    entry['شاخص وفاداری'] = 0;
    entry['_presence_ids'] = [];

    // Custom Columns
    const usedHeadersPerFile = new Map<string, Set<string>>();
    files.forEach(f => usedHeadersPerFile.set(f.id, new Set()));

    if (options.customColumns && options.customColumns.length > 0) {
      options.customColumns.forEach(cc => {
        const keywords = cc.keywords.split(/[,،]/).map(k => k.trim().toLowerCase()).filter(k => k);
        const gatheredValues: string[] = [];
        let firstStyle: any = null;
        
        cluster.forEach((m: any) => {
          const mFile = files.find(f => f.id === m._fId);
          if (!mFile) return;

          const explicitHeader = mFile.mapping?.[cc.id];
          
          if (cc.isConfirmed && explicitHeader) {
            usedHeadersPerFile.get(mFile.id)?.add(explicitHeader);
            const cell = m._source[explicitHeader];
            const v = (cell && typeof cell === 'object' && 'v' in cell) ? cell.v : cell;
            const strV = String(v ?? "").trim();
            if (strV && strV !== "[object Object]") {
              gatheredValues.push(strV);
              if (!firstStyle && cell && cell.s) firstStyle = cell.s;
            }
          } else if (!cc.isConfirmed) {
            mFile.headers.forEach((h: string) => {
              const hLower = h.toLowerCase();
              if (keywords.length > 0 && keywords.some(k => hLower.includes(k))) {
                usedHeadersPerFile.get(mFile.id)?.add(h);
                const cell = m._source[h];
                const v = (cell && typeof cell === 'object' && 'v' in cell) ? cell.v : cell;
                const strV = String(v ?? "").trim();
                if (strV && strV !== "[object Object]") {
                  gatheredValues.push(strV);
                  if (!firstStyle && cell && cell.s) firstStyle = cell.s;
                }
              }
            });
          }
        });
        
        const distinctValues = Array.from(new Set(gatheredValues));
        let finalVal = "";
        if (distinctValues.length > 0) {
           finalVal = cc.strategy === 'join' ? distinctValues.join(sep) : distinctValues[0];
        }
        
        if (baseMember._finalEdit && baseMember._finalEdit[cc.id] !== undefined) {
           finalVal = baseMember._finalEdit[cc.id];
        }
        
        entry[cc.name] = (options.minimalExport || !finalVal) ? finalVal : { v: finalVal, s: preserveStyles ? (firstStyle || {}) : {} };
      });
    }

    files.forEach(f => {
      // ۶. ستون‌های اختصاصی هر فایل
      const membersInFile = cluster.filter((m: any) => m._fId === f.id);
      
      const timesPresent = membersInFile.length;
      entry[`حضور در ${f.name}`] = timesPresent;
      if (timesPresent > 0) {
        entry['شاخص وفاداری'] += 1; // یکبار حضور برای هر فایل
        entry['_presence_ids'].push(f.id);
      }

      f.headers.forEach((h: string) => {
        if (usedHeadersPerFile.get(f.id)?.has(h)) return;

        const key = `${f.name}_${h}`;
        if (membersInFile.length > 0) {
          const validValues = membersInFile
            .map((m: any) => m._source[h])
            .map((cell: any) => (cell && typeof cell === 'object' && 'v' in cell) ? cell.v : cell)
            .map((v: any) => String(v ?? "").trim())
            .filter((v: string) => v !== "" && v !== "[object Object]");
            
          const distinctValues = Array.from(new Set(validValues));
          
          if (distinctValues.length > 0) {
            const val = distinctValues.join(sep);
            if (options.minimalExport) {
              entry[key] = val;
            } else {
              entry[key] = { 
                v: val, 
                s: preserveStyles ? (membersInFile[0]._source[h]?.s || {}) : {} 
              };
            }
          } else {
            entry[key] = "";
          }
        } else {
          entry[key] = "";
        }
      });
    });

    let suspStr = conflicts.join(' | ');
    if (baseMember._isFromReview && baseMember._reviewInfo) {
       suspStr = suspStr ? `${suspStr} | ${baseMember._reviewInfo}` : baseMember._reviewInfo;
    }
    entry['داده‌های مشکوک'] = suspStr;
    
    if (options.appendExportCause) {
       entry['علت ارجاع در بررسی'] = baseMember._conflictReason || '';
    }
    entry['_conflictReason'] = baseMember._conflictReason || '';
    
    // Only mark as suspicious if there are actual unresolved data conflicts.
    // Being reviewed shouldn't make the final record 'suspicious' if it's perfectly clean now!
    entry['_is_suspicious'] = conflicts.length > 0;
    synthesizedRows.push(entry);
  }

  // Sort: Put records with invalid national code at the very end
  synthesizedRows.sort((a, b) => {
    const aInvalidNC = (a['داده‌های مشکوک'] || '').includes('کد ملی غلط است') || (a['داده‌های مشکوک'] || '').includes('نامعتبر');
    const bInvalidNC = (b['داده‌های مشکوک'] || '').includes('کد ملی غلط است') || (b['داده‌های مشکوک'] || '').includes('نامعتبر');
    if (aInvalidNC && !bInvalidNC) return 1;
    if (!aInvalidNC && bInvalidNC) return -1;
    return 0;
  });

  if (onProgress) onProgress(100, "پایان پردازش.");
  await new Promise(r => setTimeout(r, 0));

  return synthesizedRows;
};
