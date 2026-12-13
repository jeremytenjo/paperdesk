import { handleProjectRequest } from '@/server/project-files'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  return handleProjectRequest(request, [])
}

export async function POST(request: Request) {
  return handleProjectRequest(request, [])
}
