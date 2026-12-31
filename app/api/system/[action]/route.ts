import { forwardToHelper } from "../../../../src/local-system";

type Context = { params: Promise<{ action: string }> };

const forward = async (request: Request, { params }: Context) => forwardToHelper(request, (await params).action);

export { forward as GET, forward as POST };
