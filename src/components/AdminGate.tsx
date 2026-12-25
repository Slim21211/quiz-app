import type { ReactNode } from 'react';
import { UserGate } from '@/features/auth/UserGate';
export function AdminGate({ children }: { children: ReactNode }) {
  return <UserGate admin>{children}</UserGate>;
}
