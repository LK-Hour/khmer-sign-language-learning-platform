import type { ReactNode } from "react";
import type { Metadata } from "next";

import AdminShell from "@/features/admin/components/AdminShell";
import AdminShellFallback from "@/features/admin/components/AdminShellFallback";
import AdminThemeProvider from "@/features/admin/theme/AdminThemeProvider";
import { AdminGuard } from "@/features/auth/components";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    // The theme wraps the guard so its fallback frame is drawn with the admin theme.
    <AdminThemeProvider>
      <AdminGuard fallback={<AdminShellFallback />}>
        <AdminShell>{children}</AdminShell>
      </AdminGuard>
    </AdminThemeProvider>
  );
}
