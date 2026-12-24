import type { ChatPermissionsPort } from '@jini-ai/chat/react';
import type { useT } from '@jini-ai/ui';
import type { SettingSave } from './assistant-behavior.js';

/** The abilities of the server's cliCapabilities setting, one switch each. */
function capabilityRows(t: ReturnType<typeof useT>) {
  return [
    { key: 'shell', label: t('Terminal commands'), description: t('Run tools and scripts in a terminal.') },
    { key: 'fileWrite', label: t('File editing'), description: t('Create and edit local files.') },
    { key: 'web', label: t('Web tools'), description: t("Use the CLI's own web fetch and search tools.") },
    { key: 'subagents', label: t('Subagents'), description: t('Delegate work to other agents.') },
    { key: 'workflows', label: t('Workflows'), description: t('Use native scheduled tasks and worktrees.') },
    { key: 'loginEnvironment', label: t('Login shell environment'),
      description: t("Use your login shell's variables. Names ending in _API_KEY, _TOKEN or _SECRET are left out.") },
  ] as const;
}

/**
 * Chat settings' Agent permissions tab. The main switch and the abilities save through `access`; Jini's own
 * "Use personal settings" row saves through `personal`, so the main switch never changes it.
 */
export function permissionsPort({ access, personal, t }: {
  access: SettingSave; personal: SettingSave; t: ReturnType<typeof useT>;
}): ChatPermissionsPort {
  const { fullCliAccess, cliCapabilities } = access.current;
  return {
    enabled: fullCliAccess, canEdit: access.loaded, busy: access.pending, error: access.error,
    unavailableReason: fullCliAccess
      ? t('The AI can use its own CLI tools. Approval cards do not cover what it does with them, such as in a terminal.')
      : t('Turn on Full CLI access to change single abilities.'),
    capabilities: capabilityRows(t).map(row => ({ ...row, enabled: fullCliAccess && cliCapabilities[row.key] })),
    onChange({ key, enabled }) {
      if (key === undefined) access.save({ fullCliAccess: enabled });
      // A single ability does nothing while the main switch is off, so its saved choice is left alone.
      else if (fullCliAccess) access.save({ cliCapabilities: { ...cliCapabilities, [key]: enabled } });
    },
    personalCliTools: {
      enabled: personal.current.personalCliTools, busy: !personal.loaded || personal.pending, error: personal.error,
      onChange: ({ enabled }) => personal.save({ personalCliTools: enabled }),
    },
  };
}
