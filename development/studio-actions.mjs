import { builtinRoutes } from '@sanaa/contracts';

/** Every built-in workspace page is a studio.navigate variant; module pages join at runtime and are covered by server tests. */
const workspacePages = builtinRoutes.filter(route => route.kind === 'workspace').map(route => route.path.slice(1));

/** Review surface inventory. Domain commits are covered independently from local form drafts and display controls. */
export const parity = {
  craft: {
    'film.inspect': ['Library video'], 'film.transcode': ['video and output format'], 'film.export': ['project and output format'],
    'anim.inspect': ['Library AniCraft document'], 'anim.export': ['document and output format'],
  },
  shell: {
    'studio.navigate': workspacePages, 'studio.context.set': ['each route with selection and visible IDs'],
    'get_page_context': ['active route'], 'diagnostics.memory.get': ['toolbar cadence', 'open Resources cadence'], 'activity.list': ['read history'],
    'studio.approvals.list': ['review server-held arguments'],
  },
  settings: {
    'settings.local_access.get': ['inspect the mode'], 'settings.local_access.set': ['lock immediately', 'confirm reopening'],
    'studio.settings.get': ['load privacy settings'], 'studio.settings.set': ['owner turns location removal on or off'],
  },
  chat: {
    'chat.providers': ['load status', 'refresh login'], 'chat.provider.select': ['select a CLI', 'select local tool console'],
    'chat.conversation.list': ['browse saved conversations'], 'chat.conversation.create': ['new conversation'],
    'chat.conversation.rename': ['edit title'], 'chat.conversation.delete': ['confirmed delete', 'confirmed selection by ID'],
    'chat.history': ['load a saved transcript'], 'chat.send': ['stream console', 'stream CLI'],
    'chat.stop': ['cancel streaming reply'], 'chat.approval.respond': ['approve once', 'decline'],
  },
  library: {
    'library.list': ['all', 'image', 'video', 'folder', 'cursor'], 'library.counts': ['counts across pages'], 'library.find': ['name search'], 'library.trash.list': ['trashed'],
    'asset.get': ['inspect selected asset'], 'asset.import': ['staged media'], 'asset.rename': ['name'],
    'asset.move': ['to folder', 'to root'], 'asset.trash': ['selected'], 'asset.restore': ['selected'],
    'folder.list': ['folder navigation'], 'folder.create': ['root', 'nested'],
    'folder.rename': ['name'], 'folder.move': ['root', 'nested'],
  },
  lightcraft: { 'light.apply': ['develop a Library photo'] },
  pdfcraft: { 'pdf.compress': ['compress a Library PDF'], 'pdf.split': ['pages per part'], 'pdf.export': ['PNG or JPEG pages'] },
  canvas: {
    'canvas.document.list': ['select a document'], 'canvas.document.create': ['blank canvas'],
    'canvas.artboard.add': ['existing page', 'new page'], 'canvas.layer.add': ['shape', 'text', 'text with a font-library ID', 'image', 'group'],
    'canvas.layer.set_font': ['installed font', 'reset to default'],
    'canvas.layer.transform': ['move', 'rotate', 'named anchor'], 'canvas.layer.order': ['stack position', 'drop layer on same-parent layer'],
    'canvas.engine.list': ['available engines and mode defaults'], 'canvas.engine.set': ['change mode', 'change engine'],
    'canvas.interaction.get': ['selection, camera and ink tool'],
    'canvas.interaction.set': ['single selection', 'multi-selection', 'zoom', 'pan', 'fit', 'active ink tool'],
    'canvas.layers.pose': ['drag', 'resize handles', 'rotation handles', 'multi-layer gesture'],
    'canvas.ink.edit': ['freehand stroke', 'erase ink'], 'canvas.svg.import': ['SVG picker', 'SVG file drop'],
    'canvas.path.union': ['ordered selected layers'], 'canvas.path.subtract': ['ordered selected layers'],
    'canvas.path.intersect': ['ordered selected layers'],
    'canvas.history.list': ['undo and redo availability'], 'canvas.history.undo': ['toolbar', 'keyboard'],
    'canvas.history.redo': ['toolbar', 'keyboard'], 'canvas.history.batch': ['atomic agent batch'],
    'canvas.shortcuts.list': ['shortcut help'], 'canvas.clipboard.get': ['paste availability'],
    'canvas.layers.copy': ['toolbar', 'keyboard'], 'canvas.layers.paste': ['toolbar', 'keyboard'],
    'canvas.layers.duplicate': ['toolbar', 'keyboard'], 'canvas.layers.delete': ['toolbar', 'keyboard'],
    'canvas.layers.nudge': ['arrows', 'shift plus arrows'], 'canvas.layers.arrange': ['align', 'distribute'],
    'canvas.interaction.select_all': ['keyboard'], 'canvas.interaction.marquee': ['replace', 'add'],
    'canvas.layer.flags': ['lock', 'unlock', 'hide', 'show'], 'canvas.layer.text': ['edit on artboard'],
    'canvas.media.links': ['available and missing'], 'canvas.media.relink': ['choose replacement image'],
    'canvas.undo': ['compatibility alias'], 'canvas.layers.list': ['layer stack'], 'canvas.state.get': ['active document'], 'canvas.export.png': ['artboard'],
  },
  brand: {
    'brand.list': ['browse kits and active ID'], 'brand.get': ['active kit', 'selected kit'],
    'brand.create': ['new kit'], 'brand.update': ['name, logos, palette, fonts and voice'],
    'brand.set_active': ['choose active kit', 'clear active kit'], 'brand.delete': ['confirmed kit deletion'],
    'brand.apply_to_canvas': ['color and font', 'color only', 'font only'],
  },
  fonts: {
    'fonts.search': ['browse', 'query', 'offset page'], 'fonts.install': ['catalog family', 'owner-staged local font'],
    'fonts.list': ['installed fonts'], 'fonts.remove': ['selected font'], 'fonts.outline': ['render library typography'],
  },
  project: {
    'project.list': ['browse saved projects'], 'project.get': ['open project'], 'project.import': ['OTIO file'],
    'project.caption.import': ['replace with SRT', 'replace with WebVTT'],
    'project.caption.export': ['download SRT', 'download WebVTT'], 'project.caption.update': ['save cue list'],
    'project.render': ['render MP4'], 'project.export': ['download OTIO'], 'project.clip.link': ['link Library video', 'unlink'],
    'project.clip.add': ['Library drop', 'add at playhead'], 'project.clip.move': ['clip body drag'],
    'project.clip.trim': ['clip edge drag', 'trim to playhead'], 'project.clip.split': ['toolbar', 'keyboard'],
    'project.clip.delete': ['leave gap', 'ripple'], 'project.track.add': ['Video', 'Audio'],
    'project.track.remove': ['remove selected track'], 'project.history.list': ['load undo and redo availability'],
    'project.history.step': ['undo', 'redo'],
  },
  modules: {
    'modules.install': ['owner adds a catalog module'], 'modules.uninstall': ['owner removes an installed module and its downloaded engine'],
    'modules.engine.install': ['owner downloads the engine a module needs'], 'modules.engine.cancel': ['owner cancels a running engine download'],
    'fixture.inspect': ['count the selected layers from the fixture inspector panel'],
    'photo.adjust': ['owner applies the Adjust sliders to the selected image'], 'photo.crop': ['owner crops the selected image'],
    'photo.resize': ['owner resizes the selected image'], 'photo.export': ['owner exports the selected image as PNG, JPEG or WebP'],
    'photo.job.cancel': ['owner cancels a running photo edit'],
    'sound.mix': ['owner sets source track volume'], 'sound.export': ['owner exports the source as WAV'],
    'texture.generate': ['owner generates a built-in texture project'], 'texture.export': ['owner exports PNG maps'],
    'vector.convert': ['convert a Library asset to SVG, PNG or PDF'],
    'material.generate': ['generate a package from the chosen template'],
    'material.export': ['bake the selected Library package to PNG maps'],
  },
  effectcraft: {
    'effect.apply': ['apply an effect to the selected video'], 'effect.export': ['export the selected video in a chosen format'],
    'effect.job.cancel': ['cancel an edit from the module page'],
  },
  deckcraft: {
    'deck.inspect': ['inspect the selected presentation'], 'deck.export': ['export the selected presentation as PDF'],
    'deck.add_slide': ['add a slide with title and body'], 'deck.job.cancel': ['cancel an edit from the module page'],
  },
  video: {
    'media.ffmpeg.status': ['check and recheck'], 'media.ffmpeg.install': ['verified install'],
    'video.proxy.create': ['generate preview proxy'], 'video.silence.detect': ['suggest cut ranges without edits'], 'video.probe': ['metadata'], 'video.poster': ['single frame'], 'video.trim': ['range'],
    'video.concat': ['ordered clips'], 'video.transcode': ['web MP4'], 'video.jobs.list': ['job history'],
    'video.job.get': ['poll job'], 'video.job.cancel': ['queued', 'running before publication'],
  },
};
