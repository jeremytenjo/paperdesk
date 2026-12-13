import { Suspense } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { EditorLoading } from '@/components/EditorLoading'
import { EditorView } from '@/components/EditorView'
import { validateProjectName } from '@/scanner/project-format'

type Props = {
  params: Promise<{ name: string }>
}

function decodeProjectName(raw: string): string | undefined {
  try {
    const decoded = decodeURIComponent(raw)
    if (validateProjectName(decoded) === decoded) return decoded
  } catch { /* Invalid or malformed project segment. */ }
  return undefined
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { name } = await params
  const projectName = decodeProjectName(name)
  return {
    title: projectName ? `${projectName} · Paperdesk` : 'Paperdesk · Document scanner',
  }
}

export default async function ProjectPage({ params }: Props) {
  const { name } = await params
  const projectName = decodeProjectName(name)
  if (!projectName) notFound()

  return (
    <Suspense fallback={<EditorLoading name={projectName} />}>
      <EditorView mode="project" projectName={projectName} />
    </Suspense>
  )
}
