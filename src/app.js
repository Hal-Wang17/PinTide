'use strict';

(() => {
  const $ = id => document.getElementById(id);
  const pageSize = 60;
  const modal = $('modal');
  const narrow = matchMedia('(max-width: 1030px)');
  const viewButtons = [...document.querySelectorAll('[data-view]')];
  const titles = { clues: '公告线索', all: '全部消息', pins: '置顶记录', saved: '我的摘录' };
  const tagColors = {
    '变更': 'orange', '发布': 'blue', '活动': 'purple', '通知': 'mint',
    '开放': 'mint', '暂停': 'orange', '时段': 'blue'
  };
  const weekdays = new Intl.DateTimeFormat('zh-CN', { weekday: 'short' });
  let chats = [exampleChat];
  let current;
  let chat;
  let saved;
  let filters;
  let matches = [];
  let selected;
  let rendered = 0;
  let toastTimer;
  let loading = false;
  let readingLibrary = false;
  const collections = new Map();

  function el(tag, className = '', text = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  function button(label, className, action, icon) {
    const node = el('button', className, label);
    if (icon) node.prepend(makeIcon(icon));
    node.onclick = action;
    return node;
  }

  function iconButton(label, icon, action) {
    const node = button('', 'icon-only', action, icon);
    node.setAttribute('aria-label', label);
    node.title = label;
    return node;
  }

  function toast(message) {
    clearTimeout(toastTimer);
    $('notice').textContent = message;
    $('notice').hidden = false;
    toastTimer = setTimeout(() => { $('notice').hidden = true; }, 3300);
  }

  function dialog(title, content, actions = []) {
    $('modal-title').textContent = title;
    $('modal-body').replaceChildren(...content);
    $('modal-actions').replaceChildren(...actions);
    if (!modal.open) modal.showModal();
    $('modal-body').scrollTop = 0;
  }

  function menu(show) {
    $('sidebar').classList.toggle('open', show);
    $('shade').hidden = !show;
    if (show) $('close-menu').focus();
  }

  function showHelp() {
    dialog('使用说明', [
      el('h3', '', '导入聊天记录'),
      el('p', '', '在 Telegram Desktop 打开目标群，点击右上角菜单，选择「导出聊天记录」，格式选 JSON。导出后将 result.json 拖入这里。完整账号导出也可按会话查看。'),
      el('h3', '', '合并同一会话的新记录'),
      el('p', '', '导入的文件中有类型和编号相同的会话时，选择「合并更新」保留原记录和摘录。同一条消息采用较新的编辑版本，置顶事件按目标编号合并。'),
      el('h3', '', '公告线索从哪里来？'),
      el('p', '', 'PinTide 根据置顶事件与关键词标出开放、暂停、固定时段等线索，跳过部分常见问句。标签描述单条消息，置顶记录只表示消息曾被置顶。请结合发言人、编辑时间和上下文核对。'),
      el('h3', '', '筛选与摘录'),
      el('p', '', '按 / 搜索，多个关键词用空格分开。点击发言人可多选，时间按本机时区显示。书签按钮可收集原文，导出时可选择摘录或当前结果。'),
      el('h3', '', '下次继续阅读'),
      el('p', '', '在侧栏选择「本机快照 → 保存当前会话」。下次用同一浏览器打开页面，即可从快照恢复本次保存的记录和摘录。后续修改需要再次保存。清理浏览器站点数据会删除快照。')
    ], [button('知道了', 'button primary', () => modal.close())]);
  }

  function avatar(person, name = person.name) {
    const node = el('span', 'avatar color-' + person.color, Array.from(name.trim())[0] || '·');
    node.setAttribute('aria-hidden', 'true');
    return node;
  }

  function personButton(person, checked, onClick) {
    const item = button('', 'person', onClick);
    item.setAttribute('aria-pressed', checked);
    item.append(avatar(person), el('span', 'truncate', person.name));
    if (checked) item.append(makeIcon('check'));
    else item.append(el('small', '', person.count));
    item.title = person.name + ' · ' + person.id;
    return item;
  }

  function showPeople() {
    const field = el('input', 'field');
    field.type = 'search';
    field.placeholder = '搜索昵称或发言人 ID';
    const list = el('div', 'chooser');
    const chosen = new Set(filters.senders);
    const apply = button('应用筛选', 'button primary', () => {
      filters.senders = chosen;
      modal.close();
      menu(false);
      refresh();
    });
    function draw() {
      const q = field.value.trim().toLowerCase();
      list.replaceChildren();
      let count = 0;
      for (const p of chat.people.values()) {
        if (q && !(p.name + ' ' + p.id).toLowerCase().includes(q)) continue;
        if (++count > 120) {
          list.append(el('p', '', '只展示前 120 人，可输入更完整的昵称或 ID。'));
          break;
        }
        const row = personButton(p, chosen.has(p.id), () => {
          if (chosen.has(p.id)) chosen.delete(p.id);
          else chosen.add(p.id);
          draw();
        });
        row.querySelector('.truncate').append(el('small', 'person-id', p.id));
        list.append(row);
      }
      if (!count) list.append(el('p', '', '未找到发言人'));
      apply.textContent = chosen.size ? '应用筛选 (' + chosen.size + ')' : '显示所有人';
    }
    field.oninput = draw;
    draw();
    dialog('选择发言人', [field, list], [
      button('清空', 'button', () => { chosen.clear(); draw(); }), apply
    ]);
    field.focus();
  }

  function renderPeople() {
    const rows = [];
    for (const p of chat.people.values()) {
      rows.push(personButton(p, filters.senders.has(p.id), () => {
        if (filters.senders.has(p.id)) filters.senders.delete(p.id);
        else filters.senders.add(p.id);
        refresh();
      }));
      if (rows.length === 6) break;
    }
    $('people').replaceChildren(...rows);
    $('more-people').hidden = chat.people.size <= 6;
    $('more-people').textContent = '查看全部 ' + chat.people.size + ' 人';
  }

  function showDates() {
    const range = el('div', 'date-range');
    function dateField(label, value) {
      const wrap = el('label', '', label);
      const field = el('input', 'field');
      field.type = 'date';
      field.value = value;
      field.min = chat.messages[0].day;
      field.max = chat.messages.at(-1).day;
      wrap.append(field);
      range.append(wrap);
      return field;
    }
    const start = dateField('开始日期', filters.start);
    const end = dateField('结束日期', filters.end);
    dialog('按日期筛选', [range, el('p', '', '记录范围  ' + start.min + ' 至 ' + end.max)], [
      button('清除日期', 'button', () => { start.value = end.value = ''; apply(); }),
      button('应用', 'button primary', apply)
    ]);
    function apply() {
      if (!start.reportValidity()) return;
      end.setCustomValidity(start.value && end.value && start.value > end.value ? '结束日期不能早于开始日期' : '');
      if (!end.reportValidity()) return;
      filters.start = start.value;
      filters.end = end.value;
      modal.close();
      refresh();
    }
  }

  function renderFilters() {
    $('view-title').textContent = titles[filters.view];
    $('clue-help').hidden = filters.view !== 'clues';
    for (const node of viewButtons) node.setAttribute('aria-pressed', node.dataset.view === filters.view);
    $('dates').classList.toggle('active', Boolean(filters.start || filters.end));
    $('order').querySelector('span').textContent = filters.oldestFirst ? '最早在前' : '最新在前';
    $('order').classList.toggle('flipped', filters.oldestFirst);
    $('counter').textContent = '共 ' + matches.length.toLocaleString() + ' 条' + (filters.view === 'clues' ? '线索' : '消息');
    $('chips').replaceChildren();
    if (filters.senders.size) {
      const names = Array.from(filters.senders, id => chat.people.get(id).name);
      const label = names.length > 3 ? names.slice(0, 2).join('、') + ' 等 ' + names.length + ' 人' : names.join('、');
      $('chips').append(button(label, 'chip', () => { filters.senders.clear(); refresh(); }, 'close'));
    }
    if (filters.start || filters.end) {
      const label = (filters.start || '最早') + ' 至 ' + (filters.end || '最新');
      $('chips').append(button(label, 'chip', () => { filters.start = filters.end = ''; refresh(); }, 'close'));
    }
    $('chips').hidden = !$('chips').childElementCount;
    renderPeople();
  }

  function markText(parent, text) {
    const terms = filters.query.trim().split(/\s+/).filter(Boolean);
    if (!terms.length) { parent.textContent = text; return; }
    // Quote every metacharacter. Search strings are always literal substrings.
    const escaped = terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const pattern = new RegExp('(' + escaped.join('|') + ')', 'gi');
    text.split(pattern).forEach((part, index) => parent.append(index % 2 ? el('mark', '', part) : part));
  }

  function toggleSave(msg) {
    if (saved.has(msg.id)) saved.delete(msg.id);
    else saved.add(msg.id);
    $('views').querySelector('[data-view="saved"] span').textContent = saved.size;
    if (filters.view === 'saved') return refresh();
    const row = $('row-' + msg.index);
    if (row) row.lastElementChild.replaceWith(bookmark(msg));
    if (selected === msg) $('save-detail').replaceWith(saveDetail(msg));
  }

  function bookmark(msg) {
    const icon = iconButton(saved.has(msg.id) ? '移出摘录' : '加入摘录', 'save', () => toggleSave(msg));
    icon.setAttribute('aria-pressed', saved.has(msg.id));
    return icon;
  }

  function saveDetail(msg) {
    const active = saved.has(msg.id);
    const node = button(active ? '已摘录' : '加入摘录', 'button', () => toggleSave(msg), active ? 'check' : 'save');
    node.id = 'save-detail';
    node.setAttribute('aria-pressed', active);
    return node;
  }

  function messageRow(msg) {
    const row = el('article', 'message');
    row.id = 'row-' + msg.index;
    const open = button('', 'open-message', () => select(msg, true));
    open.setAttribute('aria-current', msg === selected);
    const meta = el('span', 'row-meta');
    meta.append(el('strong', 'truncate', msg.name));
    if (msg.label) meta.append(el('span', 'tag ' + tagColors[msg.label], msg.label));
    if (msg.pinned) {
      const pin = el('span', 'pinned');
      pin.title = '有置顶记录';
      pin.setAttribute('aria-label', '有置顶记录');
      pin.append(makeIcon('pin'));
      meta.append(pin);
    }
    meta.append(el('time', '', Archive.clock(msg.sent)));
    const body = el('span', 'excerpt');
    markText(body, msg.text.slice(0, 380));
    open.append(avatar(chat.people.get(msg.sender), msg.name), meta, body);
    row.append(open, bookmark(msg));
    return row;
  }

  function addPage() {
    const fragment = document.createDocumentFragment();
    const end = Math.min(rendered + pageSize, matches.length);
    for (; rendered < end; rendered++) {
      const msg = matches[rendered];
      if (matches[rendered - 1]?.day !== msg.day) {
        const date = msg.sent.getFullYear() + ' 年 ' + (msg.sent.getMonth() + 1) + ' 月 ' + msg.sent.getDate() + ' 日';
        fragment.append(el('h3', 'day', date + '  ·  ' + weekdays.format(msg.sent)));
      }
      fragment.append(messageRow(msg));
    }
    $('list').append(fragment);
    $('load-more').hidden = rendered === matches.length;
  }

  function refresh() {
    matches = Archive.search(chat.messages, filters, saved);
    selected = matches[0];
    rendered = 0;
    renderFilters();
    $('list').replaceChildren();
    $('stream').scrollTop = 0;
    $('detail').classList.remove('open');
    if (!matches.length) {
      const empty = el('div', 'empty');
      const noSaved = filters.view === 'saved' && !saved.size;
      empty.append(makeIcon(noSaved ? 'save' : 'search'), el('h3', '', noSaved ? '还没有摘录' : '未找到匹配消息'));
      empty.append(button('查看全部消息', 'button', () => {
        filters.view = 'all';
        filters.senders.clear();
        filters.start = filters.end = filters.query = $('query').value = '';
        refresh();
      }));
      $('list').append(empty);
    }
    addPage();
    renderDetail();
  }

  function select(msg, reveal) {
    if (selected) $('row-' + selected.index)?.firstElementChild.setAttribute('aria-current', 'false');
    selected = msg;
    const row = $('row-' + msg.index);
    row?.firstElementChild.setAttribute('aria-current', 'true');
    if (!reveal) row?.scrollIntoView({ block: 'nearest' });
    renderDetail();
    if (narrow.matches) {
      $('detail').classList.add('open');
      $('detail').querySelector('button').focus();
    }
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast('已复制原文');
    } catch {
      const area = el('textarea', 'field');
      area.readOnly = true;
      area.value = text;
      dialog('手动复制原文', [area]);
      area.select();
    }
  }

  function contextEntry(msg) {
    const active = msg === selected;
    const entry = active ? el('div', 'context-row current') : button('', 'context-row', () => select(msg, false));
    const stamp = msg.day === selected.day ? '' : msg.day.slice(5) + ' ';
    const head = el('span', 'context-meta');
    head.append(el('strong', 'truncate', msg.name), el('time', '', stamp + Archive.clock(msg.sent)));
    entry.append(head, el('span', 'context-copy', active ? '当前消息' : msg.text.slice(0, 200)));
    return entry;
  }

  function renderDetail() {
    const pane = $('detail');
    pane.replaceChildren();
    pane.scrollTop = 0;
    const msg = selected;
    if (!msg) {
      pane.append(el('div', 'empty', '选择一条消息查看详情'));
      return;
    }
    const head = el('div', 'detail-head');
    head.append(el('h2', '', '消息详情'), el('span', 'identifier', '#' + msg.id),
      iconButton('返回消息列表', 'close', () => pane.classList.remove('open')));
    const author = el('div', 'author');
    const label = el('div');
    label.append(el('strong', '', msg.name), el('time', '', msg.day + '  ' + Archive.clock(msg.sent)));
    author.append(avatar(chat.people.get(msg.sender), msg.name), label);
    pane.append(head, author);
    if (msg.reply) {
      const parent = chat.byId.get(msg.reply);
      if (parent) {
        const reply = button('', 'reply', () => select(parent, false));
        const name = el('strong', 'truncate', '回复 ' + parent.name);
        name.prepend(makeIcon('reply'));
        reply.append(name, el('span', 'excerpt', parent.text.slice(0, 250)));
        pane.append(reply);
      } else {
        pane.append(el('p', 'muted', '回复的消息 #' + msg.reply + ' 不在导入记录中'));
      }
    }
    const body = el('p', 'full-text');
    markText(body, msg.text);
    pane.append(body);
    if (msg.edited) {
      pane.append(el('p', 'muted', '编辑于 ' + Archive.dayKey(msg.edited) + ' ' + Archive.clock(msg.edited)));
    }
    const actions = el('div', 'detail-actions');
    actions.append(saveDetail(msg), button('复制原文', 'button', () => copyText(msg.text), 'copy'));
    pane.append(actions);
    if (chat.messages.length > 1) {
      const context = el('div', 'context');
      const title = el('h3', '', '前后消息');
      title.prepend(makeIcon('timeline'));
      context.append(title);
      const nearby = chat.messages.slice(Math.max(0, msg.index - 2), msg.index + 3);
      for (const item of nearby) context.append(contextEntry(item));
      pane.append(context);
    }
  }

  function openChat(source, allChats, bookmarks) {
    const parsed = Archive.parseChat(source);
    if (!parsed.messages.length) {
      const message = '此会话中没有可显示的文字消息，请选择其他会话。';
      if (modal.open) $('import-error').textContent = message;
      else toast(message);
      return;
    }
    if (allChats !== chats) collections.clear();
    chats = allChats;
    current = source;
    chat = parsed;
    if (!collections.has(source)) collections.set(source, new Set(bookmarks));
    saved = collections.get(source);
    const counts = { clues: 0, pins: 0, all: chat.messages.length, saved: saved.size };
    for (const msg of chat.messages) {
      if (Archive.inView(msg, 'clues', saved)) counts.clues++;
      if (msg.pinned) counts.pins++;
    }
    for (const node of viewButtons) node.querySelector('span').textContent = counts[node.dataset.view].toLocaleString();
    $('chat-name').textContent = chat.name;
    $('chat-size').textContent = counts.all.toLocaleString() + ' 条消息';
    $('demo-tag').hidden = source !== exampleChat;
    $('query').value = '';
    filters = { view: counts.clues ? 'clues' : 'all', senders: new Set(), query: '', start: '', end: '', oldestFirst: false };
    modal.close();
    menu(false);
    refresh();
  }

  function chooseChat(available) {
    const picker = el('div', 'chooser');
    const error = el('p', 'error');
    error.id = 'import-error';
    const field = el('input', 'field');
    field.type = 'search';
    field.placeholder = '搜索会话名称';
    function draw() {
      const q = field.value.trim().toLowerCase();
      picker.replaceChildren();
      error.textContent = '';
      let count = 0;
      for (const source of available) {
        const name = typeof source.name === 'string' ? source.name : '未命名会话';
        if (!name.toLowerCase().includes(q)) continue;
        if (++count > 100) {
          picker.append(el('p', '', '只展示前 100 个结果，请输入更完整的会话名称。'));
          break;
        }
        const item = button('', 'chat-choice', () => openChat(source, available), 'chat');
        item.append(el('span', 'truncate', name), el('small', '', source.messages.length + ' 条记录'));
        if (source === current) item.append(makeIcon('check'));
        picker.append(item);
      }
      if (!count) picker.append(el('p', '', '未找到会话'));
    }
    field.oninput = draw;
    draw();
    const actions = [];
    if (available === chats) {
      if (current !== exampleChat) actions.push(button('切回示例', 'button', () => {
        modal.close();
        replaceArchive([exampleChat]);
      }));
      actions.push(button('导入 JSON', 'button primary', () => { modal.close(); $('file').click(); }, 'upload'));
    }
    dialog('选择会话', [field, error, picker], actions);
    field.focus();
  }

  function offerImport(available) {
    const candidates = available.filter(source => Archive.sameChat(current, source));
    if (candidates.length !== 1) return replaceArchive(available);
    const incoming = candidates[0];
    dialog('发现同一会话的新记录', [
      el('h3', '', chat.name),
      el('p', '', '合并会保留当前会话的摘录和历史消息，并采用较新的编辑版本。'),
      el('p', '', '选择「打开新文件」可单独浏览这次导入的记录。')
    ], [
      button('打开新文件', 'button', () => replaceArchive(available)),
      button('合并更新', 'button primary', () => {
        const { source, added, updated } = Archive.mergeChat(current, incoming);
        const index = chats.indexOf(current);
        chats[index] = source;
        collections.delete(current);
        collections.set(source, saved);
        openChat(source, chats);
        toast('合并完成 · 新增 ' + added + ' 条 · 更新 ' + updated + ' 条');
      })
    ]);
  }

  function replaceArchive(available, bookmarks) {
    const proceed = () => {
      modal.close();
      if (available.length === 1) openChat(available[0], available, bookmarks);
      else chooseChat(available);
    };
    if ([...collections.values()].some(set => set.size)) {
      dialog('更换数据', [el('p', '', '切换数据会清空当前页面的摘录。已存的本机快照可以随时恢复，是否继续？')], [
        button('取消', 'button', () => modal.close()), button('继续切换', 'button primary', proceed)
      ]);
    } else proceed();
  }

  async function useLibrary(action) {
    if (readingLibrary) return;
    readingLibrary = true;
    const error = el('p', 'error');
    const list = el('div', 'snapshot-list');
    const info = el('p', '', '每次保存都会在此浏览器中创建一份独立快照，包含当前会话的 JSON 数据和摘录。需要保留后续改动时请再次保存。');
    const save = button('保存当前会话', 'button primary', () => useLibrary('save'), 'save');
    dialog('本机快照', [info, error, list], [save]);
    save.disabled = true;
    try {
      if (action === 'save') await Snapshots.save(current, chat, saved, current === exampleChat);
      if (action?.remove) await Snapshots.remove(action.remove);
      if (action?.load) {
        const record = await Snapshots.load(action.load);
        if (record && modal.contains(list) && modal.open) {
          replaceArchive([record.demo ? exampleChat : record.source], record.bookmarks);
          return;
        }
        error.textContent = '此快照已被移除。';
      }
      const entries = await Snapshots.list();
      if (!entries.length) list.append(el('h3', '', '还没有快照'));
      for (const entry of entries) list.append(snapshotRow(entry));
    } catch (reason) {
      error.textContent = reason?.name === 'QuotaExceededError'
        ? '浏览器的可用存储空间不足，请清理旧快照后重试。'
        : '本机存储暂时不可用，可使用「导出」保存文字摘录。';
    } finally {
      readingLibrary = false;
      save.disabled = false;
    }
  }

  function snapshotRow(entry) {
    const row = el('div', 'snapshot-row');
    const info = el('div', 'snapshot-info');
    const time = new Date(entry.time).toLocaleString('zh-CN', { hour12: false });
    info.append(el('strong', 'truncate', entry.name + (entry.demo ? ' · 示例' : '')),
      el('small', '', time + ' · ' + entry.count + ' 条消息 · ' + entry.bookmarks + ' 条摘录'));
    const restore = button('恢复', '', () => useLibrary({ load: entry.id }));
    const remove = button('删除', '', () => {
      dialog('删除这份快照？', [el('h3', '', entry.name), el('p', '', '保存于 ' + time + '，删除后无法恢复。')], [
        button('取消', 'button', () => useLibrary()),
        button('删除快照', 'button danger', () => useLibrary({ remove: entry.id }))
      ]);
    });
    row.append(info, restore, remove);
    return row;
  }

  async function importFile(file) {
    if (!file || loading) return;
    if (file.size > 100 * 1024 * 1024) {
      toast('文件超过 100 MB，请按会话或日期分段导出。');
      return;
    }
    loading = true;
    $('import').disabled = true;
    try {
      const text = await file.text();
      const data = JSON.parse(text.replace(/^\uFEFF/, ''));
      offerImport(Archive.chatsIn(data));
    } catch (error) {
      if (error instanceof SyntaxError) toast('无法解析 JSON，请检查导出格式和文件完整性。');
      else toast(error.message || '导入失败，请重新选择文件。');
    } finally {
      loading = false;
      $('import').disabled = false;
    }
  }

  function download(ids) {
    const data = Archive.markdown(chat, ids);
    const url = URL.createObjectURL(new Blob([data], { type: 'text/markdown;charset=utf-8' }));
    const link = el('a');
    link.download = 'PinTide-' + Archive.dayKey(new Date()) + '.md';
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    modal.close();
  }

  function showExport() {
    const options = el('div', 'export-options');
    const confirm = button('下载 Markdown', 'button primary', () => {
      const subset = options.querySelector('input:checked').value;
      download(subset === 'saved' ? saved : new Set(matches.map(msg => msg.id)));
    }, 'download');
    for (const [value, name, count] of [['saved', '本会话的全部摘录', saved.size], ['matches', '当前筛选结果', matches.length]]) {
      const label = el('label');
      const radio = el('input');
      radio.name = 'subset';
      radio.type = 'radio';
      radio.value = value;
      radio.disabled = !count;
      radio.checked = Boolean(count) && (value === 'saved' || !saved.size);
      label.append(radio, el('span', '', name), el('small', '', count + ' 条'));
      options.append(label);
    }
    confirm.disabled = !saved.size && !matches.length;
    dialog('导出消息', [options, el('p', '', '文件按时间从早到晚排列，包含会话名、发言人、时间、消息编号与所选原文。')], [confirm]);
  }

  for (const node of document.querySelectorAll('[data-icon]')) node.prepend(makeIcon(node.dataset.icon));
  for (const node of viewButtons) {
    node.onclick = () => {
      filters.view = node.dataset.view;
      menu(false);
      refresh();
    };
  }
  matchMedia('(max-width: 830px)').addEventListener('change', () => menu(false));
  narrow.addEventListener('change', () => $('detail').classList.remove('open'));
  $('open-menu').onclick = () => menu(true);
  $('close-menu').onclick = $('shade').onclick = () => menu(false);
  $('dismiss').onclick = () => modal.close();
  $('group').onclick = () => chooseChat(chats);
  $('library').onclick = () => { menu(false); useLibrary(); };
  $('help').onclick = $('clue-help').onclick = showHelp;
  $('choose-people').onclick = $('more-people').onclick = showPeople;
  $('dates').onclick = showDates;
  $('order').onclick = () => { filters.oldestFirst = !filters.oldestFirst; refresh(); };
  $('query').oninput = event => { filters.query = event.target.value; refresh(); };
  $('load-more').onclick = addPage;
  $('export').onclick = showExport;
  $('import').onclick = () => $('file').click();
  $('file').onchange = event => {
    const file = event.target.files[0];
    event.target.value = '';
    importFile(file);
  };
  document.addEventListener('keydown', event => {
    if (modal.open || event.isComposing) return;
    if (event.key === 'Escape') {
      menu(false);
      $('detail').classList.remove('open');
    }
    if (event.key === '/' && event.target.tagName !== 'INPUT' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      menu(false);
      $('detail').classList.remove('open');
      $('query').focus();
    }
  });
  window.addEventListener('dragover', event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    if (!modal.open) $('drop').hidden = false;
  });
  window.addEventListener('dragleave', event => { if (!event.relatedTarget) $('drop').hidden = true; });
  window.addEventListener('drop', event => {
    event.preventDefault();
    $('drop').hidden = true;
    if (!modal.open) importFile(event.dataTransfer.files[0]);
  });
  openChat(exampleChat, chats);
})();
