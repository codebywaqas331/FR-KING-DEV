import { handlePublicApi } from "@/lib/public-api";

export const runtime = "nodejs";

function handleRoute(request: Request) {
  const path = new URL(request.url).pathname.replace(/^\/api\/public\/?/, "");
  return handlePublicApi(request, path);
}

export const GET = handleRoute;
export const POST = handleRoute;
export const OPTIONS = handleRoute;
