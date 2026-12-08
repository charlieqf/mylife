const api = require('../../lib/api');
const { birthOf, bloodTypes, facts, slots, types } = require('../../lib/portrait');

function today() {
  const date = new Date();
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(value => String(value).padStart(2, '0')).join('-');
}

module.exports = ({ tab = false } = {}) => ({
  data: {
    types: ['不知道', ...types], bloodTypes: [...bloodTypes, ''], slots, today: today(),
    profile: {}, typeIndex: 0, mode: 'edit', onboarding: false, nicknameOnly: false,
    items: [], keywords: [], demo: false, busy: false, error: '', tab, ready: false
  },

  onLoad(options = {}) {
    if (!tab) this.initialize(options);
  },

  onShow() {
    if (tab && this.store !== getApp().state) this.initialize();
  },

  initialize(options = {}) {
    this.app = getApp();
    this.store = this.app.state;
    if (!this.store) {
      this.generation = null;
      this.setData({ ready: false });
      return;
    }
    this.setData({ onboarding: options.onboarding === '1', nicknameOnly: options.onboarding === '1', demo: this.app.demo, ready: true });
    if (options.mode === 'portrait') this.openPortrait();
    else this.edit();
  },

  switchHome() {
    wx.switchTab({ url: '/pages/home/index' });
  },

  onUnload() {
    this.generation = null;
  },

  edit() {
    this.generation = null;
    const profile = { ...this.store.profile };
    wx.setNavigationBarTitle({ title: '我的资料' });
    this.setData({ profile, typeIndex: types.indexOf(profile.mbti) + 1, mode: 'edit', busy: false, error: '' });
    wx.pageScrollTo?.({ scrollTop: 0, duration: 0 });
  },

  enterDetails() {
    this.setData({ nicknameOnly: false });
  },

  editText(event) {
    this.setData({ ['profile.' + event.currentTarget.dataset.field]: event.detail.value });
  },

  chooseDate(event) {
    this.setData({ 'profile.date': event.detail.value });
  },

  chooseTime(event) {
    this.setData({ 'profile.time': event.detail.value, 'profile.slot': '' });
  },

  clearDate() {
    this.setData({ 'profile.date': '' });
  },

  clearTime() {
    this.setData({ 'profile.time': '', 'profile.slot': '' });
  },

  chooseSlot(event) {
    const slot = event.currentTarget.dataset.value;
    this.setData({ 'profile.slot': this.data.profile.slot === slot ? '' : slot, 'profile.time': '' });
  },

  chooseBlood(event) {
    this.setData({ 'profile.blood': event.currentTarget.dataset.value });
  },

  chooseType(event) {
    const typeIndex = Number(event.detail.value);
    this.setData({ 'profile.mbti': types[typeIndex - 1] || '', typeIndex });
  },

  skip() {
    if (this.persist({ ...this.store.profile, nick: this.data.profile.nick.trim() })) wx.navigateBack();
  },

  save() {
    const { profile } = this.data;
    const changed = ['date', 'time', 'slot', 'city', 'mbti', 'blood'].some(field =>
      profile[field].trim() !== this.store.profile[field]
    );
    if (!this.persist({
      ...profile, nick: profile.nick.trim(), city: profile.city.trim(), feedback: changed ? {} : profile.feedback
    })) return;
    if (changed) this.store.portraitCache = null;
    this.openPortrait();
  },

  persist(profile) {
    const previous = this.store.profile;
    this.store.profile = profile;
    if (this.app.save()) return true;
    this.store.profile = previous;
    return false;
  },

  feedback(event) {
    const { key, value } = event.currentTarget.dataset;
    const profile = this.store.profile;
    const selected = Number(value);
    const feedback = { ...profile.feedback, [key]: profile.feedback[key] === selected ? 0 : selected };
    if (this.persist({ ...profile, feedback })) this.display(this.chart, this.expanded);
  },

  display(chart, expanded) {
    this.chart = chart;
    this.expanded = expanded;
    const profile = this.store.profile;
    const result = facts(profile, chart);
    const items = result.items.map(item => ({ ...item, details: !item.miss ? expanded?.[item.key] : [] }));
    items.splice(2, 0, ...[
      { key: 'mix', label: '放在一起看', text: expanded?.mix },
      { key: 'heard', label: '从你说过的话看', text: expanded?.heard }
    ].filter(item => item.text));
    this.setData({
      profile, keywords: result.keywords,
      items: items.map(item => ({ ...item, feedback: profile.feedback[item.key] || 0 }))
    });
  },

  async openPortrait() {
    const generation = {};
    this.generation = generation;
    const profile = this.store.profile;
    const birth = birthOf(profile);
    const key = JSON.stringify([birth, profile.mbti, profile.blood]);
    const cached = this.store.portraitCache?.key === key ? this.store.portraitCache : {};
    const basic = facts(profile, cached.chart);
    const cloud = Boolean(!this.app.demo && (birth || basic.mbti));
    wx.setNavigationBarTitle({ title: '我的性格画像' });
    this.setData({ mode: 'portrait', busy: cloud, error: '' });
    this.display(cached.chart, cached.expanded);
    wx.pageScrollTo?.({ scrollTop: 0, duration: 0 });
    if (!cloud) return;
    const current = () => this.generation === generation && this.app.state === this.store;
    try {
      const [chartResult, memoryResult] = await Promise.allSettled([
        cached.chart || (birth && api.post('/chart', birth)), api.get('/self')
      ]);
      if (!current()) return;
      const chart = chartResult.value || null;
      const depth = memoryResult.value ? Math.ceil((memoryResult.value.notes || []).length / 5) : cached.depth;
      let expanded = cached.expanded;
      this.display(chart, expanded);
      if ((basic.sign || basic.mbti) && (!expanded || cached.depth !== depth)) {
        expanded = await api.post('/portrait', {
          sign: basic.sign, mbti: basic.mbti, blood: basic.blood, animal: chart?.animal || basic.animal, birth
        });
      }
      if (!current()) return;
      this.display(chart, expanded);
      this.store.portraitCache = { key, chart, depth, expanded };
      this.app.save();
      if (chartResult.status === 'rejected') this.setData({ error: '排盘暂时未完成，可稍后重试。' });
    } catch (error) {
      if (current()) this.setData({ error: '扩展画像暂时未生成。基础资料和已取得的排盘结果可以继续查看。' });
    } finally {
      if (current()) this.setData({ busy: false });
    }
  },

  goChat() {
    wx.navigateBack();
  }
});
