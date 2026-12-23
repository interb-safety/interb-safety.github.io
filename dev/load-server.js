/** טוען את קוד השרת (Logic.gs + Code.gs) לתוך vm עם ה-fakes, כמו ש-Apps Script היה מריץ אותו. */
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { createGas } = require('./gas-fakes');

const SERVER_DIR = path.join(__dirname, '..', 'server');

function loadServer(opts = {}) {
  const gas = createGas(opts);
  const ctx = vm.createContext({ ...gas.globals, console });
  for (const f of ['Logic.gs', 'Code.gs', 'Alerts.gs']) {
    vm.runInContext(fs.readFileSync(path.join(SERVER_DIR, f), 'utf8'), ctx, { filename: f });
  }
  function call(action, payload, token) {
    const out = ctx.doPost({ postData: { contents: JSON.stringify({ action, payload: payload || {}, token }) } });
    return JSON.parse(out.getContent());
  }
  return { ctx, gas, call };
}

module.exports = { loadServer };
