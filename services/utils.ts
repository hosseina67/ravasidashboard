
export const toPersianDigits = (str: string | number): string => {
  return String(str).replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[parseInt(d)]);
};

export const toEnglishDigits = (str: string | number): string => {
  return String(str)
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
};

export const getPersianDateString = (): string => {
  const dateStr = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date()).replace(/\//g, '-');
  return toEnglishDigits(dateStr);
};

export const standardizePersianChars = (str: string): string => {
  if (!str) return "";
  let text = str
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[\u200B-\u200D\uFEFF]/g, " ")
    .replace(/[ـ\-–—/\\()_.:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const prefixes = [
    'موسسه فرهنگی قرآنی و هنری', 'موسسه فرهنگی هنری', 'موسسه فرهنگی جهادی', 'موسسه قرآنی و فرهنگی',
    'مرکز راهبردی تعالی خانواده', 'گروه جهادی تبلیغی', 'هیئت متوسلین به', 'حسینیه مادروکودک',
    'حسینیه مادر و کودک', 'تشکل فرهنگی دختران', 'قرارگاه مردمی جوانی جمعیت', 'قرارگاه جهادی',
    'مرکز راهبردی خانواده', 'مرکز نیکوکاری', 'مرکز راهبردی', 'مواسات مادرانه', 'رویشکده مادرفرزندی',
    'رویشکده مادر فرزندی', 'شبکه بانوان تمدن ساز', 'خانه مادر و کودک', 'جمعیت همیاران سلامت',
    'بسیج طلاب', 'قرارگاه تربیت', 'پیروان عترت', 'سائلین الزهرا', 'سربازان ولایت', 'خادم الشهدا',
    'رهپویان کوثر', 'یاوران مهدوی', 'مهدی یاوران', 'بنت الهدی', 'نورالهدی', 'عاشقان ولایت',
    'گروه جهادی', 'گروه مردمی', 'گروه مذهبی', 'قرارگاه', 'مجموعه', 'تشکل', 'هیئت', 'هیات', 
    'هیأت', 'هئیت', 'هیت', 'موسسه', 'مؤسسه', 'انجمن', 'ستاد', 'واحد', 'مرکز', 'پایگاه', 
    'کانون', 'مجمع', 'بنیاد', 'دفتر', 'شرکت', 'سازمان', 'کارگروه', 'مجتمع', 'پردیس', 
    'فرهنگسرا', 'آموزشگاه', 'دانشگاه', 'دانشکده', 'پژوهشگاه', 'پژوهشکده', 'تیم', 'باشگاه', 
    'سرای', 'خانه', 'اتحادیه', 'صنف', 'جمعیت', 'شبکه', 'کاروان', 'گروه', 'حسینیه', 'مکتب',
    'حلقه میانی', 'دبیر جمعیت', 'دبیر', 'جانشین', 'خادمیار', 'سفیران', 'منتظران', 'یاوران', 
    'یاران', 'رهپویان', 'طلایه داران', 'پیشگامان', 'کنشگران', 'همیار', 'نوسرباز',
    'حضرت', 'سید', 'سیده', 'آقای', 'خانم', 'دکتر', 'مهندس', 'حاج', 'حاجی', 'کربلایی', 
    'مشهدی', 'جناب', 'سرکار', 'امیر', 'شیخ', 'میرزا', 'سادات', 'استاد', 'تیمسار', 
    'سرهنگ', 'سردار', 'شهید', 'شهیده'
  ].sort((a, b) => b.length - a.length);

  let changed = true;
  while (changed) {
    changed = false;
    for (const p of prefixes) {
      const reg = new RegExp(`^${p}\\s+`, 'i');
      if (reg.test(text)) {
        text = text.replace(reg, "").trim();
        changed = true;
        break;
      }
    }
  }

  const suffixes = [
    'علیه السلام', 'سلام الله علیها', 'عجل الله تعالی فرجه الشریف', 'عجل الله فرجه', 
    'رضوان الله علیه', 'مدظله العالی', 'دام ظله', 'سلام الله', 'شریف', 'عج', 'س', 'ع', 'ره'
  ];
  
  for (const s of suffixes) {
    const reg = new RegExp(`\\s+${s}$`, 'i');
    if (reg.test(text)) {
      text = text.replace(reg, "").trim();
    }
  }

  text = text.replace(/\s[سع(عج)(ره)]$/g, "").trim();
  return text.trim();
};

export const sanitizeFilename = (filename: string): string => {
  if (!filename) return "file";
  return filename.replace(/[\\/:*?"<>|]/g, "").trim() || "file";
};

export const standardizePhoneNumber = (phone: any): string | null => {
  if (phone == null) return null;
  let phoneStr = toEnglishDigits(String(phone)).replace(/[^\d]/g, '');
  if (phoneStr.startsWith("98")) phoneStr = "0" + phoneStr.substring(2);
  else if (phoneStr.startsWith("0098")) phoneStr = "0" + phoneStr.substring(4);
  else if (phoneStr.length === 10 && phoneStr.startsWith('9')) phoneStr = '0' + phoneStr;
  return /^09\d{9}$/.test(phoneStr) ? phoneStr : null;
};

export const standardizeNationalCode = (nc: any): string | null => {
  if (nc == null) return null;
  let str = toEnglishDigits(String(nc)).replace(/[^\d]/g, '');
  if (!str) return null;
  let ncStr = str.padStart(10, '0');
  return /^\d{10}$/.test(ncStr) ? ncStr : null;
};

export const isValidNationalCode = (code: string | null): boolean => {
  if (!code || !/^\d{10}$/.test(code)) return false;
  
  // Check if all digits are the same
  if (/^(\d)\1{9}$/.test(code)) return false;
  
  const check = parseInt(code[9], 10);
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += parseInt(code[i], 10) * (10 - i);
  }
  
  const remainder = sum % 11;
  if (remainder < 2) {
    return check === remainder;
  } else {
    return check === (11 - remainder);
  }
};

export const levenshteinDistance = (a: string, b: string): number => {
  const matrix: number[][] = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) matrix[i][j] = matrix[i - 1][j - 1];
      else matrix[i][j] = Math.min(matrix[i - 1][j - 1] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j] + 1);
    }
  }
  return matrix[b.length][a.length];
};

export const guessColumnType = (col: string): 'name' | 'phone' | 'national_code' | 'province' | 'city' | 'group_name' | 'unknown' => {
  if (!col) return 'unknown';
  
  let norm = col.trim().toLowerCase()
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[\u200B-\u200D\uFEFF]/g, " ")
    .replace(/\s+/g, " ");

  const segments = norm.split('_');
  const mainPart = segments[segments.length - 1].trim();

  if (
    mainPart.includes("موبایل") || 
    mainPart.includes("تلفن") || 
    mainPart.includes("تماس") || 
    mainPart.includes("همراه") || 
    mainPart.includes("phone") || 
    mainPart.includes("mobile")
  ) return 'phone';

  if (mainPart.includes("کد ملی") || mainPart.includes("کدملی") || mainPart.includes("national code") || mainPart.includes("national id")) return 'national_code';

  if (mainPart.includes("مسئول") || mainPart.includes("نام کامل") || mainPart.includes("نام و نام خانوادگی") || mainPart.includes("نام خانوادگی") || mainPart.includes("فامیل")) return 'name';

  if (mainPart === "استان" || (mainPart.includes("استان") && !mainPart.includes("شهر"))) return 'province';

  if (mainPart.includes("شهر") || mainPart.includes("city") || mainPart.includes("شهرستان")) return 'city';

  const isGroupRelated = mainPart.includes("گروه") || mainPart.includes("مجموعه") || mainPart.includes("هیات") || mainPart.includes("هیئت") || mainPart.includes("تشکل") || mainPart.includes("موسسه");
  const isRoleRelated = mainPart.includes("نقش") || mainPart.includes("سمت") || mainPart.includes("مسئولیت") || mainPart.includes("پست");
  
  if (isGroupRelated && !isRoleRelated) return 'group_name';

  if (mainPart === "نام") return 'name';

  return 'unknown';
};

export const getSmartDefault = (cluster: any, field: string) => {
  if (cluster.finalEdit?.[field] !== undefined) return cluster.finalEdit[field];
  const master = cluster.members.find((m: any) => m._isMaster) || cluster.members[0];
  
  if (field === 'name') {
    const allNames = cluster.members.map((m: any) => String(m.originalName || '')).filter((n: string) => n && n !== "---" && n.trim().length > 0);
    let bestName = master.originalName || '';
    if (allNames.length > 0) {
      const nameFreq = new Map<string, number>();
      allNames.forEach((n: string) => nameFreq.set(n, (nameFreq.get(n) || 0) + 1));
      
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
          bestName = name;
        }
      });
    }
    return bestName;
  } else if (field === 'nc') {
    const validNc = cluster.members.map((m: any) => m.nc).find((nc: string) => nc && isValidNationalCode(nc));
    if (validNc) return validNc;
    return master.nc || cluster.members.find((m: any) => m.nc)?.nc || '';
  } else if (field === 'phone') {
    return master.phone || cluster.members.find((m: any) => m.phone)?.phone || '';
  } else if (field === 'province') {
    return (master._normProv && master._normProv !== "نامشخص") ? master._normProv : 
           (cluster.members.find((m: any) => m._normProv && m._normProv !== "نامشخص")?._normProv || master._normProv || "نامشخص");
  } else if (field === 'city') {
    return (master.city && master.city !== "---") ? master.city : 
           (cluster.members.find((m: any) => m.city && m.city !== "---")?.city || '');
  }
  return '';
};
