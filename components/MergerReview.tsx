
import React, { useState } from 'react';
import { toPersianDigits, isValidNationalCode, getSmartDefault } from '../services/utils';
import { normalizeAdvancedNames } from '../services/mergerService';
import { detectGender } from '../services/genderDetector';

interface Props {
  reviewClusters: any[];
  setReviewClusters: React.Dispatch<React.SetStateAction<any[]>>;
  onFinalize: (options?: { applyGenderDetection: boolean, applyValidateNationalCode?: boolean }) => void;
  onBack: () => void;
  totalFiles: number;
  processing?: boolean;
  progressPercent?: number;
  progressMsg?: string;
  advOptions?: any;
}

const MergerReview: React.FC<Props> = ({ reviewClusters, setReviewClusters, onFinalize, onBack, totalFiles, processing, progressPercent, progressMsg, advOptions }) => {
  const [currentPage, setCurrentPage] = useState(1);
  const [ribbonTab, setRibbonTab] = useState<'home' | 'batch' | 'auto'>('home');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  
  const [searchTerm, setSearchTerm] = useState('');
  const [filterReason, setFilterReason] = useState('all');
  const [filterDecision, setFilterDecision] = useState('all');
  const [selectedForExtraction, setSelectedForExtraction] = useState<Set<string>>(new Set());
  const [applyGenderDetection, setApplyGenderDetection] = useState(true);
  const [applyValidateNationalCode, setApplyValidateNationalCode] = useState(true);
  const [appendExportCause, setAppendExportCause] = useState(false);
  const [previewAction, setPreviewAction] = React.useState<{ id: string, type: 'smart' | 'separate', result?: 'merge' | 'separate' } | null>(null);
  const [globalPreview, setGlobalPreview] = React.useState<{ action: 'smart' | 'separate' } | null>(null);

  // States for Smart Iranian city and province tracking
  const [selectedProvinces, setSelectedProvinces] = React.useState<string[]>([]);
  const [showGeoAuditModal, setShowGeoAuditModal] = React.useState(false);
  const [geoTab, setGeoTab] = React.useState<'provinces' | 'cities' | 'corrections'>('provinces');
  
  const itemsPerPage = 100;

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  // تنظیم هوشمندانه رکوردهای پایه برای اولین بار اگر نشده باشند
  React.useEffect(() => {
    setReviewClusters(prev => {
      let changed = false;
      const updated = prev.map(c => {
        if (!c.members.some((m: any) => m._isMaster)) {
          changed = true;
          // یافتن بهترین رکورد (طولانی‌ترین نام + کمترین خالی)
          let bestIdx = 0;
          let maxScore = -1;
          c.members.forEach((m: any, i: number) => {
            const dataCount = Object.values(m._source).filter(v => !!(v as any)?.v).length;
            const nameLen = (m.originalName || '').length;
            const validNcScore = isValidNationalCode(m.nc) ? 100 : 0;
            const score = dataCount * 10 + nameLen + validNcScore;
            if (score > maxScore) { maxScore = score; bestIdx = i; }
          });
          const newMembers = c.members.map((m: any, i: number) => ({ ...m, _isMaster: i === bestIdx }));
          return { ...c, members: newMembers };
        }
        return c;
      });
      return changed ? updated : prev;
    });
  }, []);

  const handleDecision = (id: string, decision: 'merge' | 'separate') => {
    if (decision === 'separate') {
       setReviewClusters(prev => prev.flatMap(c => {
          if (c.id === id) {
             return c.members.map((m: any, idx: number) => ({
                ...c,
                id: c.members.length > 1 ? `${c.id}_sep_${idx}` : c.id,
                members: [{...m, _isMaster: true}],
                decision: 'merge',
                conflictReason: `تفکیک دستی (${c.conflictReason})`,
                _userModified: true
             }));
          }
          return c;
       }));
    } else {
       setReviewClusters(prev => prev.map(c => c.id === id ? { ...c, decision, _userModified: true } : c));
    }
  };

  const separateMember = (clusterId: string, memberIdx: number) => {
    setReviewClusters(prev => {
      const newClusters = [...prev];
      const cIdx = newClusters.findIndex(c => c.id === clusterId);
      if (cIdx === -1) return prev;

      const cluster = newClusters[cIdx];
      if (cluster.members.length <= 1) return prev;

      const memberToExtract = cluster.members[memberIdx];
      const remainingMembers = cluster.members.filter((_, i) => i !== memberIdx);
      
      newClusters[cIdx] = { ...cluster, members: remainingMembers };
      newClusters.push({
        id: 'sep_' + String(Math.random()).substr(2, 6) + '_' + String(Date.now()).substr(6),
        province: memberToExtract._normProv,
        members: [memberToExtract],
        decision: 'separate',
        conflictReason: 'استخراج دستی'
      });

      return newClusters;
    });
  };

  const explodeCluster = (clusterId: string) => {
    setReviewClusters(prev => {
      const cluster = prev.find(c => c.id === clusterId);
      if (!cluster) return prev;
      
      const others = prev.filter(c => c.id !== clusterId);

      // Group by Name + Province
      const grouped = new Map<string, any[]>();
      cluster.members.forEach((m: any) => {
        // use standardized name if available, otherwise original name
        const n = (m.name || m.originalName || '').trim().replace(/\s+/g, ' ');
        const p = m._normProv || 'Unknown';
        const key = `${n}_${p}`;
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key)!.push(m);
      });

      const exploded = Array.from(grouped.values()).map((groupMembers: any[], idx: number) => ({
        id: 'ext_' + String(Math.random()).substr(2, 6) + '_' + String(Date.now()).substr(6) + '_' + idx,
        province: groupMembers[0]._normProv,
        members: groupMembers,
        decision: 'separate',
        conflictReason: 'تفکیک دسته‌جمعی بر اساس استان/نام'
      }));
      
      return [...others, ...exploded];
    });
  };

  const splitClusterByField = (clusterId: string, field: 'phone' | 'city' | 'province') => {
    setReviewClusters(prev => {
      const cluster = prev.find(c => c.id === clusterId);
      if (!cluster) return prev;
      
      const others = prev.filter(c => c.id !== clusterId);

      // Group by field
      const grouped = new Map<string, any[]>();
      cluster.members.forEach((m: any) => {
        const val = m[field === 'province' ? '_normProv' : field] || 'نامشخص';
        const key = String(val).trim();
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key)!.push(m);
      });

      const exploded = Array.from(grouped.values()).map((groupMembers: any[], idx: number) => ({
        id: 'ext_' + String(Math.random()).substr(2, 6) + '_' + String(Date.now()).substr(6) + '_' + idx,
        province: groupMembers[0]._normProv,
        members: groupMembers,
        decision: 'separate',
        conflictReason: `تفکیک شده با پیشنهاد هوشمند (بر اساس ${field === 'phone' ? 'شماره موبایل' : field === 'city' ? 'شهر' : 'استان'})`
      }));
      
      return [...others, ...exploded];
    });
    showToast('تفکیک خودکار با موفقیت اعمال شد و گروه‌های جدید جهت تایید معلق شدند.');
  };

  const applySmartSplitToCluster = (clusterId: string) => {
    setReviewClusters(prev => {
      const cluster = prev.find(c => c.id === clusterId);
      if (!cluster) return prev;
      
      const others = prev.filter(c => c.id !== clusterId);
      const subGroups = smartSplitMembers(cluster.members);
      
      const exploded = subGroups.map((groupMembers: any[], idx: number) => {
        // compute master
        const ncCounts = new Map<string, number>();
        const phoneCounts = new Map<string, number>();
        groupMembers.forEach((m: any) => {
          if (m.nc) ncCounts.set(m.nc, (ncCounts.get(m.nc) || 0) + 1);
          if (m.phone) phoneCounts.set(m.phone, (phoneCounts.get(m.phone) || 0) + 1);
        });

        let bestIdx = 0;
        let maxScore = -1;
        groupMembers.forEach((m: any, i: number) => {
          const dataCount = Object.values(m._source).filter(v => !!(v as any)?.v).length;
          const nameLen = (m.originalName || '').length;
          const ncFreq = ncCounts.get(m.nc) || 0;
          const phoneFreq = phoneCounts.get(m.phone) || 0;
          const validNcScore = isValidNationalCode(m.nc) ? 1000 : 0;
          let score = dataCount * 2 + nameLen * 3 + ncFreq * 10 + phoneFreq * 10 + validNcScore;
          if (score > maxScore) { maxScore = score; bestIdx = i; }
        });

        const newMembers = groupMembers.map((m: any, i: number) => ({ ...m, _isMaster: i === bestIdx }));
        
        const distinctNamesStr = Array.from(new Set(newMembers.map((m:any) => m.originalName))).filter((v)=>!!v);
        const distinctPhonesStr = Array.from(new Set(newMembers.map((m:any) => m.phone).filter((v:any) => !!v)));
        const distinctNcStr = Array.from(new Set(newMembers.map((m:any) => m.nc).filter((v:any) => !!v)));
        
        let actualReasons = [];
        if(distinctNamesStr.length > 1) actualReasons.push('تفاوت نام');
        if(distinctPhonesStr.length > 1) actualReasons.push('تفاوت شماره');
        if(distinctNcStr.length > 1) actualReasons.push('تفاوت کد ملی');
        let computedReason = actualReasons.length > 0 ? `تفکیک هوشمند (${actualReasons.join(' و ')})` : `تفکیک هوشمند (بدون تضاد درونی)`;

        return {
          ...cluster,
          id: idx > 0 ? `${cluster.id}_ext_${idx}` : cluster.id,
          province: newMembers[0]?._normProv || cluster.province,
          members: newMembers,
          decision: 'merge',
          conflictReason: subGroups.length > 1 ? computedReason : cluster.conflictReason,
          _userModified: true
        };
      });
      
      return [...others, ...exploded];
    });
    showToast('هوشمند: گروه به اشخاص مجزا تفکیک و درونی ادغام شد.');
  };

  const setMasterMember = (clusterId: string, memberIdx: number) => {
    setReviewClusters(prev => prev.map(c => {
      if (c.id !== clusterId) return c;
      const newMembers = c.members.map((m: any, i: number) => ({ ...m, _isMaster: i === memberIdx }));
      return { ...c, members: newMembers, decision: 'merge', finalEdit: undefined };
    }));
  };

  const handleEditFinal = (clusterId: string, field: string, value: string) => {
    setReviewClusters(prev => prev.map(c => {
      if (c.id !== clusterId) return c;
      return { 
        ...c, 
        finalEdit: { ...(c.finalEdit || {}), [field]: value },
        decision: 'merge'
      };
    }));
  };

  const applyBatch = (reasonKeyword: string, decision: 'merge' | 'separate') => {
    let count = 0;
    
    if (decision === 'merge') {
      setReviewClusters(prev => prev.map(c => {
        if (c.conflictReason?.includes(reasonKeyword)) {
          count++;
          return { ...c, decision };
        }
        return c;
      }));
      showToast(`عملیات ادغام روی ${count} پوشه اعمال شد.`);
    } else {
      // For separation, we physically explode them into subgroups
      setReviewClusters(prev => {
        const next: any[] = [];
        prev.forEach(c => {
          if (c.conflictReason?.includes(reasonKeyword)) {
            count++;
            // Group by Name + Province
            const grouped = new Map<string, any[]>();
            c.members.forEach((m: any) => {
              const n = (m.name || m.originalName || '').trim().replace(/\s+/g, ' ');
              const p = m._normProv || 'Unknown';
              const key = `${n}_${p}`;
              if (!grouped.has(key)) grouped.set(key, []);
              grouped.get(key)!.push(m);
            });

            Array.from(grouped.values()).forEach((groupMembers: any[], idx: number) => {
              next.push({
                id: 'ext_' + String(Math.random()).substr(2, 6) + '_' + String(Date.now()).substr(6) + '_' + idx,
                province: groupMembers[0]._normProv,
                members: groupMembers,
                decision: 'separate',
                conflictReason: `تفکیک شده (${reasonKeyword})`
              });
            });
          } else {
            next.push(c);
          }
        });
        return next;
      });
      showToast(`تعداد ${count} پوشه بر اساس استان/نام تفکیک شدند.`);
    }
  };

  const smartSplitMembers = (members: any[]) => {
    if (members.length <= 1) return [members];
    const maxIdx = members.length;
    const adj = Array.from({length: maxIdx}, () => [] as number[]);
    for(let i=0; i<maxIdx; i++) {
       for(let j=i+1; j<maxIdx; j++) {
          const m1 = members[i];
          const m2 = members[j];
          
          const normPhone = (p: string) => (p || '').replace(/[^\d]/g, '');
          const normNC = (nc: string) => (nc || '').replace(/[^\d]/g, '');
          
          const p1 = normPhone(m1.phone);
          const p2 = normPhone(m2.phone);
          const nc1 = normNC(m1.nc);
          const nc2 = normNC(m2.nc);
          
          const sharePhone = p1.length >= 8 && p1 === p2;
          const shareNC = nc1.length >= 8 && nc1 === nc2 && isValidNationalCode(nc1);
          
          const validProv = (p: string) => p && p.trim() !== '' && p.trim() !== 'نامشخص' && p.trim() !== '---';
          const validCity = (c: string) => c && c.trim() !== '' && c.trim() !== 'نامشخص' && c.trim() !== '---';
          
          const shareProv = validProv(m1._normProv) && validProv(m2._normProv) && m1._normProv === m2._normProv;
          const shareCity = validCity(m1.city) && validCity(m2.city) && m1.city === m2.city;
          
          const conflictPhone = p1 && p2 && p1 !== p2;
          const conflictNC = nc1 && nc2 && nc1 !== nc2 && isValidNationalCode(nc1) && isValidNationalCode(nc2);

          let connected = false;
          if (shareNC) {
             connected = true; // Same National Code = same person, even if phone changed
          } else if (conflictNC) {
             connected = false; // Different National Codes = different people (even if they share phone)
          } else if (conflictPhone) {
             connected = false; // Different phones, and no shareNC to save them
          } else if (sharePhone) {
             connected = true;
          } else if (shareProv && shareCity) {
             connected = true;
          } else if (shareProv && (!validCity(m1.city) || !validCity(m2.city)) && (!p1 || !p2) && (!nc1 || !nc2)) {
             connected = true;
          }

          if(connected) {
             adj[i].push(j);
             adj[j].push(i);
          }
       }
    }

    const visited = new Set<number>();
    const subClusters: any[][] = [];
    for(let i=0; i<maxIdx; i++) {
       if(!visited.has(i)) {
           const queue = [i];
           const group = [];
           visited.add(i);
           while(queue.length > 0) {
               const curr = queue.shift()!;
               group.push(members[curr]);
               for(const neighbor of adj[curr]) {
                  if(!visited.has(neighbor)) {
                     visited.add(neighbor);
                     queue.push(neighbor);
                  }
               }
           }
           subClusters.push(group);
       }
    }
    return subClusters;
  };

  const applyAutoMaster = () => {
    let count = 0;
    setReviewClusters(prev => prev.flatMap(c => {
      // Apply allowing smart categorization
      if (c.decision === 'separate') {
         count++;
         const subGroups = smartSplitMembers(c.members);
         return subGroups.map((group, idx) => {
            // compute best master for this group
            const ncCounts = new Map<string, number>();
            const phoneCounts = new Map<string, number>();
            group.forEach((m: any) => {
              if (m.nc) ncCounts.set(m.nc, (ncCounts.get(m.nc) || 0) + 1);
              if (m.phone) phoneCounts.set(m.phone, (phoneCounts.get(m.phone) || 0) + 1);
            });

            let bestIdx = 0;
            let maxScore = -1;
            group.forEach((m: any, i: number) => {
              const dataCount = Object.values(m._source).filter(v => !!(v as any)?.v).length;
              const nameLen = (m.originalName || '').length;
              const ncFreq = ncCounts.get(m.nc) || 0;
              const phoneFreq = phoneCounts.get(m.phone) || 0;
              const validNcScore = isValidNationalCode(m.nc) ? 1000 : 0;
              let score = dataCount * 2 + nameLen * 3 + ncFreq * 10 + phoneFreq * 10 + validNcScore;
              if (score > maxScore) { maxScore = score; bestIdx = i; }
            });

            const newMembers = group.map((m: any, i: number) => ({ ...m, _isMaster: i === bestIdx }));
            
            const distinctNamesStr = Array.from(new Set(newMembers.map((m:any) => m.originalName))).filter((v)=>!!v);
            const distinctPhonesStr = Array.from(new Set(newMembers.map((m:any) => m.phone).filter((v:any) => !!v)));
            const distinctNcStr = Array.from(new Set(newMembers.map((m:any) => m.nc).filter((v:any) => !!v)));
            
            let actualReasons = [];
            if(distinctNamesStr.length > 1) actualReasons.push('تفاوت نام');
            if(distinctPhonesStr.length > 1) actualReasons.push('تفاوت شماره');
            if(distinctNcStr.length > 1) actualReasons.push('تفاوت کد ملی');
            let computedReason = actualReasons.length > 0 ? `تفکیک هوشمند (${actualReasons.join(' و ')})` : `تفکیک هوشمند (بدون تضاد درونی)`;

            return {
               ...c,
               id: idx > 0 ? `${c.id}_ext_${idx}` : c.id,
               members: newMembers,
               decision: 'merge',
               conflictReason: subGroups.length > 1 ? computedReason : c.conflictReason,
               _userModified: true
            };
         });
      }
      return c;
    }));
    showToast(`برای ${count} گروه، تفکیک استخراج هوشمند اعمال شد.`);
  };

  const handleNormalizeNames = () => {
    setReviewClusters(prev => normalizeAdvancedNames(prev));
    showToast(`اسامی با موفقیت نرمال‌سازی (اصلاح ی/ک، شناسایی و فاصله‌گذاری نام خانوادگی) شدند.`);
  };

  const toggleMemberExtraction = (clusterId: string, memberIdx: number) => {
    const key = `${clusterId}_${memberIdx}`;
    setSelectedForExtraction(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const extractSelectedGroup = (clusterId: string) => {
    setReviewClusters(prev => {
      const newClusters = [...prev];
      const cIdx = newClusters.findIndex(c => c.id === clusterId);
      if (cIdx === -1) return prev;

      const cluster = newClusters[cIdx];
      const indicesToExtract = Array.from(selectedForExtraction)
                               .filter(k => k.startsWith(`${clusterId}_`))
                               .map(k => parseInt(k.split('_').pop() || '0', 10))
                               .sort((a,b) => b - a);
      if (indicesToExtract.length === 0 || indicesToExtract.length === cluster.members.length) return prev;

      const membersToExtract = indicesToExtract.map(idx => cluster.members[idx]);
      let remainingMembers = [...cluster.members];
      indicesToExtract.forEach(idx => {
         remainingMembers.splice(idx, 1);
      });
      
      newClusters[cIdx] = { ...cluster, members: remainingMembers };
      newClusters.push({
        id: 'newgrp_' + String(Math.random()).substr(2, 6) + '_' + String(Date.now()).substr(6),
        province: membersToExtract[0]._normProv,
        members: membersToExtract,
        decision: 'merge',
        conflictReason: 'استخراج گروهی دستی'
      });

      return newClusters;
    });
    
    // Clear selection
    setSelectedForExtraction(prev => {
      const next = new Set(prev);
      Array.from(next).filter(k => k.startsWith(`${clusterId}_`)).forEach(k => next.delete(k));
      return next;
    });
  };

  const isVisibleCluster = (c: any) => 
    c.members.length > 1 || 
    (c.conflictReason && c.conflictReason.includes('نامعتبر')) || 
    c.decision === 'separate' || 
    c._userModified === true ||
    c.members.some((m: any) => m.nc && !isValidNationalCode(m.nc));

  // Stats calculation
  const validClusters = reviewClusters.filter((c: any) => 
    c.members.length > 1 || 
    (c.conflictReason && c.conflictReason.includes('نامعتبر')) ||
    c.members.some((m: any) => m.nc && !isValidNationalCode(m.nc))
  );
  const mergedCount = validClusters.filter(c => c.decision === 'merge').length;
  const separatedCount = validClusters.filter(c => c.decision === 'separate').length;
  const totalCount = validClusters.length;
  const completionPercent = totalCount > 0 ? Math.round(((mergedCount + separatedCount) / totalCount) * 100) : 0;

  // Global Preview Calculation
  let smartMergeSt = 0;
  let smartSepSt = 0;
  if (globalPreview?.action === 'smart') {
      reviewClusters.forEach(c => {
        if (c.decision !== 'separate') return;
        const subGroups = smartSplitMembers(c.members);
        if (subGroups.length === 1) smartMergeSt++;
        else smartSepSt++;
      });
  }

  // محاسبه هوشمند درصد و رصد شهرهای ایران برای کل ورک‌اسپیس
  const geoStatsAndCorrections = React.useMemo(() => {
    const provinceCounts: Record<string, number> = {};
    const cityCounts: Record<string, number> = {};
    const correctionsList: { id: string; name: string; originalProv: string; originalCity: string; correctedProv: string; correctedCity: string }[] = [];
    let totalRecords = 0;

    reviewClusters.forEach(c => {
      c.members.forEach((m: any) => {
        const prov = m._normProv || "نامشخص";
        const city = m.city && m.city !== "---" && m.city !== "نامشخص" ? m.city : "نامشخص";

        provinceCounts[prov] = (provinceCounts[prov] || 0) + 1;
        totalRecords++;

        if (city && city !== "نامشخص") {
          cityCounts[city] = (cityCounts[city] || 0) + 1;
        }

        // بررسی اینکه آیا اصلاح شهر صورت گرفته است یا خیر
        const origCityClean = String(m.originalCity || m.city || "").trim();
        const origProvClean = String(m.originalProvince || m._normProv || "").trim();

        if (
          (origCityClean && m.city && origCityClean !== m.city) ||
          (origProvClean && m._normProv && origProvClean !== m._normProv)
        ) {
          correctionsList.push({
            id: `${c.id}_${m.phone || m.nc || m.name}`,
            name: m.name || m.originalName || "---",
            originalProv: origProvClean || "نامشخص",
            originalCity: origCityClean || "نامشخص",
            correctedProv: m._normProv,
            correctedCity: m.city
          });
        }
      });
    });

    const provincesList = Object.entries(provinceCounts)
      .map(([name, count]) => ({
        name,
        count,
        percent: totalRecords > 0 ? ((count / totalRecords) * 100).toFixed(1) : "0",
      }))
      .sort((a, b) => b.count - a.count);

    const citiesList = Object.entries(cityCounts)
      .map(([name, count]) => ({
        name,
        count,
        percent: totalRecords > 0 ? ((count / totalRecords) * 100).toFixed(1) : "0",
      }))
      .sort((a, b) => b.count - a.count);

    return { provincesList, citiesList, correctionsList, totalRecords };
  }, [reviewClusters]);

  // فیلتر کردن کلاسترهای مورد نظر
  // Hide clusters with only 1 member from the UI view unless they have a validation issue (e.g. invalid national code)
  let filteredClusters = reviewClusters.filter(isVisibleCluster);

  // اعمال فیلتر چندگانه استان‌های انتخاب شده (چک‌لیست)
  if (selectedProvinces.length > 0) {
    filteredClusters = filteredClusters.filter(c => 
      c.members.some((m: any) => selectedProvinces.includes(m._normProv || "نامشخص"))
    );
  }
  
  if (filterDecision === 'user_modified') {
    filteredClusters = filteredClusters.filter(c => c._userModified);
  } else if (filterDecision === 'suspicious') {
    filteredClusters = filteredClusters.filter(c => {
      const validNames = Array.from(new Set(c.members.map((m: any) => m.name || m.originalName).filter((n: string) => n && n !== "---")));
      const validNcs = Array.from(new Set(c.members.map((m: any) => m.nc).filter((nc: string) => !!nc)));
      const validPhones = Array.from(new Set(c.members.map((m: any) => m.phone).filter((p: string) => !!p)));
      const validProvinces = Array.from(new Set(c.members.map((m: any) => m._normProv).filter((p: string) => p && p !== "نامشخص")));
      const validCities = Array.from(new Set(c.members.map((m: any) => m.city).filter((city: string) => city && city !== "---" && city !== "نامشخص")));
      const hasInvalidNC = c.members.some((m: any) => m.nc && !isValidNationalCode(m.nc));

      return (
        validNames.length > 1 ||
        validNcs.length > 1 ||
        validPhones.length > 1 ||
        validProvinces.length > 1 ||
        validCities.length > 1 ||
        hasInvalidNC
      );
    });
  } else if (filterDecision !== 'all') {
    filteredClusters = filteredClusters.filter(c => c.decision === filterDecision);
  }
  if (filterReason !== 'all') {
    filteredClusters = filteredClusters.filter(c => c.conflictReason && c.conflictReason.includes(filterReason));
  }
  if (searchTerm) {
    filteredClusters = filteredClusters.filter(c => 
      c.members.some((m: any) => 
        (m.originalName && m.originalName.includes(searchTerm)) ||
        (m.nc && m.nc.includes(searchTerm)) ||
        (m.phone && m.phone.includes(searchTerm))
      ) || (c.conflictReason && c.conflictReason.includes(searchTerm))
    );
  }

  const sortedClusters = [...filteredClusters].sort((a, b) => {
    const reasonA = a.conflictReason || '';
    const reasonB = b.conflictReason || '';
    if (reasonA !== reasonB) {
      return reasonA.localeCompare(reasonB, 'fa');
    }
    return (a.id || '').localeCompare(b.id || '', 'fa');
  });

  const totalPages = Math.ceil(sortedClusters.length / itemsPerPage);
  const currentItems = sortedClusters.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  return (
    <div className="bg-slate-50 border border-slate-300 rounded-lg shadow-2xl animate-in fade-in duration-500 text-right font-sans overflow-hidden" dir="rtl">
      {/* Window Header */}
      <div className="bg-slate-200 border-b border-slate-300 px-4 py-2 flex justify-between items-center text-xs text-slate-700 font-bold relative">
        <div className="flex gap-2 items-center">
          <span className="text-base">🗂️</span>
          <span>ابزار مدیریت و بازبینی تضادهای داده (Advanced Conflict Resolution)</span>
        </div>
        
        {toastMessage && (
          <div className="absolute left-1/2 -translate-x-1/2 top-10 bg-slate-800 text-white px-6 py-2 rounded-full shadow-2xl z-50 text-xs font-black animate-in slide-in-from-top-4 fade-in duration-300">
            {toastMessage}
          </div>
        )}

        <div className="flex gap-4 items-center">
          <div className="hidden md:flex items-center gap-2 bg-slate-100 border border-slate-300 px-3 py-1 rounded" title="آمار پیشرفت بازبینی">
            <span className="text-[10px] text-slate-500 font-black">پیشرفت:</span>
            <div className="w-24 h-2.5 bg-slate-200 rounded-full overflow-hidden flex">
               <div style={{ width: `${(mergedCount/totalCount)*100}%` }} className="h-full bg-green-500 transition-all"></div>
               <div style={{ width: `${(separatedCount/totalCount)*100}%` }} className="h-full bg-red-500 transition-all"></div>
            </div>
            <span className="text-[10px] font-black text-slate-700 w-8">{toPersianDigits(completionPercent)}%</span>
          </div>
          <button 
            onClick={() => onFinalize({ applyGenderDetection, applyValidateNationalCode })}
            disabled={processing}
            className="flex items-center gap-2 hover:bg-blue-600 bg-slate-400 text-white px-3 py-1 rounded transition-colors text-[11px]" 
            title="بازگشت به داشبورد و اعمال تغییرات"
          >
            {processing ? 'در حال اعمال...' : 'اعمال و بازگشت'}
            <span className="text-[14px]">↩</span>
          </button>
        </div>
      </div>

      {/* Ribbon Interface */}
      <div className="bg-slate-100 border-b border-slate-300">
        <div className="flex px-2 pt-2 border-b border-slate-300 text-[11px] gap-1">
          <button onClick={() => setRibbonTab('home')} className={`px-4 py-1.5 rounded-t border border-b-0 ${ribbonTab === 'home' ? 'bg-slate-50 border-slate-300 shadow-[0_1px_0_#f8fafc] z-10' : 'border-transparent hover:bg-slate-200 text-slate-600'}`}>عملیات اصلی (Home)</button>
          <button onClick={() => setRibbonTab('batch')} className={`px-4 py-1.5 rounded-t border border-b-0 ${ribbonTab === 'batch' ? 'bg-slate-50 border-slate-300 shadow-[0_1px_0_#f8fafc] z-10' : 'border-transparent hover:bg-slate-200 text-slate-600'}`}>پالایش دسته‌ای</button>
        </div>

        <div className="bg-slate-50 p-2 min-h-[90px] flex justify-between md:justify-start gap-4 text-[11px] overflow-x-auto relative z-0">
          {ribbonTab === 'home' && (
            <>
              <div className="flex flex-col justify-center pl-6 border-l border-slate-300 gap-2 pr-2 shrink-0">
                <span className="font-bold text-slate-800">هوش مصنوعی و انتخاب خودکار:</span>
                <div className="flex gap-2">
                  <button 
                    onClick={applyAutoMaster} 
                    title="بررسی هوشمند داده‌های هویتی و تکرارها جهت بهینه‌سازی بهترین حالت تفکیک و انتخاب کامل‌ترین و درست‌ترین رکورد برای بررسی‌ها"
                    className="bg-gradient-to-l from-indigo-600 to-blue-600 text-white border border-indigo-700 rounded shadow-md px-4 py-1.5 hover:from-indigo-500 hover:to-blue-500 transition font-black tracking-wide"
                  >
                    ✨ تفکیک و ادغام هوشمند
                  </button>
                </div>
              </div>
              <div className="flex gap-2 pr-4 pl-6 border-l border-slate-300 shrink-0">
                <button onClick={() => setReviewClusters(p => p.map(c => ({...c, decision: 'merge'})))} className="flex flex-col items-center justify-center hover:bg-blue-100 p-2 rounded text-slate-700 min-w-[70px] transition-colors">
                  <span className="text-2xl mb-1 drop-shadow-sm">✅</span> ادغام همه
                </button>
                <button onClick={() => setGlobalPreview({ action: 'separate'})} className="flex flex-col items-center justify-center hover:bg-red-100 p-2 rounded text-slate-700 min-w-[70px] transition-colors text-[11px] font-bold" title="کلیه پوشه‌های معلق به حالت تفکیک (اشخاص مجزا) تبدیل خواهند شد (همراه با تاییدیه)">
                  <span className="text-2xl mb-1 drop-shadow-sm">✂️</span> تفکیک همه
                </button>
                <div className="flex flex-col items-center justify-center gap-1">
                  <button onClick={handleNormalizeNames} className="flex flex-col items-center justify-center hover:bg-orange-100 p-2 rounded text-slate-700 min-w-[70px] transition-colors" title="تشخیص نام از نام خانوادگی، جایگزینی ی و ک عربی و اصلاح فاصله‌ها">
                    <span className="text-2xl mb-1 drop-shadow-sm">✨</span> نرمالایز اسامی
                  </button>
                  <label className="flex items-center gap-1.5 text-[10px] bg-slate-100 px-2 py-0.5 rounded shadow-sm border border-slate-200 cursor-pointer hover:bg-slate-200">
                    <input type="checkbox" checked={applyGenderDetection} onChange={(e) => setApplyGenderDetection(e.target.checked)} className="rounded text-blue-600 focus:ring-blue-500 w-3 h-3" />
                    <span>تشخیص جنسیت (آقا/خانم)</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-[10px] bg-slate-100 px-2 py-0.5 rounded shadow-sm border border-slate-200 cursor-pointer hover:bg-slate-200">
                    <input type="checkbox" checked={applyValidateNationalCode} onChange={(e) => setApplyValidateNationalCode(e.target.checked)} className="rounded text-cyan-600 focus:ring-cyan-500 w-3 h-3" />
                    <span>اعتبارسنجی کد ملی</span>
                  </label>
                </div>
              </div>
              <div className="flex gap-4 pl-4 items-center shrink-0">
                <button onClick={() => onFinalize({ applyGenderDetection, applyValidateNationalCode, appendExportCause })} disabled={processing} className={`flex items-center gap-3 text-white px-6 py-3 rounded font-bold disabled:opacity-40 transition-all shadow-sm bg-blue-600 hover:bg-blue-700`}>
                  <span className="text-xl">💾</span> {processing ? (progressMsg || 'در حال ذخیره...') : 'تأیید نهایی و بازگشت'}
                </button>
                {processing && progressPercent !== undefined && (
                  <div className="w-24 h-2 bg-slate-200 rounded-full overflow-hidden">
                    <div className="bg-blue-600 h-full transition-all" style={{ width: `${progressPercent}%` }} />
                  </div>
                )}
              </div>
            </>
          )}
          
          {ribbonTab === 'batch' && (
            <>
              <div className="flex flex-col justify-center pl-6 border-l border-slate-300 gap-2 shrink-0 bg-emerald-50/50 p-2 rounded-lg border border-emerald-100">
                <span className="font-bold text-emerald-800">📊 رصد جغرافیا و لایو آنالیز:</span>
                <button 
                  onClick={() => setShowGeoAuditModal(true)}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-black px-3 py-1.5 rounded transition shadow-sm border border-emerald-700 flex items-center gap-1 text-[11px]"
                  title="سندرسی به غلط املایی شهرها و رصد درصد استانی و شهری سراسر ایران"
                >
                  📡 رصد تصحیح خطاها و توزیع جغرافیا
                </button>
              </div>
              <div className="flex flex-col justify-center pl-6 border-l border-slate-300 gap-2 shrink-0">
                <span className="font-bold text-slate-800">تنظیمات خروجی:</span>
                <label className="flex items-center gap-1.5 text-[11px] font-bold bg-white px-3 py-1.5 rounded shadow-sm border border-slate-200 cursor-pointer hover:bg-green-50 transition text-slate-700">
                  <input type="checkbox" checked={appendExportCause} onChange={(e) => setAppendExportCause(e.target.checked)} className="rounded text-green-600 focus:ring-green-500 w-3.5 h-3.5" />
                  <span>افزودن ستون 'علت ارجاع در بررسی' به خروجی اکسل</span>
                </label>
              </div>
              <div className="flex flex-col justify-center pl-6 border-l border-slate-300 gap-2 shrink-0">
                <span className="font-bold text-slate-600">تفاوت نام ناقص/کامل:</span>
                <div className="flex gap-2">
                  <button 
                    onClick={() => applyBatch('تفاوت نام', 'merge')} 
                    title="ادغام رکوردهایی که صرفا در کامل یا ناقص بودن نام تفاوت دارند (اعمال فقط روی تفاوت نام)"
                    className="bg-white border rounded shadow-sm px-3 py-1 hover:bg-green-50 hover:border-green-200 hover:text-green-700 transition"
                  >
                    ادغام مشترکات (نام)
                  </button>
                  <button 
                    onClick={() => applyBatch('تفاوت نام', 'separate')} 
                    title="تفکیک مواردی که با وجود شباهت زیاد، افراد کاملا متفاوتی محسوب می‌شوند (اعمال فقط روی تفاوت نام)"
                    className="bg-white border rounded shadow-sm px-3 py-1 hover:bg-red-50 hover:border-red-200 hover:text-red-700 transition"
                  >
                    تفکیک افراد متمایز (نام)
                  </button>
                </div>
              </div>
              <div className="flex flex-col justify-center pl-6 border-l border-slate-300 gap-2 shrink-0">
                <span className="font-bold text-slate-600">تفاوت شماره تماس:</span>
                <div className="flex gap-2">
                  <button 
                    onClick={() => applyBatch('تفاوت شماره', 'merge')} 
                    title="ادغام رکوردهایی که مربوط به یک فرد هستند اما با شماره تماس‌های مختلف ثبت شده‌اند (اعمال فقط روی تفاوت شماره)"
                    className="bg-white border rounded shadow-sm px-3 py-1 hover:bg-green-50 hover:border-green-200 hover:text-green-700 transition"
                  >
                    ادغام (شماره مشترک)
                  </button>
                  <button 
                    onClick={() => applyBatch('تفاوت شماره', 'separate')} 
                    title="تفکیک افرادی که مشخصات مشابه دارند اما شماره‌های کاملا مجزا دارند (اعمال فقط روی تفاوت شماره)"
                    className="bg-white border rounded shadow-sm px-3 py-1 hover:bg-red-50 hover:border-red-200 hover:text-red-700 transition"
                  >
                    تفکیک افراد مستقل (شماره)
                  </button>
                </div>
              </div>
              <div className="flex flex-col justify-center pl-6 border-l border-slate-300 gap-2 shrink-0">
                <span className="font-bold text-slate-600">تفاوت آدرس/شهر:</span>
                <div className="flex gap-2">
                  <button 
                    onClick={() => applyBatch('تفاوت شهر یا استان', 'merge')} 
                    title="ادغام رکوردهایی که مشخصات یکسانی دارند و تفاوت فقط در شهر یا استان ثبت شده است (اعمال فقط روی تفاوت آدرس)"
                    className="bg-white border rounded shadow-sm px-3 py-1 hover:bg-green-50 hover:border-green-200 hover:text-green-700 transition"
                  >
                    ادغام (چشم‌پوشی از آدرس)
                  </button>
                  <button 
                    onClick={() => applyBatch('تفاوت شهر یا استان', 'separate')} 
                    title="تفکیک این افراد برای حفظ ثبت مستقل مکان و منطقه‌های آن‌ها (اعمال فقط روی تفاوت آدرس)"
                    className="bg-white border rounded shadow-sm px-3 py-1 hover:bg-red-50 hover:border-red-200 hover:text-red-700 transition"
                  >
                    تفکیک بر اساس منطقه
                  </button>
                </div>
              </div>
              <div className="flex flex-col justify-center pl-6 border-l border-slate-300 gap-2 shrink-0">
                <span className="font-bold text-slate-600">تفاوت کد ملی:</span>
                <div className="flex gap-2">
                  <button 
                    onClick={() => applyBatch('تفاوت کد ملی', 'merge')} 
                    title="صرف نظر از تفاوت کد ملی و ادغام رکوردهایی که نام و مشخصات یکسان دارند"
                    className="bg-white border rounded shadow-sm px-3 py-1 hover:bg-green-50 hover:border-green-200 hover:text-green-700 transition"
                  >
                    ادغام (چشم‌پوشی از کد ملی)
                  </button>
                  <button 
                    onClick={() => applyBatch('تفاوت کد ملی', 'separate')} 
                    title="تفکیک قاطع افرادی که با وجود نام یکسان، کدهای ملی مختلفی ثبت کرده‌اند"
                    className="bg-white border rounded shadow-sm px-3 py-1 hover:bg-red-50 hover:border-red-200 hover:text-red-700 transition"
                  >
                    تفکیک (کد ملی متمایز)
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Address Bar & Search */}
      <div className="bg-white p-2 border-b border-slate-300 flex items-center justify-between text-xs gap-3 shadow-sm flex-wrap">
        <div className="flex items-center gap-3">
          <span className="text-slate-400">📍</span>
          <div className="bg-slate-50 border border-slate-200 rounded px-3 py-1.5 text-slate-600 font-mono text-[11px] tracking-wider hidden lg:block overflow-hidden text-ellipsis whitespace-nowrap">
            این سیستم \ فایل های موقت \ موارد نیازمند بازبینی
          </div>
        </div>
        <div className="flex gap-2 w-full md:w-auto">
          <input 
            type="text" 
            placeholder="جستجو (نام، کد ملی، شماره)..."
            value={searchTerm}
            onChange={e => {setSearchTerm(e.target.value); setCurrentPage(1);}}
            className="border border-slate-300 rounded px-3 py-1 text-xs w-full md:w-64 outline-none focus:border-blue-400 transition"
          />
          <select
            value={filterDecision}
            onChange={e => {setFilterDecision(e.target.value); setCurrentPage(1);}}
            className="border border-slate-300 rounded px-2 py-1 text-xs outline-none focus:border-blue-400 bg-white"
          >
            <option value="all">همه وضعیت‌ها</option>
            <option value="merge">ادغام‌شده‌ها</option>
            <option value="separate">تفکیک‌شده‌ها</option>
            <option value="user_modified">تغییریافته توسط کاربر</option>
            <option value="suspicious">⚠️ نیاز به بازبینی</option>
          </select>
          <select 
            value={filterReason || ''} 
            onChange={e => {setFilterReason(e.target.value); setCurrentPage(1);}}
            className="border border-slate-300 rounded px-2 py-1 text-[13px] outline-none focus:border-blue-400 bg-white"
          >
            <option value="all">همه دلیل‌ها</option>
            {Array.from(new Set(reviewClusters.flatMap(c => c.conflictReason ? c.conflictReason.split(' و ') : []))).map(reason => (
              <option key={reason} value={reason}>{reason}</option>
            ))}
          </select>
        </div>
        <div className="text-slate-500 bg-slate-100 border border-slate-200 px-3 py-1.5 rounded font-bold shadow-inner whitespace-nowrap hidden sm:block">
          گروه‌های در انتظار: {toPersianDigits(filteredClusters.length)}
        </div>
      </div>

      {/* Global Preview Modal */}
      {globalPreview && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 backdrop-blur-sm">
           <div className="bg-white rounded-xl shadow-2xl max-w-md w-full overflow-hidden text-right border border-slate-200">
              <div className="p-5 border-b border-slate-100 bg-slate-50 flex items-center gap-3">
                 <span className="text-3xl">{globalPreview.action === 'smart' ? '✨' : '✂️'}</span>
                 <div>
                    <h3 className="font-black text-lg text-slate-800">پیش‌نمایش اعمال سراسری</h3>
                    <p className="text-xs text-slate-500 mt-1">{globalPreview.action === 'smart' ? 'تشخیص و وضعیت‌دهی خودکار' : 'تفکیک تمام گروه‌ها'}</p>
                 </div>
              </div>
              <div className="p-6 text-sm text-slate-700 leading-relaxed font-medium">
                 {globalPreview.action === 'smart' ? (
                   <div className="space-y-4">
                     <p>سیستم هوشمند برای <strong>{toPersianDigits(validClusters.length)} گروه</strong> مقادیر زیر را پیش‌بینی کرده است:</p>
                     <div className="flex gap-4">
                       <div className="flex-1 bg-green-50 rounded-lg border border-green-100 p-4 text-center">
                         <div className="text-3xl font-black text-green-600 mb-1">{toPersianDigits(smartMergeSt)}</div>
                         <div className="text-xs text-green-800 font-bold">ادغام به یک شخص</div>
                       </div>
                       <div className="flex-1 bg-red-50 rounded-lg border border-red-100 p-4 text-center">
                         <div className="text-3xl font-black text-red-600 mb-1">{toPersianDigits(smartSepSt)}</div>
                         <div className="text-xs text-red-800 font-bold">تفکیک به اشخاص مجزا</div>
                       </div>
                     </div>
                     <p className="text-xs text-slate-400">فقط پوشه‌های معلق بررسی شده‌اند. عملیات قابل برگشت است.</p>
                   </div>
                 ) : (
                   <div className="space-y-4">
                     <p>شما قصد دارید <strong>تمام {toPersianDigits(validClusters.length)} گروه</strong> را از هم تفکیک کنید.</p>
                     <p className="text-red-600 bg-red-50 p-3 rounded-lg text-xs leading-relaxed border border-red-100">
                        با تایید این عملیات، اعضای این گروه‌ها دیگر ادغام نخواهند شد و به عنوان رکوردهای مستقل استخراج می‌گردند.
                     </p>
                   </div>
                 )}
              </div>
              <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-3">
                 <button onClick={() => setGlobalPreview(null)} className="px-5 py-2 text-slate-600 hover:bg-slate-200 rounded font-bold transition">لغو</button>
                 <button onClick={() => {
                    if (globalPreview.action === 'separate') {
                       setReviewClusters(p => p.flatMap(c => {
                          return c.members.map((m: any, idx: number) => ({
                             ...c,
                             id: c.members.length > 1 ? `${c.id}_sep_${idx}` : c.id,
                             members: [{...m, _isMaster: true}],
                             decision: 'merge',
                             conflictReason: `تفکیک دستی (${c.conflictReason})`,
                             _userModified: true
                          }));
                       }));
                    } else {
                       applyAutoMaster();
                    }
                    setGlobalPreview(null);
                 }} className={`px-5 py-2 text-white rounded font-bold transition shadow-sm ${globalPreview.action === 'smart' ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-red-600 hover:bg-red-700'}`}>
                    بله، تایید و اعمال
                 </button>
              </div>
           </div>
        </div>
      )}

      {/* Main Container with Sidebar */}
      <div className="flex flex-col xl:flex-row gap-6 p-4 sm:p-6 bg-slate-100">
        
        {/* Main Content Pane (Center/Left) */}
        <div className="flex-1 h-[600px] overflow-y-auto space-y-4 sm:space-y-6 pr-1">
          {filteredClusters.length === 0 ? (
            <div className="bg-white rounded-lg p-12 text-center text-slate-500 border border-slate-200">
              <span className="text-4xl mb-3 block">🔍</span>
              هیچ دسته‌ای با فیلترهای استانی یا نمایشی اعمال شده یافت نشد.
            </div>
          ) : (
            currentItems.map((cluster) => {
              const distinctNames = Array.from(new Set(cluster.members.map((m:any) => m.originalName)));
              const distinctPhones = Array.from(new Set(cluster.members.map((m:any) => m.phone).filter((v:any) => !!v)));
              const distinctCities = Array.from(new Set(cluster.members.map((m:any) => m.city).filter((v:any) => !!v && v !== "---")));

              return (
                <div key={cluster.id} className={`border rounded shadow-sm bg-white overflow-hidden transition-all ${cluster.decision === 'merge' ? 'border-green-400 shadow-[0_0_0_2px_rgba(74,222,128,0.2)]' : cluster.decision === 'separate' ? 'border-red-400 opacity-70' : 'border-slate-300'}`}>
                  {/* Cluster Header */}
                  <div className={`px-4 py-3 border-b flex justify-between items-center text-xs flex-wrap gap-3 ${cluster.decision === 'merge' ? 'bg-green-50/70 border-green-200' : cluster.decision === 'separate' ? 'bg-red-50/70 border-red-200' : 'bg-slate-50 border-slate-200'}`}>
                    <div className="flex items-center gap-3">
                      <span className="text-2xl drop-shadow-sm hidden sm:block">📁</span>
                      <div className="font-bold text-slate-800">
                        علت ارجاع: <span className="text-blue-600 font-normal">{cluster.conflictReason}</span>
                        <div className="font-normal text-[10px] text-slate-500 mt-0.5">
                          تعداد نام متفاوت: {toPersianDigits(distinctNames.length)} | شماره متفاوت: {toPersianDigits(distinctPhones.length)}
                        </div>
                      </div>
                      <span className="text-[10px] bg-white border border-slate-200 px-2.5 py-1 rounded-sm text-slate-600 font-black shadow-sm mr-2">{toPersianDigits(cluster.members.length)} ردیف</span>
                      
                      {cluster.decision === 'separate' && (distinctPhones.length > 1 || distinctCities.length > 1) && (
                        <div className="flex gap-2 mr-4 border-r border-slate-300 pr-4">
                          <span className="text-[10px] font-bold text-slate-500 flex items-center">💡 پیشنهاد هوشمند تفکیک:</span>
                          {distinctPhones.length > 1 && (
                            <button onClick={() => splitClusterByField(cluster.id, 'phone')} className="text-[10px] bg-indigo-50 border border-indigo-200 text-indigo-700 px-2 py-0.5 rounded shadow-sm hover:bg-indigo-100 transition whitespace-nowrap">بر اساس شماره موبایل</button>
                          )}
                          {distinctCities.length > 1 && (
                            <button onClick={() => splitClusterByField(cluster.id, 'city')} className="text-[10px] bg-indigo-50 border border-indigo-200 text-indigo-700 px-2 py-0.5 rounded shadow-sm hover:bg-indigo-100 transition whitespace-nowrap">بر اساس شهر</button>
                          )}
                        </div>
                      )}
                    </div>
                    
                    <div className="flex gap-1.5 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0 shrink-0 items-center">
                      {previewAction?.id === cluster.id ? (
                        <>
                           <span className="text-[10px] font-bold text-slate-700 flex items-center bg-slate-100 px-2 py-1 rounded-sm border border-slate-300">
                             {previewAction.result === 'merge' ? '👈 پیش‌نمایش: ادغام این دسته' : previewAction.result === 'smart_split' ? '👈 پیش‌نمایش: تفکیک هوشمند و ایجاد رکوردهای مجزا' : '👈 پیش‌نمایش: تفکیک این دسته'}
                           </span>
                           <button onClick={() => {
                              if (previewAction.result === 'smart_split') {
                                 applySmartSplitToCluster(cluster.id);
                              } else {
                                 handleDecision(cluster.id, previewAction.result!);
                              }
                              setPreviewAction(null);
                           }} className="bg-green-600 border border-green-700 text-white shadow-sm px-3 py-1 rounded hover:bg-green-700 justify-center flex items-center transition text-[10px] font-black whitespace-nowrap">✅ تایید اعمال</button>
                           <button onClick={() => setPreviewAction(null)} className="bg-white border border-slate-300 shadow-sm px-3 py-1 rounded hover:bg-slate-50 justify-center flex items-center transition text-[10px] font-bold whitespace-nowrap text-slate-600">❌ لغو</button>
                        </>
                      ) : (
                        <>
                          <button onClick={() => handleDecision(cluster.id, 'merge')} className={`border shadow-sm px-2.5 py-1 rounded flex-1 sm:flex-none justify-center flex items-center transition text-[10px] font-bold whitespace-nowrap ${cluster.decision === 'merge' ? 'bg-green-600 text-white border-green-700' : 'bg-white text-slate-700 hover:bg-slate-50'}`}>✅ ادغام همه</button>
                          
                          <button onClick={() => {
                             setPreviewAction({ id: cluster.id, type: 'smart', result: 'smart_split' });
                          }} title="گروه‌بندی و تفکیک خودکار اعضا بر اساس شماره تماس و کد ملی مشابه و اختصاص به رکوردهای مجزا" className={`border shadow-sm px-2.5 py-1 rounded flex-1 sm:flex-none justify-center flex items-center transition text-[10px] font-bold whitespace-nowrap bg-white text-slate-700 hover:bg-slate-50`}>✨ تفکیک هوشمند</button>
                          
                          <button onClick={() => {
                             setPreviewAction({ id: cluster.id, type: 'separate', result: 'separate' });
                          }} title="تفکیک کامل این دسته به اشخاص مجزا (هر ردیف مستقل می‌شود)" className={`border shadow-sm px-2.5 py-1 rounded flex-1 sm:flex-none justify-center flex items-center transition text-[10px] font-bold whitespace-nowrap bg-white text-slate-700 hover:bg-red-50 text-red-600`}>✂️ تفکیک همه</button>
                        </>
                      )}
                    </div>
                  </div>

              {/* Cluster Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-right text-[11px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="p-2 w-12 text-center" title="رکورد مرجع (Base Record)">
                        <span className="text-sm">⭐</span>
                      </th>
                      <th className="p-2 w-8 text-center" title="استخراج گروهی">
                        <span className="text-sm">☐</span>
                      </th>
                      <th className="p-2 font-bold min-w-[80px]">فایل مبدا</th>
                      <th className="p-2 font-bold min-w-[120px]">نام مندرج</th>
                      <th className="p-2 font-bold min-w-[100px]">کد ملی</th>
                      <th className="p-2 font-bold min-w-[100px]">تلفن/موبایل</th>
                      <th className="p-2 font-bold min-w-[100px]">استان / شهر</th>
                      {advOptions?.customColumns?.map((cc: any, ccIdx: number) => (
                        <th key={cc.id || `cc-${ccIdx}`} className="p-2 font-bold min-w-[100px] text-indigo-600 bg-indigo-50/30">
                           {cc.name}
                        </th>
                      ))}
                      <th className="p-2 text-center w-12 font-bold">خروج</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cluster.decision === 'separate' && (
                      <tr className="border-b-2 border-red-500 bg-red-50/50 border-t-2">
                        <td colSpan={100} className="p-3 font-semibold text-center text-xs text-red-800 leading-relaxed">
                          ✂️ <span className="font-bold">حاصل تفکیک‌ها (وضعیت تفکیک‌شده):</span> تمام {toPersianDigits(cluster.members.length)} ردیف فوق با حفظ نام، شماره تلفن و کد ملی اختصاصی خود، کاملاً به صورت مجزا، مستقل و تفکیک‌شده در پرونده‌های اکسل نهایی ثبت خواهند شد و تحت تأثیر هیچ فرآیند ادغامی قرار نمی‌گیرند (بدون تلفات داده).
                        </td>
                      </tr>
                    )}
                    {cluster.decision === 'merge' && (
                      <tr className="border-b-2 border-green-500 bg-green-50/70 border-t-2">
                        <td colSpan={3} className="p-3 font-bold text-green-800 text-center text-xs">
                          ✨ نتیجه بعد از ادغام (قابل ویرایش):
                        </td>
                        <td className="p-2 align-middle">
                           <input type="text" value={getSmartDefault(cluster, 'name')} 
                              onChange={e => handleEditFinal(cluster.id, 'name', e.target.value)} 
                              className="w-full text-xs p-1.5 border border-green-400 rounded outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 shadow-sm transition" title="نام و نام خانوادگی نهایی" />
                        </td>
                        <td className="p-2 align-middle">
                           <input type="text" value={getSmartDefault(cluster, 'nc')} 
                              onChange={e => handleEditFinal(cluster.id, 'nc', e.target.value)} 
                              className="w-full text-xs p-1.5 border border-green-400 rounded outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 font-mono tracking-widest text-[10px] shadow-sm transition" title="کد ملی نهایی" />
                        </td>
                        <td className="p-2 align-middle">
                           <input type="text" value={getSmartDefault(cluster, 'phone')} 
                              onChange={e => handleEditFinal(cluster.id, 'phone', e.target.value)} 
                              className="w-full text-xs p-1.5 border border-green-400 rounded outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 font-mono tracking-widest text-[10px] shadow-sm transition" title="موبایل نهایی" />
                        </td>
                        <td className="p-2 align-middle">
                            <div className="flex gap-1">
                               <input type="text" placeholder="استان" value={getSmartDefault(cluster, 'province')} 
                                  onChange={e => handleEditFinal(cluster.id, 'province', e.target.value)} 
                                  className="w-1/2 text-xs p-1.5 border border-green-400 rounded outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 shadow-sm transition" />
                               <input type="text" placeholder="شهر" value={getSmartDefault(cluster, 'city')} 
                                  onChange={e => handleEditFinal(cluster.id, 'city', e.target.value)} 
                                  className="w-1/2 text-xs p-1.5 border border-green-400 rounded outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 shadow-sm transition" />
                            </div>
                        </td>
                        {advOptions?.customColumns?.map((cc: any, ccIdx: number) => (
                           <td key={cc.id || `cc-${ccIdx}`} className="p-2 align-middle bg-indigo-50/20">
                             <input type="text" value={cluster._finalEdit?.[cc.id] !== undefined ? cluster._finalEdit[cc.id] : ''} 
                                onChange={e => handleEditFinal(cluster.id, cc.id, e.target.value)} 
                                className="w-full text-xs p-1.5 border border-indigo-200 rounded outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400 shadow-sm transition" placeholder={cc.name} />
                           </td>
                        ))}
                        <td className="p-2 align-middle bg-green-50 border-r border-green-200 text-center">
                          <span className="text-[10px] text-green-700 font-bold whitespace-nowrap">ثبت می‌شود ↵</span>
                        </td>
                      </tr>
                    )}
                    {(() => {
                      const isPreviewSmartSplit = previewAction?.id === cluster.id && previewAction.result === 'smart_split';
                      const subClusters = isPreviewSmartSplit ? smartSplitMembers(cluster.members) : [];
                      
                      return cluster.members.map((m: any, i: number) => {
                        const isMaster = m._isMaster || (!cluster.members.some((x:any) => x._isMaster) && i === 0);
                        const isPreviewMerge = previewAction?.id === cluster.id && previewAction.result === 'merge';
                        const isPreviewSeparate = previewAction?.id === cluster.id && previewAction.result === 'separate';
                        
                        let trClass = isMaster ? 'bg-blue-50/40' : 'hover:bg-slate-50';
                        if (isPreviewMerge) trClass = 'bg-green-100/70 hover:bg-green-100';
                        if (isPreviewSeparate) trClass = 'bg-red-50 hover:bg-red-100';
                        
                        let isChecked = isPreviewSeparate || selectedForExtraction.has(`${cluster.id}_${i}`);
                        
                        if (isPreviewSmartSplit) {
                           const subGroupIdx = subClusters.findIndex(sg => sg.includes(m));
                           const colors = [
                              'bg-green-50/70 hover:bg-green-100 border-l-4 border-l-green-400',
                              'bg-blue-50/70 hover:bg-blue-100 border-l-4 border-l-blue-400',
                              'bg-amber-50/70 hover:bg-amber-100 border-l-4 border-l-amber-400',
                              'bg-fuchsia-50/70 hover:bg-fuchsia-100 border-l-4 border-l-fuchsia-400',
                              'bg-rose-50/70 hover:bg-rose-100 border-l-4 border-l-rose-400'
                           ];
                           trClass = colors[subGroupIdx % colors.length] || trClass;
                        }

                        return (
                          <tr key={i} className={`border-b last:border-0 transition-colors ${trClass}`}>
                            <td className="p-2 text-center align-middle">
                              <input 
                                type="radio" 
                                name={`master_${cluster.id}`} 
                                checked={isMaster}
                                onChange={() => setMasterMember(cluster.id, i)}
                                className="w-4 h-4 cursor-pointer accent-blue-600"
                                title="انتخاب به عنوان داده اصلی (مرجع برای خروجی)"
                              />
                            </td>
                            <td className="p-2 text-center align-middle">
                              <input 
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleMemberExtraction(cluster.id, i)}
                                className={`w-4 h-4 cursor-pointer ${isPreviewSeparate ? 'accent-red-600' : 'accent-orange-600'}`}
                                title={isPreviewSeparate ? 'تیک خورده جهت تفکیک' : 'انتخاب جهت تشکیل گروه جدید'}
                              />
                            </td>
                            <td className="p-2">
                             <span className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-black border border-slate-200 text-[10px] whitespace-nowrap">{m._fName}</span>
                          </td>
                          <td className={`p-2 font-bold whitespace-nowrap ${isMaster ? 'text-blue-800' : 'text-slate-800'} cursor-pointer hover:bg-green-50 transition`} onClick={() => handleEditFinal(cluster.id, 'name', m.originalName)}>
                            {m.originalName}
                          </td>
                          <td className="p-2 text-slate-600 font-mono tracking-widest text-[10px] cursor-pointer hover:bg-green-50 transition" onClick={() => handleEditFinal(cluster.id, 'nc', m.nc)}>
                            {m.nc ? (
                              <span className={`font-['Verdana'] text-[14px] ${!isValidNationalCode(m.nc) ? 'text-red-500 decoration-red-500' : ''}`} title={!isValidNationalCode(m.nc) ? 'کد ملی نامعتبر است' : ''}>
                                {toPersianDigits(m.nc)}
                                {!isValidNationalCode(m.nc) && <span className="text-[8px] mr-1">❌</span>}
                              </span>
                            ) : '---'}
                          </td>
                          <td className={`p-2 font-mono tracking-widest text-[12px] ${distinctPhones.length > 1 ? 'text-orange-600 font-bold' : 'text-slate-600'} cursor-pointer hover:bg-green-50 transition`} onClick={() => handleEditFinal(cluster.id, 'phone', m.phone)}>
                            {toPersianDigits(m.phone || '---')}
                          </td>
                          <td className="p-2 text-slate-500 whitespace-nowrap cursor-pointer hover:bg-green-50 transition" onClick={() => {
                            if(m._normProv && m._normProv !== "نامشخص") handleEditFinal(cluster.id, 'province', m._normProv);
                            if(m.city && m.city !== "---") handleEditFinal(cluster.id, 'city', m.city);
                          }}>
                            <span className={`${m._normProv !== cluster.province && m._normProv !== "نامشخص" ? 'text-red-600 font-bold bg-red-50 border border-red-100 px-1.5 rounded' : ''}`}>
                              {m._normProv}
                            </span> {m.city && m.city !== "---" ? <span className="text-slate-400">/ {m.city}</span> : ''}
                          </td>
                          {advOptions?.customColumns?.map((cc: any, ccIdx: number) => {
                             const keywords = cc.keywords.split(',').map((k:string) => k.trim().toLowerCase()).filter((k:string) => k);
                             let foundVal = "---";
                             if (m._source) {
                               for (const h of Object.keys(m._source)) {
                                 if (keywords.some((k:string) => h.toLowerCase().includes(k))) {
                                    const cell = m._source[h];
                                    const v = (cell && typeof cell === 'object' && 'v' in cell) ? cell.v : cell;
                                    if (v) foundVal = String(v);
                                 }
                               }
                             }
                             return (
                               <td key={cc.id || `cc-${ccIdx}`} className="p-2 align-middle text-[11px] text-slate-500 cursor-pointer hover:bg-green-50 transition" onClick={() => {
                                 if(foundVal !== "---") handleEditFinal(cluster.id, cc.id, foundVal);
                               }}>{foundVal}</td>
                             );
                          })}
                          <td className="p-2 text-center align-middle">
                            <button 
                              onClick={() => separateMember(cluster.id, i)} 
                              className="text-slate-400 hover:text-red-500 hover:bg-red-50 p-1.5 rounded transition-colors text-[10px]" 
                              title="خروج این ردیف به صورت یک گروه مجزا"
                            >✂️</button>
                          </td>
                        </tr>
                      );
                    })})()}
                    {Array.from(selectedForExtraction).filter(k => k.startsWith(`${cluster.id}_`)).length > 0 && (
                      <tr>
                        <td colSpan={8 + (advOptions?.customColumns?.length || 0)} className="p-2 bg-orange-50 text-orange-800 text-center text-[10px]">
                          <button 
                            onClick={() => extractSelectedGroup(cluster.id)}
                            className="bg-orange-600 text-white font-bold px-4 py-1.5 rounded shadow-sm hover:bg-orange-700 transition"
                          >
                            استخراج {Array.from(selectedForExtraction).filter(k => k.startsWith(`${cluster.id}_`)).length} مورد به عنوان شخص جدید
                          </button>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })
        )}
        </div>

        {/* Dynamic Sidebar (Right): Checklist Province Filter & Percentages of Cities/Provinces */}
        <div className="w-full xl:w-80 shrink-0 space-y-4 h-[600px] overflow-y-auto pr-1">
          
          {/* Card 1: Checklist Filter for Provinces */}
          <div className="bg-white border border-slate-300 rounded-lg p-3 space-y-2 shadow-sm">
            <div className="flex justify-between items-center pb-2 border-b border-slate-200">
              <span className="font-black text-slate-800 text-[10px] sm:text-[11px] flex items-center gap-1">
                🗺️ فیلتر بر اساس استان‌ها
              </span>
              <button 
                onClick={() => {
                  setSelectedProvinces([]);
                  setCurrentPage(1);
                }} 
                className={`text-[9px] px-2 py-0.5 rounded font-bold border transition ${selectedProvinces.length === 0 ? 'bg-blue-600 text-white border-blue-700' : 'bg-white text-blue-600 border-blue-200 hover:bg-blue-50'}`}
              >
                نمایش همه (کل)
              </button>
            </div>
            
            <div className="max-h-56 overflow-y-auto space-y-1 pl-1" dir="rtl">
              {geoStatsAndCorrections.provincesList.length === 0 ? (
                <span className="text-[10px] text-slate-400 block text-center py-2">داده‌ای یافت نشد</span>
              ) : (
                geoStatsAndCorrections.provincesList.map((p) => {
                  const isChecked = selectedProvinces.includes(p.name);
                  return (
                    <label 
                      key={p.name} 
                      className={`flex items-center justify-between p-1.5 rounded text-[10px] cursor-pointer transition ${isChecked ? 'bg-blue-50 text-blue-950 font-bold' : 'hover:bg-slate-50 text-slate-700'}`}
                    >
                      <div className="flex items-center gap-1.5 font-bold">
                        <input 
                          type="checkbox" 
                          checked={isChecked}
                          onChange={() => {
                            setSelectedProvinces(prev => 
                              isChecked ? prev.filter(x => x !== p.name) : [...prev, p.name]
                            );
                            setCurrentPage(1);
                          }}
                          className="w-3.5 h-3.5 rounded text-blue-600 focus:ring-blue-400 accent-blue-600 cursor-pointer"
                        />
                        <span className="truncate max-w-[140px]">{p.name === "نامشخص" ? "📍 نامشخص/نامعتبر" : p.name}</span>
                      </div>
                      <span className="text-[9px] bg-slate-200 text-slate-600 px-1.5 py-0.5 rounded-full font-bold">
                        {toPersianDigits(p.count)} / ({toPersianDigits(p.percent)}٪)
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          {/* Card 2: Geo Distribution Dashboard */}
          <div className="bg-white border border-slate-300 rounded-lg p-3 space-y-3 shadow-sm">
            <div className="pb-1.5 border-b border-slate-200">
              <span className="font-black text-slate-800 text-[10px] sm:text-[11px] flex items-center gap-1">
                📊 رصد توزیع (درصد کل)
              </span>
            </div>

            {/* Provinces list */}
            <div className="space-y-2">
              <div className="flex justify-between text-[9px] text-slate-500 font-bold">
                <span>توزیع استانی:</span>
                <span>{toPersianDigits(geoStatsAndCorrections.provincesList.length)} استان</span>
              </div>
              <div className="space-y-1.5 max-h-44 overflow-y-auto pl-1">
                {geoStatsAndCorrections.provincesList.map((p) => (
                  <div key={p.name} className="text-[10px] space-y-0.5 bg-slate-50 p-1.5 rounded border border-slate-100">
                    <div className="flex justify-between text-slate-700">
                      <span className="font-bold text-slate-800">{p.name === "نامشخص" ? "نامشخص" : p.name}</span>
                      <span className="font-mono text-[9px] text-blue-600 font-bold">{toPersianDigits(p.percent)}٪ ({toPersianDigits(p.count)})</span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                      <div 
                        style={{ width: `${p.percent}%` }} 
                        className="bg-blue-500 h-full rounded-full transition-all"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Cities list */}
            <div className="space-y-2 pt-2 border-t border-slate-200">
              <div className="flex justify-between text-[9px] text-slate-500 font-bold">
                <span>توزیع شهری (برتر):</span>
                <span>{toPersianDigits(geoStatsAndCorrections.citiesList.length)} شهر</span>
              </div>
              <div className="space-y-1.5 max-h-44 overflow-y-auto pl-1">
                {geoStatsAndCorrections.citiesList.slice(0, 15).map((c) => (
                  <div key={c.name} className="text-[10px] space-y-0.5 bg-slate-50 p-1.5 rounded border border-slate-100">
                    <div className="flex justify-between text-slate-700">
                      <span className="font-bold text-slate-800">{c.name}</span>
                      <span className="font-mono text-[9px] text-emerald-600 font-bold">{toPersianDigits(c.percent)}٪ ({toPersianDigits(c.count)})</span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                      <div 
                        style={{ width: `${c.percent}%` }} 
                        className="bg-emerald-500 h-full rounded-full transition-all"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

      </div>

      {/* Pagination & Status Bar */}
      <div className="bg-slate-100 border-t border-slate-300 p-2 flex justify-between items-center text-[10px] sm:text-[11px] text-slate-600 px-4">
        <div className="flex gap-4">
          <span className="hidden sm:inline">مراجع انتخاب شده (دستی): {toPersianDigits(reviewClusters.filter(c => c.members.some((m:any) => m._isMaster)).length)} مورد</span>
        </div>
        
        {totalPages > 1 && (
          <div className="flex items-center gap-1">
            <button disabled={currentPage === totalPages} onClick={() => setCurrentPage(p => p + 1)} className="w-6 h-6 bg-white border border-slate-300 rounded flex items-center justify-center font-bold disabled:opacity-40 hover:bg-slate-50">◀</button>
            <span className="px-2">صفحه {toPersianDigits(currentPage)} از {toPersianDigits(totalPages)}</span>
            <button disabled={currentPage === 1} onClick={() => setCurrentPage(p => p - 1)} className="w-6 h-6 bg-white border border-slate-300 rounded flex items-center justify-center font-bold disabled:opacity-40 hover:bg-slate-50">▶</button>
          </div>
        )}
      </div>

      {/* 📊 Geographic Distribution & Live Correction Auditor Modal */}
      {showGeoAuditModal && (
        <div 
          onClick={() => setShowGeoAuditModal(false)}
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4 backdrop-blur-sm cursor-pointer"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full overflow-hidden text-right border border-slate-200 flex flex-col h-[85vh] cursor-default"
          >
            
            {/* Modal Header */}
            <div className="p-5 bg-gradient-to-r from-emerald-800 to-teal-700 text-white flex justify-between items-center shrink-0">
              <button 
                onClick={() => setShowGeoAuditModal(false)}
                className="bg-white/15 hover:bg-red-500 hover:text-white text-white font-bold w-9 h-9 rounded-full flex items-center justify-center transition-all duration-200 text-lg border border-white/10 shadow-sm cursor-pointer"
                title="بستن"
              >
                ✕
              </button>
              <div className="flex items-center gap-3 font-bold">
                <span className="text-3xl">🌍</span>
                <div>
                  <h3 className="font-black text-[14px] text-white">رصد خانه جغرافیا و لایو آنالیزور خطاها</h3>
                  <p className="text-[10px] text-teal-100 font-normal">تحلیل همبستگی شهرها، درصد شیوع و گزارش اصلاح خطای تایپی</p>
                </div>
              </div>
            </div>

            {/* Modal Tabs */}
            <div className="flex border-b border-slate-200 bg-slate-50 shrink-0 text-xs text-slate-600">
              <button 
                onClick={() => setGeoTab('provinces')} 
                className={`flex-1 py-3 text-center font-black transition-colors ${geoTab === 'provinces' ? 'bg-white border-b-2 border-b-emerald-600 text-emerald-800 font-bold' : 'hover:bg-slate-100'}`}
              >
                📍 سهم استان‌ها ({toPersianDigits(geoStatsAndCorrections.provincesList.length)})
              </button>
              <button 
                onClick={() => setGeoTab('cities')} 
                className={`flex-2 py-3 text-center font-black transition-colors ${geoTab === 'cities' ? 'bg-white border-b-2 border-b-emerald-600 text-emerald-800 font-bold' : 'hover:bg-slate-100'}`}
              >
                🌆 سهم شهرها ({toPersianDigits(geoStatsAndCorrections.citiesList.length)})
              </button>
              <button 
                onClick={() => setGeoTab('corrections')} 
                className={`flex-1 py-3 text-center font-black transition-colors ${geoTab === 'corrections' ? 'bg-white border-b-2 border-b-emerald-600 text-emerald-800 font-bold' : 'hover:bg-slate-100'}`}
              >
                ✂️ اصلاح غلط املایی ({toPersianDigits(geoStatsAndCorrections.correctionsList.length)})
              </button>
            </div>

            {/* Modal Content Pane */}
            <div className="p-6 overflow-y-auto flex-1 bg-slate-50/50 space-y-4">
              {geoTab === 'provinces' && (
                <div className="space-y-3">
                  <div className="bg-emerald-50 border border-emerald-100 p-3 rounded-lg text-[11px] text-emerald-900 leading-relaxed font-bold">
                    استان‌های کشور ایران که در فایل‌ها کشف و طبق دسته‌بندی استانی تفکیک و اصلاح املایی شده‌اند:
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3" dir="rtl">
                    {geoStatsAndCorrections.provincesList.map((p) => (
                      <div key={p.name} className="bg-white p-3 rounded-lg border border-slate-200 flex items-center justify-between shadow-sm">
                        <div className="space-y-1">
                          <span className="font-bold text-slate-800 text-[11px] block">📍 {p.name === 'نامشخص' ? 'نامشخص / نامعتبر' : p.name}</span>
                          <span className="text-[10px] text-slate-500 font-mono">سهم این استان در پرونده‌ها</span>
                        </div>
                        <div className="text-left font-mono">
                          <span className="text-emerald-600 font-black text-xs block">{toPersianDigits(p.percent)}٪</span>
                          <span className="text-[10px] text-slate-500">{toPersianDigits(p.count)} رکورد</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {geoTab === 'cities' && (
                <div className="space-y-3">
                  <div className="bg-emerald-50 border border-emerald-100 p-3 rounded-lg text-[11px] text-emerald-900 leading-relaxed font-bold">
                    شهرهای تشخیص داده شده در دیتابیس به همراه تعداد حضور و درصد توزیع:
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3" dir="rtl">
                    {geoStatsAndCorrections.citiesList.map((c) => (
                      <div key={c.name} className="bg-white p-3 rounded-lg border border-slate-200 flex items-center justify-between shadow-sm">
                        <div className="space-y-1">
                          <span className="font-bold text-slate-800 text-[11px] block">🏙️ {c.name}</span>
                          <span className="text-[10px] text-slate-500 font-mono">سهم این شهر در پرونده‌ها</span>
                        </div>
                        <div className="text-left font-mono">
                          <span className="text-indigo-600 font-black text-xs block">{toPersianDigits(c.percent)}٪</span>
                          <span className="text-[10px] text-slate-500">{toPersianDigits(c.count)} رکورد</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {geoTab === 'corrections' && (
                <div className="space-y-3">
                  <div className="bg-amber-50 border border-amber-100 p-3 rounded-lg text-[11px] text-amber-900 leading-relaxed font-bold">
                    گزارش اصلاح خودکار و هوشمند غلط‌های املایی و نگارشی شهرها (تصحیح فاصله، املای محلی، ی/ک عربی، و واکاوی فاصله لوونشتاین):
                  </div>
                  
                  {geoStatsAndCorrections.correctionsList.length === 0 ? (
                    <div className="bg-white rounded-lg p-8 text-center text-slate-400 border border-slate-200 text-xs">
                      هیچ غلط املایی یا تفاوت املایی در فیلد جغرافیایی اصلاح نشده است (تمام اطلاعات ورودی با اسامی جغرافیایی مرجع کاملاً یکسان بوده‌اند).
                    </div>
                  ) : (
                    <div className="border border-slate-200 rounded-lg overflow-hidden bg-white shadow-inner">
                      <table className="w-full text-right text-[11px]">
                        <thead className="bg-slate-100 text-slate-600 border-b border-slate-200">
                          <tr>
                            <th className="p-3 font-bold">نام شخص</th>
                            <th className="p-3 font-bold">مکان درج شده (غلط تایپی)</th>
                            <th className="p-3 font-bold">مقدار تحلیل شده (صحیح)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-[10px]">
                          {geoStatsAndCorrections.correctionsList.map((corr) => (
                            <tr key={corr.id} className="hover:bg-slate-50/50">
                              <td className="p-3 text-slate-800 font-bold">{corr.name}</td>
                              <td className="p-3 text-red-600">
                                ❌ {corr.originalProv} / {corr.originalCity}
                              </td>
                              <td className="p-3 text-green-700 font-black bg-green-50/20">
                                🎯 {corr.correctedProv} / {corr.correctedCity}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-end shrink-0">
              <button 
                onClick={() => setShowGeoAuditModal(false)}
                className="px-5 py-2 hover:bg-slate-200 bg-slate-300 text-slate-700 rounded font-bold text-xs shadow-sm transition"
              >
                بستن پنجره رصدخانه
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MergerReview;
