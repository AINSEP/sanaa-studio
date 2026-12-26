export function wrongType(command, params) {
  return {
    good: session => session.command(command, params),
    bad: session => session.command(command, 'not an object'),
  };
}

export function outsideFile({ command, args, setup, pathKey = 'path', tool }, path) {
  const input = (session, params) => tool ? { name: command, arguments: params } : session.command(command, params);
  return {
    setup, path,
    good: (session, context) => input(session, args(context)),
    bad: (session, context) => input(session, { ...args(context), [pathKey]: path }),
  };
}
