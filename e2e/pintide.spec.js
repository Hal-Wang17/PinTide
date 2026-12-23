'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test, expect } = require('@playwright/test');

const entry = pathToFileURL(path.resolve(__dirname, '../index.html')).href;
const group = { name: '北岸开源社区', type: 'public_supergroup', id: 843 };
const original = {
  ...group,
  messages: [
    { id: 10, date: '2026-06-18T09:10:00', from: '林禾', text: '共创日开始报名，周四前提交。' },
    { id: 11, date: '2026-06-18T09:15:00', from: '林禾', text: '场地检修，暂停报名。' },
    { type: 'service', action: 'pin_message', message_id: 11 }
  ]
};
const update = {
  ...group,
  messages: [
    { ...original.messages[0], text: '共创日开始报名，周五前提交。', edited: '2026-06-18T09:20:00' },
    { id: 12, date: '2026-06-18T10:00:00', from: '许言', text: '请问什么时候恢复报名' },
    { id: 13, date: '2026-06-18T10:30:00', from: '林禾', text: '场地已确认，共创日恢复报名。', reply_to_message_id: 11 }
  ]
};

async function upload(page, record) {
  await page.locator('#file').setInputFiles({
    name: 'result.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(record))
  });
}

async function merge(page, data) {
  await upload(page, data);
  await page.getByRole('button', { name: '合并更新' }).click();
}

test.beforeEach(async ({ page }) => {
  await page.context().setOffline(true);
  await page.goto(entry);
  await upload(page, original);
  await expect(page.locator('#chat-name')).toHaveText(group.name);
  await expect(page.locator('#demo-tag')).toBeHidden();
});

test('开放和暂停按时间排列，详情可追溯被回复的原文', async ({ page }) => {
  await merge(page, update);
  await expect(page.locator('.tag')).toHaveText(['开放', '暂停', '开放']);
  await expect(page.locator('.full-text')).toHaveText('场地已确认，共创日恢复报名。');
  await expect(page.locator('.reply')).toContainText('场地检修');
  await page.locator('.reply').click();
  await expect(page.locator('.full-text')).toContainText('暂停报名');
  await page.locator('[data-view=all]').click();
  await expect(page.locator('.message')).toHaveCount(4);
});

test('重复合并同一导出文件，保留编辑、置顶和摘录', async ({ page }) => {
  await page.locator('#save-detail').click();
  await merge(page, { chats: { list: [update, { ...original, id: 25 }] } });
  await expect(page.locator('#notice')).toContainText('新增 2 条 · 更新 1 条');
  await merge(page, update);
  await expect(page.locator('#notice')).toContainText('新增 0 条 · 更新 0 条');
  await merge(page, original);
  await expect(page.locator('#chat-size')).toHaveText('4 条消息');
  await expect(page.locator('#list')).toContainText('周五前提交');
  await expect(page.locator('[data-view=pins] span')).toHaveText('1');
  await page.locator('[data-view=saved]').click();
  await expect(page.locator('.full-text')).toHaveText('场地检修，暂停报名。');
});

test('同名不同编号的会话独立打开，旧数据不会混入', async ({ page }) => {
  await upload(page, { ...update, id: 909 });
  await expect(page.locator('#chat-size')).toHaveText('3 条消息');
  await expect(page.locator('#modal')).not.toBeVisible();
  await expect(page.locator('#detail')).toContainText('不在导入记录中');
});
