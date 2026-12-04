#!/usr/bin/env node
/**
 * 会话探活：确认 token 是否还有效。
 * 用法：node check-session.js
 * 退出码：0=有效，1=失效/异常
 */
'use strict';

const { api, isSessionExpired } = require('./client');

(async () => {
  try {
    const res = await api.rich();
    if (isSessionExpired(res)) {
      console.error('✗ 登录已过期，请重新抓取 token 并更新 config.json（见 05 F-02）');
      process.exit(1);
    }
    if (res.success) {
      console.log('✓ 会话 OK，当前用户 id =', res.result && res.result.id);
      process.exit(0);
    }
    console.error('✗ 探活失败：', res.msg || JSON.stringify(res).slice(0, 200));
    process.exit(1);
  } catch (e) {
    console.error('✗ 请求异常：', e.message);
    process.exit(1);
  }
})();
