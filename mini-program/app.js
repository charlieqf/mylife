const api = require('./lib/api');
const { emptyState, readState, saveState } = require('./lib/data');
const { removePicture } = require('./lib/media');

App({
  state: null,
  account: '',
  demo: false,
  writing: {},

  async start(demo) {
    const account = demo ? 'preview' : (await api.login()).account;
    this.state = readState(account);
    this.account = account;
    this.demo = demo;
  },

  save() {
    try {
      saveState(this.account, this.state);
      return true;
    } catch (error) {
      wx.showToast({ title: '保存失败，设备存储可能已满', icon: 'none' });
      return false;
    }
  },

  erase() {
    saveState(this.account, null);
    this.removePictures();
    this.state = null;
    this.account = '';
  },

  clearChats() {
    const previous = this.state;
    const defaults = emptyState();
    this.state = {
      ...previous, chats: defaults.chats, sessions: [], cardDay: null, portraitCache: null
    };
    if (!this.save()) {
      this.state = previous;
      return false;
    }
    this.removePictures(previous);
    return true;
  },

  removePictures(state = this.state) {
    for (const messages of Object.values(state.chats)) {
      messages.forEach(message => removePicture(message.picture));
    }
  }
});
