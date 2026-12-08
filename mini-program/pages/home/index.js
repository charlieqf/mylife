const api = require('../../lib/api');
const { personas, ids, notice } = require('../../lib/data');

Page({
  data: { configured: api.configured, preview: false, ready: false, demo: false, busy: false, nick: '', cards: [] },

  onLoad() {
    this.setData({ preview: api.previewAvailable() });
  },

  onShow() {
    this.refresh();
  },

  async refresh() {
    const app = getApp();
    if (!app.state) return;
    const cards = ids.map(id => {
      const last = app.state.chats[id].filter(msg => msg.role === 'assistant').slice(-1)[0];
      return { ...personas[id], preview: last ? last.text : '' };
    });
    this.setData({ ready: true, demo: app.demo, nick: app.state.profile.nick, cards });
    if (app.demo) return;
    const generation = (this.homeRefresh || 0) + 1;
    this.homeRefresh = generation;
    try {
      const { due } = await api.get('/self');
      if (generation !== this.homeRefresh) return;
      this.setData({ cards: cards.map(card => ({ ...card, follow: due && due.p === card.id ? due.id : '' })) });
    } catch (error) {
      // A missing follow-up must not block access to a conversation.
    }
  },

  async start() {
    if (this.data.busy || (!this.data.configured && !this.data.preview)) return;
    this.setData({ busy: true });
    try {
      await getApp().start(!this.data.configured);
      this.refresh();
      const app = getApp();
      if (!app.state.onboarded) {
        app.state.onboarded = true;
        app.save();
        wx.navigateTo({ url: '/pages/profile/index?onboarding=1' });
      }
    } catch (error) {
      notice(api.message(error));
    } finally {
      this.setData({ busy: false });
    }
  },

  openChat(event) {
    const { id, follow } = event.currentTarget.dataset;
    if (getApp().writing[id]) return notice('上一条消息仍在处理，请稍候');
    const query = '?id=' + id + (follow ? '&follow=' + encodeURIComponent(follow) : '');
    wx.navigateTo({ url: '/pages/chat/index' + query });
  },

  openSettings(event) {
    const section = event.currentTarget.dataset.section || 'general';
    wx.navigateTo({ url: '/pages/settings/index?section=' + section });
  }
});
