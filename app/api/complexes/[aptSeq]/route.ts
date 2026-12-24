import { requireComplex } from "../../../../src/complex-request";
import { respond } from "../../../../src/http";

export function GET(_request: Request, { params }: { params: Promise<{ aptSeq: string }> }) {
  return respond(async () => requireComplex((await params).aptSeq));
}
