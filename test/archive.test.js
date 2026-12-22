'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Archive = require('../src/archive.js');

function post(id, text, fields = {}) {
  return { id, type: 'message', from: '小周', from_id: 'user1', date: '2026-03-10T12:00:00', text, ...fields };
}

function results(chat, changes = {}, saved = []) {
  const filters = { view: 'all', query: '', senders: new Set(), ...changes };
  return Archive.search(chat.messages, filters, new Set(saved)).map(item => item.id);
}

test('single, joined and left chats keep separate message IDs', () => {
  const a = { messages: [post(1, 'first')] };
  const b = { messages: [post(1, 'second')] };
  assert.deepEqual(Archive.chatsIn(a), [a]);
  const full = { chats: { list: [a, { messages: [] }] }, left_chats: { list: [b] } };
  assert.deepEqual(Archive.chatsIn(full), [a, b]);
  assert.throws(() => Archive.chatsIn({ contacts: {} }), /没有找到消息/);
});

test('rich text and entities are joined once and links stay as their visible text', () => {
  const chat = Archive.parseChat({ messages: [
    post(3, ['请看', { type: 'text_link', text: '这里', href: 'https://example.invalid' }]),
    post(4, '', { text_entities: [{ type: 'bold', text: '有更新' }] }),
    post(5, '只有一份', { text_entities: [{ text: '只有一份' }] })
  ] });
  assert.deepEqual(chat.messages.map(m => m.text), ['请看这里', '有更新', '只有一份']);
});

test('pin actions may precede their targets and do not become extra posts', () => {
  const chat = Archive.parseChat({ messages: [
    { type: 'service', action: 'pin_message', message_id: '11' }, post(11, '本周安排'),
    { type: 'service', action: 'pin_message', reply_to_message_id: 12 }, post(12, '几点截止？'),
    post(13, '报名截止了吗？'), post(14, '活动取消'), post(15, '临时通知')
  ] });
  assert.equal(chat.messages.length, 5);
  assert.deepEqual(results(chat, { view: 'pins' }), ['12', '11']);
  assert.deepEqual(results(chat, { view: 'clues' }), ['15', '14', '12', '11']);
});

test('most recent edit wins without moving the original post in the timeline', () => {
  const messages = [
    post(1, '时间调整为下午', { edited: '2026-03-12T13:00:00' }),
    post(2, '收到', { reply_to_message_id: 1, date: '2026-03-11T09:00:00' }),
    post(1, '上午'), post(1, '调整为中午', { edited: '2026-03-12T10:00:00' })
  ];
  for (const sequence of [messages, messages.slice().reverse()]) {
    const chat = Archive.parseChat({ messages: sequence });
    assert.deepEqual(results(chat), ['2', '1']);
    assert.equal(chat.byId.get(chat.messages[1].reply).text, '时间调整为下午');
    assert.equal(chat.messages[0].index, 0);
  }
});

test('invalid timestamps, empty media and service events are skipped', () => {
  const chat = Archive.parseChat({ messages: [
    null, {}, post(1, '', { photo: 'picture.jpg' }), post(2, 'bad', { date: 'invalid' }),
    post(3, '系统消息', { type: 'service' }), post(4, '说明', { date_unixtime: '0' })
  ] });
  assert.deepEqual(results(chat), ['4']);
  assert.equal(chat.messages[0].sent.getTime(), 0);
});

test('preserve indentation in source messages without guessing a missing sender', () => {
  const text = '    print(42)\n';
  const chat = Archive.parseChat({ name: '项目组', messages: [
    post(1, text, { from: null }), post(2, '  ')
  ] });
  assert.equal(chat.messages.length, 1);
  assert.equal(chat.messages[0].name, '未知发言人');
  assert.equal(chat.messages[0].text, text);
});

test('query, sender ID and inclusive local dates compose across duplicate display names', () => {
  const chat = Archive.parseChat({ messages: [
    post(2, '发布 JS [beta]', { date: '2026-03-10T23:59:59' }),
    post(4, '发布 js [Beta]', { date: '2026-03-11T00:00:00' }),
    post(3, '发布 JS [beta]', { from_id: 'user2' }), post(1, 'js')
  ] });
  const filters = { start: '2026-03-10', end: '2026-03-10', query: '[Beta] js', senders: new Set(['user1']) };
  assert.deepEqual(results(chat, filters), ['2']);
  assert.deepEqual(results(chat, { view: 'saved', oldestFirst: true }, ['4', '2']), ['2', '4']);
  assert.equal(chat.people.size, 2);
});

test('only chosen messages enter Markdown and pasted HTML remains text', () => {
  const chat = Archive.parseChat({ name: '周末计划', messages: [
    post(1, '这条不应进入摘录'), post(2, '<img src=x>\n[链接](x)', { reply_to_message_id: 1 }),
    post(3, '第三条')
  ] });
  const output = Archive.markdown(chat, new Set(['3', '2']));
  assert.match(output, /回复 #1/);
  assert.match(output, /&lt;img src=x&gt;\n> /);
  assert.doesNotMatch(output, /不应进入|<img|\[链接\]\(x\)/);
  assert.ok(output.indexOf('#2') < output.indexOf('#3'));
});
