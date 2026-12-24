const NAMES: Record<string, string> = { "11680": "서울 강남구" };

export const regionName = (sggCd: string) => NAMES[sggCd] ?? sggCd;
