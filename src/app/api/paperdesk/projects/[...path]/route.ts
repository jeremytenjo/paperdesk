import { handleProjectRequest } from '@/server/project-files'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = {
  params: Promise<{ path: string[] }>
}

export async function GET(request: Request, context: RouteContext) {
  const { path } = await context.params
  return handleProjectRequest(request, path)
}

export async function POST(request: Request, context: RouteContext) {
  const { path } = await context.params
  return handleProjectRequest(request, path)
}

export async function PUT(request: Request, context: RouteContext) {
  const { path } = await context.params
  return handleProjectRequest(request, path)
}

export async function DELETE(request: Request, context: RouteContext) {
  const { path } = await context.params
  return handleProjectRequest(request, path)
}
