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

test('开放与暂停按消息时间排序，保留重开通知与原始回复', () => {
  const chat = Archive.parseChat({ messages: [
    post(1, '暂时关闭申请'), post(2, '报名暂停'),
    post(3, '开启申请', { reply_to_message_id: 1 }),
    post(4, '申请开放'), post(5, '需要名额的可以通过机器人申请了'),
    post(6, '可以申请了'), post(7, '本期已恢复报名')
  ] });
  assert.deepEqual(results(chat, { view: 'clues' }), ['7', '6', '5', '4', '3', '2', '1']);
  assert.deepEqual(chat.messages.map(m => m.label), [
    '暂停', '暂停', '开放', '开放', '开放', '开放', '开放'
  ]);
  assert.equal(chat.byId.get('3').reply, '1');
});

test('未开放、日常时段和临时变更分开标注', () => {
  const chat = Archive.parseChat({ messages: [
    post(1, '暂时没开放申请通道'), post(2, '报名尚未开放'),
    post(3, '每日 0 点到 10 点为暂停受理时段，请稍后重新申请。'),
    post(4, '活动取消'), post(5, '今日停止发放名额')
  ] });
  assert.deepEqual(chat.messages.map(m => m.label), ['暂停', '暂停', '时段', '变更', '暂停']);
});

test('提问与关机等日常对话留在全文检索中，显式置顶仍优先展示', () => {
  const chat = Archive.parseChat({ messages: [
    post(1, '我把电脑关闭了'), post(2, '活动取消了吗'),
    post(3, '请问什么时候开放申请'), post(4, '申请开放了吗？'),
    post(5, '关闭浏览器再试一次'), post(6, '活动取消了吗？'),
    { type: 'service', action: 'pin_message', message_id: 6 }
  ] });
  assert.deepEqual(results(chat, { view: 'clues' }), ['6']);
  assert.deepEqual(results(chat, { query: '关闭' }), ['5', '1']);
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

test('重复导入与乱序更新保留最新编辑、历史置顶和回复关系', () => {
  const identity = { type: 'public_supergroup', id: 21, name: '城市共创' };
  const old = { ...identity, messages: [
    post(1, '暂时关闭报名'), post(2, '周日开场'),
    { type: 'service', action: 'pin_message', message_id: 1 }
  ] };
  const update = { ...identity, id: '21', name: '城市共创组', messages: [
    post(2, '周六开场', { edited: '2026-03-11T09:00:00' }),
    post(3, '恢复报名', { reply_to_message_id: 1 }),
    post(3, '恢复报名', { reply_to_message_id: 1 }),
    { type: 'service', action: 'pin_message', message_id: 1 }
  ] };
  const first = Archive.mergeChat(old, update);
  assert.equal(first.added, 1);
  assert.equal(first.updated, 1);
  const again = Archive.mergeChat(first.source, update);
  assert.equal(again.added, 0);
  assert.equal(again.updated, 0);
  assert.equal(again.source.messages.length, 4);
  const chat = Archive.parseChat(Archive.mergeChat(again.source, old).source);
  assert.equal(chat.byId.get('2').text, '周六开场');
  assert.equal(chat.byId.get('3').reply, '1');
  assert.deepEqual(results(chat, { view: 'pins' }), ['1']);
  assert.equal(old.messages[1].text, '周日开场');
});

test('同名异群、跨类型或缺失聊天编号时拒绝合并', () => {
  const base = { type: 'private_group', id: 42, name: '同名', messages: [post(1, 'A')] };
  for (const change of [{ id: 43 }, { id: null }, { id: '' }, { type: 'personal_chat' }]) {
    assert.throws(() => Archive.mergeChat(base, { ...base, ...change }), /会话/);
  }
  assert.ok(!Archive.sameChat({ name: 'A' }, { name: 'A' }));
});

test('置顶事件与原消息分两次到达仍能关联', () => {
  const base = { type: 'private_group', id: 9, messages: [post(1, '集合')] };
  const pin = { type: 'service', action: 'pin_message', message_id: 7 };
  const first = Archive.mergeChat(base, { ...base, messages: [pin] });
  const last = Archive.mergeChat(first.source, { ...base, messages: [post(7, '地点')] });
  assert.deepEqual(results(Archive.parseChat(last.source), { view: 'pins' }), ['7']);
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
