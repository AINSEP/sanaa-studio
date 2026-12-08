/** Reviewed view bindings. The second column maps each callback to its tool or designated transport. */
export const controlActions = {
  'SettingsPage.tsx': { visitAppearance: 'transport:appearance-route', keepActive: 'transport:tab-selection' },
  'AppearancePage.tsx': {
    back: 'transport:appearance-carousel', forward: 'transport:appearance-carousel',
    change: 'transport:appearance-preference', changeAccent: 'transport:appearance-preference',
    reset: 'transport:appearance-preference', remove: 'transport:design-system', showImport: 'transport:design-system', upload: 'transport:design-system',
  },
  'tabs.tsx': { navigate: 'transport:tab-keyboard', select: 'transport:tab-selection' },
  'AppShell.tsx': {
    'dock.start': 'transport:dock-resize', 'dock.move': 'transport:dock-resize', 'dock.finish': 'transport:dock-resize',
    'dock.keyResize': 'transport:dock-resize', activate: 'transport:history', collapse: 'transport:sidebar',
    'nav.back': 'transport:history', 'nav.forward': 'transport:history', toggleDock: 'transport:dock-visibility',
    settings: 'transport:settings-route', activity: 'activity.list', onClick: 'transport:button-binding',
  },
  'assistant-header.tsx': {
    onClick: 'transport:dock-button-binding', 'model.newChat': 'chat.conversation.create', expand: 'transport:chat-route',
    close: 'transport:dock-visibility',
  },
  'assistant.tsx': { 'chats.reload': 'chat.conversation.list', 'model.select': 'chat.history' },
  'CanvasPage.tsx': {
    'model.create': 'canvas.document.create', 'model.selectDocument': 'studio.context.set',
    'model.selectBoard': 'studio.context.set', handleCanvasShortcut: 'canvas.shortcuts.list',
    'model.exportPng': 'canvas.export.png', 'model.selectLayer': 'canvas.interaction.set',
    'model.addBoard': 'canvas.artboard.add', setKind: 'canvas.layer.add', 'model.addLayer': 'canvas.layer.add',
    'model.move': 'canvas.layer.transform', 'model.order': 'canvas.layer.order', 'model.setFont': 'canvas.layer.set_font', 'model.applyBrand': 'brand.apply_to_canvas',
  },
  'canvas-basics-controls.tsx': {
    'model.undo': 'canvas.history.undo', 'model.redo': 'canvas.history.redo',
    'model.copy': 'canvas.layers.copy', 'model.paste': 'canvas.layers.paste', 'model.duplicate': 'canvas.layers.duplicate',
    'model.remove': 'canvas.layers.delete', 'model.arrange': 'canvas.layers.arrange', 'model.relink': 'canvas.media.relink',
  },
  'canvas-layer-list.tsx': {
    startDrag: 'transport:layer-reorder-drag', allowDrop: 'transport:layer-reorder-drop',
    order: 'canvas.layer.order', 'model.selectLayer': 'canvas.interaction.set', 'model.flags': 'canvas.layer.flags',
  },
  'canvas-surface.tsx': { focusStage: 'transport:keyboard-focus', enableFileDrop: 'transport:svg-file-drop', drop: 'canvas.svg.import' },
  'canvas-controls.tsx': {
    set: 'canvas.engine.set', 'model.engine': 'canvas.engine.set', 'model.camera': 'canvas.interaction.set',
    zoomIn: 'canvas.interaction.set', zoomOut: 'canvas.interaction.set', 'model.sketchTool': 'canvas.interaction.set',
    'model.importSvg': 'canvas.svg.import', 'model.union': 'canvas.path.union',
    'model.subtract': 'canvas.path.subtract', 'model.intersect': 'canvas.path.intersect',
  },
  'LibraryPage.tsx': {
    'model.importFile': 'asset.import', browse: 'transport:file-picker', upload: 'asset.import', 'model.setQuery': 'library.find',
    'model.nextPage': 'library.list', pick: 'library.list', closeOnEscape: 'transport:folder-popover',
    'model.createFolder': 'folder.create', 'model.renameFolder': 'folder.rename', 'model.moveFolder': 'folder.move',
    'model.select': 'studio.context.set', 'model.restore': 'asset.restore', 'model.rename': 'asset.rename',
    'model.move': 'asset.move', 'model.discard': 'asset.trash', field: 'transport:form-serialization',
  },
  'BrandPage.tsx': { 'model.create': 'brand.create', 'model.select': 'brand.get', 'model.page': 'brand.list',
    'model.toggle': 'brand.set_active', 'model.remove': 'brand.delete', 'model.save': 'brand.update' },
  'FontsPage.tsx': { 'model.importLocal': 'fonts.install', 'model.find': 'fonts.search', 'model.browse': 'fonts.search',
    'Math.max': 'transport:pagination', 'model.install': 'fonts.install', 'model.remove': 'fonts.remove', 'model.page': 'fonts.list' },
  'VideoPage.tsx': {
    'model.install': 'media.ffmpeg.install', 'model.refresh': 'media.ffmpeg.status',
    'model.probe': 'video.probe', 'model.poster': 'video.poster', 'model.trim': 'video.trim',
    'model.concat': 'video.concat', 'model.transcode': 'video.transcode', 'model.select': 'video.job.get',
    'model.cancel': 'video.job.cancel',
  },
  'controls.tsx': { submit: 'transport:form-serialization' },
  'chat-providers.tsx': { 'model.rescan': 'chat.providers' },
  'chat-approval.tsx': { respond: 'human-decision:chat.approval.respond' },
  'diagnostics.tsx': {
    approve: 'human-decision:studio.approvals.list', 'session.invoke': 'human-decision:chat.approval.respond',
  },
};
