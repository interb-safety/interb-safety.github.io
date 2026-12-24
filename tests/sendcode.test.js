/** שליחת קוד אישי מהשרת: נמען אחד, והקוד הישן נשאר אם המייל נכשל. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, ok } = require('./helpers');

function setup() {
  const s = boot();
  s.user = ok(s.call('saveUser', { name: 'דנה <b>', phone: '0501111111', pin: '4821', role: 'member', active: true, email: 'dana@example.com' }, s.adminToken));
  s.login = (pin) => s.call('login', { phone: '0501111111', pin });
  s.send = (x = {}, token = s.adminToken) => s.call('sendCode', { id: s.user.id, email: s.user.email, ...x }, token);
  s.mails = s.gas.state.mails;
  return s;
}

test('a code goes to one recipient, works, and replaces the old one', () => {
  const s = setup();
  const old = ok(s.login('4821')).token;
  const r = ok(s.send({ email: 'New@Example.com' }));
  assert.equal(s.mails.length, 1);
  const m = s.mails[0];
  assert.equal(m.to, 'new@example.com');
  assert.equal(m.cc, undefined);
  assert.equal(m.bcc, undefined);
  assert.ok(!m.htmlBody.includes('<b>,'));
  const pin = m.body.match(/קוד אישי: (\d{4})/)[1];
  assert.ok(!JSON.stringify(r).includes(`"${pin}"`));
  assert.equal(r.email, 'new@example.com');
  assert.equal(r.role, 'member');
  assert.ok(r.codeSentAt);
  assert.equal(s.call('bootstrap', {}, old).code, 'AUTH');
  assert.equal(s.login('4821').ok, false);
  assert.equal(s.login(pin).ok, true);
});

test('when the mail fails the old code and session keep working', () => {
  const s = setup();
  const token = ok(s.login('4821')).token;
  s.gas.state.mailQuota = 0;
  assert.equal(s.send().ok, false);
  s.gas.state.mailQuota = 100;
  s.ctx.MailApp.sendEmail = () => { throw new Error('boom'); };
  assert.equal(s.send().ok, false);
  assert.equal(s.call('bootstrap', {}, token).ok, true);
  assert.equal(ok(s.login('4821')).user.codeSentAt, '');
});

test('only an admin may send, to one valid address, and never to himself or a disabled user', () => {
  const s = setup();
  const member = ok(s.login('4821')).token;
  assert.equal(s.send({}, member).code, 'FORBIDDEN');
  assert.equal(s.send({}, '').code, 'AUTH');
  for (const email of ['', 'x', 'a@example.com,b@example.com', 'a@example.com b@example.com']) assert.equal(s.send({ email }).code, 'BAD_REQUEST');
  const me = ok(s.call('listUsers', {}, s.adminToken)).find((u) => u.role === 'admin');
  assert.equal(s.send({ id: me.id }).code, 'BAD_REQUEST');
  ok(s.call('saveUser', { ...s.user, active: false }, s.adminToken));
  assert.equal(s.send().code, 'BAD_REQUEST');
  assert.equal(s.mails.length, 0);
});

test('approving mail sends nothing and starts no trigger; easy codes are never made', () => {
  const s = setup();
  s.ctx.approveMail();
  assert.equal(s.mails.length + s.gas.state.triggers.length, 0);
  for (let i = 0; i < 3000; i++) {
    const p = s.ctx.newPin_();
    assert.match(p, /^\d{4}$/);
    assert.ok(new Set(p).size > 2 && !'0123456789'.includes(p) && !'9876543210'.includes(p));
  }
});
