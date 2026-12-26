// Reviewed FigCraft components, instances, library, styles, colour selections and prototype commands.
// Each setup continues the ordinary document: a new file holding rectangle 2.
import { becomes, call, on, play } from './common.mjs';

const made = async (context, command, params) => (await call(context, command, params)).id;
const start = play(['file.new', { name: 'Audit Vectors' }],
  ['shape.rectangle', { x: 12, y: 12, width: 64, height: 48, name: 'Sample Rectangle', props: { fill: '#40609c' } }]);
const fresh = setup => async context => { await start(context); return setup(context); };
const frame = (context, params) => made(context, 'frame.create', { x: 120, y: 120, width: 200, height: 160, ...params });

const component = fresh(async context => ({ main: await made(context, 'component.create', { ids: [2] }) }));

async function property(context) {
  const ids = await component(context);
  await call(context, 'component.addProperty', { id: ids.main, name: 'Shown', type: 'boolean' });
  return ids;
}

async function connected(context) {
  const ids = await component(context);
  await call(context, 'codeConnect.set', { id: ids.main });
  return ids;
}

const placed = async (context, main) => made(context, 'instance.create', { component: main, x: 320, y: 120 });

async function instance(context) {
  const ids = await component(context);
  return { ...ids, instance: await placed(context, ids.main) };
}

async function toggled(context) {
  const ids = await property(context);
  return { ...ids, instance: await placed(context, ids.main) };
}

async function orphan(context) {
  const ids = await instance(context);
  await call(context, 'select.set', { ids: [ids.main] });
  await call(context, 'edit.delete', {});
  return ids;
}

async function followed(context) {
  const ids = await instance(context);
  await call(context, 'component.goToMain', { id: ids.instance });
  return ids;
}

async function nested(context) {
  const ids = await instance(context);
  await call(context, 'component.create', { ids: [ids.instance] });
  return ids;
}

const holder = fresh(async context => {
  const outer = await frame(context, { name: 'Outer' });
  const inner = await frame(context, { name: 'Slot', parent: outer, x: 10, y: 10, width: 80, height: 60 });
  return { inner, main: await made(context, 'component.create', { ids: [outer] }) };
});

async function slot(context) {
  const ids = await holder(context);
  await call(context, 'component.makeSlot', { id: ids.inner, name: 'Slot' });
  return ids;
}

async function slotted(context) {
  const ids = await slot(context);
  const other = await made(context, 'component.create', { ids: [2] });
  return { ...ids, other, instance: await made(context, 'instance.create', { component: ids.main, x: 420, y: 120 }) };
}

const shown = { read: 'component.properties', params: ids => ({ id: ids.main }), pick: reply => JSON.stringify(reply).includes('"Shown"') };

export const components = {
  'component.bindProperty': on(property, { layer: 2, property: 'Shown', field: 'visible' }),
  'component.deleteProperty': on(property, ids => ({ id: ids.main, name: 'Shown' }), becomes(shown, false)),
  'component.editProperty': on(property, ids => ({ id: ids.main, name: 'Shown', newName: 'Visible' }), becomes(shown, false)),
  'component.exposeInstance': on(nested, ids => ({ id: ids.instance })),
  'component.makeSlot': on(holder, ids => ({ id: ids.inner, name: 'Slot' })),
  'component.removeSlot': on(slot, ids => ({ id: ids.inner })),
  'component.resetOverride': on(instance, ids => ({ id: ids.instance })),
  'component.restoreMain': on(orphan, ids => ({ id: ids.instance })),
  'component.returnToInstance': on(followed),
  'codeConnect.remove': on(connected, ids => ({ id: ids.main })),
  'instance.create': on(component, ids => ({ component: ids.main, x: 320, y: 120 })),
  'instance.resetSlot': on(slotted, ids => ({ id: ids.instance, slot: 'Slot' })),
  'instance.slotInsert': on(slotted, ids => ({ id: ids.instance, slot: 'Slot', component: ids.other })),
  'instance.setProperties': on(toggled, ids => ({ ids: [ids.instance], properties: { Shown: false } })),
  'instance.swapAt': on(async context => {
    const ids = await instance(context);
    return { ...ids, other: await made(context, 'component.create', { ids: [await frame(context, {})] }) };
  }, ids => ({ component: ids.other, x: 350, y: 140 })),
};

const kit = 'figcraft-ui-kit';
const entries = (library, pattern) => Object.entries(library).find(([key, value]) => pattern.test(key) && Array.isArray(value))?.[1] ?? [];
const nameOf = item => item?.id ?? item?.name;

// What the built-in UI kit publishes, by the names its library commands take.
const enabled = fresh(async context => {
  await call(context, 'library.add', { path: 'builtin:ui-kit' });
  const listed = await call(context, 'library.list', { assets: true });
  const published = listed.libraries.find(item => item.id === kit);
  const variables = entries(published, /^variables$/iu);
  const collection = entries(published, /collections/iu)[0];
  return {
    component: nameOf(entries(published, /components/iu)[0]),
    style: nameOf(entries(published, /styles/iu).find(item => item.type === 'paint')),
    color: nameOf(variables.find(item => /color/iu.test(item.type)) ?? variables[0]),
    collection: nameOf(collection),
    mode: nameOf(collection?.modes?.[0]) ?? collection?.modes?.[0],
  };
});

async function colorVariable(context) {
  const collection = await made(context, 'variable.createCollection', { name: 'Sample' });
  return made(context, 'variable.create', { collection, name: 'Accent', type: 'color', value: '#ff0000' });
}

export const libraries = {
  'library.add': on(fresh(async () => ({})), { path: 'builtin:ui-kit' }),
  'library.aliasVariable': on(async context => ({ ...await enabled(context), local: await colorVariable(context) }),
    ids => ({ library: kit, alias: ids.color, variable: ids.local })),
  'library.applyStyle': on(enabled, ids => ({ library: kit, style: ids.style, ids: [2] })),
  'library.bindVariable': on(enabled, ids => ({ library: kit, variable: ids.color, field: 'fill', ids: [2] })),
  'library.extendCollection': on(enabled, ids => ({ library: kit, collection: ids.collection })),
  'library.import': on(enabled, ids => ({ library: kit, component: ids.component })),
  'library.importVariable': on(enabled, ids => ({ library: kit, variable: ids.color })),
  'library.place': on(enabled, ids => ({ library: kit, component: ids.component, x: 200, y: 200 })),
  'library.setVariableMode': on(enabled, ids => ({ library: kit, collection: ids.collection, mode: ids.mode })),
  'library.swapAt': on(async context => {
    const ids = await enabled(context);
    await call(context, 'library.place', { library: kit, component: ids.component, x: 200, y: 200 });
    return ids;
  }, ids => ({ library: kit, component: ids.component, x: 200, y: 200 })),
};

const red = { type: 'solid', color: '#ff0000' };
const fillColor = { read: 'node.get', params: { id: 2, depth: 0 }, pick: layer => layer.fills?.[0]?.color };
const rect = fresh(async () => ({}));
const targets = [{ id: 2, fills: true, index: 0, range: null }];
const styled = fresh(async context => ({ style: await made(context, 'style.create', { type: 'paint', name: 'Brand/Blog/One' }) }));
const colored = fresh(async context => ({ variable: await colorVariable(context) }));

export const styles = {
  'fill.set': on(rect, { ids: [2], paint: red }, becomes(fillColor, '#FF0000')),
  'stroke.set': on(rect, { ids: [2], paint: red }),
  'effect.set': on(fresh(context => call(context, 'effect.add', { ids: [2] })), { ids: [2], index: 0, effect: { type: 'dropShadow', radius: 4 } }),
  'style.bind': on(async context => ({ ...await styled(context), variable: await colorVariable(context) }),
    ids => ({ style: ids.style, field: 'fills/0/color', variable: ids.variable })),
  'style.move': on(styled, ids => ({ styles: [ids.style], folder: 'Brand/News' })),
  'style.renameFolder': on(styled, { folder: 'Brand/Blog', name: 'Brand/News' }),
  'selection.setPaint': on(rect, { targets, paint: red }, becomes(fillColor, '#FF0000')),
  'selection.applyColorStyle': on(styled, ids => ({ targets, style: ids.style })),
  'selection.bindColorVariable': on(colored, ids => ({ targets, variable: ids.variable }), becomes(fillColor, '#FF0000')),
  'selection.createColorStyle': on(rect, { targets, name: 'Sample Color' }),
  'selection.createColorVariable': on(rect, { targets }),
  'selection.detachColor': on(async context => {
    await styled(context);
    await call(context, 'selection.applyColorStyle', { targets, style: 'Brand/Blog/One' });
  }, { targets }),
  'selection.selectColor': on(rect, { targets }),
};

const frames = fresh(async context => ({
  first: await frame(context, { name: 'First' }), second: await frame(context, { name: 'Second', x: 360 }),
}));
const click = { type: 'onClick' };
const navigate = ids => ({ id: ids.first, trigger: click, action: { type: 'navigate', dest: ids.second } });

async function linked(context) {
  const ids = await frames(context);
  await call(context, 'proto.interaction.add', navigate(ids));
  return ids;
}

async function conditional(context) {
  const ids = await frames(context);
  const blocks = [{ expression: '1 >= 0', actions: [{ type: 'back' }] }];
  await call(context, 'proto.interaction.add', { id: ids.first, trigger: click, action: { type: 'conditional', blocks } });
  return ids;
}

const at = extra => ids => ({ id: ids.first, index: 0, ...extra });
async function timed(context) {
  const ids = await linked(context);
  const collection = await made(context, 'variable.createCollection', { name: 'Timing' });
  const variable = await made(context, 'variable.create', { collection, name: 'Delay', type: 'number', value: 200 });
  return { ...ids, variable };
}

export const prototypes = {
  'proto.interaction.add': on(frames, navigate),
  'proto.interaction.set': on(linked, at({ trigger: { type: 'onPress' } })),
  'proto.interaction.remove': on(linked, at()),
  'proto.interaction.bind': on(timed, ids => ({ id: ids.first, index: 0, field: 'duration', variable: ids.variable })),
  'proto.action.add': on(linked, at({ action: { type: 'back' } })),
  'proto.action.set': on(linked, at({ path: [0], action: { type: 'back' } })),
  'proto.action.move': on(async context => {
    const ids = await linked(context);
    await call(context, 'proto.action.add', { id: ids.first, index: 0, action: { type: 'back' } });
    return ids;
  }, at({ path: [1], to: 0 })),
  'proto.action.remove': on(async context => {
    const ids = await linked(context);
    await call(context, 'proto.action.add', { id: ids.first, index: 0, action: { type: 'back' } });
    return ids;
  }, at({ path: [1] })),
  'proto.conditional.addBlock': on(conditional, at({ path: [0], expression: '2 > 1' })),
  'proto.conditional.removeBlock': on(async context => {
    const ids = await conditional(context);
    await call(context, 'proto.conditional.addBlock', { id: ids.first, index: 0, path: [0], expression: '2 > 1' });
    return ids;
  }, at({ path: [0], block: 1 })),
  'proto.conditional.setCondition': on(conditional, at({ path: [0], block: 0, expression: '3 > 2' })),
  'proto.flow.rename': on(async context => {
    const ids = await frames(context);
    await call(context, 'proto.flow.add', { start: ids.first });
    return ids;
  }, ids => ({ start: ids.first, name: 'Sample Flow' })),
};
