process.on('message', request => {
  if (request.type === 'run') process.send?.({ type: 'failed', id: request.turn.id, message: 'Legacy worker failed.' });
});
