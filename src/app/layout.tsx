import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { PaperdeskProvider } from '@/components/PaperdeskProvider'
import '@/index.css'

export const metadata: Metadata = {
  title: 'Paperdesk · Document scanner',
  description: 'Scan paper documents from photos and export them locally as PDF, PNG, or JPEG.',
  icons: {
    icon: '/favicon.svg',
  },
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark" style={{ colorScheme: 'dark' }}>
      <body>
        <PaperdeskProvider>{children}</PaperdeskProvider>
      </body>
    </html>
  )
}
