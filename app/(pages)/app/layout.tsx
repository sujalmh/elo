import { OllieChatProvider } from '@/components/ollie/OllieChatProvider';
import { AppShell } from '@/components/ui/AppShell';
import { RouteTransition } from '@/components/ui/RouteTransition';

/**
 * App shell layout (Today, Crew, Skill, Settings, recorder, Ollie screens).
 * Mounts the global Ollie chat provider so any screen can call `useOllieChat()`
 * and wraps route content in the painted sidebar rail + reduced-motion-aware
 * enter transition.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <OllieChatProvider>
      <AppShell>
        <RouteTransition>{children}</RouteTransition>
      </AppShell>
    </OllieChatProvider>
  );
}
