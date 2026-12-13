import { Suspense } from 'react'
import type { Metadata } from 'next'
import { EditorLoading } from '@/components/EditorLoading'
import { EditorView } from '@/components/EditorView'

export const metadata: Metadata = {
  title: 'Quick scan · Paperdesk',
}

export default function QuickScanPage() {
  return (
    <Suspense fallback={<EditorLoading />}>
      <EditorView mode="quick" />
    </Suspense>
  )
}
