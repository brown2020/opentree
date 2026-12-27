'use client';

import { useState } from 'react';
import { AuthGuard } from '@/components/auth/AuthGuard';
import { Sidebar } from '@/components/ui/Sidebar';
import { Header } from '@/components/ui/Header';
import { ResearchProvider } from '@/components/research/ResearchProvider';

export default function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <AuthGuard>
      <div className="flex h-screen bg-gray-50 dark:bg-gray-900 has-[[data-fan-workspace]]:[&>aside]:hidden has-[[data-fan-workspace]]:[&>div>header]:hidden print:block print:h-auto print:bg-white print:[&>aside]:hidden print:[&>div>header]:hidden">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
        <div className="flex flex-1 flex-col overflow-hidden print:block print:overflow-visible">
          <Header onMenuClick={() => setSidebarOpen(true)} />
          <main className="flex-1 overflow-y-auto p-4 lg:p-6 print:overflow-visible print:p-0">{children}</main>
        </div>
        <div className="contents print:hidden"><ResearchProvider /></div>
      </div>
    </AuthGuard>
  );
}
