const api = require('../../lib/api');
const { personas, ids, notice, confirm } = require('../../lib/data');
const { interests, topics } = require('../../lib/catalog');
const { facts } = require('../../lib/portrait');
const { invoke } = require('../../lib/media');

const tabs = [
  { id: 'general', label: '设置' }, { id: 'voice', label: '声音' }, { id: 'memory', label: '记忆' },
  { id: 'records', label: '生活记录' }, { id: 'privacy', label: '数据与隐私' }
];
const recordTabs = [{ id: 'diet', label: '饮食' }, { id: 'sleep', label: '睡眠' }, { id: 'mood', label: '心情' }];
const adminTabs = [
  { id: 'log', label: '对话记录' }, { id: 'persona', label: '人格档案' }, { id: 'portrait', label: '用户画像' },
  { id: 'voice', label: '语音' }, { id: 'hot', label: '热点' }
];

function displayRecord(kind, record) {
  if (kind === 'diet') {
    const calories = record.kcal && '约 ' + record.kcal.join('–') + ' 大卡';
    const items = (record.items || []).map(item => [item.name, item.amount].filter(Boolean).join(' ')).join('、');
    const nutrition = [['protein_g', '蛋白质'], ['fat_g', '脂肪'], ['carb_g', '碳水']]
      .filter(([field]) => record[field] != null).map(([field, label]) => label + ' ' + record[field] + ' 克');
    return {
      title: [record.meal || '饮食', calories].filter(Boolean).join(' · '),
      detail: [items, ...nutrition, record.note, record.lost && '有图片未识别', record.unmatched && '更正尚未对应到餐次'].filter(Boolean).join(' · ')
    };
  }
  if (kind === 'sleep') {
    return {
      title: record.hours ? '约 ' + record.hours + ' 小时' : '睡眠',
      detail: [record.bed && record.bed + ' 入睡', record.wake && record.wake + ' 醒来', record.quality,
        record.wakeups && '夜里醒了 ' + record.wakeups + ' 次', record.nap, record.note].filter(Boolean).join(' · ')
    };
  }
  return {
    title: (record.from ? record.from + ' → ' : '') + (record.mood || '心情'),
    detail: [record.score && record.score + ' 分（满分 5）', record.about, record.note].filter(Boolean).join(' · ')
  };
}

module.exports = ({ tab = '' } = {}) => ({
  data: {
    tabs: tab === 'memory' ? [] : tab === 'general' ? tabs.filter(item => item.id !== 'memory') : tabs,
    tab, recordTabs, section: tab || 'privacy', kind: 'diet', voices: [], notes: [], memory: null, records: [],
    ready: false, demo: false, busy: false, clearing: false, loadError: '', interests: [], previewing: '',
    adminTabs, adminTab: 'log', adminPersona: 'bange', characters: ids.map(id => personas[id]),
    personaDocument: '', admin: {}
  },

  onLoad({ section, persona } = {}) {
    this.app = getApp();
    if (tab) return;
    const ready = Boolean(this.app.state);
    const selected = ready && tabs.some(tab => tab.id === section) ? section : 'privacy';
    this.voicePersona = ids.includes(persona) ? persona : '';
    this.setData({ ready, demo: ready ? this.app.demo : !api.configured, section: selected });
    if (ready) this.refresh();
  },

  onShow() {
    if (!tab) return;
    const ready = Boolean(this.app.state);
    this.setData({ ready, demo: ready ? this.app.demo : !api.configured });
    if (ready) this.refresh();
  },

  switchHome() {
    wx.switchTab({ url: '/pages/home/index' });
  },

  onHide() {
    this.stopPreview();
  },

  onUnload() {
    this.generation = null;
    this.stopPreview();
  },

  chooseSection(event) {
    if (this.data.clearing) return;
    this.stopPreview();
    this.voicePersona = '';
    this.setData({ section: event.currentTarget.dataset.value, loadError: '' });
    this.refresh();
  },

  chooseKind(event) {
    if (this.data.clearing) return;
    this.setData({ kind: event.currentTarget.dataset.value, records: [] });
    this.refresh();
  },

  async refresh() {
    const generation = (this.generation || 0) + 1;
    this.generation = generation;
    const { section, kind } = this.data;
    if (section === 'voice') {
      this.displayVoices();
      if (!this.app.demo && !this.catalog) {
        try {
          this.catalog = await api.get('/voices');
          if (generation === this.generation) this.displayVoices();
        } catch (error) {
          if (generation === this.generation) this.setData({ loadError: api.message(error) });
        }
      }
      return;
    }
    if (section === 'general') {
      this.setData({ interests: interests.map(label => ({ label, active: this.app.state.interests.includes(label) })), busy: false });
      return;
    }
    if (section === 'admin') return this.refreshAdmin(generation);
    if (section === 'privacy' || this.app.demo) {
      this.setData({ busy: false });
      return;
    }
    this.setData({ busy: true, loadError: '' });
    try {
      if (section === 'memory') {
        const data = await api.get('/self');
        if (generation === this.generation) this.setData({ notes: data.notes || [], memory: data });
      } else {
        const { items } = await api.get('/records?kind=' + kind);
        if (generation !== this.generation) return;
        const records = (items || []).slice().sort((a, b) => String(b.t || b.d).localeCompare(String(a.t || a.d)))
          .map(record => ({ id: record.id, date: record.d, ...displayRecord(kind, record) }));
        this.setData({ records });
      }
    } catch (error) {
      if (generation === this.generation) this.setData({ loadError: api.message(error) });
    } finally {
      if (generation === this.generation) this.setData({ busy: false });
    }
  },

  displayVoices() {
    const voices = (this.voicePersona ? [this.voicePersona] : ids).map(id => {
      const prefs = this.app.state.voice[id];
      const choices = (this.catalog?.voices || []).filter(voice => voice.gender === prefs.gender);
      const selected = prefs.voiceIds?.[prefs.gender] || this.catalog?.defaults?.[id]?.[prefs.gender] || choices[0]?.id;
      return { id, name: personas[id].name, ...prefs, choices, activeVoice: choices.findIndex(voice => voice.id === selected) };
    });
    this.setData({ voices, busy: false });
  },

  selectVoice(event) {
    const id = event.currentTarget.dataset.id;
    const row = this.data.voices.find(voice => voice.id === id);
    const voice = row.choices[Number(event.detail.value)];
    if (voice) this.updateVoice(id, { voiceIds: { ...row.voiceIds, [row.gender]: voice.id } });
  },

  async previewVoice(event) {
    const id = event.currentTarget.dataset.id;
    if (this.data.previewing === id) return this.stopPreview();
    if (this.app.demo) return notice('试听需要连接语音服务');
    this.stopPreview();
    const row = this.data.voices.find(voice => voice.id === id);
    const voice = row?.choices[row.activeVoice];
    if (!voice) return notice('音色尚未加载');
    const marker = {};
    this.voiceRequest = marker;
    this.setData({ previewing: id });
    try {
      const text = id === 'bange' ? '说一件你想理清的事，我们一起看看。' : '坐会儿吧，今天想从哪儿说起都行。';
      const data = await api.post('/tts', { p: id, v: voice.id, cps: row.cps, t: text }, true);
      if (this.voiceRequest !== marker) return;
      const fs = wx.getFileSystemManager();
      this.previewPath = wx.env.USER_DATA_PATH + '/mylife-voice-preview-' + Date.now() + '.mp3';
      fs.writeFileSync(this.previewPath, data);
      const player = wx.createInnerAudioContext();
      this.voicePlayer = player;
      player.onEnded(() => {
        if (this.voiceRequest !== marker) return;
        if (player.duration > 0) this.updateVoice(id, { measured: (text.replace(/[^\u4e00-\u9fff]/g, '').length / player.duration).toFixed(1) });
        this.stopPreview();
      });
      player.onError(() => {
        if (this.voiceRequest !== marker) return;
        this.stopPreview();
        notice('试听失败，请稍后重试');
      });
      player.src = this.previewPath;
      player.play();
    } catch (error) {
      if (this.voiceRequest !== marker) return;
      this.stopPreview();
      notice(api.message(error));
    }
  },

  stopPreview() {
    this.voiceRequest = null;
    if (this.voicePlayer) this.voicePlayer.destroy();
    this.voicePlayer = null;
    if (this.previewPath) wx.getFileSystemManager().unlink({ filePath: this.previewPath, fail() {} });
    this.previewPath = '';
    if (this.data.previewing) this.setData({ previewing: '' });
  },

  changeGender(event) {
    const { id, value } = event.currentTarget.dataset;
    this.updateVoice(id, { gender: value });
  },

  changeSpeed(event) {
    this.updateVoice(event.currentTarget.dataset.id, { cps: event.detail.value / 10 });
  },

  changeAuto(event) {
    this.updateVoice(event.currentTarget.dataset.id, { auto: event.detail.value });
  },

  updateVoice(id, changes) {
    const voices = this.app.state.voice;
    const previous = voices[id];
    voices[id] = { ...previous, ...changes };
    if (!this.app.save()) voices[id] = previous;
    this.refresh();
  },

  toggleInterest(event) {
    const label = event.currentTarget.dataset.value;
    const state = this.app.state;
    state.interests = state.interests.includes(label) ? state.interests.filter(item => item !== label) : [...state.interests, label];
    this.app.save();
    this.refresh();
  },

  openProfile() {
    wx.navigateTo({ url: '/pages/profile/index' });
  },

  async exportChats() {
    const { profile, chats, sessions } = this.app.state;
    let memory = null;
    if (!this.app.demo) {
      try {
        memory = await api.get('/self');
      } catch (error) {
        notice('暂时无法获取云端记忆，请稍后重试');
        return;
      }
    }
    const log = Object.fromEntries(ids.map(id => [id, chats[id].map(({picture, ...message}) => ({ ...message }))]));
    const contents = JSON.stringify({ exportedAt: new Date().toISOString(), profile, logs: log, memory, sessions }, null, 2);
    if (!wx.shareFileMessage || !wx.env?.USER_DATA_PATH) return wx.setClipboardData({ data: contents });
    const filename = 'MyLifeEcho-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
    const filePath = wx.env.USER_DATA_PATH + '/' + filename;
    const fs = wx.getFileSystemManager();
    try {
      await invoke(fs.writeFile.bind(fs), { filePath, data: contents, encoding: 'utf8' });
      await invoke(wx.shareFileMessage, { filePath, fileName: filename });
    } catch (error) {
      if (!String(error.errMsg).includes('cancel')) notice('导出失败，请稍后重试');
    } finally {
      fs.unlink({ filePath, fail() {} });
    }
  },

  async clearChats() {
    if (Object.values(this.app.writing).some(Boolean)) return notice('请等正在处理的消息完成后再清除');
    if (this.data.clearing || !await confirm('清空聊天记录和记忆', '这会删除对话、共同记忆和生活记录，资料和声音设置会保留。')) return;
    if (this.data.clearing || Object.values(this.app.writing).some(Boolean)) return;
    this.setData({ clearing: true });
    try {
      if (!this.app.demo) await api.post('/self/wipe', {});
      if (this.app.clearChats()) notice('已清空聊天记录、记忆和生活记录');
    } catch (error) {
      notice('未能确认云端清除完成，可重试');
    } finally {
      this.setData({ clearing: false, notes: [], records: [], memory: null });
    }
  },

  openAdmin() {
    this.setData({ section: 'admin', adminTab: 'log' });
    this.refresh();
  },

  chooseAdminTab(event) {
    this.setData({ adminTab: event.currentTarget.dataset.value });
    this.refresh();
  },

  chooseAdminPersona(event) {
    this.setData({ adminPersona: event.currentTarget.dataset.value });
    this.refresh();
  },

  async refreshAdmin(generation) {
    const state = this.app.state;
    const { adminPersona, adminTab } = this.data;
    const messages = state.chats[adminPersona];
    const sessions = state.sessions.filter(session => session.persona === adminPersona).slice().reverse();
    const profile = state.profile;
    const profileFields = [
      { label: '称呼', value: profile.nick }, { label: '生日', value: profile.date },
      { label: '出生时间', value: profile.time || profile.slot }, { label: '出生城市', value: profile.city },
      { label: 'MBTI', value: profile.mbti }, { label: '血型', value: profile.blood }
    ];
    this.setData({
      admin: {
        messages: messages.filter(message => ['assistant', 'user'].includes(message.role)),
        userMessages: messages.filter(message => message.role === 'user').length,
        up: messages.filter(message => message.vote === 1).length,
        down: messages.filter(message => message.vote === -1),
        rating: sessions.length ? (sessions.reduce((total, item) => total + item.rating, 0) / sessions.length).toFixed(1) : '—',
        sessions, profileFields,
        profileFacts: facts(profile, state.portraitCache?.chart).items.map(item => ({ ...item, feedback: profile.feedback[item.key] })),
        topics: topics.map(topic => ({ ...topic, enabled: !state.hiddenTopics?.includes(topic.id) }))
      },
      personaDocument: '', loadError: '', busy: false
    });
    if (this.app.demo) return;
    try {
      if (adminTab === 'persona') {
        const document = await api.get('/persona?p=' + adminPersona);
        if (generation === this.generation) this.setData({ personaDocument: document.text, personaModel: document.model });
      }
      if (adminTab === 'voice') {
        this.catalog = this.catalog || await api.get('/voices');
        if (generation === this.generation) this.setData({ 'admin.catalog': this.catalog.voices });
      }
    } catch (error) {
      if (generation === this.generation) this.setData({ loadError: api.message(error) });
    }
  },

  toggleTopic(event) {
    const id = event.currentTarget.dataset.id;
    const hidden = this.app.state.hiddenTopics || [];
    this.app.state.hiddenTopics = event.detail.value ? hidden.filter(value => value !== id) : [...hidden, id];
    this.app.save();
    this.refresh();
  },

  async forget(event) {
    const id = event.currentTarget.dataset.id;
    if (this.data.clearing || !await confirm('删除这条记忆', '删除后，这条摘要将从共同记忆中移除。')) return;
    await this.remove('/self/forget', { id });
  },

  async removeRecord(event) {
    const id = event.currentTarget.dataset.id;
    const kind = this.data.kind;
    if (this.data.clearing || !await confirm('删除这条记录', '此操作无法撤销。')) return;
    await this.remove('/records/delete', { id, kind });
  },

  async clearRecords() {
    const kind = this.data.kind;
    if (this.data.clearing || !await confirm('清除这一类记录', '这会删除当前类别的全部记录。')) return;
    await this.remove('/records/clear', { kind });
  },

  async remove(path, data) {
    this.setData({ clearing: true });
    try {
      await api.post(path, data);
      await this.refresh();
    } catch (error) {
      notice(api.message(error));
    } finally {
      this.setData({ clearing: false });
    }
  },

  async erase() {
    if (Object.values(this.app.writing).some(Boolean)) return notice('请等正在处理的消息完成后再清除');
    if (this.data.clearing || !await confirm('退出并清除全部数据', '此操作会删除聊天、资料和声音设置，以及此账号在小程序服务中的共同记忆和生活记录。')) return;
    if (Object.values(this.app.writing).some(Boolean)) return notice('请等正在处理的消息完成后再清除');
    this.setData({ clearing: true });
    try {
      if (!this.app.demo) await api.post('/self/wipe', {});
      this.app.erase();
      wx.reLaunch({ url: '/pages/home/index' });
    } catch (error) {
      notice('未能确认清除完成，请稍后再试');
    } finally {
      this.setData({ clearing: false });
    }
  }
});
