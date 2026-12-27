/**
 * Static catalog for PC repair Nebenjob contracts and component metadata.
 * Kept strictly separate from mutable runtime job state stored in StateStore.
 */
export type RepairPartId = 'ram' | 'ssd' | 'psu' | 'gpu';

export interface RepairPartMeta {
  readonly id: RepairPartId;
  readonly labelAr: string;
  readonly code: string;
  readonly fullLabel: string;
}

export interface RepairJobTemplate {
  readonly jobId: string;
  readonly customerName: string;
  readonly sourceLabel: string;
  readonly deviceLabel: string;
  readonly symptomHint: string;
  readonly faultyPart: RepairPartId;
  readonly rewardEur: number;
}

export const REPAIR_PARTS: Record<RepairPartId, RepairPartMeta> = {
  ram: {
    id: 'ram',
    labelAr: 'الذاكرة العشوائية',
    code: 'RAM',
    fullLabel: 'الذاكرة العشوائية (RAM)',
  },
  ssd: {
    id: 'ssd',
    labelAr: 'قرص التخزين السريع',
    code: 'SSD',
    fullLabel: 'قرص التخزين السريع (SSD)',
  },
  psu: {
    id: 'psu',
    labelAr: 'مزوّد الطاقة',
    code: 'PSU',
    fullLabel: 'مزوّد الطاقة (PSU)',
  },
  gpu: {
    id: 'gpu',
    labelAr: 'بطاقة الرسوميات',
    code: 'GPU',
    fullLabel: 'بطاقة الرسوميات (GPU)',
  },
};

export const REPAIR_PART_ORDER: readonly RepairPartId[] = ['ram', 'gpu', 'ssd', 'psu'];

export const INITIAL_REPAIR_JOB: RepairJobTemplate = {
  jobId: 'nebenjob-001',
  customerName: 'Lukas Weber',
  sourceLabel: 'Kleinanzeigen',
  deviceLabel: 'جهاز مكتبي (ATX)',
  symptomHint: 'يصدر صفارة عند التشغيل والشاشة تبقى سوداء',
  faultyPart: 'ram',
  rewardEur: 45,
};

export const REPAIR_JOB_TEMPLATES: readonly RepairJobTemplate[] = [
  INITIAL_REPAIR_JOB,
  {
    jobId: 'nebenjob-002',
    customerName: 'Hannah Becker',
    sourceLabel: 'جارة في المبنى',
    deviceLabel: 'حاسوب جامعة',
    symptomHint: 'لا يتعرف على نظام التشغيل عند الإقلاع',
    faultyPart: 'ssd',
    rewardEur: 55,
  },
  {
    jobId: 'nebenjob-003',
    customerName: 'Jonas Hoffmann',
    sourceLabel: 'صديق',
    deviceLabel: 'جهاز ألعاب قديم',
    symptomHint: 'ينطفئ فجأة بعد ثوانٍ من الضغط على زر الطاقة',
    faultyPart: 'psu',
    rewardEur: 65,
  },
  {
    jobId: 'nebenjob-004',
    customerName: 'Mina Yilmaz',
    sourceLabel: 'Kleinanzeigen',
    deviceLabel: 'محطة مونتاج',
    symptomHint: 'المراوح تدور لكن لا توجد صورة على الشاشة',
    faultyPart: 'gpu',
    rewardEur: 75,
  },
];

export function pickRandomRepairJob(excludeJobId?: string): RepairJobTemplate {
  const pool = excludeJobId
    ? REPAIR_JOB_TEMPLATES.filter((job) => job.jobId !== excludeJobId)
    : REPAIR_JOB_TEMPLATES;
  const fallback = INITIAL_REPAIR_JOB;
  if (pool.length === 0) {
    return fallback;
  }
  const index = Math.floor(Math.random() * pool.length);
  return pool[index] ?? fallback;
}
