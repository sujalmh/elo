import { OllieChatProvider } from '@/components/ollie/OllieChatProvider';

/**
 * App shell layout (Today, Crew, Skill, Settings, recorder, Ollie screens).
 * Mounts the global Ollie chat provider so any screen can call `useOllieChat()`.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <OllieChatProvider>{children}</OllieChatProvider>;
}
