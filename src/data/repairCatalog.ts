/**
 * Static catalog for PC repair Nebenjob contracts, component specs, and spare tray generation.
 * Kept strictly separate from mutable runtime job state stored in StateStore.
 */
export type RepairPartId = 'ram' | 'ssd' | 'psu' | 'gpu';

export interface RepairPartMeta {
  readonly id: RepairPartId;
  readonly labelAr: string;
  readonly code: string;
  readonly fullLabel: string;
  readonly goodSpecs: readonly string[];
  readonly wrongSpecs: readonly string[];
}

export interface SparePartOption {
  readonly index: number;
  readonly spareId: string;
  readonly part: RepairPartId;
  readonly spec: string;
  readonly label: string;
  readonly isWrongSpecDecoy: boolean;
}

export interface RepairJobTemplate {
  readonly jobId: string;
  readonly customerName: string;
  readonly sourceLabel: string;
  readonly deviceLabel: string;
  readonly symptomHint: string;
  readonly faultyPart: RepairPartId;
  readonly requiredSpec: string;
  readonly wrongSpec: string;
  readonly rewardEur: number;
}

export const REPAIR_PARTS: Record<RepairPartId, RepairPartMeta> = {
  ram: {
    id: 'ram',
    labelAr: 'الذاكرة العشوائية',
    code: 'RAM',
    fullLabel: 'الذاكرة العشوائية (RAM)',
    goodSpecs: ['DDR4 16GB', 'DDR4 32GB', 'DDR5 16GB'],
    wrongSpecs: ['DDR3 8GB', 'DDR3 16GB', 'SO-DIMM 8GB'],
  },
  ssd: {
    id: 'ssd',
    labelAr: 'قرص التخزين السريع',
    code: 'SSD',
    fullLabel: 'قرص التخزين السريع (SSD)',
    goodSpecs: ['NVMe M.2 1TB', 'NVMe M.2 512GB'],
    wrongSpecs: ['SATA 2.5" 240GB', 'HDD 3.5" 500GB'],
  },
  psu: {
    id: 'psu',
    labelAr: 'مزوّد الطاقة',
    code: 'PSU',
    fullLabel: 'مزوّد الطاقة (PSU)',
    goodSpecs: ['ATX 650W 80+', 'ATX 750W Gold'],
    wrongSpecs: ['ATX 350W Basic', 'SFX 400W Mini'],
  },
  gpu: {
    id: 'gpu',
    labelAr: 'بطاقة الرسوميات',
    code: 'GPU',
    fullLabel: 'بطاقة الرسوميات (GPU)',
    goodSpecs: ['PCIe RTX 3060', 'PCIe RX 6600'],
    wrongSpecs: ['AGP 256MB', 'PCIe GT 710'],
  },
};

export const REPAIR_PART_ORDER: readonly RepairPartId[] = ['ram', 'gpu', 'ssd', 'psu'];

const CUSTOMER_POOL: readonly {
  readonly customerName: string;
  readonly sourceLabel: string;
}[] = [
  { customerName: 'Lukas Weber', sourceLabel: 'Kleinanzeigen' },
  { customerName: 'Hannah Becker', sourceLabel: 'جارة في المبنى' },
  { customerName: 'Jonas Hoffmann', sourceLabel: 'صديق' },
  { customerName: 'Mina Yilmaz', sourceLabel: 'Kleinanzeigen' },
  { customerName: 'Tobias Klein', sourceLabel: 'زميل WG' },
  { customerName: 'Lea Schneider', sourceLabel: 'Kleinanzeigen' },
];

const DEVICE_BY_PART: Record<
  RepairPartId,
  {
    readonly deviceLabel: string;
    readonly symptomHint: string;
    readonly baseReward: number;
  }
> = {
  ram: {
    deviceLabel: 'جهاز مكتبي (ATX)',
    symptomHint: 'يصدر صفارة عند التشغيل والشاشة تبقى سوداء',
    baseReward: 45,
  },
  ssd: {
    deviceLabel: 'حاسوب جامعة',
    symptomHint: 'لا يتعرف على نظام التشغيل عند الإقلاع',
    baseReward: 55,
  },
  psu: {
    deviceLabel: 'جهاز ألعاب قديم',
    symptomHint: 'ينطفئ فجأة بعد ثوانٍ من الضغط على زر الطاقة',
    baseReward: 65,
  },
  gpu: {
    deviceLabel: 'محطة مونتاج',
    symptomHint: 'المراوح تدور لكن لا توجد صورة على الشاشة',
    baseReward: 75,
  },
};

export const INITIAL_REPAIR_JOB: RepairJobTemplate = {
  jobId: 'nebenjob-001',
  customerName: 'Lukas Weber',
  sourceLabel: 'Kleinanzeigen',
  deviceLabel: DEVICE_BY_PART.ram.deviceLabel,
  symptomHint: DEVICE_BY_PART.ram.symptomHint,
  faultyPart: 'ram',
  requiredSpec: 'DDR4 16GB',
  wrongSpec: 'DDR3 8GB',
  rewardEur: 45,
};

/**
 * Generates the next unique Nebenjob without repeating the same faulty part twice in a row.
 */
export function generateNextRepairJob(
  serialNumber: number,
  excludeFaultyPart: RepairPartId,
  excludeCustomerName?: string,
): RepairJobTemplate {
  const partCandidates = REPAIR_PART_ORDER.filter((part) => part !== excludeFaultyPart);
  const faultyPart =
    partCandidates[Math.floor(Math.random() * partCandidates.length)] ?? 'ssd';

  const customerCandidates = excludeCustomerName
    ? CUSTOMER_POOL.filter((entry) => entry.customerName !== excludeCustomerName)
    : CUSTOMER_POOL;
  const customer = customerCandidates[
    Math.floor(Math.random() * customerCandidates.length)
  ] ?? { customerName: 'Tobias Klein', sourceLabel: 'Kleinanzeigen' };

  const meta = REPAIR_PARTS[faultyPart];
  const requiredSpec =
    meta.goodSpecs[Math.floor(Math.random() * meta.goodSpecs.length)] ??
    meta.goodSpecs[0] ??
    'STD';
  const wrongSpec =
    meta.wrongSpecs[Math.floor(Math.random() * meta.wrongSpecs.length)] ??
    meta.wrongSpecs[0] ??
    'OLD';
  const device = DEVICE_BY_PART[faultyPart];
  const rewardJitter = Math.floor(Math.random() * 3) * 5;

  return {
    jobId: `nebenjob-${String(serialNumber).padStart(3, '0')}`,
    customerName: customer.customerName,
    sourceLabel: customer.sourceLabel,
    deviceLabel: device.deviceLabel,
    symptomHint: device.symptomHint,
    faultyPart,
    requiredSpec,
    wrongSpec,
    rewardEur: device.baseReward + rewardJitter,
  };
}

/**
 * Builds 5 deterministic-slot spare options for the tray:
 * 1 exact match + 1 same-type wrong-spec decoy + 3 wrong types.
 */
export function buildSpareTrayOptions(
  jobId: string,
  faultyPart: RepairPartId,
  requiredSpec: string,
  wrongSpec: string,
): readonly SparePartOption[] {
  const faultyMeta = REPAIR_PARTS[faultyPart];
  const rawOptions: Omit<SparePartOption, 'index' | 'spareId'>[] = [
    {
      part: faultyPart,
      spec: requiredSpec,
      label: `${faultyMeta.labelAr} (${faultyMeta.code} · ${requiredSpec})`,
      isWrongSpecDecoy: false,
    },
    {
      part: faultyPart,
      spec: wrongSpec,
      label: `${faultyMeta.labelAr} (${faultyMeta.code} · ${wrongSpec})`,
      isWrongSpecDecoy: true,
    },
  ];

  for (const otherPart of REPAIR_PART_ORDER) {
    if (otherPart === faultyPart) {
      continue;
    }
    const otherMeta = REPAIR_PARTS[otherPart];
    const spec = otherMeta.goodSpecs[0] ?? 'STD';
    rawOptions.push({
      part: otherPart,
      spec,
      label: `${otherMeta.labelAr} (${otherMeta.code} · ${spec})`,
      isWrongSpecDecoy: false,
    });
  }

  for (let i = rawOptions.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const current = rawOptions[i];
    const swap = rawOptions[j];
    if (current && swap) {
      rawOptions[i] = swap;
      rawOptions[j] = current;
    }
  }

  return rawOptions.map((option, index) => ({
    ...option,
    index,
    spareId: `${jobId}-spare-${String(index)}`,
  }));
}
