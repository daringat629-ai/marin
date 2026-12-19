import { handle } from "@/server/router";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const h = (req: Request, { params }: { params: { path: string[] } }) => handle(req, "/" + params.path.join("/"));
export { h as GET, h as POST, h as PATCH, h as DELETE };
