import { getPool } from "./db";
import { HttpError } from "./http";
import { getComplex } from "./queries";

export async function requireComplex(aptSeq: string) {
  const complex = aptSeq.includes("\0") ? null : await getComplex(getPool(), aptSeq);
  if (!complex) throw new HttpError(404, "단지를 찾을 수 없습니다.");
  return complex;
}
