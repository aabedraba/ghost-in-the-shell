import type { AppLink } from './links';

export type Launcher = {
  isApproved: (scheme: string) => Promise<boolean>;
  askAndOpen: (link: AppLink) => void;
  openOnDesktop: ((url: string) => Promise<void>) | null;
  openInWebClient: (url: string) => Promise<{ opened: boolean }>;
  openOriginal: () => void;
};

export async function launch(link: AppLink, launcher: Launcher): Promise<void> {
  if (!(await launcher.isApproved(link.scheme))) {
    launcher.askAndOpen(link);
    return;
  }
  const opened = launcher.openOnDesktop
    ? await launcher.openOnDesktop(link.url).then(
        () => true,
        () => false,
      )
    : (await launcher.openInWebClient(link.url)).opened;
  if (!opened) launcher.openOriginal();
}
