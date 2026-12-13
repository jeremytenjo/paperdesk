'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ProjectHome } from '@/components/scanner/ProjectHome'
import { usePaperdesk } from '@/components/PaperdeskProvider'
import { openFolderOnDisk } from '@/scanner/projects'
import { editorHref } from '@/scanner/workspace-location'

export function ProjectHomeView() {
  const router = useRouter()
  const home = useRef<HTMLElement>(null)
  const { library, hasDraft, openNewProjectDialog } = usePaperdesk()
  const [openingFolder, setOpeningFolder] = useState(false)
  const [folderError, setFolderError] = useState<string>()

  async function handleOpenFolder() {
    if (openingFolder) return
    setFolderError(undefined)
    setOpeningFolder(true)
    try {
      const opened = await openFolderOnDisk()
      if (opened) {
        void library.refresh()
        router.push(editorHref({ kind: 'project', name: opened.name }, { view: 'scan' }), { scroll: false })
      }
    } catch (failure) {
      setFolderError(failure instanceof Error ? failure.message : 'Could not open that folder.')
    } finally {
      setOpeningFolder(false)
    }
  }

  return (
    <ProjectHome
      ref={home}
      projects={library.projects}
      loading={library.isLoading}
      error={folderError ?? library.error}
      hasDraft={hasDraft}
      create={openNewProjectDialog}
      openFolder={() => void handleOpenFolder()}
      openingFolder={openingFolder}
      open={(name) => router.push(editorHref({ kind: 'project', name }, { view: 'scan' }), { scroll: false })}
      quickScan={() => router.push(editorHref({ kind: 'quick' }, { view: 'scan' }), { scroll: false })}
    />
  )
}
