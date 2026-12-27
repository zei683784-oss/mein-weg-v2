/**
 * Centralized Arabic/RTL UI strings introduced in Step 1.5
 * (Sleep, Day Cycle, Tagesbericht, SaveSystem).
 * Earlier step strings remain untouched until a dedicated localization step.
 */
export const STEP_15_STRINGS = {
  bedInteractLabel: 'نوم',
  sleepBlockedMidRepair: 'أكمل المهمة الحالية أو أعدها قبل النوم',
  sleepTransitionLabel: 'جاري الانتقال لليوم التالي…',
  reportTitlePrefix: 'التقرير اليومي',
  reportTitleLatin: 'Tagesbericht',
  reportDayLabel: 'اليوم',
  reportRepairsCountLabel: 'الإصلاحات المكتملة',
  reportDailyEarningsLabel: 'أرباح اليوم',
  reportNewBalanceLabel: 'الرصيد الجديد',
  reportJobsHeader: 'المهام المنجزة اليوم',
  reportNoJobsToday: 'لم تُنجز أي مهمة صيانة اليوم.',
  reportWaitingCustomerPrefix: 'الزبون ما زال ينتظر على طاولة الصيانة:',
  reportNewDayButton: 'يوم جديد',
  morningToastNewCustomer: 'صباح جديد (08:00) — وصل زبون جديد على طاولة الصيانة',
  morningToastWaitingCustomer: 'صباح جديد (08:00) — الزبون السابق ما زال ينتظر',
  morningToastNoCustomer: 'صباح جديد (08:00)',
  debugClearSaveButton: 'مسح الحفظ',
  debugShowHitboxesButton: 'عرض مناطق اللمس',
  debugHideHitboxesButton: 'إخفاء مناطق اللمس',
  saveCorruptBackupToast: 'تعذّر قراءة الحفظ السابق؛ تم حفظ نسخة احتياطية والبدء من جديد',
} as const;
