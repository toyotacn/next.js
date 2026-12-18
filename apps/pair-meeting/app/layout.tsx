import type { Metadata, Viewport } from 'next'
import type React from 'react'
import './globals.css'

export const metadata: Metadata = {
  title: 'Pair — 产品体验评审',
  description: '简单、私密、专注的 1V1 在线会议空间',
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#f3f5f1',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  )
}
