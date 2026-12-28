// Diagnostics are redacted against every value in this process's environment, so a machine setting that happens to be
// a word in a test's CLI output would change the result. A test file that imports this starts with only its temp paths.
// Node runs each test file in its own process.
for (const name of Object.keys(process.env)) {
  if (!['TMPDIR', 'TEMP', 'TMP', 'SystemRoot'].includes(name)) delete process.env[name];
}
