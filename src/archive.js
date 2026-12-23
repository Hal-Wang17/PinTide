'use strict';

// Read Telegram Desktop exports without depending on a server or a build step.
const Archive = (() => {
  const two = n => String(n).padStart(2, '0');
  const dayKey = date => [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-');
  const clock = date => two(date.getHours()) + ':' + two(date.getMinutes());

  function asText(value) {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map(asText).join('');
    return typeof value?.text === 'string' ? value.text : '';
  }

  function readDate(seconds, localTime) {
    if (seconds != null && String(seconds).trim() !== '') {
      const date = new Date(Number(seconds) * 1000);
      if (Number.isFinite(date.getTime())) return date;
    }
    if (typeof localTime !== 'string') return null;
    const date = new Date(localTime);
    return Number.isFinite(date.getTime()) ? date : null;
  }

  function chatsIn(data) {
    const candidates = Array.isArray(data?.messages)
      ? [data]
      : [data?.chats?.list, data?.left_chats?.list].filter(Array.isArray).flat();
    const chats = candidates.filter(chat => Array.isArray(chat?.messages) && chat.messages.length);
    if (!chats.length) throw new Error('没有找到消息。请导入 Telegram Desktop 导出的 JSON 文件。');
    return chats;
  }

  // These labels pick out leads for a reader. They do not infer moderator roles or current status.
  const patterns = [
    ['时段', /(?:开放|暂停|受理|发放|发码).{0,6}时段|(?:每日|每天).{0,18}(?:开放|暂停|关闭)/],
    ['暂停', /(?:尚未|未|没|暂不|不再)(?:重新)?(?:开放|开启|恢复)|(?:暂停|关闭|停止).{0,6}(?:受理|发放|发码|申请|报名|注册|预约|审核)/],
    ['暂停', /(?:申请|报名|注册|预约|审核|发放|通道)(?:现已|已|暂时)?(?:暂停|关闭|停止|结束)/],
    ['开放', /(?:开放|开启|恢复|开始).{0,6}(?:报名|申请|预约|注册|受理)|(?:报名|申请|预约|注册|通道)(?:现已|已|重新)?(?:开放|开启|恢复)/],
    ['开放', /可以(?:通过.{1,8})?(?:报名|申请|预约|注册)了|registration opens|reopened/i],
    ['变更', /改为|改到|变更|延期|推迟|延后|提前至|取消|暂停|停用|关闭$|停止|恢复|调整为|更正|reschedul|postponed|cancelled|suspended/i],
    ['活动', /报名[截开]|招募|截止|限时报名|征集|registration closes|deadline/i],
    ['发布', /正式发布|上线了|更新日志|新版本|版本发布|已发布|changelog|release notes|now available/i],
    ['通知', /公告|通知|重要提醒|维护时间|请注意|温馨提示|announcement|scheduled maintenance/i]
  ];

  function classify(text) {
    const line = text.trim();
    if (/[?？]$|[吗么呢][。！!…]*$|^(请问|有人知道|什么时候|何时|是否)/.test(line)) return '';
    return patterns.find(([, rule]) => rule.test(line))?.[0] || '';
  }

  function sameChat(a, b) {
    const valid = id => (typeof id === 'string' || Number.isSafeInteger(id)) && /^-?[1-9][0-9]*$/.test(id);
    return typeof a.type === 'string' && a.type.length > 0 && a.type === b.type
      && valid(a.id) && valid(b.id) && String(a.id) === String(b.id);
  }

  // Keep the original export records so subsequent imports use the same edit timestamps.
  function indexChat(chat, byId, pins) {
    for (const raw of chat.messages) {
      if (!raw || typeof raw !== 'object') continue;
      if (raw.action === 'pin_message') {
        const target = raw.message_id ?? raw.reply_to_message_id;
        if (target != null) pins.set(String(target), raw);
        continue;
      }
      if (raw.type === 'service' || raw.id == null) continue;
      const text = asText(raw.text) || asText(raw.text_entities);
      const sent = readDate(raw.date_unixtime, raw.date);
      if (!text.trim() || !sent) continue;
      const id = String(raw.id);
      const edited = readDate(raw.edited_unixtime, raw.edited);
      const previous = byId.get(id);
      if (previous && (previous.edited ?? previous.sent) >= (edited ?? sent)) continue;
      byId.set(id, { raw, text, sent, edited });
    }
  }

  function mergeChat(base, incoming) {
    if (!sameChat(base, incoming)) throw new Error('合并需要相同的会话类型和编号。');
    const records = new Map();
    const pins = new Map();
    indexChat(base, records, pins);
    const previous = new Map(records);
    indexChat(incoming, records, pins);

    const messages = [];
    let updated = 0;
    for (const [id, record] of records) {
      if (previous.has(id) && previous.get(id) !== record) updated++;
      messages.push(record.raw);
    }
    for (const pin of pins.values()) messages.push(pin);
    const source = { ...base, name: asText(incoming.name) || base.name, messages };
    return { source, added: records.size - previous.size, updated };
  }

  function parseChat(chat) {
    const byId = new Map();
    const pins = new Map();
    indexChat(chat, byId, pins);
    for (const [id, { raw, text, sent, edited }] of byId) {
      const name = asText(raw.from) || asText(raw.author) || '未知发言人';
      byId.set(id, {
        id, text, name, sent, edited,
        sender: raw.from_id == null ? 'name:' + name : String(raw.from_id),
        day: dayKey(sent),
        reply: raw.reply_to_message_id == null ? null : String(raw.reply_to_message_id),
        search: text.toLowerCase(),
        label: classify(text)
      });
    }
    const messages = [...byId.values()].sort((a, b) => a.sent - b.sent || Number(a.id) - Number(b.id));
    const people = new Map();
    messages.forEach((message, index) => {
      message.index = index;
      message.pinned = pins.has(message.id);
      if (!people.has(message.sender)) {
        people.set(message.sender, { id: message.sender, name: message.name, count: 0, color: people.size % 7 });
      }
      const person = people.get(message.sender);
      person.name = message.name;
      person.count++;
    });
    return { name: asText(chat.name) || '未命名会话', messages, byId, people };
  }

  function inView(message, view, saved) {
    if (view === 'clues') return Boolean(message.label || message.pinned);
    if (view === 'pins') return message.pinned;
    if (view === 'saved') return saved.has(message.id);
    return true;
  }

  function search(messages, filters, saved) {
    const words = filters.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const found = messages.filter(message => {
      if (!inView(message, filters.view, saved)) return false;
      if (filters.senders.size && !filters.senders.has(message.sender)) return false;
      if (filters.start && message.day < filters.start) return false;
      if (filters.end && message.day > filters.end) return false;
      return words.every(word => message.search.includes(word));
    });
    return filters.oldestFirst ? found : found.reverse();
  }

  function escapeMarkdown(value) {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/([\\`*_{}\[\]()#+.!|~\-])/g, '\\$1');
  }

  function markdown(chat, saved) {
    const lines = ['# ' + escapeMarkdown(chat.name.replace(/\s+/g, ' ')) + ' · 消息摘录', ''];
    for (const msg of chat.messages) {
      if (!saved.has(msg.id)) continue;
      const name = escapeMarkdown(msg.name.replace(/\s+/g, ' '));
      lines.push('## ' + msg.day + ' ' + clock(msg.sent) + ' · ' + name, '');
      const meta = ['消息 #' + escapeMarkdown(msg.id)];
      if (msg.pinned) meta.push('有置顶记录');
      if (msg.reply) meta.push('回复 #' + escapeMarkdown(msg.reply));
      if (msg.edited) meta.push('编辑于 ' + dayKey(msg.edited) + ' ' + clock(msg.edited));
      lines.push(meta.join(' · '), '');
      for (const line of msg.text.split(/\r\n?|\n/)) lines.push('> ' + escapeMarkdown(line));
      lines.push('');
    }
    return lines.join('\n');
  }

  return { chatsIn, parseChat, sameChat, mergeChat, search, inView, markdown, dayKey, clock };
})();

if (typeof module !== 'undefined') module.exports = Archive;
