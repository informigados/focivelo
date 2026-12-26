import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { Workspace } from '../../../packages/ui/Workspace';
import { useDesktop } from './bridge';

const mode = isTauri() && getCurrentWebviewWindow().label === 'widget' ? 'widget' : 'desktop';

export function App() {
  return <Workspace port={useDesktop()} mode={mode} />;
}
