// What tests outside the server may use: feature tests run their migrations on the database the server runs.
export { openDatabase } from './adapters/sql/database.js';
