import { useRef, useState, type ReactNode } from 'react';
import { resolveChatPaneSelection, type ChatPaneAgentSelection, type ChatPaneProps, type ChatPaneRunContextInput } from '@jini-ai/chat/react/chat-pane';
import type { ChatMessage } from '@jini-ai/chat';
import type { useT } from '@jini-ai/ui';
import type { Session } from './hooks.js';
import type { useChatInventory } from './chat-providers.js';
import { readPageSnapshot } from './page-snapshot.js';
import { SaveAttachments, useAttachments } from './chat-settings/attachments.js';
import { folderAccess, useFolderStatus } from './chat-settings/folder.js';
import { UnavailableButton } from './chat-settings/footer.js';
import { pickerAgents, useRuntimeAgents } from './chat-settings/runtime.js';
import { pickedChange, requested, runModel } from './chat-settings/selection.js';
import { useChatSettings } from './chat-settings/use-chat-settings.js';

type Required = {
  session: Session; inventory: ReturnType<typeof useChatInventory>; conversationId?: string; enabled: boolean;
  t: ReturnType<typeof useT>; mic: ReactNode;
};
export type ChatControlHooks = {
  useSettingsHook?: typeof useChatSettings; useRuntimeHook?: typeof useRuntimeAgents; useFolderStatusHook?: typeof useFolderStatus;
};

/** The one place the chat's Jini parts are wired to Studio: model list, per-chat choices, folder and files. */
export function useChatControls(required: Required, { useSettingsHook = useChatSettings, useRuntimeHook = useRuntimeAgents,
  useFolderStatusHook = useFolderStatus }: ChatControlHooks = {}) {
  const { session, inventory, conversationId, enabled, t } = required;
  const settings = useSettingsHook({ api: session.api, conversationId });
  const runtime = useRuntimeHook({ api: session.api, enabled });
  const agents = pickerAgents({ agents: runtime.agents, providers: inventory.providers, t });
  const shown = resolveChatPaneSelection({ agents, requested: requested(settings.stored, inventory.selected, agents) });
  const live = useRef({ settings, agents, shown });
  live.current = { settings, agents, shown };
  const folder = useFolderControls({ session, settings, t, status: useFolderStatusHook({ api: session.api, enabled }) });
  const { uploadAttachments, held } = useAttachments(session);
  function onSelectionChange(next: ChatPaneAgentSelection) {
    const change = pickedChange({ next, shown: live.current.shown, agents: live.current.agents });
    if (change) live.current.settings.save(change);
  }
  function runContext({ selection }: ChatPaneRunContextInput) {
    const { stored } = live.current.settings;
    return { reasoning: selection.reasoning, model: runModel(stored, selection), workingDirectory: stored.folder, page: readPageSnapshot() };
  }
  // Until the first model list, the row holds the room of the model and effort, so the agent icon does not jump.
  const reading = runtime.scanningAgents && !runtime.agents.length;
  const pane = {
    ...folder.pane, className: [folder.pane.className, reading && 'studio-chat-reading-models'].filter(Boolean).join(' '), agents, selection: shown, onSelectionChange, runContext, uploadAttachments,
    scanningAgents: runtime.scanningAgents, onRescanAgents: () => { void runtime.rescanAgents(); void inventory.rescan(); },
    composerSlots: { footerLeadingAccessory: <>{folder.unavailable}{required.mic}</> },
  } satisfies Partial<ChatPaneProps>;
  const actions = (message: ChatMessage) => <SaveAttachments message={message} held={held} session={session} t={t}/>;
  return { pane, actions, loaded: settings.loaded, failed: settings.failed, reload: settings.reload };
}

const folderIcon = 'folder-upload-line';

/** Jini's folder button in the composer, or a disabled one saying why this computer has no chooser. */
function useFolderControls({ session, status, settings: { stored, save }, t }: {
  session: Session; status: ReturnType<typeof useFolderStatus>; settings: ReturnType<typeof useChatSettings>; t: ReturnType<typeof useT>;
}) {
  const [access] = useState(() => folderAccess(session.api));
  const missing = status?.available === false;
  const tooltip = missing && status.reason ? t(status.reason) : t('Set working directory');
  return {
    pane: {
      workingDirectoryAccess: access, workingDirectory: stored.folder ?? null, workingDirectoryIcon: folderIcon,
      workingDirectoryControlPlacement: missing ? 'none' as const : 'composer' as const,
      onChangeWorkingDirectory: (folder: string | null) => save({ folder }),
      className: stored.folder ? 'studio-chat-has-folder' : '',
    },
    unavailable: missing ? <UnavailableButton label={t('Set working directory')} tooltip={tooltip} icon={folderIcon} className="studio-composer-folder"/> : null,
  };
}
