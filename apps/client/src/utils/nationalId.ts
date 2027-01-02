import type { Gender } from "../types/api";

const ARABIC_DIGIT_MAP: Record<string, string> = {
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
  "۰": "0",
  "۱": "1",
  "۲": "2",
  "۳": "3",
  "۴": "4",
  "۵": "5",
  "۶": "6",
  "۷": "7",
  "۸": "8",
  "۹": "9",
};

const GOVERNORATES: Record<string, string> = {
  "01": "القاهرة",
  "02": "الإسكندرية",
  "03": "بورسعيد",
  "04": "السويس",
  "11": "دمياط",
  "12": "الدقهلية",
  "13": "الشرقية",
  "14": "القليوبية",
  "15": "كفر الشيخ",
  "16": "الغربية",
  "17": "المنوفية",
  "18": "البحيرة",
  "19": "الإسماعيلية",
  "21": "الجيزة",
  "22": "بني سويف",
  "23": "الفيوم",
  "24": "المنيا",
  "25": "أسيوط",
  "26": "سوهاج",
  "27": "قنا",
  "28": "أسوان",
  "29": "الأقصر",
  "31": "البحر الأحمر",
  "32": "الوادي الجديد",
  "33": "مطروح",
  "34": "شمال سيناء",
  "35": "جنوب سيناء",
  "88": "خارج الجمهورية",
};

export interface ParsedNationalId {
  normalized: string;
  dateOfBirth: string;
  ageYears: number;
  gender: Gender;
  governorateName: string;
}

export function normalizeDigits(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, "")
    .split("")
    .map((ch) => ARABIC_DIGIT_MAP[ch] ?? ch)
    .join("");
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function calculateAgeFromDob(dobIso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobIso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900) return null;
  const dob = new Date(0);
  dob.setFullYear(year, month - 1, day);
  dob.setHours(0, 0, 0, 0);
  if (
    dob.getFullYear() !== year ||
    dob.getMonth() !== month - 1 ||
    dob.getDate() !== day
  ) {
    return null;
  }

  const now = new Date();
  if (dob > now) return null;

  let age = now.getFullYear() - year;
  const birthdayPassed =
    now.getMonth() + 1 > month ||
    (now.getMonth() + 1 === month && now.getDate() >= day);
  if (!birthdayPassed) age -= 1;
  return Math.max(0, age);
}

export function approximateDobFromAge(age: number): string | null {
  if (!Number.isFinite(age) || age < 0 || age > 150) return null;
  const rounded = Math.floor(age);
  const now = new Date();
  const birthYear = now.getFullYear() - rounded;
  const month = now.getMonth() + 1;
  const rawDay = now.getDate();
  const maxDay = new Date(birthYear, month, 0).getDate();
  const day = Math.min(rawDay, maxDay);
  return `${birthYear}-${pad2(month)}-${pad2(day)}`;
}

export function parseEgyptianNationalId(
  raw: string,
): { ok: true; data: ParsedNationalId } | { ok: false; error: string } {
  const normalized = normalizeDigits(raw);
  if (normalized.length !== 14) {
    return { ok: false, error: "الرقم القومي يجب أن يتكون من 14 رقمًا." };
  }
  if (!/^\d{14}$/.test(normalized)) {
    return { ok: false, error: "الرقم القومي يجب أن يحتوي على أرقام فقط." };
  }

  const centuryBase =
    normalized[0] === "2" ? 1900 : normalized[0] === "3" ? 2000 : null;
  if (!centuryBase) {
    return {
      ok: false,
      error: "رمز القرن في الرقم القومي غير صحيح (يجب أن يبدأ بـ 2 أو 3).",
    };
  }

  const year = centuryBase + Number(normalized.slice(1, 3));
  const month = Number(normalized.slice(3, 5));
  const day = Number(normalized.slice(5, 7));
  const dateObj = new Date(year, month - 1, day);
  if (
    dateObj.getFullYear() !== year ||
    dateObj.getMonth() !== month - 1 ||
    dateObj.getDate() !== day
  ) {
    return { ok: false, error: "تاريخ الميلاد في الرقم القومي غير صحيح." };
  }

  const dobIso = `${year}-${pad2(month)}-${pad2(day)}`;
  const ageYears = calculateAgeFromDob(dobIso);
  if (ageYears === null) {
    return { ok: false, error: "تاريخ الميلاد في الرقم القومي لا يمكن أن يكون في المستقبل." };
  }

  const govCode = normalized.slice(7, 9);
  const governorateName = GOVERNORATES[govCode];
  if (!governorateName) {
    return { ok: false, error: "رمز المحافظة في الرقم القومي غير معروف." };
  }

  const genderDigit = Number(normalized[12]);
  const gender: Gender = genderDigit % 2 === 1 ? "male" : "female";

  return {
    ok: true,
    data: {
      normalized,
      dateOfBirth: dobIso,
      ageYears,
      gender,
      governorateName,
    },
  };
}

export function validatePhoneClient(raw: string): string | null {
  const stripped = normalizeDigits(raw).replace(/[-().]/g, "");
  if (!stripped) return null;
  const digits = stripped.startsWith("+") ? stripped.slice(1) : stripped;
  if (!/^\d{7,15}$/.test(digits)) {
    return "رقم الهاتف يجب أن يتكون من 7 إلى 15 رقمًا.";
  }
  return null;
}
