import { OllieChatProvider } from '@/components/ollie/OllieChatProvider';
import { RouteTransition } from '@/components/ui/RouteTransition';

/**
 * App shell layout (Today, Crew, Skill, Settings, recorder, Ollie screens).
 * Mounts the global Ollie chat provider so any screen can call `useOllieChat()`
 * and wraps route content in a reduced-motion-aware enter transition.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <OllieChatProvider>
      <RouteTransition>{children}</RouteTransition>
    </OllieChatProvider>
  );
}
