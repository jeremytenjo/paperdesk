'use client'

import { useRef } from 'react'
import { useRouter } from 'next/navigation'
import { ProjectHome } from '@/components/scanner/ProjectHome'
import { usePaperdesk } from '@/components/PaperdeskProvider'
import { editorHref } from '@/scanner/workspace-location'

export function ProjectHomeView() {
  const router = useRouter()
  const home = useRef<HTMLElement>(null)
  const { library, hasDraft, openNewProjectDialog } = usePaperdesk()

  return (
    <ProjectHome
      ref={home}
      projects={library.projects}
      loading={library.isLoading}
      error={library.error}
      hasDraft={hasDraft}
      create={openNewProjectDialog}
      open={(name) => router.push(editorHref({ kind: 'project', name }, { view: 'scan' }), { scroll: false })}
      quickScan={() => router.push(editorHref({ kind: 'quick' }, { view: 'scan' }), { scroll: false })}
    />
  )
}
