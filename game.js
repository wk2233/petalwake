/**
 * Petalwake — 微信小游戏入口
 */
try {
  require('./js/adapter');
  require('./js/petalwake');
} catch (err) {
  console.error('[PW boot crash]', err);
  if (typeof wx !== 'undefined' && typeof wx.showModal === 'function') {
    wx.showModal({
      title: '启动异常',
      content: (err && (err.stack || err.message)) ? String(err.stack || err.message).slice(0, 350) : String(err),
      showCancel: false,
    });
  }
}
